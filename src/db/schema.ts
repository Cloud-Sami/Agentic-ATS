import {
  sqliteTable,
  integer,
  text,
  real,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core';

const nowMs = () => new Date();

// 1. companies
export const companies = sqliteTable('companies', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  industry: text('industry').notNull().default('Technology'),
  website: text('website').default(''),
  size: text('size').default('50-200'),
  location: text('location').default(''),
  description: text('description').default(''),
  status: text('status').notNull().default('active'), // active | suspended
  retentionDays: integer('retention_days').notNull().default(365),
  settingsJson: text('settings_json', { mode: 'json' }).$type<Record<string, unknown>>().notNull().default({}),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
});

// 2. roles (strictly admin | recruiter)
export const roles = sqliteTable('roles', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(), // admin | recruiter
  label: text('label').notNull(),
  description: text('description').notNull().default(''),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
});

// 3. permissions
export const permissions = sqliteTable('permissions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  code: text('code').notNull().unique(),
  description: text('description').notNull().default(''),
  category: text('category').notNull().default('general'),
});

// Role-Permissions join table
export const rolePermissions = sqliteTable(
  'role_permissions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    roleId: integer('role_id')
      .references(() => roles.id, { onDelete: 'cascade' })
      .notNull(),
    permissionId: integer('permission_id')
      .references(() => permissions.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (table) => [uniqueIndex('role_permissions_unique_idx').on(table.roleId, table.permissionId)],
);

// 4. users (Admin & Recruiter accounts only)
export const users = sqliteTable(
  'users',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    title: text('title').notNull().default('Recruiter'),
    avatarUrl: text('avatar_url').default(''),
    passwordHash: text('password_hash'), // scrypt salt:hash
    roleId: integer('role_id')
      .references(() => roles.id)
      .notNull(),
    companyId: integer('company_id').references(() => companies.id, { onDelete: 'set null' }),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    permissionsJson: text('permissions_json', { mode: 'json' }).$type<string[]>().notNull().default([]),
    resetTokenHash: text('reset_token_hash'),
    resetTokenExpiresAt: integer('reset_token_expires_at', { mode: 'timestamp_ms' }),
    lastLoginAt: integer('last_login_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
  },
  (table) => [index('users_company_idx').on(table.companyId)],
);

// 5. jobs
export const jobs = sqliteTable(
  'jobs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    recruiterId: integer('recruiter_id').references(() => users.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    department: text('department').notNull().default('Engineering'),
    description: text('description').notNull(),
    requiredTechnicalSkills: text('required_technical_skills', { mode: 'json' }).$type<string[]>().notNull().default([]),
    requiredSoftSkills: text('required_soft_skills', { mode: 'json' }).$type<string[]>().notNull().default([]),
    minimumEducation: text('minimum_education').notNull().default(''),
    minimumExperienceYears: real('minimum_experience_years').notNull().default(0),
    preferredCertifications: text('preferred_certifications', { mode: 'json' }).$type<string[]>().notNull().default([]),
    employmentType: text('employment_type').notNull().default('Full-time'),
    location: text('location').notNull().default('Remote'),
    workMode: text('work_mode').notNull().default('Remote'), // Remote | Hybrid | On-site
    mustHaveRequirements: text('must_have_requirements', { mode: 'json' }).$type<string[]>().notNull().default([]),
    niceToHaveRequirements: text('nice_to_have_requirements', { mode: 'json' }).$type<string[]>().notNull().default([]),
    deadline: text('deadline'),
    status: text('status').notNull().default('open'), // draft | open | paused | closed
    scoringWeightsJson: text('scoring_weights_json', { mode: 'json' })
      .$type<{ skills: number; experience: number; education: number; qualifications: number; preferred: number }>()
      .notNull()
      .default({ skills: 0.35, experience: 0.25, education: 0.15, qualifications: 0.15, preferred: 0.1 }),
    requirementsReviewed: integer('requirements_reviewed', { mode: 'boolean' }).notNull().default(false),
    isEvalFixture: integer('is_eval_fixture', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
  },
  (table) => [
    index('jobs_company_idx').on(table.companyId),
    index('jobs_recruiter_idx').on(table.recruiterId),
  ],
);

// 6. job_requirements
export const jobRequirements = sqliteTable(
  'job_requirements',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    jobId: integer('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    category: text('category').notNull(), // technical_skill | soft_skill | education | experience | certification | domain
    label: text('label').notNull(),
    normalizedLabel: text('normalized_label').notNull(),
    priority: text('priority').notNull().default('must_have'), // must_have | nice_to_have
    weight: real('weight').notNull().default(1.0),
    extractedByModel: text('extracted_by_model').notNull().default('local-jd-extractor-v1'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
  },
  (table) => [index('job_requirements_job_idx').on(table.jobId)],
);

// 7. resumes
export const resumes = sqliteTable(
  'resumes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: integer('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    uploadedByUserId: integer('uploaded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    originalFilename: text('original_filename').notNull(),
    storagePath: text('storage_path').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull().default(0),
    sha256Hash: text('sha256_hash').notNull(),
    pageCount: integer('page_count').notNull().default(1),
    rawText: text('raw_text').notNull().default(''),
    usedOcr: integer('used_ocr', { mode: 'boolean' }).notNull().default(false),
    parseStatus: text('parse_status').notNull().default('pending'), // pending | processing | parsed | failed | duplicate
    parseError: text('parse_error'),
    injectionRiskScore: real('injection_risk_score').notNull().default(0),
    injectionFlagsJson: text('injection_flags_json', { mode: 'json' }).$type<string[]>().notNull().default([]),
    isSynthetic: integer('is_synthetic', { mode: 'boolean' }).notNull().default(false),
    embeddingVector: text('embedding_vector', { mode: 'json' }).$type<number[]>(),
    embeddingModel: text('embedding_model'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
  },
  (table) => [
    index('resumes_company_job_idx').on(table.companyId, table.jobId),
    index('resumes_hash_idx').on(table.sha256Hash),
  ],
);

// 8. resume_spans (character offsets for verbatim span verification)
export const resumeSpans = sqliteTable(
  'resume_spans',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    resumeId: integer('resume_id')
      .references(() => resumes.id, { onDelete: 'cascade' })
      .notNull(),
    pageNumber: integer('page_number').notNull().default(1),
    section: text('section').notNull().default('body'),
    startOffset: integer('start_offset').notNull(),
    endOffset: integer('end_offset').notNull(),
    text: text('text').notNull(),
  },
  (table) => [index('resume_spans_resume_idx').on(table.resumeId)],
);

// 9. candidates (applicant records uploaded by recruiters — NOT user logins)
export const candidates = sqliteTable(
  'candidates',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: integer('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    resumeId: integer('resume_id')
      .references(() => resumes.id, { onDelete: 'cascade' })
      .notNull(),
    fullName: text('full_name').notNull(),
    email: text('email').default(''),
    phone: text('phone').default(''),
    location: text('location').default(''),
    headline: text('headline').default(''),
    summary: text('summary').default(''),
    totalExperienceYears: real('total_experience_years').notNull().default(0),
    highestEducation: text('highest_education').default(''),
    projectsJson: text('projects_json', { mode: 'json' })
      .$type<Array<{ name: string; description: string; page?: number; evidence?: string }>>()
      .notNull()
      .default([]),
    certificationsJson: text('certifications_json', { mode: 'json' })
      .$type<Array<{ name: string; issuer?: string; year?: string; page?: number; evidence?: string }>>()
      .notNull()
      .default([]),
    achievementsJson: text('achievements_json', { mode: 'json' })
      .$type<Array<{ text: string; page?: number; evidence?: string }>>()
      .notNull()
      .default([]),
    status: text('status').notNull().default('New Application'),
    // New Application | Processing | Under Review | Shortlisted | Interview Scheduled | Interview Completed | Recommended for Offer | Rejected | Hired
    extractionConfidence: real('extraction_confidence').notNull().default(0.85),
    isSynthetic: integer('is_synthetic', { mode: 'boolean' }).notNull().default(false),
    experienceBand: text('experience_band').notNull().default('4-8 yrs'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
  },
  (table) => [
    index('candidates_company_job_idx').on(table.companyId, table.jobId),
    index('candidates_resume_idx').on(table.resumeId),
  ],
);

// 10. candidate_skills
export const candidateSkills = sqliteTable(
  'candidate_skills',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    candidateId: integer('candidate_id')
      .references(() => candidates.id, { onDelete: 'cascade' })
      .notNull(),
    rawName: text('raw_name').notNull(),
    normalizedName: text('normalized_name').notNull(),
    skillType: text('skill_type').notNull().default('technical'), // technical | soft
    confidence: real('confidence').notNull().default(0.9),
    pageNumber: integer('page_number').notNull().default(1),
    evidenceSpan: text('evidence_span').notNull().default(''),
  },
  (table) => [index('candidate_skills_cand_idx').on(table.candidateId)],
);

// 11. candidate_experience
export const candidateExperience = sqliteTable(
  'candidate_experience',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    candidateId: integer('candidate_id')
      .references(() => candidates.id, { onDelete: 'cascade' })
      .notNull(),
    employer: text('employer').notNull(),
    roleTitle: text('role_title').notNull(),
    startDate: text('start_date').default(''),
    endDate: text('end_date').default(''),
    durationYears: real('duration_years').notNull().default(0),
    summary: text('summary').default(''),
    pageNumber: integer('page_number').notNull().default(1),
    evidenceSpan: text('evidence_span').default(''),
    confidence: real('confidence').notNull().default(0.85),
  },
  (table) => [index('candidate_exp_cand_idx').on(table.candidateId)],
);

// 12. candidate_education
export const candidateEducation = sqliteTable(
  'candidate_education',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    candidateId: integer('candidate_id')
      .references(() => candidates.id, { onDelete: 'cascade' })
      .notNull(),
    institution: text('institution').notNull(),
    degree: text('degree').notNull(),
    fieldOfStudy: text('field_of_study').default(''),
    graduationYear: text('graduation_year').default(''),
    pageNumber: integer('page_number').notNull().default(1),
    evidenceSpan: text('evidence_span').default(''),
    confidence: real('confidence').notNull().default(0.88),
  },
  (table) => [index('candidate_edu_cand_idx').on(table.candidateId)],
);

// 13. pipeline_runs (7-stage workflow state machine)
export const pipelineRuns = sqliteTable(
  'pipeline_runs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    runKey: text('run_key').notNull().unique(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: integer('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    triggeredByUserId: integer('triggered_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('queued'), // queued | running | completed | failed
    currentStage: text('current_stage').notNull().default('plan'),
    iterationCount: integer('iteration_count').notNull().default(0),
    maxIterations: integer('max_iterations').notNull().default(3),
    candidateCount: integer('candidate_count').notNull().default(0),
    activeTier: text('active_tier').notNull().default('tier-3-fallback'),
    freeModeUsed: integer('free_mode_used', { mode: 'boolean' }).notNull().default(false),
    modelsUsedJson: text('models_used_json', { mode: 'json' }).$type<string[]>().notNull().default([]),
    checkpointsJson: text('checkpoints_json', { mode: 'json' })
      .$type<Record<string, { status: string; completedAt?: string; latencyMs?: number; summary?: string }>>()
      .notNull()
      .default({}),
    errorMessage: text('error_message'),
    startedAt: integer('started_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
    completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
  },
  (table) => [index('pipeline_runs_job_idx').on(table.jobId)],
);

// 14. rankings (includes strengths, weaknesses, and AI explanation)
export const rankings = sqliteTable(
  'rankings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: integer('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    candidateId: integer('candidate_id')
      .references(() => candidates.id, { onDelete: 'cascade' })
      .notNull(),
    runId: integer('run_id').references(() => pipelineRuns.id, { onDelete: 'set null' }),
    rankPosition: integer('rank_position').notNull().default(1),
    overallScore: real('overall_score').notNull().default(0),
    bm25Score: real('bm25_score').notNull().default(0),
    denseScore: real('dense_score').notNull().default(0),
    rrfScore: real('rrf_score').notNull().default(0),
    rerankScore: real('rerank_score').notNull().default(0),
    skillsScore: real('skills_score').notNull().default(0),
    experienceScore: real('experience_score').notNull().default(0),
    educationScore: real('education_score').notNull().default(0),
    qualificationsScore: real('qualifications_score').notNull().default(0),
    preferredScore: real('preferred_score').notNull().default(0),
    mustHaveStatus: text('must_have_status').notNull().default('partial'), // met | partial | missing
    matchedRequirementsJson: text('matched_requirements_json', { mode: 'json' }).$type<string[]>().notNull().default([]),
    partialRequirementsJson: text('partial_requirements_json', { mode: 'json' }).$type<string[]>().notNull().default([]),
    missingRequirementsJson: text('missing_requirements_json', { mode: 'json' }).$type<string[]>().notNull().default([]),
    strengthsJson: text('strengths_json', { mode: 'json' }).$type<string[]>().notNull().default([]),
    weaknessesJson: text('weaknesses_json', { mode: 'json' }).$type<string[]>().notNull().default([]),
    aiExplanation: text('ai_explanation').notNull().default(''),
    criticNotes: text('critic_notes').default(''),
    complianceStatus: text('compliance_status').notNull().default('pass'), // pass | review | flagged
    complianceNotes: text('compliance_notes').default(''),
    confidence: real('confidence').notNull().default(0.82),
    modelsUsedJson: text('models_used_json', { mode: 'json' }).$type<string[]>().notNull().default([]),
    activeTier: text('active_tier').notNull().default('tier-3-fallback'),
    fallbackUsed: integer('fallback_used', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
  },
  (table) => [
    index('rankings_job_idx').on(table.jobId),
    index('rankings_cand_idx').on(table.candidateId),
  ],
);

// 15. ranking_evidence
export const rankingEvidence = sqliteTable(
  'ranking_evidence',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    rankingId: integer('ranking_id')
      .references(() => rankings.id, { onDelete: 'cascade' })
      .notNull(),
    candidateId: integer('candidate_id')
      .references(() => candidates.id, { onDelete: 'cascade' })
      .notNull(),
    requirementLabel: text('requirement_label').notNull(),
    matchStatus: text('match_status').notNull().default('matched'), // matched | partial | missing
    quoteText: text('quote_text').notNull().default(''),
    sourceDocument: text('source_document').notNull().default(''),
    pageNumber: integer('page_number').notNull().default(1),
    startOffset: integer('start_offset').notNull().default(-1),
    endOffset: integer('end_offset').notNull().default(-1),
    verifiedVerbatim: integer('verified_verbatim', { mode: 'boolean' }).notNull().default(false),
    confidence: real('confidence').notNull().default(0.85),
    rationale: text('rationale').notNull().default(''),
  },
  (table) => [index('ranking_evidence_ranking_idx').on(table.rankingId)],
);

// 16. interviews
export const interviews = sqliteTable(
  'interviews',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: integer('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    candidateId: integer('candidate_id')
      .references(() => candidates.id, { onDelete: 'cascade' })
      .notNull(),
    interviewerUserId: integer('interviewer_user_id').references(() => users.id, { onDelete: 'set null' }),
    scheduledAt: integer('scheduled_at', { mode: 'timestamp_ms' }).notNull(),
    durationMinutes: integer('duration_minutes').notNull().default(45),
    interviewType: text('interview_type').notNull().default('Technical Screen'),
    locationOrLink: text('location_or_link').default('Video Conference'),
    status: text('status').notNull().default('scheduled'), // scheduled | completed | cancelled
    notes: text('notes').default(''),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
  },
  (table) => [index('interviews_company_idx').on(table.companyId)],
);

// 17. interview_feedback
export const interviewFeedback = sqliteTable(
  'interview_feedback',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    interviewId: integer('interview_id')
      .references(() => interviews.id, { onDelete: 'cascade' })
      .notNull(),
    reviewerUserId: integer('reviewer_user_id').references(() => users.id, { onDelete: 'set null' }),
    rating: integer('rating').notNull().default(3), // 1-5
    recommendation: text('recommendation').notNull().default('hold'), // strong_yes | yes | hold | no
    strengths: text('strengths').default(''),
    concerns: text('concerns').default(''),
    summary: text('summary').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
  },
  (table) => [index('interview_feedback_interview_idx').on(table.interviewId)],
);

// 18. approval_records (human-in-the-loop signed decisions)
export const approvalRecords = sqliteTable(
  'approval_records',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: integer('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    candidateId: integer('candidate_id')
      .references(() => candidates.id, { onDelete: 'cascade' })
      .notNull(),
    decision: text('decision').notNull(), // shortlist | hold | under_review | recommend_offer | reject | hire
    previousStatus: text('previous_status').notNull().default('Under Review'),
    newStatus: text('new_status').notNull(),
    rationale: text('rationale').notNull(),
    requestedByUserId: integer('requested_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvedByUserId: integer('approved_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvalState: text('approval_state').notNull().default('approved'), // pending | approved | declined
    signatureHash: text('signature_hash').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
  },
  (table) => [index('approval_records_cand_idx').on(table.candidateId)],
);

// 19. model_registry
export const modelRegistry = sqliteTable('model_registry', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  modelId: text('model_id').notNull().unique(),
  name: text('name').notNull(),
  version: text('version').notNull().default('1.0.0'),
  task: text('task').notNull(), // extraction | embedding | retrieval | reranking | critic | compliance | ocr
  tier: text('tier').notNull().default('tier-3-fallback'), // tier-1-gemini-free | tier-2-local-onnx | tier-3-fallback
  license: text('license').notNull().default('MIT'),
  evalMetricsJson: text('eval_metrics_json', { mode: 'json' }).$type<Record<string, number | string>>().notNull().default({}),
  latencyMs: integer('latency_ms').notNull().default(0),
  costPer1kUsd: real('cost_per_1k_usd').notNull().default(0),
  fallbackModelId: text('fallback_model_id').default(''),
  owner: text('owner').notNull().default('Shortlist ML Platform'),
  knownLimitations: text('known_limitations').notNull().default(''),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
});

// 20. agent_traces
export const agentTraces = sqliteTable(
  'agent_traces',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    runId: integer('run_id')
      .references(() => pipelineRuns.id, { onDelete: 'cascade' })
      .notNull(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    agentName: text('agent_name').notNull(),
    stage: text('stage').notNull(),
    status: text('status').notNull().default('completed'), // running | completed | warning | failed
    tier: text('tier').notNull().default('tier-3-fallback'),
    modelId: text('model_id').notNull().default('local-deterministic'),
    toolName: text('tool_name').default(''),
    latencyMs: integer('latency_ms').notNull().default(0),
    inputSummary: text('input_summary').notNull().default(''),
    outputSummary: text('output_summary').notNull().default(''),
    metadataJson: text('metadata_json', { mode: 'json' }).$type<Record<string, unknown>>().notNull().default({}),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
  },
  (table) => [index('agent_traces_run_idx').on(table.runId)],
);

// 21. audit_logs
export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    companyId: integer('company_id').references(() => companies.id, { onDelete: 'set null' }),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull().default('system'),
    actorRole: text('actor_role').notNull().default('system'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull().default(''),
    detailsJson: text('details_json', { mode: 'json' }).$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text('ip_address').default(''),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
  },
  (table) => [index('audit_logs_company_idx').on(table.companyId)],
);

// 22. processing_jobs (bulk resume upload worker queue)
export const processingJobs = sqliteTable(
  'processing_jobs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    batchId: text('batch_id').notNull(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    jobId: integer('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    resumeId: integer('resume_id').references(() => resumes.id, { onDelete: 'cascade' }),
    filename: text('filename').notNull(),
    status: text('status').notNull().default('pending'), // pending | processing | completed | failed | duplicate
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    errorMessage: text('error_message'),
    stage: text('stage').notNull().default('queued'),
    progressPct: integer('progress_pct').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
  },
  (table) => [
    index('processing_jobs_batch_idx').on(table.batchId),
    index('processing_jobs_company_idx').on(table.companyId),
  ],
);

// 23. eval_runs
export const evalRuns = sqliteTable('eval_runs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  evalKey: text('eval_key').notNull().unique(),
  datasetName: text('dataset_name').notNull(),
  queryCount: integer('query_count').notNull().default(5),
  documentCount: integer('document_count').notNull().default(50),
  cohensKappa: real('cohens_kappa').notNull().default(0),
  exactAgreement: real('exact_agreement').notNull().default(0),
  gainOverBm25Pct: real('gain_over_bm25_pct').notNull().default(0),
  pairedPValue: real('paired_p_value').notNull().default(1),
  passLineMet: integer('pass_line_met', { mode: 'boolean' }).notNull().default(false),
  freeMode: integer('free_mode', { mode: 'boolean' }).notNull().default(true),
  variantsJson: text('variants_json', { mode: 'json' }).$type<Array<Record<string, unknown>>>().notNull().default([]),
  fairnessSlicesJson: text('fairness_slices_json', { mode: 'json' }).$type<Array<Record<string, unknown>>>().notNull().default([]),
  notes: text('notes').default(''),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
});

// 24. app_settings
export const appSettings = sqliteTable('app_settings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  key: text('key').notNull().unique(),
  valueJson: text('value_json', { mode: 'json' }).$type<unknown>().notNull(),
  description: text('description').default(''),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(nowMs),
});
