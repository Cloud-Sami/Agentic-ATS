import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.ts';

// Configurable absolute SQLite database path rooted at the app directory
export const SQLITE_DB_PATH = path.resolve(
  process.env['SQLITE_DB_PATH'] || path.join(process.cwd(), 'ats_database.db'),
);

// Ensure parent directory exists if SQLITE_DB_PATH points to a subdirectory
const dbDir = path.dirname(SQLITE_DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const sqlite = new Database(SQLITE_DB_PATH);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');
sqlite.pragma('busy_timeout = 5000');

let schemaInitialized = false;

export function initSqliteSchema(): void {
  if (schemaInitialized) return;

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      industry TEXT NOT NULL DEFAULT 'Technology',
      website TEXT DEFAULT '',
      size TEXT DEFAULT '50-200',
      location TEXT DEFAULT '',
      description TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      retention_days INTEGER NOT NULL DEFAULT 365,
      settings_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'general'
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS role_permissions_unique_idx ON role_permissions(role_id, permission_id);

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uid TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT 'Recruiter',
      avatar_url TEXT DEFAULT '',
      password_hash TEXT,
      role_id INTEGER NOT NULL REFERENCES roles(id),
      company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      permissions_json TEXT NOT NULL DEFAULT '[]',
      reset_token_hash TEXT,
      reset_token_expires_at INTEGER,
      last_login_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS users_company_idx ON users(company_id);

    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      recruiter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT 'Engineering',
      description TEXT NOT NULL,
      required_technical_skills TEXT NOT NULL DEFAULT '[]',
      required_soft_skills TEXT NOT NULL DEFAULT '[]',
      minimum_education TEXT NOT NULL DEFAULT '',
      minimum_experience_years REAL NOT NULL DEFAULT 0,
      preferred_certifications TEXT NOT NULL DEFAULT '[]',
      employment_type TEXT NOT NULL DEFAULT 'Full-time',
      location TEXT NOT NULL DEFAULT 'Remote',
      work_mode TEXT NOT NULL DEFAULT 'Remote',
      must_have_requirements TEXT NOT NULL DEFAULT '[]',
      nice_to_have_requirements TEXT NOT NULL DEFAULT '[]',
      deadline TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      scoring_weights_json TEXT NOT NULL DEFAULT '{"skills":0.35,"experience":0.25,"education":0.15,"qualifications":0.15,"preferred":0.1}',
      requirements_reviewed INTEGER NOT NULL DEFAULT 0,
      is_eval_fixture INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS jobs_company_idx ON jobs(company_id);
    CREATE INDEX IF NOT EXISTS jobs_recruiter_idx ON jobs(recruiter_id);

    CREATE TABLE IF NOT EXISTS job_requirements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      label TEXT NOT NULL,
      normalized_label TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'must_have',
      weight REAL NOT NULL DEFAULT 1.0,
      extracted_by_model TEXT NOT NULL DEFAULT 'local-jd-extractor-v1',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS job_requirements_job_idx ON job_requirements(job_id);

    CREATE TABLE IF NOT EXISTS resumes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      uploaded_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      original_filename TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      sha256_hash TEXT NOT NULL,
      page_count INTEGER NOT NULL DEFAULT 1,
      raw_text TEXT NOT NULL DEFAULT '',
      used_ocr INTEGER NOT NULL DEFAULT 0,
      parse_status TEXT NOT NULL DEFAULT 'pending',
      parse_error TEXT,
      injection_risk_score REAL NOT NULL DEFAULT 0,
      injection_flags_json TEXT NOT NULL DEFAULT '[]',
      is_synthetic INTEGER NOT NULL DEFAULT 0,
      embedding_vector TEXT,
      embedding_model TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS resumes_company_job_idx ON resumes(company_id, job_id);
    CREATE INDEX IF NOT EXISTS resumes_hash_idx ON resumes(sha256_hash);

    CREATE TABLE IF NOT EXISTS resume_spans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resume_id INTEGER NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
      page_number INTEGER NOT NULL DEFAULT 1,
      section TEXT NOT NULL DEFAULT 'body',
      start_offset INTEGER NOT NULL,
      end_offset INTEGER NOT NULL,
      text TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS resume_spans_resume_idx ON resume_spans(resume_id);

    CREATE TABLE IF NOT EXISTS candidates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      resume_id INTEGER NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      email TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      location TEXT DEFAULT '',
      headline TEXT DEFAULT '',
      summary TEXT DEFAULT '',
      total_experience_years REAL NOT NULL DEFAULT 0,
      highest_education TEXT DEFAULT '',
      projects_json TEXT NOT NULL DEFAULT '[]',
      certifications_json TEXT NOT NULL DEFAULT '[]',
      achievements_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'New Application',
      extraction_confidence REAL NOT NULL DEFAULT 0.85,
      is_synthetic INTEGER NOT NULL DEFAULT 0,
      experience_band TEXT NOT NULL DEFAULT '4-8 yrs',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS candidates_company_job_idx ON candidates(company_id, job_id);
    CREATE INDEX IF NOT EXISTS candidates_resume_idx ON candidates(resume_id);

    CREATE TABLE IF NOT EXISTS candidate_skills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
      raw_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      skill_type TEXT NOT NULL DEFAULT 'technical',
      confidence REAL NOT NULL DEFAULT 0.9,
      page_number INTEGER NOT NULL DEFAULT 1,
      evidence_span TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS candidate_skills_cand_idx ON candidate_skills(candidate_id);

    CREATE TABLE IF NOT EXISTS candidate_experience (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
      employer TEXT NOT NULL,
      role_title TEXT NOT NULL,
      start_date TEXT DEFAULT '',
      end_date TEXT DEFAULT '',
      duration_years REAL NOT NULL DEFAULT 0,
      summary TEXT DEFAULT '',
      page_number INTEGER NOT NULL DEFAULT 1,
      evidence_span TEXT DEFAULT '',
      confidence REAL NOT NULL DEFAULT 0.85
    );
    CREATE INDEX IF NOT EXISTS candidate_exp_cand_idx ON candidate_experience(candidate_id);

    CREATE TABLE IF NOT EXISTS candidate_education (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
      institution TEXT NOT NULL,
      degree TEXT NOT NULL,
      field_of_study TEXT DEFAULT '',
      graduation_year TEXT DEFAULT '',
      page_number INTEGER NOT NULL DEFAULT 1,
      evidence_span TEXT DEFAULT '',
      confidence REAL NOT NULL DEFAULT 0.88
    );
    CREATE INDEX IF NOT EXISTS candidate_edu_cand_idx ON candidate_education(candidate_id);

    CREATE TABLE IF NOT EXISTS pipeline_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_key TEXT NOT NULL UNIQUE,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      triggered_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      current_stage TEXT NOT NULL DEFAULT 'plan',
      iteration_count INTEGER NOT NULL DEFAULT 0,
      max_iterations INTEGER NOT NULL DEFAULT 3,
      candidate_count INTEGER NOT NULL DEFAULT 0,
      active_tier TEXT NOT NULL DEFAULT 'tier-3-fallback',
      free_mode_used INTEGER NOT NULL DEFAULT 0,
      models_used_json TEXT NOT NULL DEFAULT '[]',
      checkpoints_json TEXT NOT NULL DEFAULT '{}',
      error_message TEXT,
      started_at INTEGER NOT NULL,
      completed_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS pipeline_runs_job_idx ON pipeline_runs(job_id);

    CREATE TABLE IF NOT EXISTS rankings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
      run_id INTEGER REFERENCES pipeline_runs(id) ON DELETE SET NULL,
      rank_position INTEGER NOT NULL DEFAULT 1,
      overall_score REAL NOT NULL DEFAULT 0,
      bm25_score REAL NOT NULL DEFAULT 0,
      dense_score REAL NOT NULL DEFAULT 0,
      rrf_score REAL NOT NULL DEFAULT 0,
      rerank_score REAL NOT NULL DEFAULT 0,
      skills_score REAL NOT NULL DEFAULT 0,
      experience_score REAL NOT NULL DEFAULT 0,
      education_score REAL NOT NULL DEFAULT 0,
      qualifications_score REAL NOT NULL DEFAULT 0,
      preferred_score REAL NOT NULL DEFAULT 0,
      must_have_status TEXT NOT NULL DEFAULT 'partial',
      matched_requirements_json TEXT NOT NULL DEFAULT '[]',
      partial_requirements_json TEXT NOT NULL DEFAULT '[]',
      missing_requirements_json TEXT NOT NULL DEFAULT '[]',
      strengths_json TEXT NOT NULL DEFAULT '[]',
      weaknesses_json TEXT NOT NULL DEFAULT '[]',
      ai_explanation TEXT NOT NULL DEFAULT '',
      critic_notes TEXT DEFAULT '',
      compliance_status TEXT NOT NULL DEFAULT 'pass',
      compliance_notes TEXT DEFAULT '',
      confidence REAL NOT NULL DEFAULT 0.82,
      models_used_json TEXT NOT NULL DEFAULT '[]',
      active_tier TEXT NOT NULL DEFAULT 'tier-3-fallback',
      fallback_used INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS rankings_job_idx ON rankings(job_id);
    CREATE INDEX IF NOT EXISTS rankings_cand_idx ON rankings(candidate_id);

    CREATE TABLE IF NOT EXISTS ranking_evidence (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ranking_id INTEGER NOT NULL REFERENCES rankings(id) ON DELETE CASCADE,
      candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
      requirement_label TEXT NOT NULL,
      match_status TEXT NOT NULL DEFAULT 'matched',
      quote_text TEXT NOT NULL DEFAULT '',
      source_document TEXT NOT NULL DEFAULT '',
      page_number INTEGER NOT NULL DEFAULT 1,
      start_offset INTEGER NOT NULL DEFAULT -1,
      end_offset INTEGER NOT NULL DEFAULT -1,
      verified_verbatim INTEGER NOT NULL DEFAULT 0,
      confidence REAL NOT NULL DEFAULT 0.85,
      rationale TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS ranking_evidence_ranking_idx ON ranking_evidence(ranking_id);

    CREATE TABLE IF NOT EXISTS interviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
      interviewer_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      scheduled_at INTEGER NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 45,
      interview_type TEXT NOT NULL DEFAULT 'Technical Screen',
      location_or_link TEXT DEFAULT 'Video Conference',
      status TEXT NOT NULL DEFAULT 'scheduled',
      notes TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS interviews_company_idx ON interviews(company_id);

    CREATE TABLE IF NOT EXISTS interview_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      interview_id INTEGER NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
      reviewer_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      rating INTEGER NOT NULL DEFAULT 3,
      recommendation TEXT NOT NULL DEFAULT 'hold',
      strengths TEXT DEFAULT '',
      concerns TEXT DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS interview_feedback_interview_idx ON interview_feedback(interview_id);

    CREATE TABLE IF NOT EXISTS approval_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
      decision TEXT NOT NULL,
      previous_status TEXT NOT NULL DEFAULT 'Under Review',
      new_status TEXT NOT NULL,
      rationale TEXT NOT NULL,
      requested_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approved_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approval_state TEXT NOT NULL DEFAULT 'approved',
      signature_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS approval_records_cand_idx ON approval_records(candidate_id);

    CREATE TABLE IF NOT EXISTS model_registry (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      model_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      version TEXT NOT NULL DEFAULT '1.0.0',
      task TEXT NOT NULL,
      tier TEXT NOT NULL DEFAULT 'tier-3-fallback',
      license TEXT NOT NULL DEFAULT 'MIT',
      eval_metrics_json TEXT NOT NULL DEFAULT '{}',
      latency_ms INTEGER NOT NULL DEFAULT 0,
      cost_per_1k_usd REAL NOT NULL DEFAULT 0,
      fallback_model_id TEXT DEFAULT '',
      owner TEXT NOT NULL DEFAULT 'Shortlist ML Platform',
      known_limitations TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_traces (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL REFERENCES pipeline_runs(id) ON DELETE CASCADE,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      agent_name TEXT NOT NULL,
      stage TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed',
      tier TEXT NOT NULL DEFAULT 'tier-3-fallback',
      model_id TEXT NOT NULL DEFAULT 'local-deterministic',
      tool_name TEXT DEFAULT '',
      latency_ms INTEGER NOT NULL DEFAULT 0,
      input_summary TEXT NOT NULL DEFAULT '',
      output_summary TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS agent_traces_run_idx ON agent_traces(run_id);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
      actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      actor_email TEXT NOT NULL DEFAULT 'system',
      actor_role TEXT NOT NULL DEFAULT 'system',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '{}',
      ip_address TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS audit_logs_company_idx ON audit_logs(company_id);

    CREATE TABLE IF NOT EXISTS processing_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id TEXT NOT NULL,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      resume_id INTEGER REFERENCES resumes(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      error_message TEXT,
      stage TEXT NOT NULL DEFAULT 'queued',
      progress_pct INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS processing_jobs_batch_idx ON processing_jobs(batch_id);
    CREATE INDEX IF NOT EXISTS processing_jobs_company_idx ON processing_jobs(company_id);

    CREATE TABLE IF NOT EXISTS eval_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      eval_key TEXT NOT NULL UNIQUE,
      dataset_name TEXT NOT NULL,
      query_count INTEGER NOT NULL DEFAULT 5,
      document_count INTEGER NOT NULL DEFAULT 50,
      cohens_kappa REAL NOT NULL DEFAULT 0,
      exact_agreement REAL NOT NULL DEFAULT 0,
      gain_over_bm25_pct REAL NOT NULL DEFAULT 0,
      paired_p_value REAL NOT NULL DEFAULT 1,
      pass_line_met INTEGER NOT NULL DEFAULT 0,
      free_mode INTEGER NOT NULL DEFAULT 1,
      variants_json TEXT NOT NULL DEFAULT '[]',
      fairness_slices_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT NOT NULL UNIQUE,
      value_json TEXT NOT NULL,
      description TEXT DEFAULT '',
      updated_at INTEGER NOT NULL
    );
  `);

  // Safe idempotent migration for pre-existing rankings tables missing new columns
  const cols = sqlite.prepare(`PRAGMA table_info(rankings)`).all() as Array<{ name: string }>;
  const colNames = new Set(cols.map((c) => c.name));
  if (!colNames.has('strengths_json')) {
    sqlite.exec(`ALTER TABLE rankings ADD COLUMN strengths_json TEXT NOT NULL DEFAULT '[]';`);
  }
  if (!colNames.has('weaknesses_json')) {
    sqlite.exec(`ALTER TABLE rankings ADD COLUMN weaknesses_json TEXT NOT NULL DEFAULT '[]';`);
  }
  if (!colNames.has('ai_explanation')) {
    sqlite.exec(`ALTER TABLE rankings ADD COLUMN ai_explanation TEXT NOT NULL DEFAULT '';`);
  }

  schemaInitialized = true;
}

// Initialize schema immediately on module import so every query finds all tables ready
initSqliteSchema();

export const db = drizzle(sqlite, { schema });
