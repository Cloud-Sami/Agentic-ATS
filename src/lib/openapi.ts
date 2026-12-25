export function buildOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Shortlist — Agentic Applicant Tracking System API',
      version: '3.0.0',
      description:
        'Local-first SQLite Agentic ATS REST API with strictly two roles (Admin & Recruiter), bulk resume parsing with OCR fallback, hybrid BM25 + dense RRF (k=60) retrieval, 7-stage agent state machine traces, verbatim evidence verification, strengths/weaknesses explanations, signed human approval records, model registry, audit logs, and evaluation harness.',
    },
    servers: [{ url: '/api/v1' }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      '/auth/login': { post: { summary: 'Sign in as Admin or Recruiter', tags: ['Auth'] } },
      '/auth/forgot-password': { post: { summary: 'Queue password reset request', tags: ['Auth'] } },
      '/auth/me': { get: { summary: 'Get authenticated user profile and role', tags: ['Auth'] } },
      '/dashboard/stats': { get: { summary: 'Role-scoped live SQLite dashboard analytics', tags: ['Dashboard'] } },
      '/companies': {
        get: { summary: 'List organizations (Admin)', tags: ['Companies'] },
        post: { summary: 'Create organization (Admin)', tags: ['Companies'] },
      },
      '/companies/{id}': {
        patch: { summary: 'Update or suspend organization (Admin)', tags: ['Companies'] },
        delete: { summary: 'Delete organization (Admin)', tags: ['Companies'] },
      },
      '/users': {
        get: { summary: 'List Admin & Recruiter accounts (Admin)', tags: ['Users'] },
        post: { summary: 'Create Recruiter or Admin account (Admin)', tags: ['Users'] },
      },
      '/users/{id}': {
        patch: { summary: 'Edit account, toggle active status, or update role (Admin)', tags: ['Users'] },
        delete: { summary: 'Delete recruiter/admin account (Admin)', tags: ['Users'] },
      },
      '/roles': { get: { summary: 'List Admin & Recruiter roles and permissions (Admin)', tags: ['Users'] } },
      '/jobs': {
        get: { summary: 'List jobs (Admin: all, Recruiter: own only)', tags: ['Jobs'] },
        post: { summary: 'Create job vacancy and extract requirements via JD Extractor Agent', tags: ['Jobs'] },
      },
      '/jobs/{id}': {
        get: { summary: 'Get job details and structured requirements (ownership checked)', tags: ['Jobs'] },
        patch: { summary: 'Update job description, weights, or reviewed requirements', tags: ['Jobs'] },
        delete: { summary: 'Delete job vacancy', tags: ['Jobs'] },
      },
      '/jobs/{id}/extract-requirements': {
        post: { summary: 'Run JD Extractor Agent to extract structured requirements', tags: ['Jobs'] },
      },
      '/resumes/upload': {
        post: { summary: 'Upload single or bulk resumes (PDF/DOCX/TXT/PNG/JPG)', tags: ['Resumes'] },
      },
      '/processing-jobs': {
        get: { summary: 'Monitor bulk resume upload processing queue & batch status', tags: ['Resumes'] },
      },
      '/processing-jobs/{id}/retry': {
        post: { summary: 'Retry a failed resume processing job', tags: ['Resumes'] },
      },
      '/resumes/{id}/download': {
        get: { summary: 'Download original resume file (ownership checked)', tags: ['Resumes'] },
      },
      '/jobs/{id}/run-pipeline': {
        post: { summary: 'Start 7-stage agentic pipeline (Plan -> Extract -> Retrieve -> Rerank -> Verify -> Critic -> Compliance)', tags: ['Pipeline'] },
      },
      '/pipeline-runs/{runKey}/stream': {
        get: { summary: 'Stream live agent traces via Server-Sent Events (SSE)', tags: ['Pipeline'] },
      },
      '/pipeline-runs': {
        get: { summary: 'List pipeline runs and agent traces (ownership checked)', tags: ['Pipeline'] },
      },
      '/candidates': {
        get: { summary: 'List applicant candidates with rankings, strengths, weaknesses, and scores', tags: ['Candidates'] },
      },
      '/candidates/{id}': {
        get: { summary: 'Get candidate profile, spans, ranking subscores, strengths, weaknesses, and verbatim evidence', tags: ['Candidates'] },
        delete: { summary: 'GDPR erasure of candidate, structured records, and stored resume file', tags: ['Candidates'] },
      },
      '/candidates/{id}/decision': {
        post: { summary: 'Record signed human approval decision (shortlist / hold / recommend_offer / reject / hire)', tags: ['Approvals'] },
      },
      '/candidates/compare': {
        get: { summary: 'Side-by-side comparison of 2-4 candidates', tags: ['Candidates'] },
      },
      '/interviews': {
        get: { summary: 'List scheduled interviews and feedback (ownership checked)', tags: ['Interviews'] },
        post: { summary: 'Schedule interview for candidate', tags: ['Interviews'] },
      },
      '/interviews/{id}/feedback': {
        post: { summary: 'Submit structured interview feedback and rating', tags: ['Interviews'] },
      },
      '/models': {
        get: { summary: 'List AI Model Registry with version, license, metrics, latency, cost, and fallbacks', tags: ['Governance'] },
      },
      '/models/{id}': {
        patch: { summary: 'Update model active status or metadata (Admin)', tags: ['Governance'] },
      },
      '/audit': {
        get: { summary: 'Query immutable system-wide audit logs (Admin)', tags: ['Governance'] },
      },
      '/eval/runs': {
        get: { summary: 'List ablation evaluation runs (Recall@50, nDCG@10, MRR, CIs, kappa, fairness slices)', tags: ['Evaluation'] },
      },
      '/eval/run': {
        post: { summary: 'Run live 4-variant ablation benchmark (BM25, Dense, Hybrid RRF, Hybrid + Rerank)', tags: ['Evaluation'] },
      },
      '/settings': {
        get: { summary: 'Get platform settings including Free Mode toggle (Admin)', tags: ['Settings'] },
        patch: { summary: 'Update Free Mode or retention settings (Admin)', tags: ['Settings'] },
      },
      '/openapi.json': {
        get: { summary: 'Serve OpenAPI 3.1 specification JSON', tags: ['Meta'] },
      },
    },
  };
}
