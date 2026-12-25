import React, { useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { RoleSummary } from '../types/ats.ts';

export function RolesManagementPage() {
  const [roles, setRoles] = useState<RoleSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<{ roles: RoleSummary[] }>('/roles')
      .then((res) => setRoles(res.roles))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load roles.'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
          Role <span className="gold-italic font-normal">Management</span>
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Review the two authenticated platform roles (Admin &amp; Recruiter) and their backend-enforced permissions.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="neu-card rounded-2xl p-8 text-center text-sm text-slate-500">
          Loading roles and permissions...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {roles.map((r) => (
            <div key={r.id} className="neu-card rounded-2xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="inline-flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-amber-600" />
                    <h2 className="font-display text-lg font-bold text-[#14161A]">{r.label}</h2>
                  </div>
                  <div className="font-mono text-xs text-slate-500 mt-0.5">{r.name}</div>
                </div>
                <div className="neu-inset rounded-xl px-3.5 py-1.5 text-center shrink-0">
                  <div className="font-mono text-base font-bold text-[#14161A] tabular-nums">{r.userCount}</div>
                  <div className="text-[10px] text-slate-500">users</div>
                </div>
              </div>

              <p className="text-sm text-slate-600">{r.description}</p>

              <div className="pt-3 border-t border-slate-300/50">
                <div className="font-mono text-[11px] uppercase text-slate-500 mb-2">
                  Assigned Permissions ({r.permissions.length})
                </div>
                <div className="flex flex-wrap gap-2">
                  {r.permissions.map((p) => (
                    <span
                      key={p.code}
                      title={p.description}
                      className="px-2.5 py-1 rounded-full neu-inset font-mono text-[11px] text-[#14161A]"
                    >
                      {p.code}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function UnauthorizedPage({
  roleLabel,
  onGoHome,
}: {
  roleLabel: string;
  onGoHome: () => void;
}) {
  return (
    <div className="max-w-lg mx-auto my-12 neu-card rounded-3xl p-10 text-center space-y-4">
      <div className="w-14 h-14 mx-auto rounded-2xl neu-inset flex items-center justify-center">
        <ShieldAlert className="w-7 h-7 text-red-500" />
      </div>
      <h1 className="font-display text-2xl font-extrabold text-[#14161A]">
        Access <span className="gold-italic font-normal">Denied</span>
      </h1>
      <p className="text-sm text-slate-600">
        Your account ({roleLabel}) does not have permission to view this page. All access checks are also enforced strictly on the server.
      </p>
      <div className="pt-2">
        <button onClick={onGoHome} className="neu-btn-gold px-6 py-2.5 text-xs font-bold rounded-full cursor-pointer">
          Return to My Dashboard
        </button>
      </div>
    </div>
  );
}
