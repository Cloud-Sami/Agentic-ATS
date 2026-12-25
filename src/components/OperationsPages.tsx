import React, { useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { Calendar, Plus, Play, ExternalLink } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { CandidateRow, EvalRun, ModelCard, UserProfile } from '../types/ats.ts';

const inputCls =
  'w-full px-3.5 py-2.5 text-sm neu-inset rounded-xl text-[#14161A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#FACC15]';
const selectCls =
  'w-full px-3.5 py-2.5 text-sm neu-inset rounded-xl text-[#14161A] bg-[#E9ECF1] focus:outline-none focus:ring-2 focus:ring-[#FACC15]';

interface InterviewRow {
  id: number;
  jobTitle: string;
  candidateName: string;
  interviewerName: string | null;
  scheduledAt: string;
  durationMinutes: number;
  interviewType: string;
  locationOrLink: string;
  status: string;
  notes: string;
  feedback: Array<{ id: number; rating: number; recommendation: string; summary: string; reviewerName: string | null }>;
}

export function InterviewsPage() {
  const [rows, setRows] = useState<InterviewRow[]>([]);
  const [candidates, setCandidates] = useState<CandidateRow[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [feedbackFor, setFeedbackFor] = useState<number | null>(null);
  const [form, setForm] = useState({ candidateId: '', scheduledAt: '', durationMinutes: 45, interviewType: 'Technical Screen', locationOrLink: 'Video Conference', notes: '' });
  const [fbForm, setFbForm] = useState({ rating: 4, recommendation: 'yes', strengths: '', concerns: '', summary: '' });

  const load = () => {
    apiFetch<{ interviews: InterviewRow[] }>('/interviews').then((r) => setRows(r.interviews));
    apiFetch<{ candidates: CandidateRow[] }>('/candidates').then((r) => {
      setCandidates(r.candidates);
      if (!form.candidateId && r.candidates[0]) setForm((prev) => ({ ...prev, candidateId: String(r.candidates[0].id) }));
    });
  };

  useEffect(() => {
    load();
  }, []);

  const schedule = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/interviews', {
      method: 'POST',
      body: JSON.stringify({ ...form, candidateId: Number(form.candidateId) }),
    });
    setShowAdd(false);
    load();
  };

  const submitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackFor) return;
    await apiFetch(`/interviews/${feedbackFor}/feedback`, {
      method: 'POST',
      body: JSON.stringify(fbForm),
    });
    setFeedbackFor(null);
    setFbForm({ rating: 4, recommendation: 'yes', strengths: '', concerns: '', summary: '' });
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
            Interview <span className="gold-italic font-normal">Management</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Schedule structured candidate interviews and capture reviewer feedback.
          </p>
        </div>
        <button onClick={() => setShowAdd((v) => !v)} className="neu-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full cursor-pointer">
          <Plus className="w-3.5 h-3.5" /> Schedule Interview
        </button>
      </div>

      {showAdd && (
        <form onSubmit={schedule} className="neu-card rounded-2xl p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Candidate</label>
            <select required value={form.candidateId} onChange={(e) => setForm({ ...form, candidateId: e.target.value })} className={selectCls}>
              {candidates.map((c) => <option key={c.id} value={c.id}>{c.fullName} — {c.jobTitle}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Date &amp; Time</label>
            <input required type="datetime-local" value={form.scheduledAt} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Interview Type</label>
            <select value={form.interviewType} onChange={(e) => setForm({ ...form, interviewType: e.target.value })} className={selectCls}>
              <option>Technical Screen</option>
              <option>System Design</option>
              <option>Hiring Manager</option>
              <option>Culture &amp; Collaboration</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Link or Room</label>
            <input value={form.locationOrLink} onChange={(e) => setForm({ ...form, locationOrLink: e.target.value })} className={inputCls} />
          </div>
          <div className="md:col-span-2 flex justify-end gap-2.5 pt-2">
            <button type="button" onClick={() => setShowAdd(false)} className="neu-btn-soft px-4 py-2 text-xs font-semibold rounded-full cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="neu-btn-gold px-5 py-2 text-xs font-semibold rounded-full cursor-pointer">
              Save Interview
            </button>
          </div>
        </form>
      )}

      <div className="space-y-4">
        {rows.length === 0 ? (
          <div className="p-10 neu-card rounded-2xl text-center text-sm text-slate-500">
            No interviews scheduled yet.
          </div>
        ) : (
          rows.map((iv) => (
            <div key={iv.id} className="neu-card rounded-2xl p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500 flex items-center gap-2">
                    <Calendar className="w-3.5 h-3.5 text-[#B38700]" />
                    <span>{new Date(iv.scheduledAt).toLocaleString()} · {iv.durationMinutes} min · {iv.interviewType}</span>
                  </div>
                  <h3 className="mt-1 font-display text-base font-bold text-[#14161A]">
                    {iv.candidateName} — <span className="font-normal text-slate-600">{iv.jobTitle}</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Interviewer: {iv.interviewerName || 'Assigned'} · Status: <span className="capitalize text-[#14161A] font-medium">{iv.status}</span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {iv.status === 'scheduled' && (
                    <button
                      onClick={async () => {
                        await apiFetch(`/interviews/${iv.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'cancelled' }) });
                        load();
                      }}
                      className="px-3.5 py-2 text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    onClick={() => setFeedbackFor(feedbackFor === iv.id ? null : iv.id)}
                    className="neu-btn-soft px-4 py-2 text-xs font-semibold rounded-full cursor-pointer shrink-0"
                  >
                    Add Feedback
                  </button>
                </div>
              </div>
              {iv.feedback.length > 0 && (
                <div className="mt-4 pt-3 border-t border-slate-300/40 space-y-2">
                  {iv.feedback.map((f) => (
                    <div key={f.id} className="text-xs text-slate-700">
                      <span className="font-bold text-[#B38700]">Rating {f.rating}/5 · {f.recommendation.replace('_', ' ')}</span> — {f.summary}
                    </div>
                  ))}
                </div>
              )}
              {feedbackFor === iv.id && (
                <form onSubmit={submitFeedback} className="mt-4 pt-4 border-t border-slate-300/50 grid grid-cols-1 md:grid-cols-2 gap-3">
                  <select value={fbForm.rating} onChange={(e) => setFbForm({ ...fbForm, rating: Number(e.target.value) })} className={`${selectCls} text-xs py-2`}>
                    <option value={5}>5 — Exceptional</option>
                    <option value={4}>4 — Strong</option>
                    <option value={3}>3 — Meets Bar</option>
                    <option value={2}>2 — Below Bar</option>
                    <option value={1}>1 — No Hire</option>
                  </select>
                  <select value={fbForm.recommendation} onChange={(e) => setFbForm({ ...fbForm, recommendation: e.target.value })} className={`${selectCls} text-xs py-2`}>
                    <option value="strong_yes">Strong Yes</option>
                    <option value="yes">Yes</option>
                    <option value="hold">Hold</option>
                    <option value="no">No</option>
                  </select>
                  <textarea required rows={2} placeholder="Structured feedback summary..." value={fbForm.summary} onChange={(e) => setFbForm({ ...fbForm, summary: e.target.value })} className={`${inputCls} md:col-span-2 text-xs`} />
                  <div className="md:col-span-2 flex justify-end">
                    <button type="submit" className="neu-btn-gold px-5 py-2 text-xs font-semibold rounded-full cursor-pointer">
                      Save Feedback
                    </button>
                  </div>
                </form>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function ModelRegistryPage({ user }: { user: UserProfile }) {
  const [models, setModels] = useState<ModelCard[]>([]);
  const load = () => {
    apiFetch<{ models: ModelCard[] }>('/models').then((r) => setModels(r.models));
  };
  useEffect(() => {
    load();
  }, []);

  const toggleModel = async (m: ModelCard) => {
    await apiFetch(`/models/${m.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !m.isActive }) });
    load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
          AI Model <span className="gold-italic font-normal">Registry</span>
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Served live from <span className="font-mono text-xs text-[#B38700]">GET /api/v1/models</span>. Every candidate ranking records the exact model IDs and tier used.
        </p>
      </div>
      <div className="neu-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-300/50 bg-slate-200/35 text-left text-xs font-semibold text-slate-500">
                <th className="px-5 py-3.5">Model</th>
                <th className="px-5 py-3.5">Task</th>
                <th className="px-5 py-3.5">Tier</th>
                <th className="px-5 py-3.5">License</th>
                <th className="px-5 py-3.5 text-right">Latency</th>
                <th className="px-5 py-3.5 text-right">Cost / 1k</th>
                <th className="px-5 py-3.5">Fallback / Limitations</th>
                {user.role === 'recruiter' && <th className="px-5 py-3.5 text-right">Status</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300/40">
              {models.map((m) => (
                <tr key={m.id} className="hover:bg-white/60 align-top transition-colors">
                  <td className="px-5 py-3.5">
                    <div className="font-semibold text-[#14161A]">{m.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">{m.modelId} · v{m.version}</div>
                  </td>
                  <td className="px-5 py-3.5 capitalize text-slate-700">{m.task}</td>
                  <td className="px-5 py-3.5 font-mono text-xs text-[#B38700]">{m.tier}</td>
                  <td className="px-5 py-3.5 text-xs text-slate-600">{m.license}</td>
                  <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-slate-700">{m.latencyMs} ms</td>
                  <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-[#14161A]">${m.costPer1kUsd.toFixed(4)}</td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 max-w-xs">
                    {m.fallbackModelId && <div className="font-mono text-[11px] text-slate-500 mb-0.5">→ {m.fallbackModelId}</div>}
                    <div>{m.knownLimitations}</div>
                  </td>
                  {user.role === 'recruiter' && (
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <button
                        onClick={() => toggleModel(m)}
                        className={`px-3 py-1 text-xs font-semibold rounded-full cursor-pointer ${
                          m.isActive ? 'neu-btn-gold' : 'neu-btn-soft'
                        }`}
                      >
                        {m.isActive ? 'Active' : 'Disabled'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function EvaluationPage() {
  const [runs, setRuns] = useState<EvalRun[]>([]);
  const [running, setRunning] = useState(false);

  const load = () => {
    apiFetch<{ runs: EvalRun[] }>('/eval/runs').then((r) => setRuns(r.runs));
  };
  useEffect(() => {
    load();
  }, []);

  const triggerEval = async () => {
    setRunning(true);
    try {
      await apiFetch('/eval/run', { method: 'POST' });
      load();
    } finally {
      setRunning(false);
    }
  };

  const latest = runs[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
            Evaluation &amp; <span className="gold-italic font-normal">Fairness</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Measured 4-variant ablation comparing BM25, Dense, Hybrid (RRF k=60), and Hybrid + Rerank with bootstrap CIs and Cohen&apos;s kappa.
          </p>
        </div>
        <button onClick={triggerEval} disabled={running} className="neu-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer">
          <Play className="w-3.5 h-3.5" /> {running ? 'Running Benchmark...' : 'Run Ablation'}
        </button>
      </div>

      {latest && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
            <div className="neu-card rounded-2xl p-5">
              <div className="text-xs text-slate-500">Cohen&apos;s Kappa (A vs B)</div>
              <div className="mt-1.5 font-display text-3xl font-extrabold text-[#14161A] tabular-nums">{latest.cohensKappa.toFixed(3)}</div>
              <div className="text-xs text-slate-500">{(latest.exactAgreement * 100).toFixed(0)}% exact agreement</div>
            </div>
            <div className="neu-card rounded-2xl p-5">
              <div className="text-xs text-slate-500">Gain vs BM25 (nDCG@10)</div>
              <div className="mt-1.5 font-display text-3xl font-extrabold text-[#B38700] tabular-nums">
                {latest.gainOverBm25Pct > 0 ? '+' : ''}{latest.gainOverBm25Pct}%
              </div>
              <div className="text-xs text-slate-500">Target: ≥10%</div>
            </div>
            <div className="neu-card rounded-2xl p-5">
              <div className="text-xs text-slate-500">Paired p-value</div>
              <div className="mt-1.5 font-display text-3xl font-extrabold text-[#14161A] tabular-nums">{latest.pairedPValue.toFixed(4)}</div>
              <div className="text-xs text-slate-500">Sign-flip significance test</div>
            </div>
            <div className="neu-card rounded-2xl p-5">
              <div className="text-xs text-slate-500">Pass Line Status</div>
              <div className={`mt-1.5 font-display text-2xl font-extrabold ${latest.passLineMet ? 'text-emerald-700' : 'text-amber-700'}`}>
                {latest.passLineMet ? 'MET' : 'NOT MET'}
              </div>
              <div className="text-xs text-slate-500 font-mono">{latest.evalKey}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 neu-card rounded-2xl p-6">
              <h2 className="font-display text-base font-bold text-[#14161A] mb-4">nDCG@10 Comparison Across Variants</h2>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={latest.variantsJson}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.28)" vertical={false} />
                    <XAxis dataKey="variant" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={{ stroke: 'rgba(148,163,184,0.35)' }} tickLine={false} />
                    <YAxis domain={[0, 1]} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      cursor={{ fill: 'rgba(250,204,21,0.12)' }}
                      contentStyle={{ borderRadius: 12, border: '1px solid #facc15', backgroundColor: '#181b22', color: '#f8fafc', fontSize: 12 }}
                    />
                    <Bar dataKey="ndcg10" fill="#eab308" radius={[6, 6, 0, 0]} maxBarSize={48} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 neu-card rounded-2xl p-6">
              <h2 className="font-display text-base font-bold text-[#14161A] mb-3">Fairness Slice: Experience Parity</h2>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-300/50 text-left text-slate-500">
                    <th className="py-2">Band</th>
                    <th className="py-2 text-right">Top-5 Rate</th>
                    <th className="py-2 text-right">Parity</th>
                    <th className="py-2 text-right">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300/40">
                  {latest.fairnessSlicesJson.map((s) => (
                    <tr key={s.band}>
                      <td className="py-2.5 font-semibold text-[#14161A]">{s.band}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-700">{s.top5Rate}%</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-700">{s.parityRatio.toFixed(2)}</td>
                      <td className={`py-2.5 text-right font-semibold ${s.flagged ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {s.flagged ? 'Flagged' : 'Nominal'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-4 text-xs text-slate-500 leading-relaxed">{latest.notes}</p>
            </div>
          </div>

          <div className="neu-card rounded-2xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-300/50 bg-slate-200/35 text-left text-xs font-semibold text-slate-500">
                  <th className="px-5 py-3.5">Variant</th>
                  <th className="px-5 py-3.5 text-right">Recall@50</th>
                  <th className="px-5 py-3.5 text-right">Precision@10</th>
                  <th className="px-5 py-3.5 text-right">nDCG@10 (95% CI)</th>
                  <th className="px-5 py-3.5 text-right">MRR</th>
                  <th className="px-5 py-3.5 text-right">p95 Latency</th>
                  <th className="px-5 py-3.5">Model</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300/40">
                {latest.variantsJson.map((v) => (
                  <tr key={v.variant}>
                    <td className="px-5 py-3.5 font-semibold text-[#14161A]">{v.variant}</td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-700">{v.recall50.toFixed(4)}</td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-700">{v.precision10.toFixed(4)}</td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-[#14161A]">
                      {v.ndcg10.toFixed(4)} <span className="text-slate-400">[{v.ndcg10Ci[0]}, {v.ndcg10Ci[1]}]</span>
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-700">{v.mrr.toFixed(4)}</td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-700">{v.p95LatencyMs} ms</td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600">{v.model}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export function AuditLogsPage() {
  const [logs, setLogs] = useState<Array<{ id: number; actorEmail: string; actorRole: string; action: string; entityType: string; entityId: string; createdAt: string }>>([]);
  const [search, setSearch] = useState('');

  const load = (q = '') => {
    const suffix = q.trim() ? `?search=${encodeURIComponent(q.trim())}` : '';
    apiFetch<{ logs: typeof logs }>(`/audit${suffix}`).then((r) => setLogs(r.logs));
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
            Immutable Audit <span className="gold-italic font-normal">Logs</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Complete chronological record of logins, uploads, agent runs, signed approvals, GDPR erasures, and settings changes.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load(search)}
            placeholder="Filter action, actor, or entity..."
            className={`${inputCls} w-60 py-2 text-xs`}
          />
          <button onClick={() => load(search)} className="neu-btn-soft px-3.5 py-2 text-xs font-semibold rounded-full cursor-pointer">
            Filter
          </button>
        </div>
      </div>
      <div className="neu-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-300/50 bg-slate-200/35 text-left text-xs font-semibold text-slate-500">
                <th className="px-5 py-3.5">Timestamp</th>
                <th className="px-5 py-3.5">Action</th>
                <th className="px-5 py-3.5">Actor</th>
                <th className="px-5 py-3.5">Role</th>
                <th className="px-5 py-3.5">Entity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300/40">
              {logs.map((l) => (
                <tr key={l.id} className="hover:bg-white/60 transition-colors">
                  <td className="px-5 py-3 font-mono text-xs text-slate-500 whitespace-nowrap">{new Date(l.createdAt).toLocaleString()}</td>
                  <td className="px-5 py-3 font-mono text-xs font-semibold text-[#14161A]">{l.action}</td>
                  <td className="px-5 py-3 text-xs text-slate-700">{l.actorEmail}</td>
                  <td className="px-5 py-3 text-xs text-slate-600">{l.actorRole}</td>
                  <td className="px-5 py-3 font-mono text-xs text-slate-500">{l.entityType} #{l.entityId}</td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr><td colSpan={5} className="px-5 py-8 text-center text-slate-500">No audit events match the current filter.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function SettingsPage({
  user,
  onUserUpdated,
}: {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
}) {
  const [fullName, setFullName] = useState(user.fullName);
  const [title, setTitle] = useState(user.title);
  const [freeMode, setFreeMode] = useState(false);
  const [retention, setRetention] = useState(365);
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    apiFetch<{ settings: Record<string, unknown>; freeModeEffective: boolean }>('/settings').then((r) => {
      setFreeMode(Boolean(r.freeModeEffective));
      if (typeof r.settings.retention_days_default === 'number') setRetention(r.settings.retention_days_default);
    });
  }, []);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<{ user: UserProfile }>('/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ fullName, title }),
    });
    onUserUpdated(res.user);
    setSavedMsg('Profile saved.');
  };

  const toggleFreeMode = async () => {
    const next = !freeMode;
    setFreeMode(next);
    await apiFetch('/settings', { method: 'PATCH', body: JSON.stringify({ free_mode: next }) });
    setSavedMsg(next ? 'Free mode enabled (local deterministic processing only).' : 'Standard routing enabled.');
  };

  const saveRetention = async () => {
    await apiFetch('/settings', { method: 'PATCH', body: JSON.stringify({ retention_days_default: Number(retention) }) });
    setSavedMsg('Retention policy updated.');
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
          Settings &amp; <span className="gold-italic font-normal">Profile</span>
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage your personal profile, Free Mode routing toggle, data retention policy, and API documentation.
        </p>
      </div>

      {savedMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {savedMsg}
        </div>
      )}

      <form onSubmit={saveProfile} className="neu-card rounded-2xl p-6 space-y-4">
        <h2 className="font-display text-base font-bold text-[#14161A]">User Profile</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Full name</label>
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Job title</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} />
          </div>
        </div>
        <div className="text-xs text-slate-500">Email: {user.email} · Role: {user.roleLabel} · Company: {user.companyName || 'Platform'}</div>
        <button type="submit" className="neu-btn-gold px-5 py-2 text-xs font-semibold rounded-full cursor-pointer">
          Save Profile
        </button>
      </form>

      {user.role === 'admin' && (
        <div className="neu-card rounded-2xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#14161A]">Free mode (local deterministic only)</h2>
              <p className="mt-1 text-xs text-slate-600">
                When enabled, all extraction, embedding, reranking, and evidence verification stay strictly on local deterministic Tier 3 algorithms at $0.00 cost.
              </p>
            </div>
            <button
              type="button"
              onClick={toggleFreeMode}
              className={`px-4 py-1.5 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
                freeMode ? 'neu-btn-gold' : 'neu-btn-soft'
              }`}
            >
              {freeMode ? 'Enabled' : 'Disabled'}
            </button>
          </div>

          <div className="pt-4 border-t border-slate-300/50 flex flex-wrap items-end gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Default candidate data retention (days)</label>
              <input
                type="number"
                min={30}
                max={3650}
                value={retention}
                onChange={(e) => setRetention(Number(e.target.value))}
                className={`${inputCls} w-40 tabular-nums`}
              />
            </div>
            <button onClick={saveRetention} className="neu-btn-soft px-4 py-2.5 text-xs font-semibold rounded-full cursor-pointer">
              Update Policy
            </button>
          </div>
        </div>
      )}

      <div className="neu-card rounded-2xl p-6 flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-bold text-[#14161A]">OpenAPI 3.1 Specification</h2>
          <p className="mt-0.5 text-xs text-slate-600">Inspect all REST API endpoints, authentication schemes, and request contracts.</p>
        </div>
        <a
          href="/api/v1/openapi.json"
          target="_blank"
          rel="noreferrer"
          className="neu-btn-soft inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full whitespace-nowrap shrink-0"
        >
          Open JSON <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    </div>
  );
}
