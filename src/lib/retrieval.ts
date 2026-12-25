import { normalizeSkill, normalizeSkillList } from './safety.ts';

// --- Tokenization ---
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'will', 'have', 'has',
  'had', 'been', 'being', 'you', 'your', 'our', 'their', 'about', 'into', 'over', 'after', 'before',
  'between', 'through', 'during', 'under', 'also', 'such', 'other', 'more', 'most', 'can', 'may',
  'must', 'should', 'using', 'used', 'work', 'worked', 'working', 'team', 'years', 'year', 'role',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

// --- Okapi BM25 ---
export interface RetrievalDocument {
  id: number;
  text: string;
  normalizedSkills?: string[];
  embedding?: number[] | null;
}

export function computeBm25Scores(queryText: string, docs: RetrievalDocument[], k1 = 1.5, b = 0.75): Map<number, number> {
  const scores = new Map<number, number>();
  if (docs.length === 0) return scores;

  const queryTerms = tokenize(queryText);
  if (queryTerms.length === 0) {
    for (const d of docs) scores.set(d.id, 0);
    return scores;
  }

  const docTokens = docs.map((d) => tokenize(`${d.text} ${(d.normalizedSkills ?? []).join(' ')}`));
  const avgLen = docTokens.reduce((sum, toks) => sum + toks.length, 0) / docs.length || 1;
  const df = new Map<string, number>();

  for (const toks of docTokens) {
    const uniq = new Set(toks);
    for (const t of uniq) df.set(t, (df.get(t) ?? 0) + 1);
  }

  const N = docs.length;
  docs.forEach((doc, idx) => {
    const toks = docTokens[idx];
    const tf = new Map<string, number>();
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
    let score = 0;
    const lenNorm = k1 * (1 - b + b * (toks.length / avgLen));
    for (const term of queryTerms) {
      const f = tf.get(term) ?? 0;
      if (f === 0) continue;
      const n = df.get(term) ?? 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + lenNorm));
    }
    scores.set(doc.id, score);
  });

  // Normalize to 0..1 range
  const vals = Array.from(scores.values());
  const maxVal = Math.max(...vals, 0.0001);
  for (const [id, v] of scores.entries()) {
    scores.set(id, Number((v / maxVal).toFixed(4)));
  }
  return scores;
}

// --- Deterministic semantic hashed vector fallback (Tier 3 local vector index) ---
const CONCEPT_GROUPS: Record<string, string[]> = {
  backend: ['backend', 'server', 'api', 'apis', 'microservice', 'microservices', 'express', 'fastapi', 'node.js', 'go', 'java', 'python', 'rest', 'graphql'],
  frontend: ['frontend', 'ui', 'ux', 'react', 'next.js', 'typescript', 'javascript', 'tailwind', 'css', 'html', 'accessibility', 'figma'],
  data_ml: ['machine learning', 'ml', 'deep learning', 'nlp', 'llm', 'genai', 'embeddings', 'vector', 'faiss', 'bm25', 'onnx', 'pytorch', 'tensorflow', 'scikit-learn', 'rag'],
  infra: ['kubernetes', 'docker', 'terraform', 'ci/cd', 'aws', 'gcp', 'google cloud', 'azure', 'devops', 'sre', 'distributed systems', 'kafka', 'redis'],
  database: ['sql', 'postgresql', 'postgres', 'mysql', 'mongodb', 'database', 'drizzle', 'prisma', 'schema', 'query', 'data engineering', 'airflow', 'spark', 'dbt'],
  leadership: ['lead', 'staff', 'principal', 'architect', 'mentorship', 'mentor', 'manager', 'stakeholder', 'strategy', 'ownership', 'cross-functional'],
  security: ['security', 'cybersecurity', 'oauth', 'jwt', 'rbac', 'gdpr', 'pii', 'encryption', 'compliance', 'audit', 'threat'],
};

function hashToIndex(str: string, dims: number): { idx: number; sign: number } {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return { idx: Math.abs(h) % dims, sign: (h & 1) === 0 ? 1 : -1 };
}

export function deterministicEmbedText(text: string, dims = 128): number[] {
  const vec = new Array<number>(dims).fill(0);
  const lower = text.toLowerCase();
  const toks = tokenize(text);

  for (const t of toks) {
    const { idx, sign } = hashToIndex(t, dims);
    vec[idx] += sign * 1.0;
    // Character 3-grams for morphological similarity
    for (let i = 0; i <= t.length - 3; i++) {
      const ng = t.slice(i, i + 3);
      const { idx: ni, sign: ns } = hashToIndex(`ng:${ng}`, dims);
      vec[ni] += ns * 0.25;
    }
  }

  // Concept projection channels
  let cIdx = 0;
  for (const [, keywords] of Object.entries(CONCEPT_GROUPS)) {
    let hits = 0;
    for (const kw of keywords) {
      if (lower.includes(kw)) hits += 1;
    }
    if (hits > 0) {
      vec[cIdx % dims] += Math.log1p(hits) * 2.5;
    }
    cIdx++;
  }

  // L2 normalize
  let norm = 0;
  for (const v of vec) norm += v * v;
  norm = Math.sqrt(norm) || 1;
  return vec.map((v) => Number((v / norm).toFixed(5)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom === 0) return 0;
  return Math.max(0, Math.min(1, (dot / denom + 1) / 2));
}

export function computeDenseScores(
  queryEmbedding: number[],
  docs: Array<{ id: number; embedding: number[] }>,
): Map<number, number> {
  const scores = new Map<number, number>();
  for (const d of docs) {
    scores.set(d.id, Number(cosineSimilarity(queryEmbedding, d.embedding).toFixed(4)));
  }
  return scores;
}

// --- Reciprocal Rank Fusion (RRF, k=60) ---
export function reciprocalRankFusion(
  bm25Scores: Map<number, number>,
  denseScores: Map<number, number>,
  k = 60,
): Map<number, number> {
  const rankMap = (scores: Map<number, number>): Map<number, number> => {
    const sorted = Array.from(scores.entries()).sort((a, b) => b[1] - a[1]);
    const ranks = new Map<number, number>();
    sorted.forEach(([id], idx) => ranks.set(id, idx + 1));
    return ranks;
  };
  const bRank = rankMap(bm25Scores);
  const dRank = rankMap(denseScores);
  const allIds = new Set<number>([...bm25Scores.keys(), ...denseScores.keys()]);
  const fused = new Map<number, number>();

  for (const id of allIds) {
    const rb = bRank.get(id) ?? allIds.size + 1;
    const rd = dRank.get(id) ?? allIds.size + 1;
    fused.set(id, Number((1 / (k + rb) + 1 / (k + rd)).toFixed(6)));
  }
  return fused;
}

// --- Education level scoring ---
function educationRank(text: string): number {
  const lower = text.toLowerCase();
  if (/ph\.?d|doctorate/.test(lower)) return 5;
  if (/master|m\.?s\.?|m\.?sc|m\.?tech|m\.?eng|mba/.test(lower)) return 4;
  if (/bachelor|b\.?s\.?|b\.?sc|b\.?tech|b\.?eng|b\.?a\.?/.test(lower)) return 3;
  if (/associate|diploma/.test(lower)) return 2;
  if (/bootcamp|certificate|high school/.test(lower)) return 1;
  return 0;
}

export interface ScoringInput {
  job: {
    title: string;
    description: string;
    requiredTechnicalSkills: string[];
    requiredSoftSkills: string[];
    minimumEducation: string;
    minimumExperienceYears: number;
    preferredCertifications: string[];
    mustHaveRequirements: string[];
    niceToHaveRequirements: string[];
    scoringWeightsJson: {
      skills: number;
      experience: number;
      education: number;
      qualifications: number;
      preferred: number;
    };
  };
  candidate: {
    rawText: string;
    skills: string[];
    totalExperienceYears: number;
    highestEducation: string;
    certifications: string[];
  };
  bm25Score: number;
  denseScore: number;
  rrfScore: number;
}

export interface ScoringBreakdown {
  overallScore: number;
  rerankScore: number;
  skillsScore: number;
  experienceScore: number;
  educationScore: number;
  qualificationsScore: number;
  preferredScore: number;
  mustHaveStatus: 'met' | 'partial' | 'missing';
  matchedRequirements: string[];
  partialRequirements: string[];
  missingRequirements: string[];
}

export function computeDecomposedScore(input: ScoringInput): ScoringBreakdown {
  const { job, candidate } = input;
  const candSkillsNorm = new Set(normalizeSkillList(candidate.skills).map((s) => s.toLowerCase()));
  const rawLower = candidate.rawText.toLowerCase();

  const reqTech = normalizeSkillList(job.requiredTechnicalSkills);
  const reqSoft = normalizeSkillList(job.requiredSoftSkills);
  const allReqSkills = [...reqTech, ...reqSoft];

  const matched: string[] = [];
  const partial: string[] = [];
  const missing: string[] = [];

  let skillHits = 0;
  for (const sk of allReqSkills) {
    const key = sk.toLowerCase();
    if (candSkillsNorm.has(key) || rawLower.includes(key)) {
      skillHits += 1;
      matched.push(sk);
    } else {
      const words = key.split(/\s+/).filter((w) => w.length > 2);
      if (words.length > 1 && words.some((w) => rawLower.includes(w))) {
        skillHits += 0.5;
        partial.push(sk);
      } else {
        missing.push(sk);
      }
    }
  }
  const skillsScore = allReqSkills.length > 0 ? Math.min(1, skillHits / allReqSkills.length) : 0.75;

  // Experience score
  const minExp = Math.max(0, job.minimumExperienceYears || 0);
  const expRatio = minExp === 0 ? 1 : candidate.totalExperienceYears / minExp;
  const experienceScore = minExp === 0 ? 0.85 : Math.min(1, expRatio >= 1 ? 0.9 + Math.min(0.1, (expRatio - 1) * 0.05) : expRatio * 0.85);

  // Education score
  const reqEdu = educationRank(job.minimumEducation);
  const candEdu = educationRank(`${candidate.highestEducation} ${candidate.rawText}`);
  const educationScore =
    reqEdu === 0 ? 0.85 : candEdu >= reqEdu ? 1 : candEdu === reqEdu - 1 ? 0.65 : candEdu > 0 ? 0.45 : 0.3;

  // Must-have requirements check
  const mustHaves = job.mustHaveRequirements.length > 0 ? job.mustHaveRequirements : reqTech.slice(0, 4);
  let mustHits = 0;
  for (const req of mustHaves) {
    const reqTokens = tokenize(req);
    const normReq = normalizeSkill(req).toLowerCase();
    if (candSkillsNorm.has(normReq) || rawLower.includes(req.toLowerCase())) {
      mustHits += 1;
      if (!matched.includes(req)) matched.push(req);
    } else if (reqTokens.length > 0) {
      const overlap = reqTokens.filter((t) => rawLower.includes(t)).length / reqTokens.length;
      if (overlap >= 0.6) {
        mustHits += 1;
        if (!matched.includes(req)) matched.push(req);
      } else if (overlap >= 0.3) {
        mustHits += 0.5;
        if (!partial.includes(req)) partial.push(req);
      } else {
        if (!missing.includes(req)) missing.push(req);
      }
    }
  }
  const qualificationsScore = mustHaves.length > 0 ? mustHits / mustHaves.length : skillsScore;
  const mustHaveStatus: 'met' | 'partial' | 'missing' =
    qualificationsScore >= 0.8 ? 'met' : qualificationsScore >= 0.4 ? 'partial' : 'missing';

  // Preferred / certifications / nice-to-have
  const prefs = [...job.niceToHaveRequirements, ...job.preferredCertifications];
  let prefHits = 0;
  const candCertLower = candidate.certifications.join(' ').toLowerCase();
  for (const pref of prefs) {
    const pToks = tokenize(pref);
    const hit =
      candCertLower.includes(pref.toLowerCase()) ||
      rawLower.includes(pref.toLowerCase()) ||
      (pToks.length > 0 && pToks.filter((t) => rawLower.includes(t)).length / pToks.length >= 0.5);
    if (hit) prefHits += 1;
  }
  const preferredScore = prefs.length > 0 ? prefHits / prefs.length : Math.min(1, (input.bm25Score + input.denseScore) / 2);

  // Deterministic cross-overlap rerank signal blending RRF, skills, and semantic density
  const rerankScore = Number(
    Math.min(1, 0.35 * skillsScore + 0.25 * qualificationsScore + 0.2 * input.denseScore + 0.2 * input.bm25Score).toFixed(4),
  );

  const w = job.scoringWeightsJson || { skills: 0.35, experience: 0.25, education: 0.15, qualifications: 0.15, preferred: 0.1 };
  const wSum = w.skills + w.experience + w.education + w.qualifications + w.preferred || 1;
  const weighted =
    (w.skills * skillsScore +
      w.experience * experienceScore +
      w.education * educationScore +
      w.qualifications * qualificationsScore +
      w.preferred * preferredScore) /
    wSum;

  const overallScore = Number(Math.min(100, Math.max(0, (0.78 * weighted + 0.22 * rerankScore) * 100)).toFixed(1));

  return {
    overallScore,
    rerankScore,
    skillsScore: Number((skillsScore * 100).toFixed(1)),
    experienceScore: Number((experienceScore * 100).toFixed(1)),
    educationScore: Number((educationScore * 100).toFixed(1)),
    qualificationsScore: Number((qualificationsScore * 100).toFixed(1)),
    preferredScore: Number((preferredScore * 100).toFixed(1)),
    mustHaveStatus,
    matchedRequirements: matched,
    partialRequirements: partial,
    missingRequirements: missing,
  };
}

// --- Evaluation metrics (IR + agreement + bootstrap CI + paired test) ---
export function recallAtK(rankedIds: number[], relevantIds: Set<number>, k: number): number {
  if (relevantIds.size === 0) return 0;
  const top = rankedIds.slice(0, k);
  const hits = top.filter((id) => relevantIds.has(id)).length;
  return hits / relevantIds.size;
}

export function precisionAtK(rankedIds: number[], relevantIds: Set<number>, k: number): number {
  const top = rankedIds.slice(0, k);
  if (top.length === 0) return 0;
  const hits = top.filter((id) => relevantIds.has(id)).length;
  return hits / k;
}

export function mrrScore(rankedIds: number[], relevantIds: Set<number>): number {
  for (let i = 0; i < rankedIds.length; i++) {
    if (relevantIds.has(rankedIds[i])) return 1 / (i + 1);
  }
  return 0;
}

export function ndcgAtK(rankedIds: number[], relevanceGrades: Map<number, number>, k: number): number {
  const dcg = (ids: number[]) =>
    ids.slice(0, k).reduce((sum, id, idx) => {
      const rel = relevanceGrades.get(id) ?? 0;
      return sum + (Math.pow(2, rel) - 1) / Math.log2(idx + 2);
    }, 0);
  const ideal = Array.from(relevanceGrades.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
  const idcg = dcg(ideal);
  if (idcg === 0) return 0;
  return dcg(rankedIds) / idcg;
}

export function cohensKappa(labelerA: number[], labelerB: number[]): { kappa: number; exactAgreement: number } {
  const n = Math.min(labelerA.length, labelerB.length);
  if (n === 0) return { kappa: 0, exactAgreement: 0 };
  let agree = 0;
  const countsA = new Map<number, number>();
  const countsB = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    if (labelerA[i] === labelerB[i]) agree++;
    countsA.set(labelerA[i], (countsA.get(labelerA[i]) ?? 0) + 1);
    countsB.set(labelerB[i], (countsB.get(labelerB[i]) ?? 0) + 1);
  }
  const po = agree / n;
  let pe = 0;
  const classes = new Set([...countsA.keys(), ...countsB.keys()]);
  for (const c of classes) {
    pe += ((countsA.get(c) ?? 0) / n) * ((countsB.get(c) ?? 0) / n);
  }
  const kappa = pe === 1 ? 1 : (po - pe) / (1 - pe);
  return { kappa: Number(kappa.toFixed(4)), exactAgreement: Number(po.toFixed(4)) };
}

export function bootstrapCI(values: number[], iterations = 400): [number, number] {
  if (values.length === 0) return [0, 0];
  const means: number[] = [];
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let b = 0; b < iterations; b++) {
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      sum += values[Math.floor(rand() * values.length)];
    }
    means.push(sum / values.length);
  }
  means.sort((a, b) => a - b);
  return [
    Number(means[Math.floor(iterations * 0.025)].toFixed(4)),
    Number(means[Math.floor(iterations * 0.975)].toFixed(4)),
  ];
}

export function pairedSignFlipPValue(scoresA: number[], scoresB: number[], trials = 500): number {
  const n = Math.min(scoresA.length, scoresB.length);
  if (n === 0) return 1;
  const diffs = scoresA.slice(0, n).map((a, i) => a - scoresB[i]);
  const observed = Math.abs(diffs.reduce((s, d) => s + d, 0) / n);
  if (observed === 0) return 1;
  let extreme = 0;
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let t = 0; t < trials; t++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += (rand() < 0.5 ? -1 : 1) * diffs[i];
    if (Math.abs(s / n) >= observed) extreme++;
  }
  return Number(((extreme + 1) / (trials + 1)).toFixed(4));
}
