import { createRequire } from 'module';
import mammoth from 'mammoth';
import { experienceBandOf, normalizeSkill, normalizeSkillList, type SpanRef } from './safety.ts';

const require = createRequire(import.meta.url);

export interface ParsedDocument {
  rawText: string;
  pageCount: number;
  usedOcr: boolean;
  spans: SpanRef[];
}

export interface ExtractedResumeData {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  headline: string;
  summary: string;
  totalExperienceYears: number;
  highestEducation: string;
  technicalSkills: Array<{ raw: string; normalized: string; page: number; evidence: string; confidence: number }>;
  softSkills: Array<{ raw: string; normalized: string; page: number; evidence: string; confidence: number }>;
  experience: Array<{ employer: string; roleTitle: string; startDate: string; endDate: string; durationYears: number; summary: string; page: number; evidence: string; confidence: number }>;
  education: Array<{ institution: string; degree: string; fieldOfStudy: string; graduationYear: string; page: number; evidence: string; confidence: number }>;
  projects: Array<{ name: string; description: string; page: number; evidence: string }>;
  certifications: Array<{ name: string; issuer?: string; year?: string; page: number; evidence: string }>;
  achievements: Array<{ text: string; page: number; evidence: string }>;
  extractionConfidence: number;
  experienceBand: string;
}

export function buildCharacterSpans(rawText: string, pageCount: number): SpanRef[] {
  const normalized = rawText.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const spans: SpanRef[] = [];
  let offset = 0;
  let currentSection = 'header';
  const totalLen = Math.max(1, normalized.length);

  for (const line of lines) {
    const trimmed = line.trim();
    const startOffset = offset;
    const endOffset = offset + line.length;
    offset = endOffset + 1;

    if (!trimmed) continue;

    const lower = trimmed.toLowerCase();
    if (/^(summary|profile|objective)\b/.test(lower)) currentSection = 'summary';
    else if (/^(experience|work history|employment)\b/.test(lower)) currentSection = 'experience';
    else if (/^(education|academic)\b/.test(lower)) currentSection = 'education';
    else if (/^(skills|technical skills|core competencies)\b/.test(lower)) currentSection = 'skills';
    else if (/^(projects|selected projects)\b/.test(lower)) currentSection = 'projects';
    else if (/^(certifications|licenses)\b/.test(lower)) currentSection = 'certifications';
    else if (/^(achievements|awards)\b/.test(lower)) currentSection = 'achievements';

    const pageNumber = Math.min(pageCount, Math.max(1, Math.floor((startOffset / totalLen) * pageCount) + 1));
    spans.push({
      pageNumber,
      section: currentSection,
      startOffset,
      endOffset,
      text: trimmed,
    });
  }
  return spans;
}

export async function parseDocumentBuffer(buffer: Buffer, filename: string, mimeType: string): Promise<ParsedDocument> {
  const lowerName = filename.toLowerCase();

  if (lowerName.endsWith('.docx') || mimeType.includes('wordprocessingml')) {
    const result = await mammoth.extractRawText({ buffer });
    const rawText = (result.value || '').trim();
    const pageCount = Math.max(1, Math.ceil(rawText.length / 2600));
    return {
      rawText,
      pageCount,
      usedOcr: false,
      spans: buildCharacterSpans(rawText, pageCount),
    };
  }

  if (lowerName.endsWith('.pdf') || mimeType === 'application/pdf') {
    let rawText = '';
    let pageCount = 1;
    try {
      const pdfMod = require('pdf-parse');
      const fn = typeof pdfMod === 'function' ? pdfMod : pdfMod?.default;
      if (typeof fn === 'function') {
        const parsed = await fn(buffer);
        rawText = (parsed?.text || '').trim();
        pageCount = Math.max(1, parsed?.numpages || 1);
      } else if (pdfMod?.PDFParse) {
        const instance = new pdfMod.PDFParse({ data: buffer });
        const out = await instance.getText();
        rawText = (out?.text || '').trim();
        pageCount = Math.max(1, out?.total || 1);
      }
    } catch (err) {
      console.warn('PDF text-layer extraction fallback triggered:', err instanceof Error ? err.message : err);
    }

    return {
      rawText,
      pageCount,
      usedOcr: false,
      spans: buildCharacterSpans(rawText, pageCount),
    };
  }

  // Plain text / markdown / csv fallback
  const rawText = buffer.toString('utf8').trim();
  const pageCount = Math.max(1, Math.ceil(rawText.length / 2800));
  return {
    rawText,
    pageCount,
    usedOcr: false,
    spans: buildCharacterSpans(rawText, pageCount),
  };
}

const KNOWN_TECH_SKILLS = [
  'Python', 'JavaScript', 'TypeScript', 'React', 'Next.js', 'Node.js', 'Express.js', 'FastAPI',
  'PostgreSQL', 'MySQL', 'MongoDB', 'Redis', 'SQL', 'NoSQL', 'GraphQL', 'REST APIs',
  'Docker', 'Kubernetes', 'Terraform', 'AWS', 'Google Cloud', 'Azure', 'CI/CD',
  'Machine Learning', 'Deep Learning', 'Natural Language Processing', 'Large Language Models',
  'Generative AI', 'Retrieval-Augmented Generation', 'PyTorch', 'TensorFlow', 'Scikit-learn',
  'FAISS', 'BM25', 'ONNX', 'OCR', 'Embeddings', 'Vector Search', 'Kafka', 'Apache Airflow',
  'Apache Spark', 'dbt', 'Go', 'Rust', 'Java', 'C++', 'C#', 'Tailwind CSS', 'HTML', 'CSS',
  'Git', 'System Design', 'Distributed Systems', 'OAuth 2.0', 'Cybersecurity', 'Data Engineering',
  'Tableau', 'Power BI', 'Figma', 'Analytics',
];

const KNOWN_SOFT_SKILLS = [
  'Leadership', 'Communication', 'Mentorship', 'Collaboration', 'Problem Solving',
  'Stakeholder Management', 'Project Management', 'Agile', 'Scrum', 'Product Management',
];

const SKILL_LOOKUP_TERMS = [
  'python programming', 'python', 'javascript', 'typescript', 'reactjs', 'react', 'next.js', 'nextjs',
  'node.js', 'nodejs', 'express.js', 'fastapi', 'postgresql', 'postgres', 'mysql', 'mongodb', 'redis',
  'sql', 'nosql', 'graphql', 'rest apis', 'rest api', 'docker', 'kubernetes', 'k8s', 'terraform',
  'aws', 'google cloud', 'gcp', 'azure', 'ci/cd', 'machine learning', 'ml', 'deep learning', 'nlp',
  'natural language processing', 'llm', 'llms', 'generative ai', 'rag', 'pytorch', 'tensorflow',
  'scikit-learn', 'faiss', 'bm25', 'onnx', 'ocr', 'embeddings', 'vector search', 'kafka', 'airflow',
  'spark', 'dbt', 'golang', 'go', 'rust', 'java', 'c++', 'c#', 'tailwind css', 'git', 'system design',
  'distributed systems', 'oauth', 'cybersecurity', 'data engineering', 'tableau', 'power bi', 'figma',
  'analytics', 'leadership', 'communication', 'mentorship', 'mentoring', 'collaboration',
  'problem solving', 'stakeholder management', 'project management', 'agile', 'scrum', 'product management',
];

export function deterministicExtractResume(rawText: string, filename: string, spans: SpanRef[]): ExtractedResumeData {
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const lower = rawText.toLowerCase();

  // Name: first non-email, non-phone, short line
  const nameLine = lines.find(
    (l) => l.length >= 3 && l.length <= 48 && !/@/.test(l) && !/\d{4}/.test(l) && !/^(resume|curriculum vitae|cv)$/i.test(l),
  );
  const fallbackName = filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const fullName = nameLine || fallbackName;

  const emailMatch = rawText.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  const phoneMatch = rawText.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{3,4}[\s.-]?\d{3,4}/);
  const locMatch = rawText.match(/\b(Bengaluru|Bangalore|Mumbai|Delhi|Hyderabad|Pune|Chennai|San Francisco|New York|London|Berlin|Toronto|Singapore|Seattle|Austin|Remote|Boston|Chicago)\b/i);

  // Extract normalized skills grounded to spans
  const foundTech = new Set<string>();
  const foundSoft = new Set<string>();
  const technicalSkills: ExtractedResumeData['technicalSkills'] = [];
  const softSkills: ExtractedResumeData['softSkills'] = [];

  for (const term of SKILL_LOOKUP_TERMS) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = term.length <= 3 ? new RegExp(`\\b${escaped}\\b`, 'i') : new RegExp(escaped, 'i');
    if (regex.test(rawText)) {
      const normalized = normalizeSkill(term);
      const span = spans.find((s) => regex.test(s.text));
      const evidence = span?.text.slice(0, 220) ?? '';
      const page = span?.pageNumber ?? 1;
      if (KNOWN_SOFT_SKILLS.includes(normalized)) {
        if (!foundSoft.has(normalized)) {
          foundSoft.add(normalized);
          softSkills.push({ raw: term, normalized, page, evidence, confidence: 0.88 });
        }
      } else if (KNOWN_TECH_SKILLS.includes(normalized) || !foundTech.has(normalized)) {
        if (!foundTech.has(normalized)) {
          foundTech.add(normalized);
          technicalSkills.push({ raw: term, normalized, page, evidence, confidence: 0.91 });
        }
      }
    }
  }

  // Experience years estimate from text mentions or year ranges
  let totalExperienceYears = 0;
  const yrsMention = rawText.match(/(\d{1,2}(?:\.\d)?)\+?\s*(?:years?|yrs?)\s+(?:of\s+)?experience/i);
  if (yrsMention) {
    totalExperienceYears = Math.min(35, parseFloat(yrsMention[1]));
  } else {
    const years = Array.from(rawText.matchAll(/\b(20\d{2}|19\d{2})\b/g)).map((m) => parseInt(m[1], 10));
    if (years.length >= 2) {
      const minY = Math.min(...years);
      const maxY = lower.includes('present') || lower.includes('current') ? 2026 : Math.max(...years);
      if (maxY >= minY && maxY - minY <= 30) {
        totalExperienceYears = Math.max(1, maxY - minY - 2);
      }
    }
  }

  // Experience entries from spans
  const experience: ExtractedResumeData['experience'] = [];
  const expSpans = spans.filter((s) => s.section === 'experience' && !/^experience\b/i.test(s.text));
  for (const s of expSpans) {
    if (/\b(20\d{2}|19\d{2}|present)\b/i.test(s.text) && experience.length < 6) {
      const parts = s.text.split(/[|—–-]/).map((p) => p.trim()).filter(Boolean);
      experience.push({
        roleTitle: parts[0]?.slice(0, 80) || 'Software Role',
        employer: parts[1]?.slice(0, 80) || 'Employer',
        startDate: (s.text.match(/(20\d{2}|19\d{2})/)?.[1] ?? ''),
        endDate: /present|current/i.test(s.text) ? 'Present' : '',
        durationYears: 2,
        summary: s.text.slice(0, 240),
        page: s.pageNumber,
        evidence: s.text.slice(0, 240),
        confidence: 0.82,
      });
    }
  }

  // Education entries
  const education: ExtractedResumeData['education'] = [];
  let highestEducation = '';
  const eduRegex = /(Ph\.?D|Master|M\.?S\.?|M\.?Sc|M\.?Tech|MBA|Bachelor|B\.?S\.?|B\.?Sc|B\.?Tech|B\.?Eng|B\.?A\.?|Diploma)/i;
  for (const s of spans) {
    if (eduRegex.test(s.text) && education.length < 3) {
      const deg = s.text.match(eduRegex)?.[0] ?? 'Degree';
      if (!highestEducation) highestEducation = s.text.slice(0, 120);
      education.push({
        institution: s.text.slice(0, 100),
        degree: deg,
        fieldOfStudy: /computer|software|data|engineering|science|math|ai|business/i.exec(s.text)?.[0] ?? '',
        graduationYear: s.text.match(/\b(19\d{2}|20\d{2})\b/)?.[1] ?? '',
        page: s.pageNumber,
        evidence: s.text.slice(0, 220),
        confidence: 0.86,
      });
    }
  }

  // Certifications
  const certifications: ExtractedResumeData['certifications'] = [];
  const certRegex = /(AWS Certified|Google Cloud Certified|CKA|CKAD|PMP|Scrum Master|Azure Solutions|DeepLearning\.AI|TensorFlow Developer|CISSP|Certified)/i;
  for (const s of spans) {
    if ((s.section === 'certifications' || certRegex.test(s.text)) && !/^certifications\b/i.test(s.text) && certifications.length < 5) {
      certifications.push({
        name: s.text.slice(0, 100),
        issuer: '',
        year: s.text.match(/\b(20\d{2})\b/)?.[1] ?? '',
        page: s.pageNumber,
        evidence: s.text.slice(0, 220),
      });
    }
  }

  // Projects
  const projects: ExtractedResumeData['projects'] = [];
  for (const s of spans.filter((sp) => sp.section === 'projects' && !/^projects\b/i.test(sp.text)).slice(0, 4)) {
    projects.push({
      name: s.text.split(/[:—-]/)[0].trim().slice(0, 60) || 'Project',
      description: s.text.slice(0, 220),
      page: s.pageNumber,
      evidence: s.text.slice(0, 220),
    });
  }

  // Achievements
  const achievements: ExtractedResumeData['achievements'] = [];
  for (const s of spans) {
    if (/\b(\d+%|reduced|improved|led|launched|awarded|top \d+|published)\b/i.test(s.text) && s.text.length > 25 && achievements.length < 4) {
      achievements.push({ text: s.text.slice(0, 200), page: s.pageNumber, evidence: s.text.slice(0, 220) });
    }
  }

  const headline = lines[1]?.length <= 90 && !/@/.test(lines[1]) ? lines[1] : `${technicalSkills.slice(0, 3).map((s) => s.normalized).join(' · ') || 'Candidate'} Profile`;
  const summarySpan = spans.find((s) => s.section === 'summary' && !/^summary\b/i.test(s.text));

  return {
    fullName,
    email: emailMatch?.[0] ?? '',
    phone: phoneMatch && phoneMatch[0].replace(/\D/g, '').length >= 9 ? phoneMatch[0] : '',
    location: locMatch?.[0] ?? '',
    headline,
    summary: summarySpan?.text.slice(0, 320) ?? lines.slice(1, 4).join(' ').slice(0, 320),
    totalExperienceYears,
    highestEducation: highestEducation || 'Not specified',
    technicalSkills,
    softSkills,
    experience,
    education,
    projects,
    certifications,
    achievements,
    extractionConfidence: rawText.length > 200 ? 0.84 : 0.55,
    experienceBand: experienceBandOf(totalExperienceYears),
  };
}

export function deterministicExtractJdRequirements(description: string): {
  requiredTechnicalSkills: string[];
  requiredSoftSkills: string[];
  minimumEducation: string;
  minimumExperienceYears: number;
  preferredCertifications: string[];
  mustHaveRequirements: string[];
  niceToHaveRequirements: string[];
} {
  const lower = description.toLowerCase();
  const tech: string[] = [];
  const soft: string[] = [];

  for (const term of SKILL_LOOKUP_TERMS) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = term.length <= 3 ? new RegExp(`\\b${escaped}\\b`, 'i') : new RegExp(escaped, 'i');
    if (regex.test(description)) {
      const norm = normalizeSkill(term);
      if (KNOWN_SOFT_SKILLS.includes(norm)) soft.push(norm);
      else tech.push(norm);
    }
  }

  const minExpMatch = description.match(/(\d{1,2})\+?\s*(?:years?|yrs?)/i);
  const minimumExperienceYears = minExpMatch ? Math.min(20, parseInt(minExpMatch[1], 10)) : 2;

  let minimumEducation = "Bachelor's degree in Computer Science or related field";
  if (/ph\.?d|doctorate/i.test(lower)) minimumEducation = 'PhD or equivalent research experience';
  else if (/master|m\.?s\.?|m\.?tech/i.test(lower)) minimumEducation = "Master's degree in Computer Science or related field";
  else if (/no degree|equivalent experience/i.test(lower)) minimumEducation = 'Relevant practical experience';

  const lines = description.split(/\r?\n/).map((l) => l.replace(/^[-•*]\s*/, '').trim()).filter((l) => l.length > 10 && l.length < 180);
  const mustHaveRequirements = lines
    .filter((l) => /\b(must|required|experience with|proficient|strong|build|design)\b/i.test(l))
    .slice(0, 6);
  const niceToHaveRequirements = lines
    .filter((l) => /\b(nice to have|preferred|bonus|plus|familiarity)\b/i.test(l))
    .slice(0, 5);

  const preferredCertifications = lines.filter((l) => /\b(certified|certification|aws|gcp|cka|pmp)\b/i.test(l)).slice(0, 4);

  return {
    requiredTechnicalSkills: normalizeSkillList(tech).slice(0, 14),
    requiredSoftSkills: normalizeSkillList(soft).slice(0, 8),
    minimumEducation,
    minimumExperienceYears,
    preferredCertifications,
    mustHaveRequirements: mustHaveRequirements.length ? mustHaveRequirements : normalizeSkillList(tech).slice(0, 4),
    niceToHaveRequirements,
  };
}
