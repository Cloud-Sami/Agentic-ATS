import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users, roles, rolePermissions, permissions, companies } from '../db/schema.ts';

// Process-scoped fallback signing key so sessions work securely without hardcoded secrets.
// Set JWT_SECRET in .env to keep active sessions valid across server restarts.
const SESSION_SECRET = process.env['JWT_SECRET'] || crypto.randomBytes(32).toString('hex');

export type AppRole = 'admin' | 'recruiter';
export type LoginPortal = 'admin' | 'recruiter';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  title: string;
  avatarUrl: string | null;
  role: AppRole;
  roleLabel: string;
  companyId: number | null;
  companyName: string | null;
  permissions: string[];
  isActive: boolean;
}

export function getPortalForRole(role: AppRole): LoginPortal {
  return role === 'admin' ? 'admin' : 'recruiter';
}

export function getPortalDisplayName(portal: LoginPortal): string {
  return portal === 'admin' ? 'Admin' : 'Recruiter';
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export interface SessionTokenPayload {
  sub: number;
  uid: string;
  email: string;
  role: AppRole;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionTokenPayload, 'exp'>, ttlSeconds = 60 * 60 * 12): string {
  const full: SessionTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(`${header}.${body}`).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    if (parsed.role !== 'admin' && parsed.role !== 'recruiter') return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function loadUserProfileByWhere(
  field: 'id' | 'uid' | 'email',
  value: number | string,
): Promise<AuthenticatedUser | null> {
  const condition =
    field === 'id'
      ? eq(users.id, value as number)
      : field === 'uid'
        ? eq(users.uid, value as string)
        : eq(users.email, (value as string).toLowerCase());

  const rows = await db
    .select({
      id: users.id,
      uid: users.uid,
      email: users.email,
      fullName: users.fullName,
      title: users.title,
      avatarUrl: users.avatarUrl,
      companyId: users.companyId,
      isActive: users.isActive,
      roleId: users.roleId,
      roleName: roles.name,
      roleLabel: roles.label,
      companyName: companies.name,
      extraPerms: users.permissionsJson,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .leftJoin(companies, eq(users.companyId, companies.id))
    .where(condition)
    .limit(1);

  if (!rows.length) return null;
  const u = rows[0];

  // Enforce strictly two valid roles
  if (u.roleName !== 'admin' && u.roleName !== 'recruiter') {
    return null;
  }

  const rpRows = await db
    .select({ code: permissions.code })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, u.roleId));

  const permSet = new Set<string>([...rpRows.map((p) => p.code), ...(u.extraPerms ?? [])]);

  return {
    id: u.id,
    uid: u.uid,
    email: u.email,
    fullName: u.fullName,
    title: u.title,
    avatarUrl: u.avatarUrl,
    role: u.roleName as AppRole,
    roleLabel: u.roleLabel,
    companyId: u.companyId,
    companyName: u.companyName ?? null,
    permissions: Array.from(permSet),
    isActive: Boolean(u.isActive),
  };
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const authHeader = req.headers.authorization;
  let token = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice('Bearer '.length).trim();
  }
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const localPayload = verifySessionToken(token);
  if (!localPayload) {
    res.status(401).json({ error: 'Invalid or expired session token.' });
    return;
  }

  try {
    const profile = await loadUserProfileByWhere('id', localPayload.sub);
    if (!profile || !profile.isActive) {
      res.status(401).json({ error: 'Account inactive or not found.' });
      return;
    }
    req.user = profile;
    next();
  } catch (error) {
    console.error('Auth DB lookup failed:', error);
    res.status(500).json({ error: 'Authentication service temporarily unavailable.' });
  }
};

export const requireRole = (...allowed: AppRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowed.includes(req.user.role)) {
      res.status(403).json({ error: `Access denied. Required role: ${allowed.join(' or ')}.` });
      return;
    }
    next();
  };
};

// Recruiters in the same organization share access to that organization's jobs; separate organizations are isolated.
export function assertJobOwnership(
  user: AuthenticatedUser,
  jobRecruiterId: number | null,
  jobCompanyId?: number | null,
): boolean {
  if (user.role !== 'recruiter') return false;
  if (jobCompanyId != null && user.companyId != null) {
    return jobCompanyId === user.companyId;
  }
  return jobRecruiterId !== null && jobRecruiterId === user.id;
}

export function assertCompanyAccess(user: AuthenticatedUser, companyId: number): boolean {
  if (user.role === 'admin') return true;
  return user.companyId !== null && user.companyId === companyId;
}
