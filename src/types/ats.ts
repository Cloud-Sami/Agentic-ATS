export type UserRole = 'admin' | 'recruiter';
export type LoginPortal = 'admin' | 'recruiter';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  title: string;
  avatarUrl: string | null;
  role: UserRole;
  roleLabel: string;
  companyId: number | null;
  companyName: string | null;
  permissions: string[];
  isActive: boolean;
}

export interface Company {
  id: number;
  slug: string;
  name: string;
  industry: string;
  website: string;
  size: string;
  location: string;
  description: string;
  status: string;
  retentionDays: number;
  recruiterCount?: number;
  activeRecruiterCount?: number;
  createdAt: string;
}

export interface Job {
  id: number;
  companyId: number;
  companyName?: string;
  recruiterId: number | null;
  recruiterName?: string | null;
  title: string;
  department: string;
  description: string;
  requiredTechnicalSkills: string[];
  requiredSoftSkills: string[];
  minimumEducation: string;
  minimumExperienceYears: number;
  preferredCertifications: string[];
  employmentType: string;
  location: string;
  workMode: 'Remote' | 'Hybrid' | 'On-site';
  mustHaveRequirements: string[];
  niceToHaveRequirements: string[];
  deadline: string | null;
  status: string;
  scoringWeightsJson: {
    skills: number;
    experience: number;
    education: number;
    qualifications: number;
    preferred: number;
  };
  requirementsReviewed: boolean;
  candidateCount?: number;
  createdAt: string;
}

export interface Ranking {
  id: number;
  rankPosition: number;
  overallScore: number;
  bm25Score: number;
  denseScore: number;
  rrfScore: number;
  rerankScore: number;
  skillsScore: number;
  experienceScore: number;
  educationScore: number;
  qualificationsScore: number;
  preferredScore: number;
  mustHaveStatus: 'met' | 'partial' | 'missing';
  matchedRequirementsJson: string[];
  partialRequirementsJson: string[];
  missingRequirementsJson: string[];
  strengthsJson: string[];
  weaknessesJson: string[];
  aiExplanation: string;
  criticNotes: string;
  complianceStatus: 'pass' | 'review' | 'flagged';
  complianceNotes: string;
  confidence: number;
  modelsUsedJson: string[];
  activeTier: string;
  fallbackUsed: boolean;
}

export interface CandidateRow {
  id: number;
  companyId: number;
  jobId: number;
  jobTitle: string;
  resumeId: number;
  fullName: string;
  email: string;
  phone: string;
  location: string;
  headline: string;
  totalExperienceYears: number;
  highestEducation: string;
  status: string;
  extractionConfidence: number;
  isSynthetic: boolean;
  experienceBand: string;
  filename: string;
  usedOcr: boolean;
  injectionRiskScore: number;
  injectionFlags: string[];
  skills: string[];
  ranking: Ranking | null;
  createdAt: string;
}

export interface ProcessingJobRow {
  id: number;
  batchId: string;
  jobId: number;
  jobTitle: string;
  resumeId: number | null;
  filename: string;
  status: string;
  attempts: number;
  errorMessage: string | null;
  stage: string;
  progressPct: number;
  createdAt: string;
  updatedAt: string;
}

export interface ModelCard {
  id: number;
  modelId: string;
  name: string;
  version: string;
  task: string;
  tier: string;
  license: string;
  evalMetricsJson: Record<string, number | string>;
  latencyMs: number;
  costPer1kUsd: number;
  fallbackModelId: string;
  owner: string;
  knownLimitations: string;
  isActive: boolean;
  updatedAt: string;
}

export interface EvalVariant {
  variant: string;
  recall50: number;
  precision10: number;
  ndcg10: number;
  ndcg10Ci: [number, number];
  mrr: number;
  p95LatencyMs: number;
  costPer1kUsd: number;
  model: string;
  tier: string;
  fallback: boolean;
}

export interface EvalRun {
  id: number;
  evalKey: string;
  datasetName: string;
  queryCount: number;
  documentCount: number;
  cohensKappa: number;
  exactAgreement: number;
  gainOverBm25Pct: number;
  pairedPValue: number;
  passLineMet: boolean;
  freeMode: boolean;
  variantsJson: EvalVariant[];
  fairnessSlicesJson: Array<{
    band: string;
    sampleCount: number;
    top5Rate: number;
    parityRatio: number;
    flagged: boolean;
  }>;
  notes: string;
  createdAt: string;
}

export interface RoleSummary {
  id: number;
  name: string;
  label: string;
  description: string;
  userCount: number;
  permissions: Array<{ code: string; description: string; category: string }>;
}

export type PageRoute =
  | 'landing'
  | 'login'
  | 'admin-login'
  | 'recruiter-login'
  | 'forgot'
  | 'unauthorized'
  | 'dashboard'
  | 'companies'
  | 'users'
  | 'roles'
  | 'jobs'
  | 'create-job'
  | 'upload'
  | 'processing'
  | 'pipeline'
  | 'candidates'
  | 'candidate-detail'
  | 'compare'
  | 'interviews'
  | 'models'
  | 'evaluation'
  | 'audit'
  | 'settings';
