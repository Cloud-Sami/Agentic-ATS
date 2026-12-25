import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { z } from 'zod';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  companies,
  roles,
  permissions,
  rolePermissions,
  users,
  jobs,
  jobRequirements,
  resumes,
  resumeSpans,
  candidates,
  candidateSkills,
  candidateExperience,
  candidateEducation,
  pipelineRuns,
  agentTraces,
  rankings,
  rankingEvidence,
  interviews,
  interviewFeedback,
  approvalRecords,
  modelRegistry,
  auditLogs,
  processingJobs,
  evalRuns,
  appSettings,
} from '../db/schema.ts';
import {
  assertJobOwnership,
  getPortalDisplayName,
  getPortalForRole,
  hashPassword,
  loadUserProfileByWhere,
  requireAuth,
  requireRole,
  signSessionToken,
  verifyPassword,
  type AuthRequest,
} from '../middleware/auth.ts';
import { deterministicExtractResume, parseDocumentBuffer } from '../lib/parser.ts';
import { extractJobRequirementsWithAgent, getRateLimiterStatus, ocrDocumentWithGemini } from '../lib/gemini.ts';
import { createPipelineRun, executeSevenStagePipeline, isFreeModeActive, pipelineEmitter } from '../lib/pipeline.ts';
import { runAblationEvaluation } from '../lib/evalRunner.ts';
import { computeApprovalSignature, normalizeSkillList, scanPromptInjection } from '../lib/safety.ts';
import { buildOpenApiSpec } from '../lib/openapi.ts';
import { ensureSeeded } from '../lib/seed.ts';

const router = express.Router();

const UPLOAD_BASE = path.resolve(process.cwd(), process.env['UPLOAD_DIR'] || './uploads');
if (!fs.existsSync(UPLOAD_BASE)) {
  fs.mkdirSync(UPLOAD_BASE, { recursive: true });
}

const queuedFileMeta = new Map<number, { filePath: string; originalFilename: string; mimeType: string; jobId: number; companyId: number; userId: number }>();

const ALLOWED_EXT = new Set(['.pdf', '.docx', '.txt', '.md', '.png', '.jpg', '.jpeg']);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_BASE),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXT.has(ext) ? ext : '.bin';
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024, files: 100 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXT.has(ext)) {
      cb(new Error(`Unsupported file type: ${ext}. Allowed: PDF, DOCX, TXT, MD, PNG, JPG.`));
      return;
    }
    cb(null, true);
  },
});

router.use(async (_req, _res, next) => {
  try {
    await ensureSeeded();
  } catch (err) {
    console.warn('Lazy seed skipped:', err instanceof Error ? err.message : err);
  }
  next();
});

async function writeAudit(
  req: AuthRequest,
  action: string,
  entityType: string,
  entityId: string,
  details: Record<string, unknown> = {},
  companyIdOverride?: number | null,
) {
  try {
    await db.insert(auditLogs).values({
      companyId: companyIdOverride !== undefined ? companyIdOverride : req.user?.companyId ?? null,
      actorUserId: req.user?.id ?? null,
      actorEmail: req.user?.email ?? 'anonymous',
      actorRole: req.user?.role ?? 'anonymous',
      action,
      entityType,
      entityId,
      detailsJson: details,
      ipAddress: String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').slice(0, 64),
    });
  } catch (err) {
    console.warn('Audit log write skipped:', err instanceof Error ? err.message : err);
  }
}

async function getOwnedJobIds(user: NonNullable<AuthRequest['user']>): Promise<number[]> {
  if (user.companyId != null) {
    const rows = await db
      .select({ id: jobs.id })
      .from(jobs)
      .where(eq(jobs.companyId, user.companyId));
    return rows.map((r) => r.id);
  }
  const rows = await db
    .select({ id: jobs.id })
    .from(jobs)
    .where(eq(jobs.recruiterId, user.id));
  return rows.map((r) => r.id);
}

// ---------- OpenAPI 3.1 ----------
router.get('/openapi.json', (_req, res) => {
  res.json(buildOpenApiSpec());
});

// ---------- Public Health / Status ----------
router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'shortlist-ats-api',
    database: 'sqlite',
    timestamp: new Date().toISOString(),
  });
});

// ---------- Authentication Routes (Admin & Recruiter ONLY — no public registration) ----------
const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  portal: z.enum(['admin', 'recruiter']).optional(),
});

router.post('/auth/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid email and password.' });
    return;
  }
  try {
    const email = parsed.data.email.toLowerCase();
    const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!rows.length || !verifyPassword(parsed.data.password, rows[0].passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (!rows[0].isActive) {
      res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
      return;
    }
    const profile = await loadUserProfileByWhere('id', rows[0].id);
    if (!profile) {
      res.status(403).json({ error: 'Account role is not permitted to sign in.' });
      return;
    }

    if (parsed.data.portal) {
      const actualPortal = getPortalForRole(profile.role);
      if (actualPortal !== parsed.data.portal) {
        const expectedName = getPortalDisplayName(actualPortal);
        await db.insert(auditLogs).values({
          companyId: profile.companyId,
          actorUserId: profile.id,
          actorEmail: profile.email,
          actorRole: profile.role,
          action: 'auth.portal_mismatch',
          entityType: 'user',
          entityId: String(profile.id),
          detailsJson: { attemptedPortal: parsed.data.portal, actualPortal },
        });
        res.status(403).json({
          error: `This account is registered as ${profile.roleLabel}. Please sign in through the ${expectedName} login portal.`,
        });
        return;
      }
    }

    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, rows[0].id));
    await db.insert(auditLogs).values({
      companyId: profile.companyId,
      actorUserId: profile.id,
      actorEmail: profile.email,
      actorRole: profile.role,
      action: 'auth.login',
      entityType: 'user',
      entityId: String(profile.id),
      detailsJson: { portal: parsed.data.portal ?? getPortalForRole(profile.role) },
    });
    const token = signSessionToken({ sub: profile.id, uid: profile.uid, email: profile.email, role: profile.role });
    res.json({ token, user: profile });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Unable to sign in right now. Please try again.' });
  }
});

router.post('/auth/forgot-password', async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!email) {
    res.status(400).json({ error: 'Email address is required.' });
    return;
  }
  try {
    const found = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (found.length) {
      const resetToken = crypto.randomBytes(20).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
      await db
        .update(users)
        .set({ resetTokenHash: tokenHash, resetTokenExpiresAt: new Date(Date.now() + 30 * 60 * 1000) })
        .where(eq(users.id, found[0].id));
    }
    res.json({
      message: 'If an account matches that email, contact your Administrator to finalize password reset.',
    });
  } catch (err) {
    console.error('Forgot password error:', err);
    res.status(500).json({ error: 'Unable to process reset request.' });
  }
});

router.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  res.json({ user: req.user });
});

router.patch('/auth/profile', requireAuth, async (req: AuthRequest, res) => {
  const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim().slice(0, 100) : '';
  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 100) : '';
  try {
    await db
      .update(users)
      .set({
        ...(fullName ? { fullName } : {}),
        ...(title ? { title } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, req.user!.id));
    const updated = await loadUserProfileByWhere('id', req.user!.id);
    await writeAudit(req, 'user.profile_updated', 'user', String(req.user!.id));
    res.json({ user: updated });
  } catch (err) {
    console.error('Profile update failed:', err);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

// ---------- Dashboard Analytics (Real SQLite Counts — Scoped by Role) ----------
router.get('/dashboard/stats', requireAuth, requireRole('admin', 'recruiter'), async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const isAdmin = user.role === 'admin';
    if (isAdmin) {
      const compRows = await db.select().from(companies).orderBy(desc(companies.id));
      const allUserRows = await db
        .select({ id: users.id, isActive: users.isActive, companyId: users.companyId, roleName: roles.name })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id));
      const recruiterRows = allUserRows.filter((u) => u.roleName === 'recruiter');
      const recentAudit = await db.select().from(auditLogs).orderBy(desc(auditLogs.id)).limit(10);
      const totalAuditCountRows = await db.select({ cnt: sql<number>`count(*)` }).from(auditLogs);
      const totalAuditEvents = Number(totalAuditCountRows[0]?.cnt ?? recentAudit.length);

      const organizationBreakdown = compRows.map((c) => {
        const orgRecruiters = recruiterRows.filter((u) => u.companyId === c.id);
        return {
          id: c.id,
          name: c.name,
          industry: c.industry,
          location: c.location,
          status: c.status,
          retentionDays: c.retentionDays,
          recruiterCount: orgRecruiters.length,
          activeRecruiterCount: orgRecruiters.filter((u) => u.isActive).length,
        };
      });

      res.json({
        totals: {
          companies: compRows.length,
          activeCompanies: compRows.filter((c) => c.status === 'active').length,
          users: allUserRows.length,
          activeUsers: allUserRows.filter((u) => u.isActive).length,
          recruiters: recruiterRows.length,
          activeRecruiters: recruiterRows.filter((u) => u.isActive).length,
          auditEvents: totalAuditEvents,
        },
        organizationBreakdown,
        pipelineStages: [],
        jobBreakdown: [],
        recentActivity: recentAudit,
        freeMode: await isFreeModeActive(),
      });
      return;
    }

    const ownedJobIds = await getOwnedJobIds(user);
    const jobRows =
      user.companyId != null
        ? await db.select().from(jobs).where(eq(jobs.companyId, user.companyId))
        : await db.select().from(jobs).where(eq(jobs.recruiterId, user.id));

    const resumeRows =
      ownedJobIds.length > 0
        ? await db.select({ id: resumes.id, jobId: resumes.jobId, parseStatus: resumes.parseStatus, usedOcr: resumes.usedOcr, injectionRiskScore: resumes.injectionRiskScore }).from(resumes).where(inArray(resumes.jobId, ownedJobIds))
        : [];

    const candRows =
      ownedJobIds.length > 0
        ? await db.select({ id: candidates.id, status: candidates.status, jobId: candidates.jobId }).from(candidates).where(inArray(candidates.jobId, ownedJobIds))
        : [];

    const ivRows =
      ownedJobIds.length > 0
        ? await db.select({ id: interviews.id, status: interviews.status }).from(interviews).where(inArray(interviews.jobId, ownedJobIds))
        : [];

    const runRows =
      ownedJobIds.length > 0
        ? await db.select({ id: pipelineRuns.id, status: pipelineRuns.status, activeTier: pipelineRuns.activeTier }).from(pipelineRuns).where(inArray(pipelineRuns.jobId, ownedJobIds))
        : [];

    const pJobRows =
      ownedJobIds.length > 0
        ? await db.select({ id: processingJobs.id, status: processingJobs.status }).from(processingJobs).where(inArray(processingJobs.jobId, ownedJobIds))
        : [];

    const recentAudit =
      user.companyId != null
        ? await db.select().from(auditLogs).where(eq(auditLogs.companyId, user.companyId)).orderBy(desc(auditLogs.id)).limit(8)
        : await db.select().from(auditLogs).where(eq(auditLogs.actorUserId, user.id)).orderBy(desc(auditLogs.id)).limit(8);

    const models = await db.select({ id: modelRegistry.id, isActive: modelRegistry.isActive }).from(modelRegistry);

    const pipelineStages = [
      'New Application',
      'Under Review',
      'Shortlisted',
      'Interview Scheduled',
      'Recommended for Offer',
      'Hired',
      'Rejected',
    ].map((stage) => ({
      stage,
      count: candRows.filter((c) => c.status === stage).length,
    }));

    const jobBreakdown = jobRows.map((j) => ({
      jobId: j.id,
      title: j.title,
      department: j.department,
      status: j.status,
      applicants: candRows.filter((c) => c.jobId === j.id).length,
      shortlisted: candRows.filter((c) => c.jobId === j.id && c.status === 'Shortlisted').length,
    }));

    res.json({
      totals: {
        jobs: jobRows.length,
        activeJobs: jobRows.filter((j) => j.status === 'open').length,
        applications: candRows.length,
        resumes: resumeRows.length,
        processedResumes: resumeRows.filter((r) => r.parseStatus === 'parsed').length,
        pendingResumes: pJobRows.filter((p) => p.status === 'pending' || p.status === 'processing').length,
        failedResumes: pJobRows.filter((p) => p.status === 'failed').length,
        shortlisted: candRows.filter((c) => c.status === 'Shortlisted').length,
        awaitingReview: candRows.filter((c) => c.status === 'Under Review' || c.status === 'New Application').length,
        interviewsScheduled: ivRows.filter((iv) => iv.status === 'scheduled').length,
        pipelineRuns: runRows.length,
        failedRuns: runRows.filter((r) => r.status === 'failed').length,
        flaggedInjections: resumeRows.filter((r) => r.injectionRiskScore > 0).length,
        ocrResumes: resumeRows.filter((r) => r.usedOcr).length,
        activeModels: models.filter((m) => m.isActive).length,
      },
      organizationBreakdown: [],
      pipelineStages,
      jobBreakdown,
      recentActivity: recentAudit,
      freeMode: await isFreeModeActive(),
    });
  } catch (err) {
    console.error('Dashboard stats error:', err);
    res.status(500).json({ error: 'Unable to load dashboard analytics.' });
  }
});

// ---------- Companies (Admin only) ----------
router.get('/companies', requireAuth, requireRole('admin'), async (_req: AuthRequest, res) => {
  try {
    const rows = await db.select().from(companies).orderBy(desc(companies.id));
    const userRows = await db
      .select({ companyId: users.companyId, isActive: users.isActive, roleName: roles.name })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id));
    const recruiterRows = userRows.filter((u) => u.roleName === 'recruiter');
    const enriched = rows.map((c) => {
      const assigned = recruiterRows.filter((u) => u.companyId === c.id);
      return {
        ...c,
        recruiterCount: assigned.length,
        activeRecruiterCount: assigned.filter((u) => u.isActive).length,
      };
    });
    res.json({ companies: enriched });
  } catch (err) {
    console.error('List companies error:', err);
    res.status(500).json({ error: 'Failed to load companies.' });
  }
});

const companySchema = z.object({
  name: z.string().min(2).max(120),
  industry: z.string().max(80).optional(),
  website: z.string().max(200).optional(),
  size: z.string().max(40).optional(),
  location: z.string().max(120).optional(),
  description: z.string().max(600).optional(),
  retentionDays: z.number().int().min(30).max(3650).optional(),
});

router.post('/companies', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const parsed = companySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid company fields.' });
    return;
  }
  try {
    const slug = `${parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${crypto.randomBytes(2).toString('hex')}`;
    const [created] = await db
      .insert(companies)
      .values({ ...parsed.data, slug, status: 'active' })
      .returning();
    await writeAudit(req, 'company.created', 'company', String(created.id), { name: created.name }, created.id);
    res.status(201).json({ company: created });
  } catch (err) {
    console.error('Create company error:', err);
    res.status(500).json({ error: 'Failed to create company.' });
  }
});

router.patch('/companies/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid company ID.' });
    return;
  }
  try {
    const patch: Partial<typeof companies.$inferInsert> = { updatedAt: new Date() };
    if (typeof req.body.name === 'string') patch.name = req.body.name.trim().slice(0, 120);
    if (typeof req.body.industry === 'string') patch.industry = req.body.industry.trim().slice(0, 80);
    if (typeof req.body.location === 'string') patch.location = req.body.location.trim().slice(0, 120);
    if (typeof req.body.website === 'string') patch.website = req.body.website.trim().slice(0, 200);
    if (typeof req.body.description === 'string') patch.description = req.body.description.trim().slice(0, 600);
    if (typeof req.body.retentionDays === 'number') patch.retentionDays = Math.max(30, Math.min(3650, Math.round(req.body.retentionDays)));
    if (req.body.status === 'active' || req.body.status === 'suspended') {
      patch.status = req.body.status;
    }

    const [updated] = await db.update(companies).set(patch).where(eq(companies.id, id)).returning();
    await writeAudit(req, 'company.updated', 'company', String(id), { status: updated?.status }, id);
    res.json({ company: updated });
  } catch (err) {
    console.error('Update company error:', err);
    res.status(500).json({ error: 'Failed to update company.' });
  }
});

router.delete('/companies/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  try {
    await db.delete(companies).where(eq(companies.id, id));
    await writeAudit(req, 'company.deleted', 'company', String(id), {}, null);
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete company error:', err);
    res.status(500).json({ error: 'Failed to delete company.' });
  }
});

// ---------- Recruiter & Admin User Management (Admin only) ----------
router.get('/users', requireAuth, requireRole('admin'), async (_req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        title: users.title,
        avatarUrl: users.avatarUrl,
        isActive: users.isActive,
        companyId: users.companyId,
        companyName: companies.name,
        role: roles.name,
        roleLabel: roles.label,
        permissionsJson: users.permissionsJson,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .leftJoin(companies, eq(users.companyId, companies.id))
      .orderBy(desc(users.id));
    res.json({ users: rows });
  } catch (err) {
    console.error('List users error:', err);
    res.status(500).json({ error: 'Failed to load accounts.' });
  }
});

router.post('/users', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(100),
    email: z.string().email(),
    password: z.string().min(8).max(100),
    title: z.string().max(100).optional(),
    role: z.enum(['admin', 'recruiter']).default('recruiter'),
    companyId: z.number().int().nullable().optional(),
    permissions: z.array(z.string()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid account details (name min 2 chars, valid email, password min 8 chars).' });
    return;
  }

  try {
    const [rRow] = await db.select().from(roles).where(eq(roles.name, parsed.data.role)).limit(1);
    const [defaultCompany] = await db.select({ id: companies.id }).from(companies).limit(1);
    const targetCompanyId = parsed.data.companyId ?? req.user!.companyId ?? defaultCompany?.id ?? null;

    const [created] = await db
      .insert(users)
      .values({
        uid: `local-${crypto.randomUUID()}`,
        email: parsed.data.email.toLowerCase(),
        fullName: parsed.data.fullName.trim(),
        title: parsed.data.title?.trim() || (parsed.data.role === 'admin' ? 'Administrator' : 'Recruiter'),
        passwordHash: hashPassword(parsed.data.password),
        roleId: rRow.id,
        companyId: targetCompanyId,
        permissionsJson: parsed.data.permissions ?? [],
        isActive: true,
      })
      .returning({ id: users.id, email: users.email, fullName: users.fullName, isActive: users.isActive });

    await writeAudit(req, 'user.created', 'user', String(created.id), { email: created.email, role: parsed.data.role }, targetCompanyId);
    res.status(201).json({ user: created });
  } catch (err) {
    console.error('Create user error:', err);
    res.status(409).json({ error: 'Could not create account (email may already exist).' });
  }
});

router.patch('/users/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  try {
    const target = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target.length) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const patch: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (typeof req.body.isActive === 'boolean') {
      if (id === req.user!.id && req.body.isActive === false) {
        res.status(400).json({ error: 'You cannot deactivate your own account.' });
        return;
      }
      patch.isActive = req.body.isActive;
    }
    if (typeof req.body.fullName === 'string' && req.body.fullName.trim().length >= 2) {
      patch.fullName = req.body.fullName.trim().slice(0, 100);
    }
    if (typeof req.body.email === 'string' && req.body.email.includes('@')) {
      patch.email = req.body.email.trim().toLowerCase();
    }
    if (typeof req.body.title === 'string') patch.title = req.body.title.trim().slice(0, 100);
    if (typeof req.body.password === 'string' && req.body.password.length >= 8) {
      patch.passwordHash = hashPassword(req.body.password);
    }
    if (Array.isArray(req.body.permissions)) {
      patch.permissionsJson = req.body.permissions.filter((p: unknown) => typeof p === 'string');
    }
    if (req.body.role === 'admin' || req.body.role === 'recruiter') {
      const [newRole] = await db.select().from(roles).where(eq(roles.name, req.body.role)).limit(1);
      if (newRole) patch.roleId = newRole.id;
    }
    if (req.body.companyId === null) {
      patch.companyId = null;
    } else if (typeof req.body.companyId === 'number' && Number.isInteger(req.body.companyId)) {
      patch.companyId = req.body.companyId;
    }

    await db.update(users).set(patch).where(eq(users.id, id));
    await writeAudit(
      req,
      'user.updated',
      'user',
      String(id),
      { isActive: patch.isActive, roleChanged: Boolean(patch.roleId), emailChanged: Boolean(patch.email) },
      target[0].companyId,
    );
    res.json({ updated: true });
  } catch (err) {
    console.error('Update user error:', err);
    res.status(500).json({ error: 'Failed to update account (email may already exist).' });
  }
});

router.delete('/users/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  if (id === req.user!.id) {
    res.status(400).json({ error: 'You cannot delete your own active Admin account.' });
    return;
  }
  try {
    const target = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target.length) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    await db.delete(users).where(eq(users.id, id));
    await writeAudit(req, 'user.deleted', 'user', String(id), { email: target[0].email }, target[0].companyId);
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete user error:', err);
    res.status(500).json({ error: 'Failed to delete account.' });
  }
});

// ---------- Role Management (Admin Only) ----------
router.get('/roles', requireAuth, requireRole('admin'), async (_req: AuthRequest, res) => {
  try {
    const allRoles = await db.select().from(roles).orderBy(roles.id);
    const allUsers = await db.select({ roleId: users.roleId }).from(users);
    const rpRows = await db
      .select({
        roleId: rolePermissions.roleId,
        code: permissions.code,
        description: permissions.description,
        category: permissions.category,
      })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id));

    const summary = allRoles.map((r) => ({
      id: r.id,
      name: r.name,
      label: r.label,
      description: r.description,
      userCount: allUsers.filter((u) => u.roleId === r.id).length,
      permissions: rpRows
        .filter((rp) => rp.roleId === r.id)
        .map(({ code, description, category }) => ({ code, description, category })),
    }));
    res.json({ roles: summary });
  } catch (err) {
    console.error('List roles error:', err);
    res.status(500).json({ error: 'Failed to load roles.' });
  }
});

// ---------- Jobs & JD Extractor Agent (Admin sees all; Recruiter sees own ONLY) ----------
router.get('/jobs', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const rows = await db
      .select({
        id: jobs.id,
        companyId: jobs.companyId,
        companyName: companies.name,
        recruiterId: jobs.recruiterId,
        recruiterName: users.fullName,
        title: jobs.title,
        department: jobs.department,
        description: jobs.description,
        requiredTechnicalSkills: jobs.requiredTechnicalSkills,
        requiredSoftSkills: jobs.requiredSoftSkills,
        minimumEducation: jobs.minimumEducation,
        minimumExperienceYears: jobs.minimumExperienceYears,
        preferredCertifications: jobs.preferredCertifications,
        employmentType: jobs.employmentType,
        location: jobs.location,
        workMode: jobs.workMode,
        mustHaveRequirements: jobs.mustHaveRequirements,
        niceToHaveRequirements: jobs.niceToHaveRequirements,
        deadline: jobs.deadline,
        status: jobs.status,
        scoringWeightsJson: jobs.scoringWeightsJson,
        requirementsReviewed: jobs.requirementsReviewed,
        createdAt: jobs.createdAt,
      })
      .from(jobs)
      .innerJoin(companies, eq(jobs.companyId, companies.id))
      .leftJoin(users, eq(jobs.recruiterId, users.id))
      .where(user.companyId != null ? eq(jobs.companyId, user.companyId) : eq(jobs.recruiterId, user.id))
      .orderBy(desc(jobs.id));

    const cCounts = await db
      .select({ jobId: candidates.jobId, cnt: sql<number>`count(*)` })
      .from(candidates)
      .groupBy(candidates.jobId);
    const countMap = new Map(cCounts.map((c) => [c.jobId, Number(c.cnt)]));

    res.json({
      jobs: rows.map((j) => ({ ...j, candidateCount: countMap.get(j.id) ?? 0 })),
    });
  } catch (err) {
    console.error('List jobs error:', err);
    res.status(500).json({ error: 'Failed to load jobs.' });
  }
});

router.get('/jobs/:id', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  try {
    const [job] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    if (!assertJobOwnership(req.user!, job.recruiterId, job.companyId)) {
      res.status(403).json({ error: 'Access denied. Recruiters can only view their own jobs.' });
      return;
    }
    const reqs = await db.select().from(jobRequirements).where(eq(jobRequirements.jobId, id));
    res.json({ job, requirements: reqs });
  } catch (err) {
    console.error('Get job error:', err);
    res.status(500).json({ error: 'Failed to load job details.' });
  }
});

const jobSchema = z.object({
  title: z.string().min(2).max(160),
  department: z.string().max(80).optional(),
  companyId: z.number().int().optional(),
  description: z.string().min(20).max(15000),
  requiredTechnicalSkills: z.array(z.string()).optional(),
  requiredSoftSkills: z.array(z.string()).optional(),
  minimumEducation: z.string().max(200).optional(),
  minimumExperienceYears: z.number().min(0).max(30).optional(),
  preferredCertifications: z.array(z.string()).optional(),
  employmentType: z.string().max(50).optional(),
  location: z.string().max(120).optional(),
  workMode: z.enum(['Remote', 'Hybrid', 'On-site']).optional(),
  mustHaveRequirements: z.array(z.string()).optional(),
  niceToHaveRequirements: z.array(z.string()).optional(),
  deadline: z.string().max(40).optional(),
  autoExtract: z.boolean().optional(),
});

router.post('/jobs', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const parsed = jobSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete required job fields (description min 20 characters).' });
    return;
  }
  const user = req.user!;
  const [defaultCompany] = await db.select({ id: companies.id }).from(companies).limit(1);
  const targetCompanyId = (user.role === 'admin' && parsed.data.companyId) ? parsed.data.companyId : (user.companyId ?? defaultCompany?.id);
  if (!targetCompanyId) {
    res.status(400).json({ error: 'No organization exists yet. Create one in Organizations first.' });
    return;
  }

  try {
    const freeMode = await isFreeModeActive();
    let extracted = null;
    if (parsed.data.autoExtract !== false) {
      extracted = await extractJobRequirementsWithAgent(parsed.data.title, parsed.data.description, freeMode);
    }

    const tech = normalizeSkillList(parsed.data.requiredTechnicalSkills?.length ? parsed.data.requiredTechnicalSkills : extracted?.requiredTechnicalSkills ?? []);
    const soft = normalizeSkillList(parsed.data.requiredSoftSkills?.length ? parsed.data.requiredSoftSkills : extracted?.requiredSoftSkills ?? []);
    const mustHave = parsed.data.mustHaveRequirements?.length ? parsed.data.mustHaveRequirements : extracted?.mustHaveRequirements ?? [];
    const niceToHave = parsed.data.niceToHaveRequirements?.length ? parsed.data.niceToHaveRequirements : extracted?.niceToHaveRequirements ?? [];

    const [created] = await db
      .insert(jobs)
      .values({
        companyId: targetCompanyId,
        recruiterId: user.id,
        title: parsed.data.title,
        department: parsed.data.department || 'Engineering',
        description: parsed.data.description,
        requiredTechnicalSkills: tech,
        requiredSoftSkills: soft,
        minimumEducation: parsed.data.minimumEducation || extracted?.minimumEducation || '',
        minimumExperienceYears: parsed.data.minimumExperienceYears ?? extracted?.minimumExperienceYears ?? 0,
        preferredCertifications: parsed.data.preferredCertifications ?? extracted?.preferredCertifications ?? [],
        employmentType: parsed.data.employmentType || 'Full-time',
        location: parsed.data.location || 'Remote',
        workMode: parsed.data.workMode || 'Remote',
        mustHaveRequirements: mustHave,
        niceToHaveRequirements: niceToHave,
        deadline: parsed.data.deadline || null,
        status: 'open',
        requirementsReviewed: false,
      })
      .returning();

    const modelId = extracted?.meta.modelId || 'manual-entry';
    const reqRows = [
      ...tech.map((s) => ({ jobId: created.id, category: 'technical_skill', label: s, normalizedLabel: s, priority: 'must_have', weight: 1.0, extractedByModel: modelId })),
      ...soft.map((s) => ({ jobId: created.id, category: 'soft_skill', label: s, normalizedLabel: s, priority: 'nice_to_have', weight: 0.7, extractedByModel: modelId })),
    ];
    if (reqRows.length) await db.insert(jobRequirements).values(reqRows);

    await writeAudit(req, 'job.created', 'job', String(created.id), { title: created.title, modelId }, targetCompanyId);
    res.status(201).json({ job: created, extractionMeta: extracted?.meta ?? null });
  } catch (err) {
    console.error('Create job error:', err);
    res.status(500).json({ error: 'Failed to create job vacancy.' });
  }
});

router.patch('/jobs/:id', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  try {
    const [existing] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    if (!assertJobOwnership(req.user!, existing.recruiterId, existing.companyId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const patch: Partial<typeof jobs.$inferInsert> = { updatedAt: new Date() };
    if (typeof req.body.title === 'string') patch.title = req.body.title;
    if (typeof req.body.description === 'string') patch.description = req.body.description;
    if (Array.isArray(req.body.requiredTechnicalSkills)) patch.requiredTechnicalSkills = normalizeSkillList(req.body.requiredTechnicalSkills);
    if (Array.isArray(req.body.requiredSoftSkills)) patch.requiredSoftSkills = normalizeSkillList(req.body.requiredSoftSkills);
    if (Array.isArray(req.body.mustHaveRequirements)) patch.mustHaveRequirements = req.body.mustHaveRequirements;
    if (Array.isArray(req.body.niceToHaveRequirements)) patch.niceToHaveRequirements = req.body.niceToHaveRequirements;
    if (typeof req.body.minimumEducation === 'string') patch.minimumEducation = req.body.minimumEducation;
    if (typeof req.body.minimumExperienceYears === 'number') patch.minimumExperienceYears = req.body.minimumExperienceYears;
    if (typeof req.body.requirementsReviewed === 'boolean') patch.requirementsReviewed = req.body.requirementsReviewed;
    if (req.body.scoringWeightsJson && typeof req.body.scoringWeightsJson === 'object') {
      patch.scoringWeightsJson = req.body.scoringWeightsJson;
    }
    if (['draft', 'open', 'paused', 'closed'].includes(req.body.status)) patch.status = req.body.status;

    const [updated] = await db.update(jobs).set(patch).where(eq(jobs.id, id)).returning();
    await writeAudit(req, 'job.updated', 'job', String(id), { requirementsReviewed: updated?.requirementsReviewed }, existing.companyId);
    res.json({ job: updated });
  } catch (err) {
    console.error('Update job error:', err);
    res.status(500).json({ error: 'Failed to update job.' });
  }
});

router.delete('/jobs/:id', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  try {
    const [existing] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    if (!assertJobOwnership(req.user!, existing.recruiterId, existing.companyId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    await db.delete(jobs).where(eq(jobs.id, id));
    await writeAudit(req, 'job.deleted', 'job', String(id), { title: existing.title }, existing.companyId);
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete job error:', err);
    res.status(500).json({ error: 'Failed to delete job.' });
  }
});

router.post('/jobs/:id/extract-requirements', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  try {
    const [job] = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    if (!assertJobOwnership(req.user!, job.recruiterId, job.companyId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const freeMode = await isFreeModeActive();
    const extracted = await extractJobRequirementsWithAgent(job.title, job.description, freeMode);
    res.json({ extracted });
  } catch (err) {
    console.error('JD extraction error:', err);
    res.status(500).json({ error: 'Failed to extract requirements.' });
  }
});

// ---------- Controlled-Batch Resume Processing Worker ----------
async function processSingleQueuedResume(
  pJobId: number,
  filePath: string,
  originalFilename: string,
  mimeType: string,
  jobId: number,
  companyId: number,
  userId: number,
) {
  await db
    .update(processingJobs)
    .set({ status: 'processing', stage: 'reading', progressPct: 20, attempts: sql`${processingJobs.attempts} + 1`, updatedAt: new Date() })
    .where(eq(processingJobs.id, pJobId));

  try {
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(UPLOAD_BASE + path.sep) || !fs.existsSync(resolved)) {
      throw new Error('Stored resume file not accessible.');
    }
    const buffer = fs.readFileSync(resolved);
    const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');

    const dup = await db
      .select({ id: resumes.id })
      .from(resumes)
      .where(and(eq(resumes.jobId, jobId), eq(resumes.sha256Hash, sha256Hash)))
      .limit(1);
    if (dup.length > 0) {
      await db
        .update(processingJobs)
        .set({ status: 'duplicate', stage: 'duplicate_skipped', progressPct: 100, errorMessage: 'Duplicate resume detected (SHA-256 match).', updatedAt: new Date() })
        .where(eq(processingJobs.id, pJobId));
      return;
    }

    await db.update(processingJobs).set({ stage: 'parsing', progressPct: 45, updatedAt: new Date() }).where(eq(processingJobs.id, pJobId));
    let parsed = await parseDocumentBuffer(buffer, originalFilename, mimeType);
    let usedOcr = false;

    if (parsed.rawText.trim().length < 40 && (mimeType === 'application/pdf' || mimeType.startsWith('image/'))) {
      await db.update(processingJobs).set({ stage: 'ocr_fallback', progressPct: 60, updatedAt: new Date() }).where(eq(processingJobs.id, pJobId));
      const freeMode = await isFreeModeActive();
      const ocr = await ocrDocumentWithGemini(buffer, mimeType, freeMode);
      if (ocr.text.length > 20) {
        parsed = await parseDocumentBuffer(Buffer.from(ocr.text, 'utf8'), `${originalFilename}.txt`, 'text/plain');
        usedOcr = true;
      } else {
        throw new Error('Document appears scanned/image-only and OCR fallback is unavailable in current mode.');
      }
    }

    const injection = scanPromptInjection(parsed.rawText);

    const [resRow] = await db
      .insert(resumes)
      .values({
        companyId,
        jobId,
        uploadedByUserId: userId,
        originalFilename,
        storagePath: resolved,
        mimeType,
        fileSizeBytes: buffer.length,
        sha256Hash,
        pageCount: parsed.pageCount,
        rawText: parsed.rawText,
        usedOcr,
        parseStatus: 'parsed',
        injectionRiskScore: injection.riskScore,
        injectionFlagsJson: injection.flags,
        isSynthetic: false,
      })
      .returning();

    if (parsed.spans.length) {
      await db.insert(resumeSpans).values(
        parsed.spans.slice(0, 250).map((s) => ({
          resumeId: resRow.id,
          pageNumber: s.pageNumber,
          section: s.section,
          startOffset: s.startOffset,
          endOffset: s.endOffset,
          text: s.text,
        })),
      );
    }

    await db.update(processingJobs).set({ stage: 'extracting_entities', progressPct: 78, resumeId: resRow.id, updatedAt: new Date() }).where(eq(processingJobs.id, pJobId));
    const ext = deterministicExtractResume(parsed.rawText, originalFilename, parsed.spans);

    const [candRow] = await db
      .insert(candidates)
      .values({
        companyId,
        jobId,
        resumeId: resRow.id,
        fullName: ext.fullName,
        email: ext.email,
        phone: ext.phone,
        location: ext.location,
        headline: ext.headline,
        summary: ext.summary,
        totalExperienceYears: ext.totalExperienceYears,
        highestEducation: ext.highestEducation,
        projectsJson: ext.projects,
        certificationsJson: ext.certifications,
        achievementsJson: ext.achievements,
        status: 'New Application',
        extractionConfidence: ext.extractionConfidence,
        isSynthetic: false,
        experienceBand: ext.experienceBand,
      })
      .returning();

    const skillRows = [
      ...ext.technicalSkills.map((s) => ({ candidateId: candRow.id, rawName: s.raw, normalizedName: s.normalized, skillType: 'technical', confidence: s.confidence, pageNumber: s.page, evidenceSpan: s.evidence })),
      ...ext.softSkills.map((s) => ({ candidateId: candRow.id, rawName: s.raw, normalizedName: s.normalized, skillType: 'soft', confidence: s.confidence, pageNumber: s.page, evidenceSpan: s.evidence })),
    ];
    if (skillRows.length) await db.insert(candidateSkills).values(skillRows);
    if (ext.experience.length) {
      await db.insert(candidateExperience).values(
        ext.experience.map((e) => ({ candidateId: candRow.id, employer: e.employer, roleTitle: e.roleTitle, startDate: e.startDate, endDate: e.endDate, durationYears: e.durationYears, summary: e.summary, pageNumber: e.page, evidenceSpan: e.evidence, confidence: e.confidence })),
      );
    }
    if (ext.education.length) {
      await db.insert(candidateEducation).values(
        ext.education.map((e) => ({ candidateId: candRow.id, institution: e.institution, degree: e.degree, fieldOfStudy: e.fieldOfStudy, graduationYear: e.graduationYear, pageNumber: e.page, evidenceSpan: e.evidence, confidence: e.confidence })),
      );
    }

    await db
      .update(processingJobs)
      .set({ status: 'completed', stage: 'parsed', progressPct: 100, errorMessage: null, updatedAt: new Date() })
      .where(eq(processingJobs.id, pJobId));
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Resume parsing failed';
    await db
      .update(processingJobs)
      .set({ status: 'failed', stage: 'error', errorMessage: msg, progressPct: 100, updatedAt: new Date() })
      .where(eq(processingJobs.id, pJobId));
  }
}

router.post('/resumes/upload', requireAuth, requireRole('recruiter'), upload.array('files', 100), async (req: AuthRequest, res) => {
  const jobId = Number(req.body?.jobId);
  if (!Number.isInteger(jobId)) {
    res.status(400).json({ error: 'Valid jobId is required.' });
    return;
  }
  const files = (req.files as Express.Multer.File[]) || [];
  if (files.length === 0) {
    res.status(400).json({ error: 'Please select at least one resume file (PDF, DOCX, TXT, or image).' });
    return;
  }

  try {
    const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    if (!assertJobOwnership(req.user!, job.recruiterId, job.companyId)) {
      res.status(403).json({ error: 'Access denied for this job.' });
      return;
    }

    const batchId = `batch-${crypto.randomBytes(4).toString('hex')}`;
    const queued: Array<{ id: number; file: Express.Multer.File }> = [];

    for (const f of files) {
      const [pj] = await db
        .insert(processingJobs)
        .values({
          batchId,
          companyId: job.companyId,
          jobId: job.id,
          filename: f.originalname,
          status: 'pending',
          stage: 'queued',
          progressPct: 0,
        })
        .returning({ id: processingJobs.id });
      queued.push({ id: pj.id, file: f });
      queuedFileMeta.set(pj.id, {
        filePath: f.path,
        originalFilename: f.originalname,
        mimeType: f.mimetype,
        jobId: job.id,
        companyId: job.companyId,
        userId: req.user!.id,
      });
    }

    await writeAudit(req, 'resumes.bulk_queued', 'job', String(job.id), { batchId, count: files.length }, job.companyId);

    res.status(202).json({ batchId, totalQueued: queued.length });

    setImmediate(async () => {
      const batchSize = 5;
      for (let i = 0; i < queued.length; i += batchSize) {
        const chunk = queued.slice(i, i + batchSize);
        await Promise.all(
          chunk.map((item) =>
            processSingleQueuedResume(
              item.id,
              item.file.path,
              item.file.originalname,
              item.file.mimetype,
              job.id,
              job.companyId,
              req.user!.id,
            ),
          ),
        );
      }
    });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ error: 'Failed to queue uploaded resumes.' });
  }
});

router.get('/processing-jobs', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  try {
    const ownedJobIds = await getOwnedJobIds(req.user!);
    if (ownedJobIds !== null && ownedJobIds.length === 0) {
      res.json({ jobs: [], summary: { total: 0, completed: 0, processing: 0, pending: 0, failed: 0, duplicate: 0 } });
      return;
    }
    const batchId = typeof req.query.batchId === 'string' ? req.query.batchId : '';
    const rows = await db
      .select({
        id: processingJobs.id,
        batchId: processingJobs.batchId,
        jobId: processingJobs.jobId,
        jobTitle: jobs.title,
        resumeId: processingJobs.resumeId,
        filename: processingJobs.filename,
        status: processingJobs.status,
        attempts: processingJobs.attempts,
        errorMessage: processingJobs.errorMessage,
        stage: processingJobs.stage,
        progressPct: processingJobs.progressPct,
        createdAt: processingJobs.createdAt,
        updatedAt: processingJobs.updatedAt,
      })
      .from(processingJobs)
      .innerJoin(jobs, eq(processingJobs.jobId, jobs.id))
      .where(
        and(
          ownedJobIds !== null ? inArray(processingJobs.jobId, ownedJobIds) : undefined,
          batchId ? eq(processingJobs.batchId, batchId) : undefined,
        ),
      )
      .orderBy(desc(processingJobs.id))
      .limit(200);

    const summary = {
      total: rows.length,
      completed: rows.filter((r) => r.status === 'completed').length,
      processing: rows.filter((r) => r.status === 'processing').length,
      pending: rows.filter((r) => r.status === 'pending').length,
      failed: rows.filter((r) => r.status === 'failed').length,
      duplicate: rows.filter((r) => r.status === 'duplicate').length,
    };

    res.json({ jobs: rows, summary });
  } catch (err) {
    console.error('Processing jobs query error:', err);
    res.status(500).json({ error: 'Failed to load processing queue.' });
  }
});

router.post('/processing-jobs/:id/retry', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  try {
    const [pj] = await db.select().from(processingJobs).where(eq(processingJobs.id, id)).limit(1);
    if (!pj) {
      res.status(404).json({ error: 'Processing job not found.' });
      return;
    }
    const [job] = await db.select().from(jobs).where(eq(jobs.id, pj.jobId)).limit(1);
    if (!job || !assertJobOwnership(req.user!, job.recruiterId, job.companyId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const meta = queuedFileMeta.get(id);
    if (!meta) {
      res.status(409).json({ error: 'Original upload buffer is no longer available on disk for retry. Please re-upload this file.' });
      return;
    }
    await db
      .update(processingJobs)
      .set({ status: 'pending', errorMessage: null, stage: 'queued', progressPct: 0, updatedAt: new Date() })
      .where(eq(processingJobs.id, id));
    await writeAudit(req, 'processing_job.retried', 'processing_job', String(id), { filename: pj.filename }, pj.companyId);
    res.json({ retried: true });
    setImmediate(() => {
      processSingleQueuedResume(id, meta.filePath, meta.originalFilename, meta.mimeType, meta.jobId, meta.companyId, meta.userId);
    });
  } catch (err) {
    console.error('Retry error:', err);
    res.status(500).json({ error: 'Failed to retry processing job.' });
  }
});

router.get('/resumes/:id/download', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid resume ID.' });
    return;
  }
  try {
    const [resRow] = await db.select().from(resumes).where(eq(resumes.id, id)).limit(1);
    if (!resRow) {
      res.status(404).json({ error: 'Resume not found.' });
      return;
    }
    const [job] = await db.select().from(jobs).where(eq(jobs.id, resRow.jobId)).limit(1);
    if (!job || !assertJobOwnership(req.user!, job.recruiterId, job.companyId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    await writeAudit(req, 'resume.downloaded', 'resume', String(resRow.id), { filename: resRow.originalFilename }, resRow.companyId);

    const safeName = resRow.originalFilename.replace(/[^a-zA-Z0-9._-]/g, '_');
    if (resRow.storagePath && !resRow.storagePath.startsWith('seed://')) {
      const resolved = path.resolve(resRow.storagePath);
      if (resolved.startsWith(UPLOAD_BASE + path.sep) && fs.existsSync(resolved)) {
        res.setHeader('Content-Type', resRow.mimeType || 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        res.sendFile(resolved);
        return;
      }
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.txt"`);
    res.send(resRow.rawText || '');
  } catch (err) {
    console.error('Resume download error:', err);
    res.status(500).json({ error: 'Failed to download resume.' });
  }
});

// ---------- 7-Stage Agentic Pipeline & SSE Stream ----------
router.post('/jobs/:id/run-pipeline', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const jobId = Number(req.params.id);
  try {
    const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    if (!assertJobOwnership(req.user!, job.recruiterId, job.companyId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const { id: runId, runKey } = await createPipelineRun(job.id, job.companyId, req.user!.id);
    await writeAudit(req, 'pipeline.started', 'job', String(job.id), { runKey }, job.companyId);

    setImmediate(() => {
      executeSevenStagePipeline(runId, runKey, job.id, job.companyId, req.user!.email);
    });

    res.status(202).json({ runId, runKey, status: 'queued' });
  } catch (err) {
    console.error('Run pipeline error:', err);
    res.status(500).json({ error: 'Failed to start ranking pipeline.' });
  }
});

router.get('/pipeline-runs', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  try {
    const ownedJobIds = await getOwnedJobIds(req.user!);
    if (ownedJobIds !== null && ownedJobIds.length === 0) {
      res.json({ runs: [], traces: [] });
      return;
    }
    const runs = await db
      .select({
        id: pipelineRuns.id,
        runKey: pipelineRuns.runKey,
        companyId: pipelineRuns.companyId,
        jobId: pipelineRuns.jobId,
        jobTitle: jobs.title,
        status: pipelineRuns.status,
        currentStage: pipelineRuns.currentStage,
        iterationCount: pipelineRuns.iterationCount,
        maxIterations: pipelineRuns.maxIterations,
        candidateCount: pipelineRuns.candidateCount,
        activeTier: pipelineRuns.activeTier,
        freeModeUsed: pipelineRuns.freeModeUsed,
        modelsUsedJson: pipelineRuns.modelsUsedJson,
        checkpointsJson: pipelineRuns.checkpointsJson,
        errorMessage: pipelineRuns.errorMessage,
        startedAt: pipelineRuns.startedAt,
        completedAt: pipelineRuns.completedAt,
      })
      .from(pipelineRuns)
      .innerJoin(jobs, eq(pipelineRuns.jobId, jobs.id))
      .where(ownedJobIds !== null ? inArray(pipelineRuns.jobId, ownedJobIds) : undefined)
      .orderBy(desc(pipelineRuns.id))
      .limit(30);

    const runIds = runs.map((r) => r.id);
    const traces = runIds.length
      ? await db.select().from(agentTraces).where(inArray(agentTraces.runId, runIds)).orderBy(agentTraces.id)
      : [];
    res.json({ runs, traces });
  } catch (err) {
    console.error('List pipeline runs error:', err);
    res.status(500).json({ error: 'Failed to load pipeline history.' });
  }
});

router.get('/pipeline-runs/:runKey/stream', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const runKey = req.params.runKey;
  const [run] = await db.select().from(pipelineRuns).where(eq(pipelineRuns.runKey, runKey)).limit(1);
  if (!run) {
    res.status(404).json({ error: 'Run not found.' });
    return;
  }
  const [job] = await db.select().from(jobs).where(eq(jobs.id, run.jobId)).limit(1);
  if (!job || !assertJobOwnership(req.user!, job.recruiterId, job.companyId)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const existing = await db.select().from(agentTraces).where(eq(agentTraces.runId, run.id)).orderBy(agentTraces.id);
  for (const t of existing) {
    res.write(`data: ${JSON.stringify({ runKey, ...t })}\n\n`);
  }
  if (run.status === 'completed' || run.status === 'failed') {
    res.write(`data: ${JSON.stringify({ type: 'done', runKey, status: run.status })}\n\n`);
    res.end();
    return;
  }

  const handler = (event: unknown) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
    if (event && typeof event === 'object' && (event as { type?: string }).type === 'done') {
      pipelineEmitter.off(`run:${runKey}`, handler);
      res.end();
    }
  };
  pipelineEmitter.on(`run:${runKey}`, handler);
  req.on('close', () => pipelineEmitter.off(`run:${runKey}`, handler));
});

// ---------- Candidates (Applicant Records), Rankings, Comparison & GDPR Erasure ----------
router.get('/candidates', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  try {
    const ownedJobIds = await getOwnedJobIds(req.user!);
    if (ownedJobIds !== null && ownedJobIds.length === 0) {
      res.json({ candidates: [] });
      return;
    }

    const jobIdFilter = req.query.jobId ? Number(req.query.jobId) : undefined;
    const statusFilter = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    if (jobIdFilter && ownedJobIds !== null && !ownedJobIds.includes(jobIdFilter)) {
      res.status(403).json({ error: 'Access denied for this job.' });
      return;
    }

    const rows = await db
      .select({
        id: candidates.id,
        companyId: candidates.companyId,
        jobId: candidates.jobId,
        jobTitle: jobs.title,
        resumeId: candidates.resumeId,
        fullName: candidates.fullName,
        email: candidates.email,
        phone: candidates.phone,
        location: candidates.location,
        headline: candidates.headline,
        totalExperienceYears: candidates.totalExperienceYears,
        highestEducation: candidates.highestEducation,
        status: candidates.status,
        extractionConfidence: candidates.extractionConfidence,
        isSynthetic: candidates.isSynthetic,
        experienceBand: candidates.experienceBand,
        filename: resumes.originalFilename,
        usedOcr: resumes.usedOcr,
        injectionRiskScore: resumes.injectionRiskScore,
        injectionFlags: resumes.injectionFlagsJson,
        createdAt: candidates.createdAt,
      })
      .from(candidates)
      .innerJoin(jobs, eq(candidates.jobId, jobs.id))
      .innerJoin(resumes, eq(candidates.resumeId, resumes.id))
      .where(
        and(
          ownedJobIds !== null ? inArray(candidates.jobId, ownedJobIds) : undefined,
          jobIdFilter ? eq(candidates.jobId, jobIdFilter) : undefined,
          statusFilter ? eq(candidates.status, statusFilter) : undefined,
        ),
      )
      .orderBy(desc(candidates.id));

    const candIds = rows.map((r) => r.id);
    const rankRows = candIds.length
      ? await db.select().from(rankings).where(inArray(rankings.candidateId, candIds))
      : [];
    const rankMap = new Map<number, typeof rankings.$inferSelect>();
    for (const rk of rankRows) {
      const prev = rankMap.get(rk.candidateId);
      if (!prev || rk.id > prev.id) rankMap.set(rk.candidateId, rk);
    }

    const skillRows = candIds.length
      ? await db.select().from(candidateSkills).where(inArray(candidateSkills.candidateId, candIds))
      : [];
    const skillMap = new Map<number, string[]>();
    for (const s of skillRows) {
      const arr = skillMap.get(s.candidateId) ?? [];
      arr.push(s.normalizedName);
      skillMap.set(s.candidateId, arr);
    }

    let combined = rows.map((c) => {
      const rk = rankMap.get(c.id);
      return {
        ...c,
        skills: skillMap.get(c.id) ?? [],
        ranking: rk ?? null,
      };
    });

    if (search) {
      combined = combined.filter(
        (c) =>
          c.fullName.toLowerCase().includes(search) ||
          c.headline?.toLowerCase().includes(search) ||
          c.skills.some((s) => s.toLowerCase().includes(search)) ||
          c.jobTitle.toLowerCase().includes(search),
      );
    }

    combined.sort((a, b) => (b.ranking?.overallScore ?? -1) - (a.ranking?.overallScore ?? -1));
    res.json({ candidates: combined });
  } catch (err) {
    console.error('List candidates error:', err);
    res.status(500).json({ error: 'Failed to load candidates.' });
  }
});

router.get('/candidates/compare', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const idsParam = typeof req.query.ids === 'string' ? req.query.ids : '';
  const ids = idsParam
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 4);

  if (ids.length === 0) {
    res.json({ candidates: [] });
    return;
  }

  try {
    const out = [];
    for (const id of ids) {
      const [cand] = await db.select().from(candidates).where(eq(candidates.id, id)).limit(1);
      if (!cand) continue;
      const [job] = await db.select().from(jobs).where(eq(jobs.id, cand.jobId)).limit(1);
      if (!job || !assertJobOwnership(req.user!, job.recruiterId, job.companyId)) continue;
      const [rk] = await db.select().from(rankings).where(eq(rankings.candidateId, id)).orderBy(desc(rankings.id)).limit(1);
      const sk = await db.select().from(candidateSkills).where(eq(candidateSkills.candidateId, id));
      const ed = await db.select().from(candidateEducation).where(eq(candidateEducation.candidateId, id));
      out.push({ candidate: cand, jobTitle: job.title, ranking: rk ?? null, skills: sk, education: ed });
    }
    res.json({ candidates: out });
  } catch (err) {
    console.error('Compare candidates error:', err);
    res.status(500).json({ error: 'Failed to compare candidates.' });
  }
});

router.get('/candidates/:id', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  try {
    const [cand] = await db.select().from(candidates).where(eq(candidates.id, id)).limit(1);
    if (!cand) {
      res.status(404).json({ error: 'Candidate not found.' });
      return;
    }
    const [job] = await db.select().from(jobs).where(eq(jobs.id, cand.jobId)).limit(1);
    if (!job || !assertJobOwnership(req.user!, job.recruiterId, job.companyId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const [resume] = await db.select().from(resumes).where(eq(resumes.id, cand.resumeId)).limit(1);
    const spans = resume ? await db.select().from(resumeSpans).where(eq(resumeSpans.resumeId, resume.id)) : [];
    const skills = await db.select().from(candidateSkills).where(eq(candidateSkills.candidateId, id));
    const experience = await db.select().from(candidateExperience).where(eq(candidateExperience.candidateId, id));
    const education = await db.select().from(candidateEducation).where(eq(candidateEducation.candidateId, id));
    const [ranking] = await db.select().from(rankings).where(eq(rankings.candidateId, id)).orderBy(desc(rankings.id)).limit(1);
    const evidence = ranking ? await db.select().from(rankingEvidence).where(eq(rankingEvidence.rankingId, ranking.id)) : [];
    const approvals = await db
      .select({
        id: approvalRecords.id,
        decision: approvalRecords.decision,
        previousStatus: approvalRecords.previousStatus,
        newStatus: approvalRecords.newStatus,
        rationale: approvalRecords.rationale,
        signatureHash: approvalRecords.signatureHash,
        approvalState: approvalRecords.approvalState,
        createdAt: approvalRecords.createdAt,
        approverName: users.fullName,
      })
      .from(approvalRecords)
      .leftJoin(users, eq(approvalRecords.approvedByUserId, users.id))
      .where(eq(approvalRecords.candidateId, id))
      .orderBy(desc(approvalRecords.id));

    res.json({
      candidate: cand,
      job,
      resume: resume ? { ...resume, embeddingVector: undefined } : null,
      spans,
      skills,
      experience,
      education,
      ranking: ranking ?? null,
      evidence,
      approvals,
    });
  } catch (err) {
    console.error('Candidate detail error:', err);
    res.status(500).json({ error: 'Failed to load candidate profile.' });
  }
});

// Human-in-the-loop signed approval decision (AI never auto-rejects or auto-offers)
const decisionSchema = z.object({
  decision: z.enum(['shortlist', 'hold', 'recommend_offer', 'reject', 'hire', 'under_review']),
  rationale: z.string().min(5).max(1000),
});

router.post('/candidates/:id/decision', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = decisionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Decision and written rationale (min 5 characters) are required for human sign-off.' });
    return;
  }

  try {
    const [cand] = await db.select().from(candidates).where(eq(candidates.id, id)).limit(1);
    if (!cand) {
      res.status(404).json({ error: 'Candidate not found.' });
      return;
    }
    const [job] = await db.select().from(jobs).where(eq(jobs.id, cand.jobId)).limit(1);
    if (!job || !assertJobOwnership(req.user!, job.recruiterId, job.companyId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const statusMap: Record<string, string> = {
      shortlist: 'Shortlisted',
      hold: 'Under Review',
      under_review: 'Under Review',
      recommend_offer: 'Recommended for Offer',
      reject: 'Rejected',
      hire: 'Hired',
    };
    const newStatus = statusMap[parsed.data.decision];
    const timestamp = new Date().toISOString();
    const signatureHash = computeApprovalSignature({
      companyId: cand.companyId,
      jobId: cand.jobId,
      candidateId: cand.id,
      decision: parsed.data.decision,
      approvedByUserId: req.user!.id,
      timestamp,
    });

    const [record] = await db
      .insert(approvalRecords)
      .values({
        companyId: cand.companyId,
        jobId: cand.jobId,
        candidateId: cand.id,
        decision: parsed.data.decision,
        previousStatus: cand.status,
        newStatus,
        rationale: parsed.data.rationale,
        requestedByUserId: req.user!.id,
        approvedByUserId: req.user!.id,
        approvalState: 'approved',
        signatureHash,
      })
      .returning();

    await db.update(candidates).set({ status: newStatus, updatedAt: new Date() }).where(eq(candidates.id, cand.id));
    await writeAudit(req, 'candidate.decision_signed', 'candidate', String(cand.id), {
      decision: parsed.data.decision,
      previousStatus: cand.status,
      newStatus,
      signatureHash,
    }, cand.companyId);

    res.status(201).json({ approval: record, newStatus });
  } catch (err) {
    console.error('Decision error:', err);
    res.status(500).json({ error: 'Failed to record signed decision.' });
  }
});

// GDPR Erasure — deletes candidate, structured data, rankings, and stored resume file
router.delete('/candidates/:id', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  try {
    const [cand] = await db.select().from(candidates).where(eq(candidates.id, id)).limit(1);
    if (!cand) {
      res.status(404).json({ error: 'Candidate not found.' });
      return;
    }
    const [job] = await db.select().from(jobs).where(eq(jobs.id, cand.jobId)).limit(1);
    if (!job || !assertJobOwnership(req.user!, job.recruiterId, job.companyId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const [resRow] = await db.select().from(resumes).where(eq(resumes.id, cand.resumeId)).limit(1);
    if (resRow && resRow.storagePath && !resRow.storagePath.startsWith('seed://')) {
      const resolved = path.resolve(resRow.storagePath);
      if (resolved.startsWith(UPLOAD_BASE + path.sep) && fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
    }

    await db.delete(candidates).where(eq(candidates.id, id));
    if (resRow) await db.delete(resumes).where(eq(resumes.id, resRow.id));

    await writeAudit(req, 'candidate.gdpr_erased', 'candidate', String(id), { filename: resRow?.originalFilename ?? '' }, cand.companyId);
    res.json({ erased: true });
  } catch (err) {
    console.error('GDPR delete error:', err);
    res.status(500).json({ error: 'Failed to erase candidate records.' });
  }
});

// ---------- Interviews & Feedback ----------
router.get('/interviews', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  try {
    const ownedJobIds = await getOwnedJobIds(req.user!);
    if (ownedJobIds !== null && ownedJobIds.length === 0) {
      res.json({ interviews: [] });
      return;
    }
    const rows = await db
      .select({
        id: interviews.id,
        companyId: interviews.companyId,
        jobId: interviews.jobId,
        jobTitle: jobs.title,
        candidateId: interviews.candidateId,
        candidateName: candidates.fullName,
        interviewerName: users.fullName,
        scheduledAt: interviews.scheduledAt,
        durationMinutes: interviews.durationMinutes,
        interviewType: interviews.interviewType,
        locationOrLink: interviews.locationOrLink,
        status: interviews.status,
        notes: interviews.notes,
        createdAt: interviews.createdAt,
      })
      .from(interviews)
      .innerJoin(jobs, eq(interviews.jobId, jobs.id))
      .innerJoin(candidates, eq(interviews.candidateId, candidates.id))
      .leftJoin(users, eq(interviews.interviewerUserId, users.id))
      .where(ownedJobIds !== null ? inArray(interviews.jobId, ownedJobIds) : undefined)
      .orderBy(desc(interviews.scheduledAt));

    const ivIds = rows.map((r) => r.id);
    const fb = ivIds.length
      ? await db
          .select({
            id: interviewFeedback.id,
            interviewId: interviewFeedback.interviewId,
            rating: interviewFeedback.rating,
            recommendation: interviewFeedback.recommendation,
            strengths: interviewFeedback.strengths,
            concerns: interviewFeedback.concerns,
            summary: interviewFeedback.summary,
            reviewerName: users.fullName,
            createdAt: interviewFeedback.createdAt,
          })
          .from(interviewFeedback)
          .leftJoin(users, eq(interviewFeedback.reviewerUserId, users.id))
          .where(inArray(interviewFeedback.interviewId, ivIds))
      : [];

    res.json({
      interviews: rows.map((r) => ({ ...r, feedback: fb.filter((f) => f.interviewId === r.id) })),
    });
  } catch (err) {
    console.error('List interviews error:', err);
    res.status(500).json({ error: 'Failed to load interviews.' });
  }
});

router.post('/interviews', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const schema = z.object({
    candidateId: z.number().int(),
    scheduledAt: z.string(),
    durationMinutes: z.number().int().min(15).max(240).default(45),
    interviewType: z.string().min(2).max(80).default('Technical Screen'),
    locationOrLink: z.string().max(300).optional(),
    notes: z.string().max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid interview details.' });
    return;
  }
  try {
    const [cand] = await db.select().from(candidates).where(eq(candidates.id, parsed.data.candidateId)).limit(1);
    if (!cand) {
      res.status(404).json({ error: 'Candidate not found.' });
      return;
    }
    const [job] = await db.select().from(jobs).where(eq(jobs.id, cand.jobId)).limit(1);
    if (!job || !assertJobOwnership(req.user!, job.recruiterId, job.companyId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const [created] = await db
      .insert(interviews)
      .values({
        companyId: cand.companyId,
        jobId: cand.jobId,
        candidateId: cand.id,
        interviewerUserId: req.user!.id,
        scheduledAt: new Date(parsed.data.scheduledAt),
        durationMinutes: parsed.data.durationMinutes,
        interviewType: parsed.data.interviewType,
        locationOrLink: parsed.data.locationOrLink || 'Video Conference',
        status: 'scheduled',
        notes: parsed.data.notes || '',
      })
      .returning();

    await db.update(candidates).set({ status: 'Interview Scheduled', updatedAt: new Date() }).where(eq(candidates.id, cand.id));
    await writeAudit(req, 'interview.scheduled', 'interview', String(created.id), { candidateId: cand.id }, cand.companyId);
    res.status(201).json({ interview: created });
  } catch (err) {
    console.error('Schedule interview error:', err);
    res.status(500).json({ error: 'Failed to schedule interview.' });
  }
});

router.post('/interviews/:id/feedback', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    rating: z.number().int().min(1).max(5),
    recommendation: z.enum(['strong_yes', 'yes', 'hold', 'no']),
    strengths: z.string().max(1000).optional(),
    concerns: z.string().max(1000).optional(),
    summary: z.string().min(5).max(1500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid rating (1-5), recommendation, and summary required.' });
    return;
  }
  try {
    const [iv] = await db.select().from(interviews).where(eq(interviews.id, id)).limit(1);
    if (!iv) {
      res.status(404).json({ error: 'Interview not found.' });
      return;
    }
    const [job] = await db.select().from(jobs).where(eq(jobs.id, iv.jobId)).limit(1);
    if (!job || !assertJobOwnership(req.user!, job.recruiterId, job.companyId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const [fb] = await db
      .insert(interviewFeedback)
      .values({
        interviewId: iv.id,
        reviewerUserId: req.user!.id,
        rating: parsed.data.rating,
        recommendation: parsed.data.recommendation,
        strengths: parsed.data.strengths || '',
        concerns: parsed.data.concerns || '',
        summary: parsed.data.summary,
      })
      .returning();
    await db.update(interviews).set({ status: 'completed' }).where(eq(interviews.id, iv.id));
    await db.update(candidates).set({ status: 'Interview Completed', updatedAt: new Date() }).where(eq(candidates.id, iv.candidateId));
    await writeAudit(req, 'interview.feedback_recorded', 'interview', String(iv.id), { rating: parsed.data.rating }, iv.companyId);
    res.status(201).json({ feedback: fb });
  } catch (err) {
    console.error('Feedback error:', err);
    res.status(500).json({ error: 'Failed to save interview feedback.' });
  }
});

router.patch('/interviews/:id', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const status = typeof req.body?.status === 'string' ? req.body.status : '';
  if (!['scheduled', 'completed', 'cancelled'].includes(status)) {
    res.status(400).json({ error: 'Status must be scheduled, completed, or cancelled.' });
    return;
  }
  try {
    const [iv] = await db.select().from(interviews).where(eq(interviews.id, id)).limit(1);
    if (!iv) {
      res.status(404).json({ error: 'Interview not found.' });
      return;
    }
    const [job] = await db.select().from(jobs).where(eq(jobs.id, iv.jobId)).limit(1);
    if (!job || !assertJobOwnership(req.user!, job.recruiterId, job.companyId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const [updated] = await db.update(interviews).set({ status }).where(eq(interviews.id, id)).returning();
    await writeAudit(req, 'interview.status_updated', 'interview', String(id), { status }, iv.companyId);
    res.json({ interview: updated });
  } catch (err) {
    console.error('Interview update error:', err);
    res.status(500).json({ error: 'Failed to update interview status.' });
  }
});

// ---------- AI Model Registry (Required GET /api/v1/models) ----------
router.get('/models', requireAuth, requireRole('recruiter'), async (_req, res) => {
  try {
    const rows = await db.select().from(modelRegistry).orderBy(modelRegistry.tier, modelRegistry.modelId);
    res.json({
      models: rows,
      runtime: getRateLimiterStatus(),
    });
  } catch (err) {
    console.error('Model registry error:', err);
    res.status(500).json({ error: 'Failed to load model registry.' });
  }
});

router.patch('/models/:id', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  try {
    const patch: Partial<typeof modelRegistry.$inferInsert> = { updatedAt: new Date() };
    if (typeof req.body.isActive === 'boolean') patch.isActive = req.body.isActive;
    if (typeof req.body.knownLimitations === 'string') patch.knownLimitations = req.body.knownLimitations.slice(0, 600);
    const [updated] = await db.update(modelRegistry).set(patch).where(eq(modelRegistry.id, id)).returning();
    await writeAudit(req, 'model.updated', 'model_registry', String(id), { isActive: updated?.isActive }, null);
    res.json({ model: updated });
  } catch (err) {
    console.error('Update model error:', err);
    res.status(500).json({ error: 'Failed to update model card.' });
  }
});

// ---------- Immutable Audit Logs (Admin Only) ----------
router.get('/audit', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const rows = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.id))
      .limit(250);
    const filtered = search
      ? rows.filter(
          (r) =>
            r.action.toLowerCase().includes(search) ||
            r.actorEmail.toLowerCase().includes(search) ||
            r.entityType.toLowerCase().includes(search),
        )
      : rows;
    res.json({ logs: filtered });
  } catch (err) {
    console.error('Audit logs error:', err);
    res.status(500).json({ error: 'Failed to load audit logs.' });
  }
});

// ---------- Evaluation Harness (Admin & Recruiter) ----------
router.get('/eval/runs', requireAuth, requireRole('recruiter'), async (_req, res) => {
  try {
    const runs = await db.select().from(evalRuns).orderBy(desc(evalRuns.id)).limit(20);
    res.json({ runs });
  } catch (err) {
    console.error('Eval runs error:', err);
    res.status(500).json({ error: 'Failed to load evaluation reports.' });
  }
});

router.post('/eval/run', requireAuth, requireRole('recruiter'), async (req: AuthRequest, res) => {
  try {
    const freeMode = await isFreeModeActive();
    const run = await runAblationEvaluation(freeMode);
    await writeAudit(req, 'eval.completed', 'eval_run', run.evalKey, {
      gainOverBm25Pct: run.gainOverBm25Pct,
      cohensKappa: run.cohensKappa,
      passLineMet: run.passLineMet,
    });
    res.status(201).json({ run });
  } catch (err) {
    console.error('Eval execution error:', err);
    res.status(500).json({ error: 'Failed to run ablation evaluation.' });
  }
});

// ---------- Settings (Admin Only) ----------
router.get('/settings', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const rows = await db.select().from(appSettings);
    const map: Record<string, unknown> = {};
    for (const r of rows) map[r.key] = r.valueJson;
    res.json({
      settings: map,
      runtime: getRateLimiterStatus(),
      freeModeEffective: await isFreeModeActive(),
    });
  } catch (err) {
    console.error('Get settings error:', err);
    res.status(500).json({ error: 'Failed to load settings.' });
  }
});

router.patch('/settings', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const updates: Array<{ key: string; valueJson: unknown; description: string }> = [];
    if (typeof req.body.free_mode === 'boolean') {
      updates.push({
        key: 'free_mode',
        valueJson: req.body.free_mode,
        description: 'Restrict pipeline to deterministic Tier 3 local processing only ($0.00)',
      });
    }
    if (typeof req.body.retention_days_default === 'number') {
      updates.push({
        key: 'retention_days_default',
        valueJson: Math.max(30, Math.min(3650, Math.round(req.body.retention_days_default))),
        description: 'Default candidate data retention period in days',
      });
    }
    for (const u of updates) {
      await db
        .insert(appSettings)
        .values(u)
        .onConflictDoUpdate({ target: appSettings.key, set: { valueJson: u.valueJson, updatedAt: new Date() } });
    }
    await writeAudit(req, 'settings.updated', 'app_settings', 'global', { keys: updates.map((u) => u.key) });
    res.json({ updated: true, freeModeEffective: await isFreeModeActive() });
  } catch (err) {
    console.error('Update settings error:', err);
    res.status(500).json({ error: 'Failed to save settings.' });
  }
});

export default router;
