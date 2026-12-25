import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  FileText,
  Lock,
  Mail,
  Search,
  Shield,
  SlidersHorizontal,
  Briefcase,
} from 'lucide-react';
import { apiFetch, setSessionToken } from '../lib/api.ts';
import type { LoginPortal, PageRoute, UserProfile } from '../types/ats.ts';

export function ShortlistLogoMark({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const cls = size === 'sm' ? 'w-7 h-7 rounded-lg' : 'w-8 h-8 rounded-[10px]';
  return (
    <span className={`inline-flex items-center justify-center bg-[#14161A] ${cls} shrink-0 shadow-sm`}>
      <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" aria-hidden="true">
        <rect x="4" y="6" width="16" height="2.6" rx="1.3" className="fill-[#FACC15]" />
        <rect x="4" y="10.7" width="12" height="2.6" rx="1.3" className="fill-[#FACC15]" />
        <rect x="4" y="15.4" width="7" height="2.6" rx="1.3" className="fill-[#FACC15]" />
        <circle cx="17.5" cy="16.7" r="2" className="fill-[#FACC15]" />
      </svg>
    </span>
  );
}

interface StageSpec {
  step: string;
  shortTitle: string;
  agent: string;
  title: string;
  engineLabel: string;
  description: string;
  outputs: string[];
  icon: React.FC<{ className?: string }>;
}

const PIPELINE_STAGES: StageSpec[] = [
  {
    step: '01',
    shortTitle: 'Plan',
    agent: 'Role Setup',
    title: 'Role Setup Specialist',
    engineLabel: 'Criteria Builder',
    description:
      'Turns job notes into clear hiring criteria, separating must-have requirements from nice-to-have skills before reviewing a single resume.',
    outputs: ['Weighted scorecard', 'Must-have checks', 'Bonus skill boosts'],
    icon: SlidersHorizontal,
  },
  {
    step: '02',
    shortTitle: 'Extract',
    agent: 'Resume Reader',
    title: 'Resume Reader',
    engineLabel: 'Document Parser',
    description:
      'Reads PDF, DOCX, TXT, and scanned resumes into clean work histories anchored to exact sections in each file.',
    outputs: ['Standardized skills', 'Experience timelines', 'Source highlights'],
    icon: FileText,
  },
  {
    step: '03',
    shortTitle: 'Retrieve',
    agent: 'Talent Search',
    title: 'Talent Search Specialist',
    engineLabel: 'Keyword + Meaning Search',
    description:
      'Combines exact keyword matching with meaning-based search so strong applicants are not missed just for using different phrasing.',
    outputs: ['Broad shortlist recall', 'Meaning similarity', 'Blended ranking'],
    icon: Search,
  },
  {
    step: '04',
    shortTitle: 'Rerank',
    agent: 'Fit Scoring',
    title: 'Fit Scoring Specialist',
    engineLabel: 'Weighted Scorecard',
    description:
      'Scores candidates across skills, experience, education, core requirements, and certifications using adjustable team weights.',
    outputs: ['Section-by-section scores', 'Strengths & gaps', 'Must-have status'],
    icon: Cpu,
  },
  {
    step: '05',
    shortTitle: 'Critic',
    agent: 'Evidence Check',
    title: 'Evidence Reviewer',
    engineLabel: 'Quote Verification',
    description:
      'Audits top scores against actual resume text, drops unsupported claims, and highlights missing requirements transparently.',
    outputs: ['Verified resume quotes', 'Claim checks', 'Gap highlights'],
    icon: CheckCircle2,
  },
  {
    step: '06',
    shortTitle: 'Compliance',
    agent: 'Policy Guard',
    title: 'Policy & Fairness Guard',
    engineLabel: 'Compliance Check',
    description:
      'Filters out hidden prompt instructions, excludes protected attributes from scoring, checks experience balance, and enforces human sign-off.',
    outputs: ['Injection guard', 'Experience balance check', 'Audit trail'],
    icon: Shield,
  },
];

const easeOutExpo = [0.16, 1, 0.3, 1] as const;

interface PublicProps {
  route: 'landing' | 'login' | 'admin-login' | 'recruiter-login' | 'forgot';
  navigate: (route: PageRoute) => void;
  onAuthenticated: (user: UserProfile) => void;
}

export function PublicPages({ route, navigate, onAuthenticated }: PublicProps) {
  const [activeNavSection, setActiveNavSection] = useState<'features' | 'pipeline' | 'agents' | 'models'>('pipeline');
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [activeAgentIdx, setActiveAgentIdx] = useState(1);
  const [simulating, setSimulating] = useState(false);

  useEffect(() => {
    if (!simulating) return;
    let idx = 0;
    setActiveStageIdx(0);
    const id = window.setInterval(() => {
      idx += 1;
      if (idx >= PIPELINE_STAGES.length) {
        window.clearInterval(id);
        setSimulating(false);
        return;
      }
      setActiveStageIdx(idx);
    }, 850);
    return () => window.clearInterval(id);
  }, [simulating]);

  const jumpToSection = (section: 'features' | 'pipeline' | 'agents' | 'models') => {
    setActiveNavSection(section);
    if (section === 'models') {
      navigate('recruiter-login');
      return;
    }
    const el = document.getElementById(section);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (route !== 'landing') {
    return (
      <AuthForm
        route={route}
        navigate={navigate}
        onAuthenticated={onAuthenticated}
      />
    );
  }

  const activeStage = PIPELINE_STAGES[activeStageIdx];

  return (
    <div className="min-h-screen neu-canvas text-[#14161A]">
      {/* Floating Pill Header Bar */}
      <div className="sticky top-0 z-40 px-4 sm:px-6 pt-4">
        <motion.header
          initial={{ y: -14, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.35, ease: easeOutExpo }}
          className="max-w-7xl mx-auto h-16 px-4 sm:px-6 rounded-full neu-bar flex items-center justify-between gap-4"
        >
          <button
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="inline-flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight text-[#14161A] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShortlistLogoMark />
            <span>Shortlist</span>
          </button>

          <nav className="hidden md:flex items-center gap-2 text-sm font-medium text-slate-600">
            {([
              { id: 'features', label: 'Features' },
              { id: 'pipeline', label: 'Workflow' },
              { id: 'agents', label: 'Specialists' },
              { id: 'models', label: 'Models' },
            ] as const).map((item) => {
              const isActive = activeNavSection === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => jumpToSection(item.id)}
                  className={`relative px-3.5 py-1.5 rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive ? 'text-[#14161A] font-semibold' : 'hover:text-[#14161A]'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="landing-nav-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full border border-[#FACC15] bg-amber-50/50"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => navigate('admin-login')}
              className="px-3 py-1.5 text-sm font-medium text-slate-700 hover:text-[#14161A] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Admin Login
            </button>
            <button
              onClick={() => navigate('recruiter-login')}
              className="px-4 py-2 text-sm font-bold rounded-full neu-btn-gold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Recruiter Login
            </button>
          </div>
        </motion.header>
      </div>

      {/* HERO SECTION */}
      <section id="features" className="max-w-7xl mx-auto px-6 pt-16 pb-12 lg:pt-20 lg:pb-16">
        <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="hidden lg:flex lg:col-span-2 flex-col gap-6">
            <motion.div
              initial={{ opacity: 0, x: -18 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.45, delay: 0.15, ease: easeOutExpo }}
              className="neu-card rounded-2xl p-5 float-gentle"
            >
              <div className="font-display text-2xl font-extrabold text-[#14161A] tabular-nums">Zero Fee</div>
              <p className="mt-1 font-mono text-[11px] text-slate-500 leading-snug">
                built-in local storage
              </p>
            </motion.div>
            <motion.div
              initial={{ opacity: 0, x: -18 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.45, delay: 0.26, ease: easeOutExpo }}
              className="neu-card rounded-2xl p-5 float-gentle-delay"
            >
              <div className="font-display text-2xl font-extrabold text-[#14161A] tabular-nums">100%</div>
              <p className="mt-1 font-mono text-[11px] text-slate-500 leading-snug">
                human-approved hires
              </p>
            </motion.div>
          </div>

          <div className="lg:col-span-8 text-center">
            <motion.h1
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: easeOutExpo }}
              className="font-display text-5xl sm:text-6xl lg:text-[68px] font-extrabold tracking-[-0.03em] text-[#14161A] leading-[1.06] [text-wrap:balance]"
            >
              Find the right <span className="gold-italic gold-underline">candidates,</span> before your{' '}
              <span className="gold-italic gold-underline">inbox</span> does.
            </motion.h1>
            <motion.p
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.1, ease: easeOutExpo }}
              className="mt-7 text-base sm:text-lg text-slate-600 max-w-2xl mx-auto leading-relaxed"
            >
              Upload a job description and a stack of resumes. Six specialists rank every applicant with verified proof from their CV — while your team signs every decision.
            </motion.p>
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.2, ease: easeOutExpo }}
              className="mt-9 flex flex-wrap items-center justify-center gap-3.5"
            >
              <button
                onClick={() => navigate('recruiter-login')}
                className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-bold rounded-full neu-btn-gold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Briefcase className="w-4 h-4" />
                Recruiter Portal <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => navigate('admin-login')}
                className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-semibold rounded-full neu-btn-soft whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Shield className="w-4 h-4 text-slate-600" />
                Admin Console
              </button>
            </motion.div>
          </div>

          <div className="hidden lg:flex lg:col-span-2 flex-col gap-6">
            <motion.div
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.45, delay: 0.18, ease: easeOutExpo }}
              className="neu-card rounded-2xl p-5 float-gentle-delay"
            >
              <div className="font-display text-2xl font-extrabold text-[#14161A] tabular-nums">2-Way</div>
              <p className="mt-1 font-mono text-[11px] text-slate-500 leading-snug">
                keyword + meaning match
              </p>
            </motion.div>
            <motion.div
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.45, delay: 0.28, ease: easeOutExpo }}
              className="neu-card rounded-2xl p-5 float-gentle"
            >
              <div className="font-display text-2xl font-extrabold text-[#14161A] tabular-nums">2</div>
              <p className="mt-1 font-mono text-[11px] text-slate-500 leading-snug">
                clear roles: Admin &amp; Recruiter
              </p>
            </motion.div>
          </div>
        </div>

        {/* Bottom Hero Preview Strip */}
        <div className="mt-14 grid grid-cols-1 md:grid-cols-3 gap-6">
          {[0, 1, 2].map((idx) => (
            <motion.div
              key={idx}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, delay: 0.22 + idx * 0.08, ease: easeOutExpo }}
              whileHover={{ y: -4 }}
            >
              {idx === 0 && (
                <button
                  type="button"
                  onClick={() => navigate('recruiter-login')}
                  className="w-full h-full neu-card rounded-2xl p-6 text-left cursor-pointer"
                >
                  <div className="flex items-center justify-between text-xs font-mono text-slate-500 mb-4">
                    <span>Ranked shortlist</span>
                    <span>Live Queue</span>
                  </div>
                  <div className="space-y-2.5 text-sm">
                    {[
                      { name: 'Ananya Rao', score: 'Top Match' },
                      { name: 'Karthik Menon', score: 'Strong Fit' },
                      { name: 'Sophia Alvarez', score: 'Review' },
                    ].map((c) => (
                      <div key={c.name} className="flex items-center justify-between px-3 py-2 rounded-lg neu-inset">
                        <span className="font-medium text-[#14161A]">{c.name}</span>
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#9A7200]">{c.score}</span>
                      </div>
                    ))}
                  </div>
                </button>
              )}
              {idx === 1 && (
                <button
                  type="button"
                  onClick={() => navigate('login')}
                  className="w-full h-full neu-card rounded-2xl p-6 text-left cursor-pointer flex items-center justify-between gap-4"
                >
                  <div>
                    <div className="text-xs font-mono text-slate-500">Match calibration</div>
                    <div className="mt-2 font-display text-lg font-bold text-[#14161A]">Balanced Scorecard</div>
                    <p className="mt-1 text-xs text-slate-600">Skills, experience, education, and gaps verified from resumes.</p>
                  </div>
                  <div className="w-20 h-20 rounded-full border-[6px] border-[#FACC15] flex items-center justify-center shrink-0 bg-white shadow-inner">
                    <span className="font-mono text-base font-bold text-[#14161A] tabular-nums">FIT</span>
                  </div>
                </button>
              )}
              {idx === 2 && (
                <button
                  type="button"
                  onClick={() => jumpToSection('pipeline')}
                  className="w-full h-full neu-card rounded-2xl p-6 text-left cursor-pointer"
                >
                  <div className="flex items-center justify-between text-xs font-mono text-slate-500 mb-4">
                    <span>Screening workflow</span>
                    <span>6 steps</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {PIPELINE_STAGES.map((st) => (
                      <div key={st.step} className="px-2.5 py-2 rounded-lg neu-inset text-center">
                        <div className="font-mono text-[10px] text-slate-400">{st.step}</div>
                        <div className="text-xs font-semibold text-[#14161A]">{st.shortTitle}</div>
                      </div>
                    ))}
                  </div>
                </button>
              )}
            </motion.div>
          ))}
        </div>
      </section>

      {/* SIX-STEP RANKING PIPELINE SECTION */}
      <section id="pipeline" className="max-w-7xl mx-auto px-6 py-20">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
          <div>
            <p className="font-mono text-xs text-slate-500 mb-2">Six-step screening workflow</p>
            <h2 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#14161A] leading-[1.1]">
              Every score traces back
              <br />
              to a <span className="gold-italic">readable</span> source.
            </h2>
          </div>
          <button
            onClick={() => setSimulating(true)}
            disabled={simulating}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-full neu-btn-soft whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-70"
          >
            {simulating ? 'Stepping stages...' : 'Preview stages'} <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
          {PIPELINE_STAGES.map((st, idx) => {
            const isSelected = activeStageIdx === idx;
            return (
              <motion.button
                key={st.step}
                type="button"
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => setActiveStageIdx(idx)}
                className={`rounded-2xl p-5 text-left transition-all duration-200 cursor-pointer ${
                  isSelected
                    ? 'neu-card-active opacity-100'
                    : 'neu-card opacity-75 hover:opacity-100'
                }`}
              >
                <div className="font-mono text-[11px] text-slate-500">{st.step}</div>
                <div className="mt-2 font-display text-base font-bold text-[#14161A]">{st.shortTitle}</div>
                <div className="text-xs text-slate-500">{st.agent}</div>
              </motion.button>
            );
          })}
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={activeStage.step}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: easeOutExpo }}
            className="neu-card rounded-3xl p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center"
          >
            <div className="lg:col-span-7">
              <div className="font-mono text-xs text-slate-500">
                Step {activeStage.step} · {activeStage.engineLabel}
              </div>
              <h3 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold text-[#14161A]">
                {activeStage.title}
              </h3>
              <p className="mt-3 text-base text-slate-600 leading-relaxed max-w-2xl">
                {activeStage.description}
              </p>
              <div className="mt-6">
                <button
                  onClick={() => navigate('recruiter-login')}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#14161A] hover:text-[#9A7200] hover:underline cursor-pointer"
                >
                  Run live on your jobs <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 neu-inset rounded-2xl p-6">
              <div className="font-mono text-xs text-slate-500 mb-3">Stage outputs</div>
              <ul className="space-y-3">
                {activeStage.outputs.map((out) => (
                  <li key={out} className="flex items-center gap-2.5 text-sm font-medium text-[#14161A]">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{out}</span>
                  </li>
                ))}
              </ul>
            </div>
          </motion.div>
        </AnimatePresence>
      </section>

      {/* SPECIALIZED AGENT TEAM SECTION */}
      <section id="agents" className="max-w-7xl mx-auto px-6 py-20">
        <div className="mb-12">
          <p className="font-mono text-xs text-slate-500 mb-2">Specialized screening team</p>
          <h2 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#14161A] leading-[1.1]">
            Six focused specialists,
            <br />
            zero <span className="gold-italic">guesswork.</span>
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {PIPELINE_STAGES.map((ag, idx) => {
            const Icon = ag.icon;
            const focused = activeAgentIdx === idx;
            return (
              <motion.div
                key={ag.step}
                whileHover={{ y: -4 }}
                onMouseEnter={() => setActiveAgentIdx(idx)}
                onClick={() => setActiveAgentIdx(idx)}
                className={`rounded-3xl p-7 flex flex-col justify-between transition-all duration-200 cursor-pointer ${
                  focused ? 'neu-card-active opacity-100' : 'neu-card opacity-85 hover:opacity-100'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-6">
                    <div className="w-11 h-11 rounded-xl neu-inset flex items-center justify-center">
                      <Icon className="w-5 h-5 text-[#14161A]" />
                    </div>
                    <span className="font-mono text-xs text-slate-400">{ag.step}</span>
                  </div>
                  <h3 className="font-display text-xl font-bold text-[#14161A]">{ag.agent}</h3>
                  <div className="text-xs text-slate-500 mt-0.5">{ag.shortTitle} Stage</div>
                  <p className="mt-4 text-sm text-slate-600 leading-relaxed">{ag.description}</p>
                </div>

                <div className="mt-6 pt-4 border-t border-slate-300/60 flex items-center justify-between text-xs">
                  <span className="font-mono text-slate-500">{ag.engineLabel}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate('recruiter-login');
                    }}
                    className="font-semibold text-[#9A7200] hover:underline cursor-pointer"
                  >
                    View details
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      </section>

      <footer className="border-t border-slate-300/60 mt-12">
        <div className="max-w-7xl mx-auto px-6 py-10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="inline-flex items-center gap-2">
            <ShortlistLogoMark size="sm" />
            <span className="font-display font-bold text-[#14161A]">Shortlist</span>
            <span>· Hiring &amp; Candidate Tracking Platform</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button onClick={() => navigate('admin-login')} className="hover:text-[#14161A] cursor-pointer">Admin Login</button>
            <button onClick={() => navigate('recruiter-login')} className="hover:text-[#14161A] cursor-pointer">Recruiter Login</button>
            <a href="/api/v1/openapi.json" target="_blank" rel="noreferrer" className="hover:text-[#14161A]">API Docs</a>
          </div>
        </div>
      </footer>
    </div>
  );
}

const PORTAL_META: Record<
  LoginPortal,
  {
    route: PageRoute;
    title: string;
    subtitle: string;
    badge: string;
    emailPlaceholder: string;
    emailLabel: string;
    icon: React.FC<{ className?: string }>;
  }
> = {
  admin: {
    route: 'admin-login',
    title: 'Admin Console Sign In',
    subtitle: 'Create organizations, assign recruiters, inspect audit logs, and manage workspace policies.',
    badge: 'ADMIN PORTAL',
    emailPlaceholder: 'admin@organization.com',
    emailLabel: 'Administrator email',
    icon: Shield,
  },
  recruiter: {
    route: 'recruiter-login',
    title: 'Recruiter Workspace Sign In',
    subtitle: 'Manage jobs & weights, upload resumes, run screening, shortlist candidates, and schedule interviews.',
    badge: 'RECRUITER PORTAL',
    emailPlaceholder: 'recruiter@company.com',
    emailLabel: 'Work email',
    icon: Briefcase,
  },
};

function AuthForm({
  route,
  navigate,
  onAuthenticated,
}: {
  route: 'login' | 'admin-login' | 'recruiter-login' | 'forgot';
  navigate: (route: PageRoute) => void;
  onAuthenticated: (user: UserProfile) => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setError('');
    setNotice('');
  }, [route]);

  const activePortal: LoginPortal = route === 'admin-login' ? 'admin' : 'recruiter';

  if (route === 'login') {
    return (
      <div className="min-h-screen neu-canvas flex flex-col justify-center items-center px-4 py-12">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: easeOutExpo }}
          className="w-full max-w-2xl"
        >
          <div className="flex items-center justify-between mb-8">
            <button
              onClick={() => navigate('landing')}
              className="inline-flex items-center gap-2.5 font-display text-xl font-extrabold tracking-tight text-[#14161A] cursor-pointer"
            >
              <ShortlistLogoMark />
              <span>Shortlist</span>
            </button>
            <button
              onClick={() => navigate('landing')}
              className="text-xs font-semibold text-slate-600 hover:text-[#14161A] cursor-pointer"
            >
              Back home
            </button>
          </div>

          <div className="text-center mb-10">
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[#14161A]">
              Staff <span className="gold-italic font-normal">Sign In</span>
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Authorized access for Administrators and Recruiters only. Accounts are provisioned by an Administrator.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {(['admin', 'recruiter'] as LoginPortal[]).map((portalKey) => {
              const meta = PORTAL_META[portalKey];
              const Icon = meta.icon;
              return (
                <motion.button
                  key={portalKey}
                  type="button"
                  whileHover={{ y: -4 }}
                  whileTap={{ scale: 0.99 }}
                  onClick={() => navigate(meta.route)}
                  className="neu-card rounded-3xl p-7 text-left flex flex-col justify-between gap-6 hover:ring-1 hover:ring-[#FACC15] transition-all cursor-pointer"
                >
                  <div>
                    <div className="w-11 h-11 rounded-xl neu-inset flex items-center justify-center mb-4">
                      <Icon className="w-5 h-5 text-amber-600" />
                    </div>
                    <div className="font-mono text-[10px] tracking-wider text-slate-500">{meta.badge}</div>
                    <h2 className="mt-1 font-display text-lg font-bold text-[#14161A] capitalize">
                      {portalKey} Login
                    </h2>
                    <p className="mt-2 text-xs text-slate-600 leading-relaxed">{meta.subtitle}</p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#14161A]">
                    Open {portalKey} portal <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </motion.button>
              );
            })}
          </div>
        </motion.div>
      </div>
    );
  }

  const isLoginView = route === 'admin-login' || route === 'recruiter-login';
  const meta = PORTAL_META[activePortal];
  const PortalIcon = meta.icon;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      if (isLoginView) {
        const res = await apiFetch<{ token: string; user: UserProfile }>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password, portal: activePortal }),
        });
        setSessionToken(res.token);
        onAuthenticated(res.user);
      } else {
        const res = await apiFetch<{ message: string }>('/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setNotice(res.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen neu-canvas flex flex-col justify-center items-center px-4 py-10">
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: easeOutExpo }}
        className="w-full max-w-md"
      >
        <div className="flex items-center justify-between mb-6">
          <button
            onClick={() => navigate('landing')}
            className="inline-flex items-center gap-2.5 font-display text-xl font-extrabold tracking-tight text-[#14161A] cursor-pointer"
          >
            <ShortlistLogoMark />
            <span>Shortlist</span>
          </button>
          <button
            onClick={() => navigate('landing')}
            className="text-xs font-semibold text-slate-600 hover:text-[#14161A] cursor-pointer"
          >
            Back home
          </button>
        </div>

        {/* 2-Role Portal Switcher Bar */}
        {isLoginView && (
          <div className="grid grid-cols-2 gap-2 mb-4 p-1.5 rounded-full neu-inset">
            {(['admin', 'recruiter'] as LoginPortal[]).map((p) => {
              const active = activePortal === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => navigate(PORTAL_META[p].route)}
                  className={`relative py-1.5 text-xs font-semibold rounded-full capitalize transition-colors cursor-pointer ${
                    active ? 'text-[#14161A]' : 'text-slate-500 hover:text-[#14161A]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="login-portal-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-white shadow-sm"
                    />
                  )}
                  <span className="relative z-10">{p} Portal</span>
                </button>
              );
            })}
          </div>
        )}

        <form onSubmit={handleSubmit} className="neu-card rounded-3xl p-7 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl neu-inset flex items-center justify-center shrink-0">
              <PortalIcon className="w-5 h-5 text-amber-600" />
            </div>
            <div>
              <div className="font-mono text-[10px] tracking-wider text-slate-500">
                {isLoginView ? meta.badge : 'PASSWORD RESET'}
              </div>
              <h1 className="font-display text-xl font-bold text-[#14161A]">
                {isLoginView ? meta.title : 'Reset your password'}
              </h1>
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            {isLoginView
              ? meta.subtitle
              : 'Enter your work email and an administrator or reset link will help restore access.'}
          </p>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          {notice && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">
              {notice}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">{meta.emailLabel}</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={meta.emailPlaceholder}
                className="w-full pl-10 pr-3.5 py-2.5 text-sm neu-inset rounded-xl text-[#14161A] focus:outline-none focus:ring-2 focus:ring-[#FACC15]"
              />
            </div>
          </div>

          {isLoginView && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm neu-inset rounded-xl text-[#14161A] focus:outline-none focus:ring-2 focus:ring-[#FACC15]"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 text-sm font-bold rounded-full neu-btn-gold cursor-pointer disabled:opacity-60"
          >
            {loading ? 'Please wait...' : isLoginView ? 'Sign In' : 'Send Reset Instructions'}
          </button>

          <div className="pt-2 flex items-center justify-between text-xs text-slate-500">
            <button
              type="button"
              onClick={() => navigate(isLoginView ? 'forgot' : meta.route)}
              className="hover:text-[#14161A] cursor-pointer"
            >
              {isLoginView ? 'Forgot password?' : 'Back to sign in'}
            </button>
            <button
              type="button"
              onClick={() => navigate('login')}
              className="hover:text-[#14161A] cursor-pointer"
            >
              Switch role
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}