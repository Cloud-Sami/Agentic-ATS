import React, { useEffect, useState } from 'react';
import { Search, ShieldAlert, CheckCircle2, Trash2, ArrowLeft, Columns3, X, Download } from 'lucide-react';
import { apiFetch, getSessionToken } from '../lib/api.ts';
import { auth } from '../lib/firebase.ts';
import type { CandidateRow, Job, PageRoute, Ranking } from '../types/ats.ts';

const WORKFLOW_STATUSES = [
  'all',
  'New Application',
  'Under Review',
  'Shortlisted',
  'Interview Scheduled',
  'Interview Completed',
  'Recommended for Offer',
  'Hired',
  'Rejected',
];

const inputCls =
  'px-3.5 py-2.5 text-sm neu-inset rounded-xl text-[#14161A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#FACC15]';
const selectCls =
  'px-3.5 py-2.5 text-sm neu-inset rounded-xl text-[#14161A] bg-[#E9ECF1] focus:outline-none focus:ring-2 focus:ring-[#FACC15]';

export function CandidatesRankingPage({
  selectedJobId,
  compareIds,
  onToggleCompare,
  onOpenCandidate,
  navigate,
}: {
  selectedJobId: number | null;
  compareIds: number[];
  onToggleCompare: (id: number) => void;
  onOpenCandidate: (id: number) => void;
  navigate: (route: PageRoute) => void;
}) {
  const [candidates, setCandidates] = useState<CandidateRow[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobFilter, setJobFilter] = useState<string>(selectedJobId ? String(selectedJobId) : '');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [drawerCandidate, setDrawerCandidate] = useState<CandidateRow | null>(null);

  const load = () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (jobFilter) params.set('jobId', jobFilter);
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (search.trim()) params.set('search', search.trim());
    apiFetch<{ candidates: CandidateRow[] }>(`/candidates?${params.toString()}`)
      .then((res) => setCandidates(res.candidates))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    apiFetch<{ jobs: Job[] }>('/jobs').then((res) => setJobs(res.jobs));
  }, []);

  useEffect(() => {
    load();
  }, [jobFilter, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
            Candidate <span className="gold-italic font-normal">Rankings</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Decomposed relevance scores from hybrid BM25 + dense vector RRF (k=60). Scores assist review and never auto-reject or auto-hire.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {compareIds.length >= 2 && (
            <button
              onClick={() => navigate('compare')}
              className="neu-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Columns3 className="w-3.5 h-3.5" /> Compare ({compareIds.length})
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search candidate, skill, or role..."
            className={`${inputCls} w-full pl-10`}
          />
        </div>
        <select value={jobFilter} onChange={(e) => setJobFilter(e.target.value)} className={selectCls}>
          <option value="">All jobs</option>
          {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={selectCls}>
          {WORKFLOW_STATUSES.map((s) => <option key={s} value={s}>{s === 'all' ? 'All statuses' : s}</option>)}
        </select>
        <button onClick={load} className="neu-btn-soft px-4 py-2.5 text-xs font-semibold rounded-full cursor-pointer">
          Apply
        </button>
      </div>

      <div className="neu-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-300/50 bg-slate-200/35 text-left text-xs font-semibold text-slate-500">
                <th className="px-4 py-3.5 w-10">Cmp</th>
                <th className="px-4 py-3.5">Candidate</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-right">Overall</th>
                <th className="px-4 py-3.5 text-right">Skills</th>
                <th className="px-4 py-3.5 text-right">Exp</th>
                <th className="px-4 py-3.5 text-right">Edu</th>
                <th className="px-4 py-3.5">Must-Haves</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300/40">
              {loading ? (
                <tr><td colSpan={9} className="px-6 py-8 text-center text-slate-500">Loading candidates...</td></tr>
              ) : candidates.length === 0 ? (
                <tr><td colSpan={9} className="px-6 py-8 text-center text-slate-500">No candidates match the current filter.</td></tr>
              ) : (
                candidates.map((c) => {
                  const rk = c.ranking;
                  return (
                    <tr key={c.id} className="hover:bg-white/60 transition-colors">
                      <td className="px-4 py-3.5">
                        <input
                          type="checkbox"
                          checked={compareIds.includes(c.id)}
                          onChange={() => onToggleCompare(c.id)}
                          className="rounded border-slate-400 accent-[#eab308] cursor-pointer"
                          aria-label={`Select ${c.fullName} to compare`}
                        />
                      </td>
                      <td className="px-4 py-3.5">
                        <button
                          onClick={() => onOpenCandidate(c.id)}
                          className="font-semibold text-[#14161A] hover:text-[#B38700] text-left cursor-pointer"
                        >
                          {c.fullName}
                        </button>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {c.jobTitle} · {c.totalExperienceYears} yrs · {c.location || 'Remote'}
                          {c.injectionRiskScore > 0 && (
                            <span className="ml-2 text-amber-700 font-semibold">· Injection alert</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700 whitespace-nowrap">{c.status}</td>
                      <td className="px-4 py-3.5 text-right font-mono font-bold text-[#B38700] tabular-nums">
                        {rk ? rk.overallScore.toFixed(1) : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {rk ? rk.skillsScore.toFixed(0) : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {rk ? rk.experienceScore.toFixed(0) : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {rk ? rk.educationScore.toFixed(0) : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-xs capitalize">
                        <span
                          className={
                            rk?.mustHaveStatus === 'met'
                              ? 'text-emerald-700 font-semibold'
                              : rk?.mustHaveStatus === 'missing'
                                ? 'text-red-600 font-semibold'
                                : 'text-amber-700 font-semibold'
                          }
                        >
                          {rk ? rk.mustHaveStatus : 'unranked'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            onClick={() => setDrawerCandidate(c)}
                            className="text-xs font-medium text-slate-600 hover:text-[#14161A] cursor-pointer"
                          >
                            Why?
                          </button>
                          <button
                            onClick={() => onOpenCandidate(c.id)}
                            className="text-xs font-semibold text-[#B38700] hover:underline cursor-pointer"
                          >
                            Profile
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Explanation Quick Drawer */}
      {drawerCandidate && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-xs">
          <div className="w-full max-w-md bg-[#F2F4F8] h-full border-l border-slate-300/60 p-6 overflow-y-auto flex flex-col shadow-2xl">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-300/50">
              <div>
                <h2 className="font-display text-lg font-bold text-[#14161A]">{drawerCandidate.fullName}</h2>
                <p className="text-xs text-slate-500 mt-0.5">{drawerCandidate.jobTitle}</p>
              </div>
              <button onClick={() => setDrawerCandidate(null)} className="p-1 text-slate-400 hover:text-[#14161A] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            {drawerCandidate.ranking ? (
              <div className="py-5 space-y-5 text-sm">
                <div className="grid grid-cols-3 gap-3 neu-inset rounded-xl p-3.5">
                  <div>
                    <div className="text-[11px] text-slate-500">Overall</div>
                    <div className="font-mono font-bold text-lg text-[#B38700] tabular-nums">
                      {drawerCandidate.ranking.overallScore.toFixed(1)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">BM25</div>
                    <div className="font-mono font-semibold text-lg text-[#14161A] tabular-nums">
                      {drawerCandidate.ranking.bm25Score.toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Dense</div>
                    <div className="font-mono font-semibold text-lg text-[#14161A] tabular-nums">
                      {drawerCandidate.ranking.denseScore.toFixed(2)}
                    </div>
                  </div>
                </div>
                <div>
                  <h3 className="text-xs font-bold text-[#14161A] mb-1.5">Matched Requirements</h3>
                  <p className="text-xs text-emerald-700 leading-relaxed">
                    {drawerCandidate.ranking.matchedRequirementsJson.join(' · ') || 'None'}
                  </p>
                </div>
                <div>
                  <h3 className="text-xs font-bold text-[#14161A] mb-1.5">Missing Requirements</h3>
                  <p className="text-xs text-red-600 leading-relaxed">
                    {drawerCandidate.ranking.missingRequirementsJson.join(' · ') || 'None'}
                  </p>
                </div>
                <div>
                  <h3 className="text-xs font-bold text-[#14161A] mb-1.5">Compliance &amp; Safety</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{drawerCandidate.ranking.complianceNotes}</p>
                </div>
                <div>
                  <h3 className="text-xs font-bold text-[#14161A] mb-1.5">Models Used</h3>
                  <p className="text-xs font-mono text-slate-600">{drawerCandidate.ranking.modelsUsedJson.join(', ')}</p>
                </div>
              </div>
            ) : (
              <p className="py-6 text-sm text-slate-500">Run the 7-stage agent pipeline to generate scores for this candidate.</p>
            )}
            <div className="mt-auto pt-4 border-t border-slate-300/50">
              <button
                onClick={() => {
                  const id = drawerCandidate.id;
                  setDrawerCandidate(null);
                  onOpenCandidate(id);
                }}
                className="w-full py-2.5 text-xs font-semibold neu-btn-gold rounded-full cursor-pointer"
              >
                Open Full Profile &amp; Verbatim Evidence
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface CandidateDetailPayload {
  candidate: {
    id: number;
    fullName: string;
    email: string;
    phone: string;
    location: string;
    headline: string;
    summary: string;
    totalExperienceYears: number;
    highestEducation: string;
    status: string;
    extractionConfidence: number;
    projectsJson: Array<{ name: string; description: string; page?: number }>;
    certificationsJson: Array<{ name: string; year?: string; page?: number }>;
  };
  job: Job | null;
  resume: { id: number; originalFilename: string; rawText: string; usedOcr: boolean; injectionRiskScore: number; injectionFlagsJson: string[]; pageCount: number } | null;
  skills: Array<{ normalizedName: string; rawName: string; skillType: string; pageNumber: number; confidence: number }>;
  experience: Array<{ employer: string; roleTitle: string; startDate: string; endDate: string; summary: string; pageNumber: number }>;
  education: Array<{ institution: string; degree: string; fieldOfStudy: string; graduationYear: string; pageNumber: number }>;
  ranking: Ranking | null;
  evidence: Array<{ id: number; requirementLabel: string; matchStatus: string; quoteText: string; sourceDocument: string; pageNumber: number; startOffset: number; endOffset: number; verifiedVerbatim: boolean; rationale: string }>;
  approvals: Array<{ id: number; decision: string; previousStatus: string; newStatus: string; rationale: string; signatureHash: string; approverName: string | null; createdAt: string }>;
}

export function CandidateProfilePage({
  candidateId,
  navigate,
}: {
  candidateId: number | null;
  navigate: (route: PageRoute) => void;
}) {
  const [data, setData] = useState<CandidateDetailPayload | null>(null);
  const [decision, setDecision] = useState<'shortlist' | 'hold' | 'recommend_offer' | 'reject' | 'hire'>('shortlist');
  const [rationale, setRationale] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = () => {
    if (!candidateId) return;
    apiFetch<CandidateDetailPayload>(`/candidates/${candidateId}`)
      .then((res) => setData(res))
      .catch((e) => setError(e instanceof Error ? e.message : 'Unable to load candidate.'));
  };

  useEffect(() => {
    load();
  }, [candidateId]);

  const submitDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!candidateId) return;
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const res = await apiFetch<{ approval: { signatureHash: string }; newStatus: string }>(`/candidates/${candidateId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, rationale }),
      });
      setNotice(`Signed decision recorded (${res.newStatus}). Signature: ${res.approval.signatureHash}`);
      setRationale('');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decision failed.');
    } finally {
      setSaving(false);
    }
  };

  const [confirmErase, setConfirmErase] = useState(false);

  const handleGdprDelete = async () => {
    if (!candidateId) return;
    await apiFetch(`/candidates/${candidateId}`, { method: 'DELETE' });
    navigate('candidates');
  };

  const handleDownloadResume = async (resumeId: number, filename: string) => {
    try {
      let token = getSessionToken();
      if (!token) {
        await auth.authStateReady();
        token = (await auth.currentUser?.getIdToken()) ?? null;
      }
      const res = await fetch(`/api/v1/resumes/${resumeId}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Unable to download original resume.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  if (!candidateId || !data) {
    return (
      <div className="space-y-4">
        <button onClick={() => navigate('candidates')} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#14161A] cursor-pointer">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to rankings
        </button>
        <div className="p-8 neu-card rounded-2xl text-sm text-slate-500">
          {error || 'Loading candidate profile...'}
        </div>
      </div>
    );
  }

  const { candidate, job, resume, skills, experience, education, ranking, evidence, approvals } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button onClick={() => navigate('candidates')} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#14161A] cursor-pointer">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to candidate rankings
        </button>
        {confirmErase ? (
          <div className="inline-flex items-center gap-2 text-xs">
            <span className="text-red-600 font-medium">Erase permanently?</span>
            <button onClick={handleGdprDelete} className="px-3 py-1 font-semibold text-white bg-red-600 hover:bg-red-700 rounded-full cursor-pointer">
              Confirm Erase
            </button>
            <button onClick={() => setConfirmErase(false)} className="neu-btn-soft px-3 py-1 rounded-full cursor-pointer">
              Cancel
            </button>
          </div>
        ) : (
          <button
            onClick={() => setConfirmErase(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-red-700 border border-red-300/70 hover:bg-red-50 rounded-full cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> GDPR Erase Candidate
          </button>
        )}
      </div>

      {/* Header */}
      <div className="neu-card rounded-2xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
          <div>
            <div className="text-xs text-slate-500">
              {job?.title || 'Job'} · Status: <span className="font-semibold text-[#14161A]">{candidate.status}</span> · {candidate.totalExperienceYears} yrs experience
            </div>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-[#14161A]">{candidate.fullName}</h1>
            <p className="mt-1 text-sm text-slate-600">{candidate.headline}</p>
            <div className="mt-3 text-xs text-slate-500">
              {candidate.email || 'No email'} · {candidate.phone || 'No phone'} · {candidate.location || 'Location unspecified'}
            </div>
          </div>
          {ranking && (
            <div className="grid grid-cols-3 gap-5 neu-inset rounded-2xl p-4 shrink-0">
              <div>
                <div className="text-[11px] text-slate-500">Overall</div>
                <div className="font-mono text-2xl font-bold text-[#B38700] tabular-nums">{ranking.overallScore.toFixed(1)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">RRF (k=60)</div>
                <div className="font-mono text-lg font-semibold text-[#14161A] tabular-nums mt-1">{ranking.rrfScore.toFixed(4)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Must-Haves</div>
                <div className="text-sm font-bold capitalize mt-1.5 text-[#14161A]">{ranking.mustHaveStatus}</div>
              </div>
            </div>
          )}
        </div>

        {resume && resume.injectionRiskScore > 0 && (
          <div className="mt-4 p-3.5 rounded-xl bg-amber-50 border border-amber-300/70 text-xs text-amber-900 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
            <div>
              <strong>Prompt injection signal quarantined:</strong> {resume.injectionFlagsJson.join(', ')}. Adversarial instructions inside the resume were treated strictly as untrusted data and excluded from scoring.
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Verbatim Evidence & Extracted Resume */}
        <div className="lg:col-span-7 space-y-6">
          {ranking && (
            <div className="neu-card rounded-2xl p-6">
              <h2 className="font-display text-base font-bold text-[#14161A] mb-4">Decomposed Score Breakdown</h2>
              <div className="space-y-3.5">
                {[
                  { label: 'Technical & Soft Skills', val: ranking.skillsScore },
                  { label: 'Experience Relevance', val: ranking.experienceScore },
                  { label: 'Education Relevance', val: ranking.educationScore },
                  { label: 'Must-Have Qualifications', val: ranking.qualificationsScore },
                  { label: 'Preferred & Certifications', val: ranking.preferredScore },
                ].map((b) => (
                  <div key={b.label} className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-700">{b.label}</span>
                      <span className="font-mono tabular-nums text-[#14161A] font-semibold">{b.val.toFixed(1)} / 100</span>
                    </div>
                    <div className="h-2 w-full neu-inset rounded-full overflow-hidden">
                      <div className="h-full bg-[#eab308] rounded-full" style={{ width: `${Math.min(100, b.val)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-xs text-slate-500">
                BM25: <span className="font-mono">{ranking.bm25Score.toFixed(3)}</span> · Dense: <span className="font-mono">{ranking.denseScore.toFixed(3)}</span> · Rerank: <span className="font-mono">{ranking.rerankScore.toFixed(3)}</span> · Models: <span className="font-mono">{(ranking.modelsUsedJson ?? []).join(', ')}</span>
              </p>

              {(ranking.aiExplanation || (ranking.strengthsJson?.length ?? 0) > 0 || (ranking.weaknessesJson?.length ?? 0) > 0) && (
                <div className="mt-5 pt-5 border-t border-slate-300/50 space-y-4">
                  {ranking.aiExplanation && (
                    <div className="neu-inset rounded-xl p-3.5 text-xs leading-relaxed text-slate-700">
                      <div className="font-semibold text-[#14161A] mb-1">Evidence-Backed Evaluation</div>
                      <p>{ranking.aiExplanation}</p>
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl p-3.5 bg-emerald-50/70 border border-emerald-200/70">
                      <div className="text-xs font-bold text-emerald-800 mb-2">Strengths</div>
                      {(ranking.strengthsJson?.length ?? 0) > 0 ? (
                        <ul className="space-y-1.5 text-xs text-emerald-900 list-disc pl-4">
                          {(ranking.strengthsJson ?? []).map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-500">No verified strengths recorded.</p>
                      )}
                    </div>
                    <div className="rounded-xl p-3.5 bg-amber-50/70 border border-amber-200/70">
                      <div className="text-xs font-bold text-amber-800 mb-2">Weaknesses &amp; Missing Skills</div>
                      {(ranking.weaknessesJson?.length ?? 0) > 0 ? (
                        <ul className="space-y-1.5 text-xs text-amber-900 list-disc pl-4">
                          {(ranking.weaknessesJson ?? []).map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-500">No gaps or missing qualifications flagged.</p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="neu-card rounded-2xl p-6">
            <h2 className="font-display text-base font-bold text-[#14161A] mb-4">Verbatim Evidence Citations</h2>
            <div className="divide-y divide-slate-300/40">
              {evidence.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">No citations recorded yet. Run the pipeline to verify evidence.</p>
              ) : (
                evidence.map((ev) => (
                  <div key={ev.id} className="py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#14161A]">{ev.requirementLabel}</span>
                      <span className={ev.verifiedVerbatim ? 'text-emerald-700 inline-flex items-center gap-1 font-medium' : 'text-slate-500'}>
                        {ev.verifiedVerbatim && <CheckCircle2 className="w-3.5 h-3.5" />}
                        {ev.verifiedVerbatim ? `Verified verbatim · p.${ev.pageNumber} [${ev.startOffset}–${ev.endOffset}]` : ev.matchStatus}
                      </span>
                    </div>
                    {ev.quoteText && (
                      <blockquote className="mt-2 px-3.5 py-2.5 neu-inset rounded-xl text-xs font-mono text-slate-700">
                        “{ev.quoteText}”
                      </blockquote>
                    )}
                    <p className="mt-1.5 text-xs text-slate-500">{ev.rationale}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="neu-card rounded-2xl p-6 space-y-5">
            <div>
              <h2 className="font-display text-base font-bold text-[#14161A] mb-2">Normalized Skills</h2>
              <p className="text-sm text-slate-700 leading-relaxed">
                {skills.map((s) => s.normalizedName).join(' · ') || 'No skills extracted'}
              </p>
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-[#14161A] mb-2">Experience</h2>
              <div className="space-y-3">
                {experience.length === 0 ? (
                  <p className="text-xs text-slate-500">No structured experience blocks parsed.</p>
                ) : (
                  experience.map((e, idx) => (
                    <div key={idx} className="text-xs text-slate-700">
                      <div className="font-bold text-[#14161A]">{e.roleTitle} — {e.employer} (p.{e.pageNumber})</div>
                      <p className="text-slate-600 mt-0.5">{e.summary}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-[#14161A] mb-2">Education</h2>
              <div className="space-y-2 text-xs text-slate-700">
                {education.length === 0 ? (
                  <p className="text-slate-500">{candidate.highestEducation || 'Not specified'}</p>
                ) : (
                  education.map((ed, idx) => (
                    <div key={idx}>{ed.degree} — {ed.institution} {ed.graduationYear ? `(${ed.graduationYear})` : ''}</div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Human-in-the-loop Signed Approval & Source Resume */}
        <div className="lg:col-span-5 space-y-6">
          <form onSubmit={submitDecision} className="neu-card rounded-2xl p-6 space-y-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#14161A]">Signed Human Decision</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                AI recommends only. Every status change, offer recommendation, or rejection requires authenticated human sign-off.
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Decision</label>
              <select value={decision} onChange={(e) => setDecision(e.target.value as typeof decision)} className={`${selectCls} w-full`}>
                <option value="shortlist">Shortlist Candidate</option>
                <option value="hold">Hold Under Review</option>
                <option value="recommend_offer">Recommend for Offer</option>
                <option value="hire">Mark as Hired</option>
                <option value="reject">Reject Candidate</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Written rationale (required)</label>
              <textarea
                required
                minLength={5}
                rows={3}
                value={rationale}
                onChange={(e) => setRationale(e.target.value)}
                placeholder="Document specific rubric evidence supporting your decision..."
                className={`${inputCls} w-full`}
              />
            </div>
            <button type="submit" disabled={saving} className="w-full py-2.5 text-xs font-semibold neu-btn-gold rounded-full cursor-pointer disabled:opacity-60">
              {saving ? 'Signing Decision...' : 'Record Signed Approval'}
            </button>
          </form>

          <div className="neu-card rounded-2xl p-6">
            <h2 className="font-display text-base font-bold text-[#14161A] mb-3">Approval History</h2>
            <div className="divide-y divide-slate-300/40 text-xs">
              {approvals.length === 0 ? (
                <p className="text-slate-500 py-2">No human decisions signed yet.</p>
              ) : (
                approvals.map((a) => (
                  <div key={a.id} className="py-3">
                    <div className="flex justify-between font-semibold text-[#14161A]">
                      <span>{a.newStatus}</span>
                      <span className="font-mono text-[11px] text-[#B38700]">{a.signatureHash.slice(0, 12)}</span>
                    </div>
                    <p className="mt-1 text-slate-600">{a.rationale}</p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {a.approverName || 'Reviewer'} · {new Date(a.createdAt).toLocaleString()}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>

          {resume && (
            <div className="neu-card rounded-2xl p-6">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="font-display text-base font-bold text-[#14161A]">Source Resume Text</h2>
                  <span className="text-[11px] font-mono text-slate-500">{resume.usedOcr ? 'OCR' : 'Text layer'} · {resume.pageCount}p</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleDownloadResume(resume.id, resume.originalFilename)}
                  className="neu-btn-soft inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full cursor-pointer shrink-0"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </button>
              </div>
              <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap text-[11px] font-mono text-slate-700 neu-inset p-3.5 rounded-xl">
                {resume.rawText}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function CandidateComparePage({
  compareIds,
  navigate,
}: {
  compareIds: number[];
  navigate: (route: PageRoute) => void;
}) {
  const [items, setItems] = useState<Array<{ candidate: { id: number; fullName: string; totalExperienceYears: number; status: string; highestEducation: string }; jobTitle: string; ranking: Ranking | null; skills: Array<{ normalizedName: string }> }>>([]);

  useEffect(() => {
    if (compareIds.length === 0) return;
    apiFetch<{ candidates: typeof items }>(`/candidates/compare?ids=${compareIds.join(',')}`).then((res) => setItems(res.candidates));
  }, [compareIds]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
            Candidate <span className="gold-italic font-normal">Comparison</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Side-by-side comparison of decomposed scores, skills, experience, and must-haves.
          </p>
        </div>
        <button onClick={() => navigate('candidates')} className="neu-btn-soft px-4 py-2 text-xs font-semibold rounded-full cursor-pointer">
          Back to Rankings
        </button>
      </div>

      {items.length < 2 ? (
        <div className="p-8 neu-card rounded-2xl text-center text-sm text-slate-600">
          Select at least 2 candidates from the Candidate Rankings table to compare side-by-side.
        </div>
      ) : (
        <div className="neu-card rounded-2xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-300/50 bg-slate-200/35">
                <th className="px-5 py-3.5 text-left text-xs font-semibold text-slate-500 w-44">Criterion</th>
                {items.map((it) => (
                  <th key={it.candidate.id} className="px-5 py-3.5 text-left font-display font-bold text-[#14161A]">
                    {it.candidate.fullName}
                    <div className="text-[11px] font-sans font-normal text-slate-500">{it.jobTitle}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300/40">
              {[
                { label: 'Overall Score', render: (it: (typeof items)[number]) => <span className="font-mono font-bold text-[#B38700] tabular-nums">{it.ranking?.overallScore.toFixed(1) ?? '—'}</span> },
                { label: 'Skills Score', render: (it: (typeof items)[number]) => <span className="font-mono text-[#14161A] tabular-nums">{it.ranking?.skillsScore.toFixed(1) ?? '—'}</span> },
                { label: 'Experience Score', render: (it: (typeof items)[number]) => <span className="font-mono text-[#14161A] tabular-nums">{it.ranking?.experienceScore.toFixed(1) ?? '—'}</span> },
                { label: 'Education Score', render: (it: (typeof items)[number]) => <span className="font-mono text-[#14161A] tabular-nums">{it.ranking?.educationScore.toFixed(1) ?? '—'}</span> },
                { label: 'Must-Have Status', render: (it: (typeof items)[number]) => <span className="capitalize font-semibold text-[#14161A]">{it.ranking?.mustHaveStatus ?? '—'}</span> },
                { label: 'Experience (yrs)', render: (it: (typeof items)[number]) => <span className="font-mono text-[#14161A] tabular-nums">{it.candidate.totalExperienceYears}</span> },
                { label: 'Status', render: (it: (typeof items)[number]) => <span className="text-slate-700">{it.candidate.status}</span> },
                { label: 'Matched Skills', render: (it: (typeof items)[number]) => <span className="text-xs text-slate-700">{it.skills.map((s) => s.normalizedName).join(', ')}</span> },
                { label: 'Missing Reqs', render: (it: (typeof items)[number]) => <span className="text-xs text-red-600">{it.ranking?.missingRequirementsJson.join(', ') || 'None'}</span> },
              ].map((row) => (
                <tr key={row.label}>
                  <td className="px-5 py-3.5 text-xs font-semibold text-slate-500 bg-slate-200/20">{row.label}</td>
                  {items.map((it) => (
                    <td key={`${row.label}-${it.candidate.id}`} className="px-5 py-3.5 align-top">{row.render(it)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
