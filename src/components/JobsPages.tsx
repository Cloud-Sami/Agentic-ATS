import React, { useEffect, useState } from 'react';
import { Plus, Play, Trash2, Upload, Check, Pencil, Sparkles } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { Company, Job, PageRoute, UserProfile } from '../types/ats.ts';

const inputCls =
  'w-full px-3.5 py-2.5 text-sm neu-inset rounded-xl text-[#14161A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#FACC15]';
const selectCls =
  'w-full px-3.5 py-2.5 text-sm neu-inset rounded-xl text-[#14161A] bg-[#E9ECF1] focus:outline-none focus:ring-2 focus:ring-[#FACC15]';

export function JobsListPage({
  navigate,
  onSelectJob,
  onStartPipeline,
}: {
  navigate: (route: PageRoute) => void;
  onSelectJob: (jobId: number) => void;
  onStartPipeline: (jobId: number) => void;
}) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingJobId, setEditingJobId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<{
    title: string;
    description: string;
    status: string;
    techSkills: string;
    softSkills: string;
    mustHave: string;
    niceToHave: string;
    minimumEducation: string;
    minimumExperienceYears: number;
    requirementsReviewed: boolean;
    weights: { skills: number; experience: number; education: number; qualifications: number; preferred: number };
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [extractingId, setExtractingId] = useState<number | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<{ jobs: Job[] }>('/jobs')
      .then((res) => setJobs(res.jobs))
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load jobs.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const removeJob = async (id: number) => {
    await apiFetch(`/jobs/${id}`, { method: 'DELETE' });
    setConfirmDeleteId(null);
    load();
  };

  const openEdit = (job: Job) => {
    if (editingJobId === job.id) {
      setEditingJobId(null);
      setEditForm(null);
      return;
    }
    setEditingJobId(job.id);
    setEditForm({
      title: job.title,
      description: job.description,
      status: job.status,
      techSkills: job.requiredTechnicalSkills.join(', '),
      softSkills: job.requiredSoftSkills.join(', '),
      mustHave: job.mustHaveRequirements.join('\n'),
      niceToHave: job.niceToHaveRequirements.join('\n'),
      minimumEducation: job.minimumEducation,
      minimumExperienceYears: job.minimumExperienceYears,
      requirementsReviewed: job.requirementsReviewed,
      weights: job.scoringWeightsJson || { skills: 0.35, experience: 0.25, education: 0.1, qualifications: 0.2, preferred: 0.1 },
    });
  };

  const splitList = (txt: string) => txt.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);

  const saveEdit = async (jobId: number) => {
    if (!editForm) return;
    setError('');
    setNotice('');
    setSavingEdit(true);
    try {
      await apiFetch(`/jobs/${jobId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editForm.title,
          description: editForm.description,
          status: editForm.status,
          requiredTechnicalSkills: splitList(editForm.techSkills),
          requiredSoftSkills: splitList(editForm.softSkills),
          mustHaveRequirements: editForm.mustHave.split('\n').map((s) => s.trim()).filter(Boolean),
          niceToHaveRequirements: editForm.niceToHave.split('\n').map((s) => s.trim()).filter(Boolean),
          minimumEducation: editForm.minimumEducation,
          minimumExperienceYears: Number(editForm.minimumExperienceYears),
          requirementsReviewed: editForm.requirementsReviewed,
          scoringWeightsJson: editForm.weights,
        }),
      });
      setNotice('Job vacancy and scoring weights updated.');
      setEditingJobId(null);
      setEditForm(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update job.');
    } finally {
      setSavingEdit(false);
    }
  };

  const rerunExtractor = async (jobId: number) => {
    setError('');
    setExtractingId(jobId);
    try {
      const res = await apiFetch<{
        extracted: {
          requiredTechnicalSkills: string[];
          requiredSoftSkills: string[];
          mustHaveRequirements: string[];
          niceToHaveRequirements: string[];
          minimumEducation: string;
          minimumExperienceYears: number;
        };
      }>(`/jobs/${jobId}/extract-requirements`, { method: 'POST' });
      const ex = res.extracted;
      setEditForm((prev) =>
        prev
          ? {
              ...prev,
              techSkills: ex.requiredTechnicalSkills.join(', '),
              softSkills: ex.requiredSoftSkills.join(', '),
              mustHave: ex.mustHaveRequirements.join('\n'),
              niceToHave: ex.niceToHaveRequirements.join('\n'),
              minimumEducation: ex.minimumEducation || prev.minimumEducation,
              minimumExperienceYears: ex.minimumExperienceYears || prev.minimumExperienceYears,
            }
          : prev,
      );
      setNotice('Requirements re-extracted from description. Review and save changes.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'JD extraction failed.');
    } finally {
      setExtractingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
            Job <span className="gold-italic font-normal">Management</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Review structured requirements, tune scoring weights, upload candidate resumes, and run hybrid ranking pipelines.
          </p>
        </div>
        <button
          onClick={() => navigate('create-job')}
          className="neu-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" /> Create Job
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5">
        {loading ? (
          <div className="h-32 neu-card rounded-2xl animate-pulse" />
        ) : jobs.length === 0 ? (
          <div className="p-10 neu-card rounded-2xl text-center">
            <p className="text-sm text-slate-600">No job vacancies yet.</p>
            <button onClick={() => navigate('create-job')} className="mt-4 neu-btn-gold px-5 py-2 text-xs font-semibold rounded-full cursor-pointer">
              Create First Job
            </button>
          </div>
        ) : (
          jobs.map((job) => (
            <div key={job.id} className="neu-card rounded-2xl p-6 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500">
                    {job.companyName || 'Company'} · {job.department} · {job.workMode} · {job.location} · {job.employmentType} ·{' '}
                    <span className="capitalize font-semibold text-[#14161A]">{job.status}</span>
                  </div>
                  <h2 className="mt-1 font-display text-lg font-bold text-[#14161A]">{job.title}</h2>
                  <p className="mt-2 text-sm text-slate-600 line-clamp-2 max-w-3xl">{job.description}</p>
                  <div className="mt-3 text-xs text-slate-600">
                    <span className="font-semibold text-[#14161A]">Technical skills:</span>{' '}
                    {job.requiredTechnicalSkills.join(' · ') || 'None specified'}
                  </div>
                  <div className="mt-1.5 text-xs text-slate-500">
                    <span className="font-mono tabular-nums font-semibold text-[#B38700]">{job.candidateCount ?? 0}</span> candidates · Min{' '}
                    <span className="font-mono tabular-nums text-[#14161A]">{job.minimumExperienceYears}</span> yrs ·{' '}
                    {job.requirementsReviewed ? 'Requirements reviewed' : 'Pending requirement review'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    onClick={() => openEdit(job)}
                    className="neu-btn-soft inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" /> {editingJobId === job.id ? 'Close' : 'Edit & Weights'}
                  </button>
                  <button
                    onClick={() => {
                      onSelectJob(job.id);
                      navigate('upload');
                    }}
                    className="neu-btn-soft inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" /> Upload CVs
                  </button>
                  <button
                    onClick={() => onStartPipeline(job.id)}
                    className="neu-btn-gold inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" /> Run Pipeline
                  </button>
                  <button
                    onClick={() => {
                      onSelectJob(job.id);
                      navigate('candidates');
                    }}
                    className="px-3 py-2 text-xs font-semibold text-[#B38700] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Rankings
                  </button>
                  {confirmDeleteId === job.id ? (
                    <span className="inline-flex items-center gap-2 text-xs px-2">
                      <button onClick={() => removeJob(job.id)} className="font-semibold text-red-600 hover:underline cursor-pointer">
                        Confirm
                      </button>
                      <button onClick={() => setConfirmDeleteId(null)} className="text-slate-500 hover:text-slate-800 cursor-pointer">
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button
                      onClick={() => setConfirmDeleteId(job.id)}
                      className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                      title="Delete job"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {editingJobId === job.id && editForm && (
                <div className="pt-4 border-t border-slate-300/50 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#14161A]">Edit Job Description, Requirements &amp; Scoring Weights</span>
                    <button
                      type="button"
                      onClick={() => rerunExtractor(job.id)}
                      disabled={extractingId === job.id}
                      className="neu-btn-soft inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full cursor-pointer disabled:opacity-60"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#B38700]" />
                      {extractingId === job.id ? 'Extracting...' : 'Re-run JD Extractor'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Job title</label>
                      <input value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Vacancy status</label>
                      <select value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value })} className={selectCls}>
                        <option value="open">Open</option>
                        <option value="paused">Paused</option>
                        <option value="draft">Draft</option>
                        <option value="closed">Closed</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Job description</label>
                    <textarea rows={3} value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} className={inputCls} />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Technical skills</label>
                      <input value={editForm.techSkills} onChange={(e) => setEditForm({ ...editForm, techSkills: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Soft skills</label>
                      <input value={editForm.softSkills} onChange={(e) => setEditForm({ ...editForm, softSkills: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Must-have requirements (one per line)</label>
                      <textarea rows={3} value={editForm.mustHave} onChange={(e) => setEditForm({ ...editForm, mustHave: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Nice-to-have requirements (one per line)</label>
                      <textarea rows={3} value={editForm.niceToHave} onChange={(e) => setEditForm({ ...editForm, niceToHave: e.target.value })} className={inputCls} />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-2">Configurable Ranking Weights</label>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      {(['skills', 'experience', 'education', 'qualifications', 'preferred'] as const).map((k) => (
                        <div key={k} className="neu-inset rounded-xl p-2.5">
                          <div className="text-[11px] capitalize text-slate-500">{k}</div>
                          <input
                            type="number"
                            step="0.05"
                            min="0"
                            max="1"
                            value={editForm.weights[k]}
                            onChange={(e) =>
                              setEditForm({
                                ...editForm,
                                weights: { ...editForm.weights, [k]: Number(e.target.value) },
                              })
                            }
                            className="mt-1 w-full bg-transparent font-mono text-sm font-bold text-[#14161A] focus:outline-none tabular-nums"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editForm.requirementsReviewed}
                        onChange={(e) => setEditForm({ ...editForm, requirementsReviewed: e.target.checked })}
                        className="accent-[#eab308]"
                      />
                      Mark requirements reviewed and approved
                    </label>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingJobId(null);
                          setEditForm(null);
                        }}
                        className="neu-btn-soft px-4 py-2 text-xs font-semibold rounded-full cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => saveEdit(job.id)}
                        className="neu-btn-gold px-5 py-2 text-xs font-semibold rounded-full cursor-pointer disabled:opacity-60"
                      >
                        {savingEdit ? 'Saving...' : 'Save Changes'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function CreateJobPage({
  user,
  navigate,
  onCreated,
}: {
  user: UserProfile;
  navigate: (route: PageRoute) => void;
  onCreated: (jobId: number) => void;
}) {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState('Engineering');
  const [companyId, setCompanyId] = useState<string>(user.companyId ? String(user.companyId) : '');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('Remote');
  const [workMode, setWorkMode] = useState<'Remote' | 'Hybrid' | 'On-site'>('Remote');
  const [employmentType, setEmploymentType] = useState('Full-time');
  const [deadline, setDeadline] = useState('');
  const [techSkills, setTechSkills] = useState('');
  const [softSkills, setSoftSkills] = useState('');
  const [minEdu, setMinEdu] = useState("Bachelor's degree in Computer Science or related field");
  const [minExp, setMinExp] = useState(3);
  const [certs, setCerts] = useState('');
  const [mustHave, setMustHave] = useState('');
  const [niceToHave, setNiceToHave] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdJob, setCreatedJob] = useState<Job | null>(null);

  useEffect(() => {
    if (user.role === 'admin') {
      apiFetch<{ companies: Company[] }>('/companies').then((r) => {
        setCompanies(r.companies);
        if (!companyId && r.companies[0]) setCompanyId(String(r.companies[0].id));
      });
    }
  }, [user.role]);

  const splitLines = (text: string) =>
    text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ job: Job }>('/jobs', {
        method: 'POST',
        body: JSON.stringify({
          title,
          department,
          companyId: companyId ? Number(companyId) : undefined,
          description,
          location,
          workMode,
          employmentType,
          deadline: deadline || undefined,
          requiredTechnicalSkills: splitLines(techSkills),
          requiredSoftSkills: splitLines(softSkills),
          minimumEducation: minEdu,
          minimumExperienceYears: Number(minExp),
          preferredCertifications: splitLines(certs),
          mustHaveRequirements: mustHave.split('\n').map((s) => s.trim()).filter(Boolean),
          niceToHaveRequirements: niceToHave.split('\n').map((s) => s.trim()).filter(Boolean),
          autoExtract: true,
        }),
      });
      setCreatedJob(res.job);
      setTechSkills(res.job.requiredTechnicalSkills.join(', '));
      setSoftSkills(res.job.requiredSoftSkills.join(', '));
      setMinEdu(res.job.minimumEducation);
      setMinExp(res.job.minimumExperienceYears);
      setMustHave(res.job.mustHaveRequirements.join('\n'));
      setNiceToHave(res.job.niceToHaveRequirements.join('\n'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create job.');
    } finally {
      setSubmitting(false);
    }
  };

  const confirmReviewed = async () => {
    if (!createdJob) return;
    setSubmitting(true);
    try {
      await apiFetch(`/jobs/${createdJob.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          requiredTechnicalSkills: splitLines(techSkills),
          requiredSoftSkills: splitLines(softSkills),
          minimumEducation: minEdu,
          minimumExperienceYears: Number(minExp),
          mustHaveRequirements: mustHave.split('\n').map((s) => s.trim()).filter(Boolean),
          niceToHaveRequirements: niceToHave.split('\n').map((s) => s.trim()).filter(Boolean),
          requirementsReviewed: true,
        }),
      });
      onCreated(createdJob.id);
      navigate('upload');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm requirements.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
          {createdJob ? (
            <>Review Extracted <span className="gold-italic font-normal">Requirements</span></>
          ) : (
            <>Create Job <span className="gold-italic font-normal">Vacancy</span></>
          )}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {createdJob
            ? 'The JD Extractor Agent extracted structured requirements below. Edit any field before approving for candidate evaluation.'
            : 'Enter the job details. The JD Extractor Agent will automatically normalize skills and extract must-have criteria.'}
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {createdJob ? (
        <div className="neu-card rounded-2xl p-6 space-y-4">
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>Draft vacancy saved: <strong>{createdJob.title}</strong>. Review extracted fields below and approve to upload resumes.</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Required technical skills (comma-separated)</label>
              <textarea rows={3} value={techSkills} onChange={(e) => setTechSkills(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Required soft skills (comma-separated)</label>
              <textarea rows={3} value={softSkills} onChange={(e) => setSoftSkills(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Minimum education</label>
              <input value={minEdu} onChange={(e) => setMinEdu(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Minimum experience (years)</label>
              <input type="number" min={0} max={25} value={minExp} onChange={(e) => setMinExp(Number(e.target.value))} className={`${inputCls} tabular-nums`} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Must-have requirements (one per line)</label>
              <textarea rows={4} value={mustHave} onChange={(e) => setMustHave(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nice-to-have requirements (one per line)</label>
              <textarea rows={4} value={niceToHave} onChange={(e) => setNiceToHave(e.target.value)} className={inputCls} />
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button onClick={() => navigate('jobs')} className="neu-btn-soft px-4 py-2 text-xs font-semibold rounded-full cursor-pointer">
              Save for Later
            </button>
            <button onClick={confirmReviewed} disabled={submitting} className="neu-btn-gold px-5 py-2 text-xs font-semibold rounded-full cursor-pointer">
              Approve Requirements &amp; Upload Resumes
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="neu-card rounded-2xl p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Job title *</label>
              <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Staff Backend Engineer" className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Department</label>
              <input value={department} onChange={(e) => setDepartment(e.target.value)} className={inputCls} />
            </div>
            {user.role === 'admin' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Company *</label>
                <select required value={companyId} onChange={(e) => setCompanyId(e.target.value)} className={selectCls}>
                  {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Employment type</label>
              <select value={employmentType} onChange={(e) => setEmploymentType(e.target.value)} className={selectCls}>
                <option>Full-time</option>
                <option>Part-time</option>
                <option>Contract</option>
                <option>Internship</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Location</label>
              <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Bengaluru / Remote" className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Work mode</label>
              <select value={workMode} onChange={(e) => setWorkMode(e.target.value as 'Remote' | 'Hybrid' | 'On-site')} className={selectCls}>
                <option value="Remote">Remote</option>
                <option value="Hybrid">Hybrid</option>
                <option value="On-site">On-site</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Application deadline</label>
              <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Preferred certifications</label>
              <input value={certs} onChange={(e) => setCerts(e.target.value)} placeholder="AWS Certified, CKA" className={inputCls} />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Job description *</label>
            <textarea
              required
              minLength={20}
              rows={6}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Paste full job description. Leave skill fields blank to let the JD Extractor Agent populate them automatically."
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Technical skills (optional override)</label>
              <input value={techSkills} onChange={(e) => setTechSkills(e.target.value)} placeholder="Python, PostgreSQL, Docker" className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Soft skills (optional override)</label>
              <input value={softSkills} onChange={(e) => setSoftSkills(e.target.value)} placeholder="Leadership, Communication" className={inputCls} />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => navigate('jobs')} className="neu-btn-soft px-4 py-2 text-xs font-semibold rounded-full cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="neu-btn-gold px-5 py-2 text-xs font-semibold rounded-full cursor-pointer disabled:opacity-60">
              {submitting ? 'Extracting Requirements...' : 'Create & Extract Requirements'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
