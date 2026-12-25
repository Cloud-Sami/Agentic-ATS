import React, { useEffect, useRef, useState } from 'react';
import { Upload, RefreshCw, Play, FileText, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { apiFetch, getSessionToken, subscribePipelineStream } from '../lib/api.ts';
import { auth } from '../lib/firebase.ts';
import type { Job, PageRoute, ProcessingJobRow } from '../types/ats.ts';

const selectCls =
  'px-3.5 py-2.5 text-sm neu-inset rounded-xl text-[#14161A] bg-[#E9ECF1] focus:outline-none focus:ring-2 focus:ring-[#FACC15]';

export function ResumeUploadPage({
  selectedJobId,
  navigate,
  onBatchCreated,
}: {
  selectedJobId: number | null;
  navigate: (route: PageRoute) => void;
  onBatchCreated: (batchId: string) => void;
}) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobId, setJobId] = useState<string>(selectedJobId ? String(selectedJobId) : '');
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    apiFetch<{ jobs: Job[] }>('/jobs').then((res) => {
      setJobs(res.jobs);
      if (!jobId && res.jobs[0]) setJobId(String(selectedJobId || res.jobs[0].id));
    });
  }, [selectedJobId]);

  const addFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    const valid: File[] = [];
    const allowed = ['.pdf', '.docx', '.txt', '.md', '.png', '.jpg', '.jpeg'];
    for (const f of Array.from(incoming)) {
      const ext = f.name.slice(f.name.lastIndexOf('.')).toLowerCase();
      if (!allowed.includes(ext)) {
        setError(`Skipped unsupported file: ${f.name}`);
        continue;
      }
      if (f.size > 15 * 1024 * 1024) {
        setError(`Skipped oversized file (>15 MB): ${f.name}`);
        continue;
      }
      valid.push(f);
    }
    setFiles((prev) => [...prev, ...valid].slice(0, 100));
  };

  const handleUpload = async () => {
    if (!jobId || files.length === 0) return;
    setError('');
    setSuccess('');
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('jobId', jobId);
      files.forEach((f) => formData.append('files', f));

      let token = getSessionToken();
      if (!token) {
        await auth.authStateReady();
        token = (await auth.currentUser?.getIdToken()) ?? null;
      }
      const res = await fetch('/api/v1/resumes/upload', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      setSuccess(`Queued ${data.totalQueued} resume(s) in controlled background batch ${data.batchId}.`);
      setFiles([]);
      onBatchCreated(data.batchId);
      navigate('processing');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
          Resume <span className="gold-italic font-normal">Upload</span>
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Upload one resume or up to 100 PDF, DOCX, TXT, or scanned image resumes per batch. Files are validated, SHA-256 deduplicated, parsed with character-offset spans, and queued in controlled batches of 5.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">
          {success}
        </div>
      )}

      <div className="neu-card rounded-2xl p-6 space-y-5">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Target Job Vacancy</label>
          <select value={jobId} onChange={(e) => setJobId(e.target.value)} className={`${selectCls} w-full max-w-lg`}>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title} ({j.companyName || 'Company'})
              </option>
            ))}
          </select>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            addFiles(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          className={`border-2 border-dashed rounded-2xl p-12 text-center cursor-pointer transition-all neu-inset ${
            dragging
              ? 'border-[#FACC15] bg-[#FACC15]/10'
              : 'border-slate-300/80 hover:border-[#FACC15]'
          }`}
        >
          <Upload className="w-7 h-7 text-[#B38700] mx-auto mb-3" />
          <p className="text-sm font-semibold text-[#14161A]">Drop PDF, DOCX, TXT, or scanned image resumes here</p>
          <p className="mt-1 text-xs text-slate-500">Or click to browse · Max 15 MB per file · Up to 100 files per bulk upload</p>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg"
            onChange={(e) => addFiles(e.target.files)}
            className="hidden"
          />
        </div>

        {files.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="font-semibold text-[#14161A] tabular-nums">{files.length} file(s) staged</span>
              <button onClick={() => setFiles([])} className="text-red-600 font-medium hover:underline cursor-pointer">
                Clear all
              </button>
            </div>
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-300/40 neu-inset rounded-xl">
              {files.map((f, idx) => (
                <div key={`${f.name}-${idx}`} className="px-4 py-2.5 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 text-[#B38700] shrink-0" />
                    <span className="truncate text-[#14161A]">{f.name}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-slate-500 tabular-nums">{(f.size / 1024).toFixed(1)} KB</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setFiles((prev) => prev.filter((_, i) => i !== idx));
                      }}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <button onClick={() => navigate('processing')} className="neu-btn-soft px-4 py-2 text-xs font-semibold rounded-full cursor-pointer">
            View Processing Queue
          </button>
          <button
            onClick={handleUpload}
            disabled={uploading || files.length === 0 || !jobId}
            className="neu-btn-gold px-5 py-2 text-xs font-semibold rounded-full disabled:opacity-50 cursor-pointer"
          >
            {uploading ? 'Queueing Batch...' : `Upload & Process ${files.length || ''} Resume(s)`}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ProcessingQueuePage({
  activeBatchId,
  navigate,
}: {
  activeBatchId: string | null;
  navigate: (route: PageRoute) => void;
}) {
  const [rows, setRows] = useState<ProcessingJobRow[]>([]);
  const [summary, setSummary] = useState({ total: 0, completed: 0, processing: 0, pending: 0, failed: 0, duplicate: 0 });
  const [loading, setLoading] = useState(true);

  const load = () => {
    apiFetch<{ jobs: ProcessingJobRow[]; summary: typeof summary }>(
      activeBatchId ? `/processing-jobs?batchId=${encodeURIComponent(activeBatchId)}` : '/processing-jobs',
    )
      .then((res) => {
        setRows(res.jobs);
        setSummary(res.summary);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 2500);
    return () => clearInterval(timer);
  }, [activeBatchId]);

  const retry = async (id: number) => {
    await apiFetch(`/processing-jobs/${id}/retry`, { method: 'POST' });
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
            Processing <span className="gold-italic font-normal">Queue</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Real-time worker queue tracking PDF/DOCX/TXT extraction, OCR fallback, duplicate detection, and retry state.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button onClick={load} className="neu-btn-soft inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-full cursor-pointer">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <button onClick={() => navigate('upload')} className="neu-btn-gold px-4 py-2 text-xs font-semibold rounded-full cursor-pointer">
            Upload More
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        {[
          { label: 'Total', value: summary.total },
          { label: 'Completed', value: summary.completed },
          { label: 'Processing', value: summary.processing },
          { label: 'Pending', value: summary.pending },
          { label: 'Failed / Dup', value: `${summary.failed} / ${summary.duplicate}` },
        ].map((s) => (
          <div key={s.label} className="neu-card rounded-2xl p-4">
            <div className="text-xs text-slate-500">{s.label}</div>
            <div className="mt-1 font-display text-2xl font-extrabold text-[#14161A] tabular-nums">{s.value}</div>
          </div>
        ))}
      </div>

      <div className="neu-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-300/50 bg-slate-200/35 text-left text-xs font-semibold text-slate-500">
                <th className="px-5 py-3.5">File</th>
                <th className="px-5 py-3.5">Job</th>
                <th className="px-5 py-3.5">Stage</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Progress</th>
                <th className="px-5 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300/40">
              {loading ? (
                <tr><td colSpan={6} className="px-5 py-8 text-center text-slate-500">Loading queue...</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={6} className="px-5 py-8 text-center text-slate-500">No queued resume processing jobs yet.</td></tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="hover:bg-white/60 transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-[#14161A]">{r.filename}</div>
                      {r.errorMessage && <div className="text-xs text-red-600 mt-0.5">{r.errorMessage}</div>}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">{r.jobTitle}</td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600">{r.stage}</td>
                    <td className="px-5 py-3.5 capitalize text-xs font-semibold">
                      <span
                        className={
                          r.status === 'completed'
                            ? 'text-emerald-700'
                            : r.status === 'failed'
                              ? 'text-red-600'
                              : 'text-slate-700'
                        }
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-[#14161A]">{r.progressPct}%</td>
                    <td className="px-5 py-3.5 text-right">
                      {r.status === 'failed' && (
                        <button onClick={() => retry(r.id)} className="text-xs font-semibold text-[#B38700] hover:underline cursor-pointer">
                          Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface PipelineRunItem {
  id: number;
  runKey: string;
  jobId: number;
  jobTitle: string;
  status: string;
  currentStage: string;
  iterationCount: number;
  maxIterations: number;
  candidateCount: number;
  activeTier: string;
  freeModeUsed: boolean;
  modelsUsedJson: string[];
  startedAt: string;
}

interface TraceRow {
  id?: number;
  runId?: number;
  runKey?: string;
  agentName: string;
  stage: string;
  status: string;
  tier: string;
  modelId: string;
  toolName?: string;
  latencyMs: number;
  inputSummary: string;
  outputSummary: string;
}

const STAGES = ['plan', 'extract', 'retrieve', 'rerank', 'critic', 'compliance'];

export function AgentPipelinePage({
  selectedJobId,
  activeRunKey,
  onRunStarted,
  navigate,
}: {
  selectedJobId: number | null;
  activeRunKey: string | null;
  onRunStarted: (runKey: string) => void;
  navigate: (route: PageRoute) => void;
}) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobId, setJobId] = useState<string>(selectedJobId ? String(selectedJobId) : '');
  const [runs, setRuns] = useState<PipelineRunItem[]>([]);
  const [traces, setTraces] = useState<TraceRow[]>([]);
  const [selectedRunKey, setSelectedRunKey] = useState<string | null>(activeRunKey);
  const [liveTraces, setLiveTraces] = useState<TraceRow[]>([]);
  const [running, setRunning] = useState(false);

  const loadHistory = async () => {
    const [jRes, pRes] = await Promise.all([
      apiFetch<{ jobs: Job[] }>('/jobs'),
      apiFetch<{ runs: PipelineRunItem[]; traces: TraceRow[] }>('/pipeline-runs'),
    ]);
    setJobs(jRes.jobs);
    if (!jobId && jRes.jobs[0]) setJobId(String(selectedJobId || jRes.jobs[0].id));
    setRuns(pRes.runs);
    setTraces(pRes.traces);
    if (!selectedRunKey && pRes.runs[0]) setSelectedRunKey(pRes.runs[0].runKey);
  };

  useEffect(() => {
    loadHistory();
  }, []);

  useEffect(() => {
    if (!activeRunKey) return;
    setSelectedRunKey(activeRunKey);
    setLiveTraces([]);
    const ctrl = new AbortController();
    subscribePipelineStream(
      activeRunKey,
      (ev) => {
        if (ev.type === 'done') {
          loadHistory();
          setRunning(false);
          return;
        }
        setLiveTraces((prev) => [...prev, ev as unknown as TraceRow]);
      },
      ctrl.signal,
    ).catch(() => {});
    return () => ctrl.abort();
  }, [activeRunKey]);

  const startRun = async () => {
    if (!jobId) return;
    setRunning(true);
    try {
      const res = await apiFetch<{ runKey: string }>(`/jobs/${jobId}/run-pipeline`, { method: 'POST' });
      onRunStarted(res.runKey);
      setSelectedRunKey(res.runKey);
    } finally {
      setTimeout(loadHistory, 800);
    }
  };

  const selectedRun = runs.find((r) => r.runKey === selectedRunKey);
  const displayedTraces =
    activeRunKey === selectedRunKey && liveTraces.length > 0
      ? liveTraces
      : selectedRun
        ? traces.filter((t) => t.runId === selectedRun.id)
        : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
            Agent Pipeline &amp; <span className="gold-italic font-normal">Traces</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Explicit state machine with checkpoints, iteration limits (max 3), verbatim span checks, and SSE trace streaming.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <select value={jobId} onChange={(e) => setJobId(e.target.value)} className={`${selectCls} py-2 text-xs`}>
            {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
          </select>
          <button
            onClick={startRun}
            disabled={running || !jobId}
            className="neu-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" /> {running ? 'Running Pipeline...' : 'Run 7-Stage Pipeline'}
          </button>
          <button onClick={() => navigate('candidates')} className="neu-btn-soft px-4 py-2 text-xs font-semibold rounded-full cursor-pointer">
            View Ranked Shortlist
          </button>
        </div>
      </div>

      {/* Stage Checkpoints */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {STAGES.map((st, idx) => {
          const hit = displayedTraces.find((t) => t.stage === st);
          const isWarn = hit?.status === 'warning';
          const isFail = hit?.status === 'failed';
          return (
            <div
              key={st}
              className={`p-4 rounded-2xl transition-all ${
                hit && !isWarn && !isFail
                  ? 'neu-card-active'
                  : isWarn
                    ? 'neu-card border-amber-400'
                    : isFail
                      ? 'neu-card border-red-400'
                      : 'neu-card opacity-75'
              }`}
            >
              <div className="text-[11px] font-mono text-slate-500">0{idx + 1}. {st}</div>
              <div className="mt-1.5 flex items-center gap-1.5 text-xs font-bold text-[#14161A] capitalize">
                {isWarn ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                ) : isFail ? (
                  <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                ) : hit ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : null}
                <span>{hit ? hit.status : 'waiting'}</span>
              </div>
              {hit && <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">{hit.latencyMs} ms</div>}
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Run History */}
        <div className="lg:col-span-4 neu-card rounded-2xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-300/50 text-xs font-bold text-[#14161A] bg-slate-200/35">
            Execution History
          </div>
          <div className="divide-y divide-slate-300/40 max-h-[460px] overflow-y-auto">
            {runs.map((r) => (
              <button
                key={r.runKey}
                onClick={() => setSelectedRunKey(r.runKey)}
                className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                  selectedRunKey === r.runKey
                    ? 'bg-[#FACC15]/15 border-l-2 border-[#FACC15]'
                    : 'hover:bg-white/60'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-[#14161A]">{r.runKey}</span>
                  <span className="capitalize text-slate-600">{r.status}</span>
                </div>
                <div className="mt-1 text-xs text-slate-700 truncate">{r.jobTitle}</div>
                <div className="mt-1 text-[11px] text-slate-500">
                  {r.candidateCount} candidates · iter {r.iterationCount}/{r.maxIterations} · {r.activeTier}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Trace Details */}
        <div className="lg:col-span-8 neu-card rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-300/50 flex items-center justify-between bg-slate-200/35">
            <span className="text-xs font-bold text-[#14161A]">Agent Execution Trace ({selectedRunKey || '—'})</span>
            <span className="text-xs font-mono text-slate-500">{displayedTraces.length} step(s)</span>
          </div>
          <div className="divide-y divide-slate-300/40 max-h-[460px] overflow-y-auto">
            {displayedTraces.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Select or start a pipeline run to inspect live agent traces.
              </div>
            ) : (
              displayedTraces.map((tr, i) => (
                <div key={`${tr.agentName}-${i}`} className="p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-bold text-[#14161A]">{tr.agentName}</div>
                    <div className="text-xs font-mono text-[#B38700] tabular-nums">
                      {tr.modelId} · {tr.tier} · {tr.latencyMs} ms
                    </div>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500">Input: {tr.inputSummary}</p>
                  <p className="mt-1 text-sm text-slate-700">{tr.outputSummary}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
