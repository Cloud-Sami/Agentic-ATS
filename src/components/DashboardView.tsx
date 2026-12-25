import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { Plus, Upload, Play, ArrowUpRight, Building2, Users, ScrollText } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { PageRoute, UserProfile } from '../types/ats.ts';

interface OrgSummary {
  id: number;
  name: string;
  industry: string;
  location: string;
  status: string;
  retentionDays: number;
  recruiterCount: number;
  activeRecruiterCount: number;
}

interface DashboardData {
  totals: Record<string, number>;
  organizationBreakdown?: OrgSummary[];
  pipelineStages: Array<{ stage: string; count: number }>;
  jobBreakdown: Array<{ jobId: number; title: string; department: string; status: string; applicants: number; shortlisted: number }>;
  recentActivity: Array<{ id: number; actorEmail: string; actorRole: string; action: string; entityType: string; createdAt: string }>;
  freeMode: boolean;
}

const cardVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.055, duration: 0.3, ease: [0.16, 1, 0.3, 1] as const },
  }),
};

export function DashboardView({
  user,
  navigate,
  onSelectJob,
}: {
  user: UserProfile;
  navigate: (route: PageRoute) => void;
  onSelectJob: (jobId: number) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<DashboardData>('/dashboard/stats')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user.id]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 neu-card rounded-2xl animate-pulse" />
          ))}
        </div>
        <div className="h-72 neu-card rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 neu-card rounded-2xl border border-red-300 text-sm text-red-700">
        {error || 'No dashboard metrics available.'}
      </div>
    );
  }

  const t = data.totals;

  // ---------- ADMIN DASHBOARD (Organizations, Recruiters, Audit & Settings ONLY) ----------
  if (user.role === 'admin') {
    const adminKpis = [
      { label: 'Total Organizations', value: t.companies ?? 0, sub: `${t.activeCompanies ?? 0} active` },
      { label: 'Total Recruiters', value: t.recruiters ?? 0, sub: `${t.activeRecruiters ?? 0} active` },
      { label: 'All Staff Accounts', value: t.users ?? 0, sub: `${t.activeUsers ?? 0} enabled` },
      { label: 'Audit Events', value: t.auditEvents ?? data.recentActivity.length, sub: 'Immutable event log' },
    ];
    const orgs = data.organizationBreakdown ?? [];

    return (
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
              Admin <span className="gold-italic font-normal">Overview</span>
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Manage organizations and assign multiple recruiters per company. Recruitment and AI tools belong exclusively to Recruiter accounts.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => navigate('companies')}
              className="neu-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-full whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Building2 className="w-3.5 h-3.5" /> Add Organization
            </button>
            <button
              onClick={() => navigate('users')}
              className="neu-btn-soft inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" /> Manage Recruiters
            </button>
            <button
              onClick={() => navigate('audit')}
              className="neu-btn-soft inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ScrollText className="w-3.5 h-3.5" /> Audit Logs
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
          {adminKpis.map((k, i) => (
            <motion.div
              key={k.label}
              custom={i}
              initial="hidden"
              animate="visible"
              variants={cardVariants}
              whileHover={{ y: -3 }}
              className="neu-card rounded-2xl p-5 transition-shadow"
            >
              <div className="text-xs font-medium text-slate-500">{k.label}</div>
              <div className="mt-2.5 font-display text-3xl font-extrabold text-[#14161A] tabular-nums tracking-tight">
                {k.value}
              </div>
              <div className="mt-1 text-xs text-slate-600">{k.sub}</div>
            </motion.div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 neu-card rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-300/50 flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-[#14161A]">Organizations &amp; Recruiter Teams</h2>
                <p className="text-xs text-slate-500 mt-0.5">Multiple recruiters can be assigned to each organization</p>
              </div>
              <button
                onClick={() => navigate('companies')}
                className="text-xs font-semibold text-[#9A7200] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Manage All <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-300/50 text-left text-xs font-semibold text-slate-500 bg-slate-200/35">
                    <th className="px-6 py-3">Organization</th>
                    <th className="px-6 py-3">Location</th>
                    <th className="px-6 py-3 text-right">Recruiters</th>
                    <th className="px-6 py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300/40">
                  {orgs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-6 py-8 text-center text-slate-500">
                        No organizations created yet.
                      </td>
                    </tr>
                  ) : (
                    orgs.map((o) => (
                      <tr key={o.id} className="hover:bg-white/70 transition-colors">
                        <td className="px-6 py-3.5">
                          <div className="font-semibold text-[#14161A]">{o.name}</div>
                          <div className="text-xs text-slate-500">{o.industry}</div>
                        </td>
                        <td className="px-6 py-3.5 text-slate-600">{o.location || '—'}</td>
                        <td className="px-6 py-3.5 text-right font-mono tabular-nums text-[#14161A]">
                          {o.recruiterCount} <span className="text-xs text-slate-400">({o.activeRecruiterCount} active)</span>
                        </td>
                        <td className="px-6 py-3.5 text-right capitalize font-medium">
                          <span className={o.status === 'active' ? 'text-emerald-700' : 'text-amber-700'}>{o.status}</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 neu-card rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-base font-bold text-[#14161A]">Recent Admin Activity</h2>
              <button
                onClick={() => navigate('audit')}
                className="text-xs font-semibold text-[#9A7200] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Full Audit Log
              </button>
            </div>
            <div className="divide-y divide-slate-300/45">
              {data.recentActivity.length === 0 ? (
                <p className="py-8 text-sm text-slate-500 text-center">No recent events recorded yet.</p>
              ) : (
                data.recentActivity.map((ev) => (
                  <div key={ev.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#14161A] truncate">{ev.action}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {ev.actorEmail} · {ev.entityType}
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                      {new Date(ev.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600">
          <div className="p-4 neu-inset rounded-xl">
            <span className="font-semibold text-[#14161A]">Strict Role Separation:</span>{' '}
            Job creation, weights, CV uploads, pipelines, rankings, shortlisting, interviews, reports, and model registry are accessible only to Recruiters.
          </div>
          <div className="p-4 neu-inset rounded-xl">
            <span className="font-semibold text-[#14161A]">Processing Mode:</span>{' '}
            {data.freeMode ? 'Free mode active (local deterministic Tier 3 at $0.00 cost).' : 'Standard routing enabled (Gemini + local fallback).'}
          </div>
        </div>
      </div>
    );
  }

  // ---------- RECRUITER DASHBOARD (Full Recruitment & AI Workspace) ----------
  const kpis = [
    { label: 'Organization Jobs', value: t.jobs ?? 0, sub: `${t.activeJobs ?? 0} active vacancies` },
    { label: 'Uploaded Resumes', value: t.resumes ?? 0, sub: `${t.processedResumes ?? 0} processed · ${t.pendingResumes ?? 0} pending` },
    { label: 'Candidates Screened', value: t.applications ?? 0, sub: `${t.awaitingReview ?? 0} under review` },
    { label: 'Shortlisted', value: t.shortlisted ?? 0, sub: `${t.interviewsScheduled ?? 0} interviews scheduled` },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
            Recruiter <span className="gold-italic font-normal">Workspace</span>
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            {user.companyName || 'Organization Workspace'} ·{' '}
            {data.freeMode ? 'Free mode active (local Tier 3)' : 'Standard routing (Gemini + local fallback)'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => navigate('create-job')}
            className="neu-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-full whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> New Job
          </button>
          <button
            onClick={() => navigate('upload')}
            className="neu-btn-soft inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" /> Upload Resumes
          </button>
          <button
            onClick={() => navigate('pipeline')}
            className="neu-btn-soft inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" /> AI Screening
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
        {kpis.map((k, i) => (
          <motion.div
            key={k.label}
            custom={i}
            initial="hidden"
            animate="visible"
            variants={cardVariants}
            whileHover={{ y: -3 }}
            className="neu-card rounded-2xl p-5 transition-shadow"
          >
            <div className="text-xs font-medium text-slate-500">{k.label}</div>
            <div className="mt-2.5 font-display text-3xl font-extrabold text-[#14161A] tabular-nums tracking-tight">
              {k.value}
            </div>
            <div className="mt-1 text-xs text-slate-600">{k.sub}</div>
          </motion.div>
        ))}
      </div>

      {/* Pipeline Visualization + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 neu-card rounded-2xl p-6">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="font-display text-base font-bold text-[#14161A]">Recruitment Pipeline</h2>
              <p className="text-xs text-slate-500 mt-0.5">Live candidate counts by workflow stage</p>
            </div>
            <button
              onClick={() => navigate('candidates')}
              className="text-xs font-semibold text-[#9A7200] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              View Rankings <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.pipelineStages} margin={{ top: 4, right: 12, left: -16, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.3)" vertical={false} />
                <XAxis
                  dataKey="stage"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={{ stroke: 'rgba(148,163,184,0.4)' }}
                  tickLine={false}
                  interval={0}
                  angle={-18}
                  textAnchor="end"
                  height={48}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: 'rgba(250,204,21,0.14)' }}
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid #facc15',
                    backgroundColor: '#ffffff',
                    color: '#14161a',
                    boxShadow: '0 8px 24px rgba(15,23,42,0.12)',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" fill="#eab308" radius={[6, 6, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 neu-card rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-bold text-[#14161A]">Recent Activity</h2>
          </div>
          <div className="divide-y divide-slate-300/45">
            {data.recentActivity.length === 0 ? (
              <p className="py-8 text-sm text-slate-500 text-center">No recent events recorded yet.</p>
            ) : (
              data.recentActivity.map((ev) => (
                <div key={ev.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#14161A] truncate">{ev.action}</div>
                    <div className="text-xs text-slate-500 truncate">
                      {ev.actorEmail} · {ev.entityType}
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                    {new Date(ev.createdAt).toLocaleDateString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Job Breakdown Table */}
      <div className="neu-card rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-300/50 flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#14161A]">Job-wise Applicant Statistics</h2>
          <span className="text-xs text-slate-500 tabular-nums">{data.jobBreakdown.length} role(s)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-300/50 text-left text-xs font-semibold text-slate-500 bg-slate-200/35">
                <th className="px-6 py-3.5">Job Title</th>
                <th className="px-6 py-3.5">Department</th>
                <th className="px-6 py-3.5">Status</th>
                <th className="px-6 py-3.5 text-right">Applicants</th>
                <th className="px-6 py-3.5 text-right">Shortlisted</th>
                <th className="px-6 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300/40">
              {data.jobBreakdown.map((j) => (
                <tr key={j.jobId} className="hover:bg-white/70 transition-colors">
                  <td className="px-6 py-3.5 font-semibold text-[#14161A]">{j.title}</td>
                  <td className="px-6 py-3.5 text-slate-600">{j.department}</td>
                  <td className="px-6 py-3.5 text-slate-600 capitalize">{j.status}</td>
                  <td className="px-6 py-3.5 text-right font-mono tabular-nums text-[#14161A]">{j.applicants}</td>
                  <td className="px-6 py-3.5 text-right font-mono tabular-nums text-[#9A7200] font-semibold">{j.shortlisted}</td>
                  <td className="px-6 py-3.5 text-right">
                    <button
                      onClick={() => {
                        onSelectJob(j.jobId);
                        navigate('candidates');
                      }}
                      className="text-xs font-semibold text-[#9A7200] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Inspect Candidates
                    </button>
                  </td>
                </tr>
              ))}
              {data.jobBreakdown.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-slate-500">
                    No jobs created yet. Click &ldquo;New Job&rdquo; to launch your first vacancy.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* System Governance Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-600">
        <div className="p-4 neu-inset rounded-xl">
          <span className="font-semibold text-[#14161A]">Safety &amp; Injection Defense:</span>{' '}
          <span className="font-mono tabular-nums text-[#9A7200] font-semibold">{t.flaggedInjections ?? 0}</span> flagged resume(s) neutralized before scoring.
        </div>
        <div className="p-4 neu-inset rounded-xl">
          <span className="font-semibold text-[#14161A]">OCR Fallback Coverage:</span>{' '}
          <span className="font-mono tabular-nums text-[#9A7200] font-semibold">{t.ocrResumes ?? 0}</span> scanned document(s) transcribed via multimodal OCR.
        </div>
        <div className="p-4 neu-inset rounded-xl">
          <span className="font-semibold text-[#14161A]">Model Registry:</span>{' '}
          <span className="font-mono tabular-nums text-[#9A7200] font-semibold">{t.activeModels ?? 0}</span> active model card(s) tracked at $0.00 default cost.
        </div>
      </div>
    </div>
  );
}
