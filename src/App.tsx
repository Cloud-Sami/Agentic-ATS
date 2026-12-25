import React, { useEffect, useState } from 'react';
import { MotionConfig, motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard,
  Building2,
  Users,
  ShieldCheck,
  Briefcase,
  Upload,
  ListChecks,
  Cpu,
  UserCheck,
  Columns3,
  Calendar,
  Database,
  BarChart3,
  ScrollText,
  Settings,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { apiFetch, getSessionToken, setSessionToken } from './lib/api.ts';
import type { PageRoute, UserProfile } from './types/ats.ts';
import { PublicPages, ShortlistLogoMark } from './components/PublicPages.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { CompaniesPage, UsersPage } from './components/AdminPages.tsx';
import { RolesManagementPage, UnauthorizedPage } from './components/AdminExtrasPages.tsx';
import { CreateJobPage, JobsListPage } from './components/JobsPages.tsx';
import { AgentPipelinePage, ProcessingQueuePage, ResumeUploadPage } from './components/ResumesAndPipelinePages.tsx';
import { CandidateComparePage, CandidateProfilePage, CandidatesRankingPage } from './components/CandidatesPages.tsx';
import { AuditLogsPage, EvaluationPage, InterviewsPage, ModelRegistryPage, SettingsPage } from './components/OperationsPages.tsx';

interface NavItem {
  id: PageRoute;
  label: string;
  icon: React.FC<{ className?: string }>;
  group: string;
}

// Admin is strictly limited to Organizations, Recruiters, Roles, Audit Logs, and System Settings
const ADMIN_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Overview' },
  { id: 'companies', label: 'Organizations', icon: Building2, group: 'Administration' },
  { id: 'users', label: 'Recruiters & Admins', icon: Users, group: 'Administration' },
  { id: 'roles', label: 'Role Management', icon: ShieldCheck, group: 'Administration' },
  { id: 'audit', label: 'Audit Logs', icon: ScrollText, group: 'Governance' },
  { id: 'settings', label: 'System Settings', icon: Settings, group: 'Governance' },
];

// All recruitment, editing/weights, CV uploads, AI screening, rankings, shortlisting, interviews, reports & model registry belong strictly to Recruiter
const RECRUITER_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Workspace' },
  { id: 'jobs', label: 'Jobs & Weights', icon: Briefcase, group: 'Recruitment' },
  { id: 'upload', label: 'Upload CVs', icon: Upload, group: 'Recruitment' },
  { id: 'processing', label: 'CV Management', icon: ListChecks, group: 'Recruitment' },
  { id: 'pipeline', label: 'AI Screening', icon: Cpu, group: 'Recruitment' },
  { id: 'candidates', label: 'Candidates & Rankings', icon: UserCheck, group: 'Recruitment' },
  { id: 'compare', label: 'Shortlisting', icon: Columns3, group: 'Recruitment' },
  { id: 'interviews', label: 'Interviews', icon: Calendar, group: 'Scheduling' },
  { id: 'evaluation', label: 'Evaluation & Reports', icon: BarChart3, group: 'Insights' },
  { id: 'models', label: 'Model Registry', icon: Database, group: 'Insights' },
];

const ADMIN_ALLOWED_ROUTES = new Set<PageRoute>([
  'dashboard', 'companies', 'users', 'roles', 'audit', 'settings',
]);

const RECRUITER_ALLOWED_ROUTES = new Set<PageRoute>([
  'dashboard', 'jobs', 'create-job', 'upload', 'processing', 'pipeline',
  'candidates', 'candidate-detail', 'compare', 'interviews', 'models', 'evaluation',
]);

function isPublicRoute(r: PageRoute): r is 'landing' | 'login' | 'admin-login' | 'recruiter-login' | 'forgot' {
  return r === 'landing' || r === 'login' || r === 'admin-login' || r === 'recruiter-login' || r === 'forgot';
}

function getUrlForRoute(route: PageRoute, role: UserProfile['role'] | null): string {
  if (route === 'landing') return '/';
  if (route === 'login') return '/login';
  if (route === 'admin-login') return '/admin/login';
  if (route === 'recruiter-login') return '/recruiter/login';
  if (route === 'forgot') return '/forgot-password';
  if (route === 'unauthorized') return '/unauthorized';
  const prefix = role === 'recruiter' ? '/recruiter' : '/admin';
  return `${prefix}/${route}`;
}

function parseRouteFromLocation(): PageRoute {
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
  const hash = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();

  const exactMap: Record<string, PageRoute> = {
    '/': 'landing',
    '/login': 'login',
    '/admin/login': 'admin-login',
    '/recruiter/login': 'recruiter-login',
    '/forgot-password': 'forgot',
    '/forgot': 'forgot',
    '/unauthorized': 'unauthorized',
    '/admin/dashboard': 'dashboard',
    '/admin/companies': 'companies',
    '/admin/users': 'users',
    '/admin/recruiters': 'users',
    '/admin/roles': 'roles',
    '/admin/audit': 'audit',
    '/admin/settings': 'settings',
    // Recruiter-only pages accessed under /admin/* show Access Denied
    '/admin/jobs': 'jobs',
    '/admin/create-job': 'create-job',
    '/admin/upload': 'upload',
    '/admin/processing': 'processing',
    '/admin/pipeline': 'pipeline',
    '/admin/candidates': 'candidates',
    '/admin/candidate-detail': 'candidate-detail',
    '/admin/compare': 'compare',
    '/admin/interviews': 'interviews',
    '/admin/models': 'models',
    '/admin/evaluation': 'evaluation',
    '/recruiter/dashboard': 'dashboard',
    '/recruiter/jobs': 'jobs',
    '/recruiter/create-job': 'create-job',
    '/recruiter/upload': 'upload',
    '/recruiter/processing': 'processing',
    '/recruiter/pipeline': 'pipeline',
    '/recruiter/candidates': 'candidates',
    '/recruiter/candidate-detail': 'candidate-detail',
    '/recruiter/compare': 'compare',
    '/recruiter/interviews': 'interviews',
    '/recruiter/models': 'models',
    '/recruiter/evaluation': 'evaluation',
    // Admin-only routes accessed under /recruiter/* show Access Denied
    '/recruiter/companies': 'companies',
    '/recruiter/users': 'users',
    '/recruiter/roles': 'roles',
    '/recruiter/settings': 'settings',
    '/recruiter/audit': 'audit',
  };

  if (exactMap[path]) return exactMap[path];
  if (path === '/admin' || path === '/recruiter') return 'dashboard';

  const hashMap: Record<string, PageRoute> = {
    landing: 'landing',
    login: 'login',
    forgot: 'forgot',
    dashboard: 'dashboard',
    companies: 'companies',
    users: 'users',
    roles: 'roles',
    jobs: 'jobs',
    'create-job': 'create-job',
    upload: 'upload',
    processing: 'processing',
    pipeline: 'pipeline',
    candidates: 'candidates',
    'candidate-detail': 'candidate-detail',
    compare: 'compare',
    interviews: 'interviews',
    models: 'models',
    evaluation: 'evaluation',
    audit: 'audit',
    settings: 'settings',
  };
  if (hash && hashMap[hash]) return hashMap[hash];

  return 'landing';
}

function isRouteAuthorizedForRole(route: PageRoute, role: UserProfile['role']): boolean {
  return role === 'admin' ? ADMIN_ALLOWED_ROUTES.has(route) : RECRUITER_ALLOWED_ROUTES.has(route);
}

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [route, setRoute] = useState<PageRoute>(() => parseRouteFromLocation());
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [activeRunKey, setActiveRunKey] = useState<string | null>(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState<number | null>(null);
  const [compareIds, setCompareIds] = useState<number[]>([]);

  useEffect(() => {
    document.documentElement.classList.remove('dark');
    try {
      localStorage.removeItem('shortlist-theme');
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parseRouteFromLocation());
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('hashchange', onPop);
    };
  }, []);

  useEffect(() => {
    const token = getSessionToken();
    if (!token) {
      setAuthReady(true);
      return;
    }
    apiFetch<{ user: UserProfile }>('/auth/me')
      .then((data) => {
        setUser(data.user);
        const current = parseRouteFromLocation();
        if (isPublicRoute(current) && current !== 'landing') {
          setRoute('dashboard');
          window.history.replaceState({}, '', getUrlForRoute('dashboard', data.user.role));
        }
      })
      .catch(() => {
        setSessionToken(null);
        setUser(null);
      })
      .finally(() => setAuthReady(true));
  }, []);

  const navigate = (next: PageRoute, roleOverride?: UserProfile['role'] | null) => {
    const effectiveRole = roleOverride !== undefined ? roleOverride : user?.role ?? null;
    setRoute(next);
    setSidebarOpen(false);
    const targetUrl = getUrlForRoute(next, effectiveRole);
    if (window.location.pathname !== targetUrl) {
      window.history.pushState({}, '', targetUrl);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAuthenticated = (profile: UserProfile) => {
    setUser(profile);
    navigate('dashboard', profile.role);
  };

  const handleLogout = () => {
    const prevRole = user?.role ?? null;
    setSessionToken(null);
    setUser(null);
    setCompareIds([]);
    if (prevRole === 'admin') navigate('admin-login', null);
    else if (prevRole === 'recruiter') navigate('recruiter-login', null);
    else navigate('landing', null);
  };

  const handleStartPipeline = async (jobId: number) => {
    setSelectedJobId(jobId);
    const res = await apiFetch<{ runKey: string }>(`/jobs/${jobId}/run-pipeline`, { method: 'POST' });
    setActiveRunKey(res.runKey);
    navigate('pipeline');
  };

  const toggleCompare = (id: number) => {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 4 ? [...prev, id] : prev,
    );
  };

  if (!authReady) {
    return (
      <div className="min-h-screen neu-canvas flex items-center justify-center text-sm text-slate-500">
        Loading Shortlist...
      </div>
    );
  }

  // Public views (Bright Mode Landing + Admin Login + Recruiter Login + Forgot Password)
  if (!user || isPublicRoute(route)) {
    const publicRoute = isPublicRoute(route) ? route : 'login';
    return (
      <MotionConfig reducedMotion="user">
        <PublicPages
          route={publicRoute}
          navigate={navigate}
          onAuthenticated={handleAuthenticated}
        />
      </MotionConfig>
    );
  }

  const activeNav = user.role === 'admin' ? ADMIN_NAV : RECRUITER_NAV;
  const groups = Array.from(new Set(activeNav.map((n) => n.group)));
  const authorized = isRouteAuthorizedForRole(route, user.role);

  const currentTitle = !authorized
    ? 'Access Denied'
    : route === 'create-job'
      ? 'Create Job'
      : route === 'candidate-detail'
        ? 'Candidate Profile'
        : activeNav.find((n) => n.id === route)?.label || 'Dashboard';

  const workspaceLabel = user.role === 'admin' ? 'Admin Console' : user.companyName || 'Recruiter Workspace';

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen neu-canvas text-[#14161A] flex">
        {sidebarOpen && (
          <div className="fixed inset-0 z-40 bg-slate-900/30 backdrop-blur-[2px] lg:hidden" onClick={() => setSidebarOpen(false)} />
        )}

        <aside
          className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-[258px] shrink-0 bg-[#F4F6FA]/95 backdrop-blur-md border-r border-slate-300/60 flex flex-col transition-transform duration-200 shadow-[4px_0_24px_rgba(15,23,42,0.04)] ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          }`}
        >
          <div className="h-16 px-5 border-b border-slate-300/50 flex items-center justify-between">
            <button
              onClick={() => navigate('dashboard')}
              className="inline-flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight text-[#14161A] cursor-pointer"
            >
              <ShortlistLogoMark />
              <span>Shortlist</span>
            </button>
            <button onClick={() => setSidebarOpen(false)} className="lg:hidden p-1 text-slate-500 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
            {groups.map((grp) => (
              <div key={grp}>
                <div className="px-3 mb-1.5 font-mono text-[10px] tracking-wider uppercase text-slate-400">{grp}</div>
                <div className="space-y-1">
                  {activeNav
                    .filter((n) => n.group === grp)
                    .map((item) => {
                      const Icon = item.icon;
                      const active =
                        route === item.id ||
                        (item.id === 'jobs' && route === 'create-job') ||
                        (item.id === 'candidates' && route === 'candidate-detail');
                      return (
                        <button
                          key={item.id}
                          onClick={() => navigate(item.id)}
                          className={`relative w-full flex items-center gap-2.5 px-3.5 py-2 text-sm rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? 'text-[#14161A] font-semibold'
                              : 'text-slate-600 hover:bg-white/60 hover:text-[#14161A]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="sidebar-active-pill"
                              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                              className="absolute inset-0 rounded-full bg-white border border-[#FACC15] shadow-[0_6px_16px_rgba(234,179,8,0.16)]"
                            />
                          )}
                          <Icon className={`relative z-10 w-4 h-4 shrink-0 ${active ? 'text-[#B38700]' : ''}`} />
                          <span className="relative z-10">{item.label}</span>
                        </button>
                      );
                    })}
                </div>
              </div>
            ))}
          </nav>

          <div className="p-4 border-t border-slate-300/50">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-8 h-8 rounded-full overflow-hidden bg-slate-200 shrink-0 border border-white shadow-sm">
                {user.avatarUrl ? (
                  <img src={user.avatarUrl} alt={user.fullName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs font-bold text-slate-700">
                    {user.fullName.charAt(0).toUpperCase()}
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#14161A] truncate">{user.fullName}</div>
                <div className="text-[11px] text-slate-500 truncate">{user.roleLabel}</div>
              </div>
            </div>
            <button
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full neu-btn-soft cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col">
          <div className="sticky top-0 z-30 px-4 sm:px-6 pt-3">
            <header className="h-14 rounded-full neu-bar px-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <button onClick={() => setSidebarOpen(true)} className="lg:hidden p-1.5 -ml-1 text-slate-600 cursor-pointer">
                  <Menu className="w-5 h-5" />
                </button>
                <div className="text-sm text-slate-500 truncate">
                  <span>{workspaceLabel}</span>
                  <span className="mx-2 text-slate-300">/</span>
                  <span className="font-semibold text-[#14161A]">{currentTitle}</span>
                </div>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                {user.role === 'admin' ? (
                  <button
                    onClick={() => navigate('companies')}
                    className="px-4 py-1.5 text-xs font-bold rounded-full neu-btn-gold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Organizations
                  </button>
                ) : (
                  <button
                    onClick={() => navigate('create-job')}
                    className="px-4 py-1.5 text-xs font-bold rounded-full neu-btn-gold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    New Job
                  </button>
                )}
              </div>
            </header>
          </div>

          <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8">
            <AnimatePresence mode="wait">
              <motion.div
                key={`${user.role}-${route}-${authorized ? 'ok' : 'denied'}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              >
                {!authorized ? (
                  <UnauthorizedPage roleLabel={user.roleLabel} onGoHome={() => navigate('dashboard')} />
                ) : (
                  <>
                    {route === 'dashboard' && (
                      <DashboardView user={user} navigate={navigate} onSelectJob={setSelectedJobId} />
                    )}
                    {route === 'companies' && <CompaniesPage user={user} navigate={navigate} />}
                    {route === 'users' && <UsersPage user={user} />}
                    {route === 'roles' && <RolesManagementPage />}
                    {route === 'jobs' && (
                      <JobsListPage
                        navigate={navigate}
                        onSelectJob={setSelectedJobId}
                        onStartPipeline={handleStartPipeline}
                      />
                    )}
                    {route === 'create-job' && (
                      <CreateJobPage user={user} navigate={navigate} onCreated={setSelectedJobId} />
                    )}
                    {route === 'upload' && (
                      <ResumeUploadPage
                        selectedJobId={selectedJobId}
                        navigate={navigate}
                        onBatchCreated={setActiveBatchId}
                      />
                    )}
                    {route === 'processing' && (
                      <ProcessingQueuePage activeBatchId={activeBatchId} navigate={navigate} />
                    )}
                    {route === 'pipeline' && (
                      <AgentPipelinePage
                        selectedJobId={selectedJobId}
                        activeRunKey={activeRunKey}
                        onRunStarted={setActiveRunKey}
                        navigate={navigate}
                      />
                    )}
                    {route === 'candidates' && (
                      <CandidatesRankingPage
                        selectedJobId={selectedJobId}
                        compareIds={compareIds}
                        onToggleCompare={toggleCompare}
                        onOpenCandidate={(id) => {
                          setSelectedCandidateId(id);
                          navigate('candidate-detail');
                        }}
                        navigate={navigate}
                      />
                    )}
                    {route === 'candidate-detail' && (
                      <CandidateProfilePage candidateId={selectedCandidateId} navigate={navigate} />
                    )}
                    {route === 'compare' && (
                      <CandidateComparePage compareIds={compareIds} navigate={navigate} />
                    )}
                    {route === 'interviews' && <InterviewsPage />}
                    {route === 'models' && <ModelRegistryPage user={user} />}
                    {route === 'evaluation' && <EvaluationPage />}
                    {route === 'audit' && <AuditLogsPage />}
                    {route === 'settings' && (
                      <SettingsPage user={user} onUserUpdated={setUser} />
                    )}
                  </>
                )}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </div>
    </MotionConfig>
  );
}
