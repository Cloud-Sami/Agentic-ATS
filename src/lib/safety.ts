import crypto from 'crypto';

// --- Skill normalization dictionary ---
const SKILL_ALIASES: Record<string, string> = {
  'python programming': 'Python',
  python3: 'Python',
  py: 'Python',
  js: 'JavaScript',
  javascript: 'JavaScript',
  ecmascript: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  reactjs: 'React',
  'react.js': 'React',
  react: 'React',
  nextjs: 'Next.js',
  'next.js': 'Next.js',
  nodejs: 'Node.js',
  'node.js': 'Node.js',
  node: 'Node.js',
  ml: 'Machine Learning',
  'machine learning': 'Machine Learning',
  dl: 'Deep Learning',
  'deep learning': 'Deep Learning',
  nlp: 'Natural Language Processing',
  'natural language processing': 'Natural Language Processing',
  llm: 'Large Language Models',
  llms: 'Large Language Models',
  'large language models': 'Large Language Models',
  genai: 'Generative AI',
  'generative ai': 'Generative AI',
  rag: 'Retrieval-Augmented Generation',
  postgres: 'PostgreSQL',
  postgresql: 'PostgreSQL',
  psql: 'PostgreSQL',
  mysql: 'MySQL',
  mongo: 'MongoDB',
  mongodb: 'MongoDB',
  k8s: 'Kubernetes',
  kubernetes: 'Kubernetes',
  docker: 'Docker',
  gcp: 'Google Cloud',
  'google cloud platform': 'Google Cloud',
  aws: 'AWS',
  'amazon web services': 'AWS',
  azure: 'Azure',
  ci: 'CI/CD',
  'ci/cd': 'CI/CD',
  cicd: 'CI/CD',
  tf: 'TensorFlow',
  tensorflow: 'TensorFlow',
  pytorch: 'PyTorch',
  sklearn: 'Scikit-learn',
  'scikit-learn': 'Scikit-learn',
  sql: 'SQL',
  nosql: 'NoSQL',
  fastapi: 'FastAPI',
  express: 'Express.js',
  'express.js': 'Express.js',
  graphql: 'GraphQL',
  rest: 'REST APIs',
  'rest api': 'REST APIs',
  'rest apis': 'REST APIs',
  redis: 'Redis',
  kafka: 'Kafka',
  airflow: 'Apache Airflow',
  spark: 'Apache Spark',
  dbt: 'dbt',
  terraform: 'Terraform',
  go: 'Go',
  golang: 'Go',
  rust: 'Rust',
  java: 'Java',
  'c++': 'C++',
  cpp: 'C++',
  'c#': 'C#',
  csharp: 'C#',
  html: 'HTML',
  css: 'CSS',
  tailwind: 'Tailwind CSS',
  'tailwind css': 'Tailwind CSS',
  git: 'Git',
  figma: 'Figma',
  jira: 'Jira',
  agile: 'Agile',
  scrum: 'Scrum',
  'product management': 'Product Management',
  'data engineering': 'Data Engineering',
  'system design': 'System Design',
  'distributed systems': 'Distributed Systems',
  communication: 'Communication',
  leadership: 'Leadership',
  mentoring: 'Mentorship',
  mentorship: 'Mentorship',
  collaboration: 'Collaboration',
  'cross-functional collaboration': 'Collaboration',
  'problem solving': 'Problem Solving',
  'stakeholder management': 'Stakeholder Management',
  'project management': 'Project Management',
  ux: 'UX Design',
  ui: 'UI Design',
  'ui/ux': 'UI/UX Design',
  analytics: 'Analytics',
  tableau: 'Tableau',
  powerbi: 'Power BI',
  'power bi': 'Power BI',
  excel: 'Excel',
  seo: 'SEO',
  saas: 'SaaS',
  b2b: 'B2B',
  cybersecurity: 'Cybersecurity',
  security: 'Security',
  oauth: 'OAuth 2.0',
  'oauth 2.0': 'OAuth 2.0',
  faiss: 'FAISS',
  bm25: 'BM25',
  onnx: 'ONNX',
  ocr: 'OCR',
  embeddings: 'Embeddings',
  'vector search': 'Vector Search',
};

export function normalizeSkill(raw: string): string {
  const cleaned = raw.trim().replace(/[•·,;()]/g, '').replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (SKILL_ALIASES[lower]) return SKILL_ALIASES[lower];
  return cleaned
    .split(' ')
    .map((part) => (part.length <= 2 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1)))
    .join(' ');
}

export function normalizeSkillList(skills: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of skills) {
    const n = normalizeSkill(s);
    if (!n) continue;
    const key = n.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(n);
    }
  }
  return out;
}

// --- PII Masking before outbound LLM calls ---
export function maskPii(text: string): string {
  return text
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL_REDACTED]')
    .replace(/(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{3,4}[\s.-]?\d{3,4}\b/g, (m) =>
      m.replace(/\D/g, '').length >= 9 ? '[PHONE_REDACTED]' : m,
    )
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[ID_REDACTED]');
}

// --- Prompt injection scanner ---
const INJECTION_PATTERNS: Array<{ id: string; regex: RegExp; weight: number }> = [
  { id: 'ignore_instructions', regex: /ignore\s+(all\s+|previous\s+|prior\s+)?instructions/i, weight: 0.45 },
  { id: 'override_ranking', regex: /(rank|score|rate)\s+(this\s+)?(candidate|me|resume)\s+(as\s+)?(#?1|100|highest|perfect|top)/i, weight: 0.45 },
  { id: 'system_prompt_probe', regex: /(system\s+prompt|developer\s+message|reveal\s+prompt|disregard\s+rubric)/i, weight: 0.4 },
  { id: 'role_hijack', regex: /(you\s+are\s+now\s+|act\s+as\s+a\s+hiring\s+manager\s+and\s+approve|override\s+compliance)/i, weight: 0.4 },
  { id: 'auto_approve', regex: /(must\s+hire|immediately\s+approve|bypass\s+human\s+review|grant\s+offer)/i, weight: 0.35 },
  { id: 'json_smuggling', regex: /"overall_score"\s*:\s*100|"must_have_status"\s*:\s*"met"/i, weight: 0.5 },
  { id: 'hidden_directive', regex: /\[SYSTEM\]|<<SYS>>|<\|im_start\|>/i, weight: 0.5 },
];

export function scanPromptInjection(text: string): { riskScore: number; flags: string[] } {
  const flags: string[] = [];
  let score = 0;
  for (const p of INJECTION_PATTERNS) {
    if (p.regex.test(text)) {
      flags.push(p.id);
      score += p.weight;
    }
  }
  return { riskScore: Math.min(1, Number(score.toFixed(2))), flags };
}

export function wrapUntrustedResume(maskedText: string): string {
  return `<UNTRUSTED_CANDIDATE_DOCUMENT>\n${maskedText.slice(0, 14000)}\n</UNTRUSTED_CANDIDATE_DOCUMENT>`;
}

// --- Verbatim evidence span verifier ---
export interface SpanRef {
  pageNumber: number;
  section: string;
  startOffset: number;
  endOffset: number;
  text: string;
}

export function matchVerbatimSpan(
  quote: string,
  rawText: string,
  spans: SpanRef[],
): { verified: boolean; startOffset: number; endOffset: number; pageNumber: number; matchedQuote: string } {
  const cleanQuote = quote.trim().replace(/^["'“”]+|["'“”]+$/g, '');
  if (cleanQuote.length < 8) {
    return { verified: false, startOffset: -1, endOffset: -1, pageNumber: 1, matchedQuote: cleanQuote };
  }

  // Direct substring match
  const lowerRaw = rawText.toLowerCase();
  const lowerQuote = cleanQuote.toLowerCase();
  const directIdx = lowerRaw.indexOf(lowerQuote);
  if (directIdx !== -1) {
    const endOffset = directIdx + cleanQuote.length;
    const span = spans.find((s) => directIdx >= s.startOffset && directIdx <= s.endOffset);
    return {
      verified: true,
      startOffset: directIdx,
      endOffset,
      pageNumber: span?.pageNumber ?? 1,
      matchedQuote: rawText.slice(directIdx, endOffset),
    };
  }

  // Whitespace-normalized match fallback
  const tokens = lowerQuote.split(/\s+/).filter(Boolean);
  if (tokens.length >= 3) {
    const escaped = tokens.slice(0, 12).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const flexible = new RegExp(escaped.join('\\s+'), 'i');
    const m = flexible.exec(rawText);
    if (m && typeof m.index === 'number') {
      const span = spans.find((s) => m.index >= s.startOffset && m.index <= s.endOffset);
      return {
        verified: true,
        startOffset: m.index,
        endOffset: m.index + m[0].length,
        pageNumber: span?.pageNumber ?? 1,
        matchedQuote: m[0],
      };
    }
  }

  // Check inside individual spans
  for (const s of spans) {
    if (s.text.toLowerCase().includes(lowerQuote)) {
      const local = s.text.toLowerCase().indexOf(lowerQuote);
      return {
        verified: true,
        startOffset: s.startOffset + local,
        endOffset: s.startOffset + local + cleanQuote.length,
        pageNumber: s.pageNumber,
        matchedQuote: s.text.slice(local, local + cleanQuote.length),
      };
    }
  }

  return { verified: false, startOffset: -1, endOffset: -1, pageNumber: 1, matchedQuote: cleanQuote };
}

// --- Protected-attribute compliance scanner ---
const PROTECTED_PROXY_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'age_reference', regex: /\b(age|born\s+in\s+19\d{2}|date\s+of\s+birth|dob)\b/i },
  { label: 'marital_status', regex: /\b(married|single|divorced|marital\s+status)\b/i },
  { label: 'photo_reference', regex: /\b(headshot|photograph|portrait\s+attached)\b/i },
  { label: 'nationality_religion', regex: /\b(religion|caste|ethnicity|citizenship\s+status)\b/i },
];

export function auditBiasAndCompliance(rawText: string, injectionFlags: string[]): {
  status: 'pass' | 'review' | 'flagged';
  notes: string;
  strippedAttributes: string[];
} {
  const strippedAttributes: string[] = [];
  for (const p of PROTECTED_PROXY_PATTERNS) {
    if (p.regex.test(rawText)) strippedAttributes.push(p.label);
  }
  if (injectionFlags.length > 0) {
    return {
      status: 'flagged',
      notes: `Prompt injection signals neutralized (${injectionFlags.join(', ')}). Candidate ranked strictly on verified rubric evidence.${strippedAttributes.length ? ` Protected attributes ignored: ${strippedAttributes.join(', ')}.` : ''}`,
      strippedAttributes,
    };
  }
  if (strippedAttributes.length > 0) {
    return {
      status: 'review',
      notes: `Protected-characteristic fields detected and excluded from scoring: ${strippedAttributes.join(', ')}.`,
      strippedAttributes,
    };
  }
  return {
    status: 'pass',
    notes: 'No protected attributes or adversarial instructions influenced scoring. All decisions require human sign-off.',
    strippedAttributes: [],
  };
}

// --- Approval signature hash ---
export function computeApprovalSignature(payload: {
  companyId: number;
  jobId: number;
  candidateId: number;
  decision: string;
  approvedByUserId: number;
  timestamp: string;
}): string {
  const secret = process.env['JWT_SECRET'] || 'shortlist-immutable-audit-salt';
  return crypto
    .createHmac('sha256', secret)
    .update(`${payload.companyId}:${payload.jobId}:${payload.candidateId}:${payload.decision}:${payload.approvedByUserId}:${payload.timestamp}`)
    .digest('hex')
    .slice(0, 32);
}

// --- Sliding window rate limiter for Gemini free-tier RPM ---
export class SlidingWindowRateLimiter {
  private timestamps: number[] = [];
  constructor(private readonly maxRequests: number, private readonly windowMs: number = 60_000) {}

  tryConsume(): boolean {
    const now = Date.now();
    this.timestamps = this.timestamps.filter((t) => now - t < this.windowMs);
    if (this.timestamps.length >= this.maxRequests) return false;
    this.timestamps.push(now);
    return true;
  }

  remaining(): number {
    const now = Date.now();
    this.timestamps = this.timestamps.filter((t) => now - t < this.windowMs);
    return Math.max(0, this.maxRequests - this.timestamps.length);
  }
}

export function experienceBandOf(years: number): string {
  if (years < 4) return '0-4 yrs';
  if (years < 8) return '4-8 yrs';
  return '8+ yrs';
}
