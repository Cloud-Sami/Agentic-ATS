import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Trash2, Pencil, Shield, Users, Building2, UserPlus } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { Company, PageRoute, UserProfile } from '../types/ats.ts';

const inputCls =
  'w-full px-3.5 py-2.5 text-sm neu-inset rounded-xl text-[#14161A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#FACC15] transition-shadow';
const selectCls =
  'w-full px-3.5 py-2.5 text-sm neu-inset rounded-xl text-[#14161A] bg-[#E9ECF1] focus:outline-none focus:ring-2 focus:ring-[#FACC15] transition-shadow';

const PERMISSION_OPTIONS = [
  'jobs.manage_own',
  'resumes.upload',
  'pipeline.run',
  'candidates.approve',
  'candidates.delete',
  'interviews.manage',
  'models.manage',
];

const panelAnim = {
  initial: { opacity: 0, y: -10, scale: 0.99 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -8, scale: 0.99 },
  transition: { duration: 0.22, ease: [0.16, 1, 0.3, 1] as const },
};

export function CompaniesPage({
  user,
  navigate,
}: {
  user: UserProfile;
  navigate?: (route: PageRoute) => void;
}) {
  const [rows, setRows] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [quickAddFor, setQuickAddFor] = useState<Company | null>(null);
  const [recruiterForm, setRecruiterForm] = useState({
    fullName: '',
    email: '',
    password: '',
    title: 'Recruiter',
  });
  const [form, setForm] = useState({ name: '', industry: 'Technology', location: '', website: '', retentionDays: 365 });

  const load = () => {
    setLoading(true);
    apiFetch<{ companies: Company[] }>('/companies')
      .then((res) => setRows(res.companies))
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load organizations.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/companies', { method: 'POST', body: JSON.stringify(form) });
      setForm({ name: '', industry: 'Technology', location: '', website: '', retentionDays: 365 });
      setShowCreate(false);
      setNotice('Organization created successfully.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed.');
    }
  };

  const handleQuickAddRecruiter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickAddFor) return;
    setError('');
    setNotice('');
    try {
      await apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify({
          ...recruiterForm,
          role: 'recruiter',
          companyId: quickAddFor.id,
        }),
      });
      setNotice(`Recruiter ${recruiterForm.fullName} added to ${quickAddFor.name}.`);
      setRecruiterForm({ fullName: '', email: '', password: '', title: 'Recruiter' });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add recruiter.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCompany) return;
    setError('');
    setNotice('');
    try {
      await apiFetch(`/companies/${editingCompany.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editingCompany.name,
          industry: editingCompany.industry,
          location: editingCompany.location,
          website: editingCompany.website,
          description: editingCompany.description,
          retentionDays: Number(editingCompany.retentionDays),
        }),
      });
      setEditingCompany(null);
      setNotice('Organization profile updated.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const toggleStatus = async (c: Company) => {
    const next = c.status === 'active' ? 'suspended' : 'active';
    await apiFetch(`/companies/${c.id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) });
    setNotice(`${c.name} marked ${next}.`);
    load();
  };

  const removeCompany = async (id: number) => {
    setError('');
    try {
      await apiFetch(`/companies/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setNotice('Organization deleted.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete organization.');
    }
  };

  const isAdmin = user.role === 'admin';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
            Organizations <span className="gold-italic font-normal">&amp; Companies</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Create organizations and assign multiple recruiters to each company workspace.
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2.5">
            {navigate && (
              <button
                onClick={() => navigate('users')}
                className="neu-btn-soft inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" /> Manage Recruiters
              </button>
            )}
            <button
              onClick={() => {
                setShowCreate((v) => !v);
                setQuickAddFor(null);
                setEditingCompany(null);
              }}
              className="neu-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-full whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Organization
            </button>
          </div>
        )}
      </div>

      <AnimatePresence>
        {error && (
          <motion.div
            key="org-err"
            {...panelAnim}
            className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700"
          >
            {error}
          </motion.div>
        )}
        {notice && (
          <motion.div
            key="org-notice"
            {...panelAnim}
            className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800"
          >
            {notice}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showCreate && isAdmin && (
          <motion.form
            key="create-org-form"
            {...panelAnim}
            onSubmit={handleCreate}
            className="neu-card rounded-2xl p-6 grid grid-cols-1 md:grid-cols-2 gap-4"
          >
            <div className="md:col-span-2 flex items-center gap-2 text-sm font-bold text-[#14161A]">
              <Building2 className="w-4 h-4 text-[#B38700]" />
              New Organization
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Organization name *</label>
              <input required placeholder="Acme Talent Inc." value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Industry</label>
              <input value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Location</label>
              <input placeholder="Karachi / Remote" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Retention policy (days)</label>
              <input
                type="number"
                min={30}
                max={3650}
                value={form.retentionDays}
                onChange={(e) => setForm({ ...form, retentionDays: Number(e.target.value) })}
                className={`${inputCls} tabular-nums`}
              />
            </div>
            <div className="md:col-span-2 flex justify-end gap-2.5 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="neu-btn-soft px-4 py-2 text-xs font-semibold rounded-full cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="neu-btn-gold px-5 py-2 text-xs font-bold rounded-full cursor-pointer">
                Create Organization
              </button>
            </div>
          </motion.form>
        )}

        {quickAddFor && isAdmin && (
          <motion.form
            key="quick-add-recruiter"
            {...panelAnim}
            onSubmit={handleQuickAddRecruiter}
            className="neu-card-active rounded-2xl p-6 grid grid-cols-1 md:grid-cols-2 gap-4"
          >
            <div className="md:col-span-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[#14161A]">
                <UserPlus className="w-4 h-4 text-[#B38700]" />
                Add Recruiter to {quickAddFor.name}
              </div>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                Currently {quickAddFor.recruiterCount ?? 0} assigned
              </span>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Full name *</label>
              <input required placeholder="Sara Khan" value={recruiterForm.fullName} onChange={(e) => setRecruiterForm({ ...recruiterForm, fullName: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Work email *</label>
              <input required type="email" placeholder="sara@company.com" value={recruiterForm.email} onChange={(e) => setRecruiterForm({ ...recruiterForm, email: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Temporary password (min 8 chars) *</label>
              <input required type="password" minLength={8} value={recruiterForm.password} onChange={(e) => setRecruiterForm({ ...recruiterForm, password: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Job title</label>
              <input value={recruiterForm.title} onChange={(e) => setRecruiterForm({ ...recruiterForm, title: e.target.value })} className={inputCls} />
            </div>
            <div className="md:col-span-2 flex justify-end gap-2.5 pt-2">
              <button type="button" onClick={() => setQuickAddFor(null)} className="neu-btn-soft px-4 py-2 text-xs font-semibold rounded-full cursor-pointer">
                Done
              </button>
              <button type="submit" className="neu-btn-gold px-5 py-2 text-xs font-bold rounded-full cursor-pointer">
                Add Recruiter to Org
              </button>
            </div>
          </motion.form>
        )}

        {editingCompany && (
          <motion.form
            key="edit-org-form"
            {...panelAnim}
            onSubmit={handleSaveEdit}
            className="neu-card rounded-2xl p-6 grid grid-cols-1 md:grid-cols-2 gap-4"
          >
            <div className="md:col-span-2 text-sm font-bold text-[#14161A]">
              Editing Organization: {editingCompany.name}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Organization name</label>
              <input required value={editingCompany.name} onChange={(e) => setEditingCompany({ ...editingCompany, name: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Industry</label>
              <input value={editingCompany.industry} onChange={(e) => setEditingCompany({ ...editingCompany, industry: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Location</label>
              <input value={editingCompany.location} onChange={(e) => setEditingCompany({ ...editingCompany, location: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Website</label>
              <input value={editingCompany.website} onChange={(e) => setEditingCompany({ ...editingCompany, website: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Retention policy (days)</label>
              <input
                type="number"
                min={30}
                max={3650}
                value={editingCompany.retentionDays}
                onChange={(e) => setEditingCompany({ ...editingCompany, retentionDays: Number(e.target.value) })}
                className={`${inputCls} tabular-nums`}
              />
            </div>
            <div className="md:col-span-2 flex justify-end gap-2.5 pt-2">
              <button type="button" onClick={() => setEditingCompany(null)} className="neu-btn-soft px-4 py-2 text-xs font-semibold rounded-full cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="neu-btn-gold px-5 py-2 text-xs font-bold rounded-full cursor-pointer">
                Save Changes
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      <div className="neu-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-300/50 bg-slate-200/40 text-left text-xs font-semibold text-slate-500">
                <th className="px-6 py-3.5">Organization</th>
                <th className="px-6 py-3.5">Industry</th>
                <th className="px-6 py-3.5">Location</th>
                <th className="px-6 py-3.5 text-right">Recruiters</th>
                <th className="px-6 py-3.5 text-right">Retention</th>
                <th className="px-6 py-3.5">Status</th>
                {isAdmin && <th className="px-6 py-3.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300/40">
              {loading ? (
                <tr><td colSpan={7} className="px-6 py-8 text-center text-slate-500">Loading organizations...</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} className="px-6 py-8 text-center text-slate-500">No organizations yet. Click &ldquo;Add Organization&rdquo; to create one.</td></tr>
              ) : (
                rows.map((c) => (
                  <tr key={c.id} className="hover:bg-white/70 transition-colors">
                    <td className="px-6 py-3.5">
                      <div className="font-semibold text-[#14161A]">{c.name}</div>
                      <div className="text-xs font-mono text-slate-500">{c.slug}</div>
                    </td>
                    <td className="px-6 py-3.5 text-slate-600">{c.industry}</td>
                    <td className="px-6 py-3.5 text-slate-600">{c.location || '—'}</td>
                    <td className="px-6 py-3.5 text-right font-mono tabular-nums text-[#14161A]">
                      <span className="font-semibold">{c.recruiterCount ?? 0}</span>
                      <span className="text-slate-400 text-xs"> ({c.activeRecruiterCount ?? 0} active)</span>
                    </td>
                    <td className="px-6 py-3.5 text-right font-mono tabular-nums text-[#14161A]">{c.retentionDays}d</td>
                    <td className="px-6 py-3.5 capitalize font-medium text-slate-700">
                      <span className={c.status === 'active' ? 'text-emerald-700' : 'text-amber-700'}>{c.status}</span>
                    </td>
                    {isAdmin && (
                      <td className="px-6 py-3.5 text-right">
                        <div className="inline-flex items-center gap-3 whitespace-nowrap">
                          <button
                            onClick={() => {
                              setQuickAddFor(c);
                              setShowCreate(false);
                              setEditingCompany(null);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#9A7200] hover:underline cursor-pointer"
                          >
                            <UserPlus className="w-3.5 h-3.5" /> Add Recruiter
                          </button>
                          <button
                            onClick={() => {
                              setEditingCompany({ ...c });
                              setQuickAddFor(null);
                              setShowCreate(false);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#14161A] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" /> Edit
                          </button>
                          <button
                            onClick={() => toggleStatus(c)}
                            className="text-xs font-semibold text-slate-600 hover:text-[#14161A] cursor-pointer"
                          >
                            {c.status === 'active' ? 'Suspend' : 'Activate'}
                          </button>
                          {confirmDeleteId === c.id ? (
                            <span className="inline-flex items-center gap-2 text-xs">
                              <button onClick={() => removeCompany(c.id)} className="font-semibold text-red-600 hover:underline cursor-pointer">
                                Confirm
                              </button>
                              <button onClick={() => setConfirmDeleteId(null)} className="text-slate-500 hover:text-slate-800 cursor-pointer">
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              onClick={() => setConfirmDeleteId(c.id)}
                              className="text-slate-400 hover:text-red-600 cursor-pointer"
                              title="Delete organization"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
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

interface TeamRow {
  id: number;
  email: string;
  fullName: string;
  title: string;
  isActive: boolean;
  companyId: number | null;
  companyName: string | null;
  role: 'admin' | 'recruiter';
  roleLabel: string;
  permissionsJson?: string[];
  lastLoginAt: string | null;
}

export function UsersPage({ user }: { user: UserProfile }) {
  const [rows, setRows] = useState<TeamRow[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [orgFilter, setOrgFilter] = useState<string>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [editingUser, setEditingUser] = useState<{
    id: number;
    fullName: string;
    email: string;
    title: string;
    role: 'admin' | 'recruiter';
    companyId: string;
    permissions: string[];
  } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    password: '',
    title: 'Recruiter',
    role: 'recruiter' as 'admin' | 'recruiter',
    companyId: '',
  });

  const load = () => {
    apiFetch<{ users: TeamRow[] }>('/users')
      .then((res) => setRows(res.users))
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load accounts.'));
    apiFetch<{ companies: Company[] }>('/companies')
      .then((res) => {
        setCompanies(res.companies);
        setForm((prev) => (prev.companyId ? prev : { ...prev, companyId: res.companies[0] ? String(res.companies[0].id) : '' }));
      })
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          companyId: form.companyId ? Number(form.companyId) : user.companyId,
        }),
      });
      setForm((prev) => ({ ...prev, fullName: '', email: '', password: '', title: 'Recruiter' }));
      setShowAdd(false);
      setNotice('Account created and assigned to organization.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create account.');
    }
  };

  const toggleActive = async (u: TeamRow) => {
    setError('');
    try {
      await apiFetch(`/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !u.isActive }) });
      setNotice(`${u.fullName} ${u.isActive ? 'deactivated' : 'activated'}.`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change account status.');
    }
  };

  const saveEdit = async () => {
    if (!editingUser) return;
    setError('');
    setNotice('');
    try {
      await apiFetch(`/users/${editingUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editingUser.fullName,
          email: editingUser.email,
          title: editingUser.title,
          role: editingUser.role,
          companyId: editingUser.companyId ? Number(editingUser.companyId) : null,
          permissions: editingUser.permissions,
        }),
      });
      setEditingUser(null);
      setNotice('Account updated.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update account.');
    }
  };

  const deleteUser = async (id: number) => {
    setError('');
    setNotice('');
    try {
      await apiFetch(`/users/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setNotice('Account deleted.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete account.');
    }
  };

  const togglePerm = (perm: string) => {
    setEditingUser((prev) => {
      if (!prev) return prev;
      const next = prev.permissions.includes(perm)
        ? prev.permissions.filter((p) => p !== perm)
        : [...prev.permissions, perm];
      return { ...prev, permissions: next };
    });
  };

  const visibleRows =
    orgFilter === 'all' ? rows : rows.filter((u) => String(u.companyId ?? '') === orgFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14161A]">
            Recruiters <span className="gold-italic font-normal">&amp; Admins</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Assign multiple recruiters to any single organization. Only Admin-created accounts can sign in.
          </p>
        </div>
        <button
          onClick={() => {
            setShowAdd((v) => !v);
            setEditingUser(null);
          }}
          className="neu-btn-gold inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-full whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" /> Add Recruiter / Admin
        </button>
      </div>

      {/* Organization Filter Bar */}
      {companies.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOrgFilter('all')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all cursor-pointer ${
              orgFilter === 'all' ? 'neu-card-active text-[#14161A]' : 'neu-btn-soft text-slate-600'
            }`}
          >
            All Organizations ({rows.length})
          </button>
          {companies.map((c) => {
            const count = rows.filter((u) => u.companyId === c.id).length;
            const active = orgFilter === String(c.id);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setOrgFilter(String(c.id))}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all cursor-pointer ${
                  active ? 'neu-card-active text-[#14161A]' : 'neu-btn-soft text-slate-600'
                }`}
              >
                {c.name} ({count})
              </button>
            );
          })}
        </div>
      )}

      <AnimatePresence>
        {error && (
          <motion.div key="usr-err" {...panelAnim} className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </motion.div>
        )}
        {notice && (
          <motion.div key="usr-notice" {...panelAnim} className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
            {notice}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showAdd && (
          <motion.form
            key="add-user-form"
            {...panelAnim}
            onSubmit={handleAdd}
            className="neu-card rounded-2xl p-6 grid grid-cols-1 md:grid-cols-2 gap-4"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Full name *</label>
              <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Work email *</label>
              <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Temporary password (min 8 chars) *</label>
              <input required type="password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Role</label>
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as 'admin' | 'recruiter' })} className={selectCls}>
                <option value="recruiter">Recruiter</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Job title</label>
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Assign to Organization *</label>
              <select required value={form.companyId} onChange={(e) => setForm({ ...form, companyId: e.target.value })} className={selectCls}>
                <option value="">Select organization</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="md:col-span-2 flex justify-end gap-2.5 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="neu-btn-soft px-4 py-2 text-xs font-semibold rounded-full cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="neu-btn-gold px-5 py-2 text-xs font-bold rounded-full cursor-pointer">
                Create Account
              </button>
            </div>
          </motion.form>
        )}

        {editingUser && (
          <motion.div
            key="edit-user-form"
            {...panelAnim}
            className="neu-card rounded-2xl p-6 space-y-4"
          >
            <div className="text-sm font-bold text-[#14161A] inline-flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-[#B38700]" />
              Edit Account: {editingUser.fullName}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Full name</label>
                <input value={editingUser.fullName} onChange={(e) => setEditingUser({ ...editingUser, fullName: e.target.value })} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email</label>
                <input type="email" value={editingUser.email} onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Job title</label>
                <input value={editingUser.title} onChange={(e) => setEditingUser({ ...editingUser, title: e.target.value })} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Role</label>
                <select
                  value={editingUser.role}
                  onChange={(e) => setEditingUser({ ...editingUser, role: e.target.value as 'admin' | 'recruiter' })}
                  className={selectCls}
                >
                  <option value="recruiter">Recruiter</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Organization assignment</label>
                <select
                  value={editingUser.companyId}
                  onChange={(e) => setEditingUser({ ...editingUser, companyId: e.target.value })}
                  className={selectCls}
                >
                  <option value="">No organization</option>
                  {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            </div>
            {editingUser.role === 'recruiter' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {PERMISSION_OPTIONS.map((perm) => (
                  <label key={perm} className="neu-inset rounded-xl px-3 py-2.5 flex items-center gap-2 text-xs font-mono text-[#14161A] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingUser.permissions.includes(perm)}
                      onChange={() => togglePerm(perm)}
                      className="accent-[#eab308]"
                    />
                    <span>{perm}</span>
                  </label>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2.5 pt-1">
              <button type="button" onClick={() => setEditingUser(null)} className="neu-btn-soft px-4 py-2 text-xs font-semibold rounded-full cursor-pointer">
                Cancel
              </button>
              <button type="button" onClick={saveEdit} className="neu-btn-gold px-5 py-2 text-xs font-bold rounded-full cursor-pointer">
                Save Changes
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="neu-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-300/50 bg-slate-200/40 text-left text-xs font-semibold text-slate-500">
                <th className="px-6 py-3.5">User</th>
                <th className="px-6 py-3.5">Role</th>
                <th className="px-6 py-3.5">Organization</th>
                <th className="px-6 py-3.5">Status</th>
                <th className="px-6 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300/40">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-slate-500">
                    No accounts assigned to this organization yet.
                  </td>
                </tr>
              ) : (
                visibleRows.map((u) => (
                  <tr key={u.id} className="hover:bg-white/70 transition-colors">
                    <td className="px-6 py-3.5">
                      <div className="font-semibold text-[#14161A]">{u.fullName}</div>
                      <div className="text-xs text-slate-500">{u.email}</div>
                    </td>
                    <td className="px-6 py-3.5 text-slate-700">{u.roleLabel}</td>
                    <td className="px-6 py-3.5 text-slate-600">{u.companyName || 'Unassigned'}</td>
                    <td className="px-6 py-3.5">
                      <span className={u.isActive ? 'text-emerald-700 font-medium' : 'text-red-600 font-medium'}>
                        {u.isActive ? 'Active' : 'Deactivated'}
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      <div className="inline-flex items-center gap-3 whitespace-nowrap">
                        <button
                          onClick={() =>
                            setEditingUser({
                              id: u.id,
                              fullName: u.fullName,
                              email: u.email,
                              title: u.title,
                              role: u.role,
                              companyId: u.companyId ? String(u.companyId) : '',
                              permissions: Array.isArray(u.permissionsJson) ? u.permissionsJson : [],
                            })
                          }
                          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#14161A] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" /> Edit
                        </button>
                        {u.id !== user.id && (
                          <>
                            <button
                              onClick={() => toggleActive(u)}
                              className="text-xs font-semibold text-[#9A7200] hover:underline cursor-pointer"
                            >
                              {u.isActive ? 'Deactivate' : 'Activate'}
                            </button>
                            {confirmDeleteId === u.id ? (
                              <span className="inline-flex items-center gap-2 text-xs">
                                <button onClick={() => deleteUser(u.id)} className="font-semibold text-red-600 hover:underline cursor-pointer">
                                  Confirm
                                </button>
                                <button onClick={() => setConfirmDeleteId(null)} className="text-slate-500 cursor-pointer">
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                onClick={() => setConfirmDeleteId(u.id)}
                                className="text-slate-400 hover:text-red-600 cursor-pointer"
                                title="Delete account"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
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
