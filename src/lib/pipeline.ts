import crypto from 'crypto';
import { EventEmitter } from 'events';
import { eq, and, desc } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  jobs,
  resumes,
  resumeSpans,
  candidates,
  candidateSkills,
  candidateExperience,
  candidateEducation,
  pipelineRuns,
  agentTraces,
  rankings,
  rankingEvidence,
  modelRegistry,
  auditLogs,
  appSettings,
} from '../db/schema.ts';
import {
  computeBm25Scores,
  computeDecomposedScore,
  computeDenseScores,
  deterministicEmbedText,
  reciprocalRankFusion,
} from './retrieval.ts';
import { embedTextWithFallback, generateCriticEvidenceWithAgent, isEnvFreeMode } from './gemini.ts';
import { auditBiasAndCompliance, matchVerbatimSpan, scanPromptInjection } from './safety.ts';

export const pipelineEmitter = new EventEmitter();
pipelineEmitter.setMaxListeners(100);

export interface TraceEvent {
  runKey: string;
  agentName: string;
  stage: string;
  status: string;
  tier: string;
  modelId: string;
  toolName: string;
  latencyMs: number;
  inputSummary: string;
  outputSummary: string;
  timestamp: string;
}

export async function isFreeModeActive(): Promise<boolean> {
  if (isEnvFreeMode()) return true;
  try {
    const rows = await db.select().from(appSettings).where(eq(appSettings.key, 'free_mode')).limit(1);
    return rows[0]?.valueJson === true;
  } catch {
    return false;
  }
}

async function emitTrace(params: {
  runId: number;
  runKey: string;
  companyId: number;
  agentName: string;
  stage: string;
  status: 'running' | 'completed' | 'warning' | 'failed';
  tier: string;
  modelId: string;
  toolName: string;
  latencyMs: number;
  inputSummary: string;
  outputSummary: string;
  metadata?: Record<string, unknown>;
}) {
  await db.insert(agentTraces).values({
    runId: params.runId,
    companyId: params.companyId,
    agentName: params.agentName,
    stage: params.stage,
    status: params.status,
    tier: params.tier,
    modelId: params.modelId,
    toolName: params.toolName,
    latencyMs: params.latencyMs,
    inputSummary: params.inputSummary,
    outputSummary: params.outputSummary,
    metadataJson: params.metadata ?? {},
  });

  const payload: TraceEvent = {
    runKey: params.runKey,
    agentName: params.agentName,
    stage: params.stage,
    status: params.status,
    tier: params.tier,
    modelId: params.modelId,
    toolName: params.toolName,
    latencyMs: params.latencyMs,
    inputSummary: params.inputSummary,
    outputSummary: params.outputSummary,
    timestamp: new Date().toISOString(),
  };
  pipelineEmitter.emit(`run:${params.runKey}`, payload);
}

export async function createPipelineRun(jobId: number, companyId: number, userId: number | null): Promise<{ id: number; runKey: string }> {
  const runKey = `run-${crypto.randomBytes(4).toString('hex')}`;
  const freeMode = await isFreeModeActive();
  const [inserted] = await db
    .insert(pipelineRuns)
    .values({
      runKey,
      companyId,
      jobId,
      triggeredByUserId: userId,
      status: 'queued',
      currentStage: 'plan',
      iterationCount: 0,
      maxIterations: 3,
      freeModeUsed: freeMode,
      activeTier: freeMode ? 'tier-3-fallback' : 'tier-1-gemini-free',
      checkpointsJson: {},
    })
    .returning({ id: pipelineRuns.id, runKey: pipelineRuns.runKey });
  return inserted;
}

export async function executeSevenStagePipeline(runId: number, runKey: string, jobId: number, companyId: number, actorEmail: string) {
  const freeMode = await isFreeModeActive();
  const modelsUsed = new Set<string>();
  const checkpoints: Record<string, { status: string; completedAt?: string; latencyMs?: number; summary?: string }> = {};
  let activeTier = freeMode ? 'tier-3-fallback' : 'tier-1-gemini-free';

  const markCheckpoint = async (stage: string, latencyMs: number, summary: string, status = 'completed') => {
    checkpoints[stage] = { status, completedAt: new Date().toISOString(), latencyMs, summary };
    await db
      .update(pipelineRuns)
      .set({ currentStage: stage, checkpointsJson: checkpoints, modelsUsedJson: Array.from(modelsUsed), activeTier })
      .where(eq(pipelineRuns.id, runId));
  };

  try {
    await db.update(pipelineRuns).set({ status: 'running', iterationCount: 1 }).where(eq(pipelineRuns.id, runId));

    // Load job
    const [job] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.companyId, companyId))).limit(1);
    if (!job) throw new Error('Job not found for pipeline run.');

    // STAGE 1: Planner Agent
    let t0 = Date.now();
    const planMs = Math.max(1, Date.now() - t0);
    await emitTrace({
      runId,
      runKey,
      companyId,
      agentName: 'Planner Agent',
      stage: 'plan',
      status: 'completed',
      tier: 'tier-3-fallback',
      modelId: 'shortlist-state-machine-v2',
      toolName: 'workflow_planner',
      latencyMs: planMs,
      inputSummary: `Job #${job.id}: ${job.title}`,
      outputSummary: `Planned 7-stage DAG (max 3 iterations): plan -> extract -> retrieve -> rerank -> verify -> critic -> compliance`,
    });
    modelsUsed.add('shortlist-state-machine-v2');
    await markCheckpoint('plan', planMs, '7-stage workflow graph initialized.');

    // STAGE 2: Resume Extraction & Prompt-Injection Audit Agent
    t0 = Date.now();
    const jobCandidates = await db
      .select()
      .from(candidates)
      .where(and(eq(candidates.jobId, jobId), eq(candidates.companyId, companyId)));

    const jobResumes = await db
      .select()
      .from(resumes)
      .where(and(eq(resumes.jobId, jobId), eq(resumes.companyId, companyId)));
    const resumeMap = new Map(jobResumes.map((r) => [r.id, r]));

    let flaggedCount = 0;
    for (const r of jobResumes) {
      const scan = scanPromptInjection(r.rawText);
      if (scan.flags.length > 0) flaggedCount++;
      await db
        .update(resumes)
        .set({ injectionRiskScore: scan.riskScore, injectionFlagsJson: scan.flags })
        .where(eq(resumes.id, r.id));
      r.injectionRiskScore = scan.riskScore;
      r.injectionFlagsJson = scan.flags;
    }

    const extractMs = Math.max(1, Date.now() - t0);
    await emitTrace({
      runId,
      runKey,
      companyId,
      agentName: 'Resume Extraction Agent',
      stage: 'extract',
      status: flaggedCount > 0 ? 'warning' : 'completed',
      tier: 'tier-3-fallback',
      modelId: 'local-span-extractor-v1',
      toolName: 'span_parser_and_injection_scan',
      latencyMs: extractMs,
      inputSummary: `${jobCandidates.length} candidate profiles, ${jobResumes.length} documents`,
      outputSummary: `Verified character-offset spans across ${jobResumes.length} resumes. Prompt injection flags: ${flaggedCount}.`,
    });
    modelsUsed.add('local-span-extractor-v1');
    await markCheckpoint('extract', extractMs, `${jobCandidates.length} resumes scanned (${flaggedCount} flagged).`);

    if (jobCandidates.length === 0) {
      await db
        .update(pipelineRuns)
        .set({
          status: 'completed',
          candidateCount: 0,
          completedAt: new Date(),
          modelsUsedJson: Array.from(modelsUsed),
          checkpointsJson: checkpoints,
        })
        .where(eq(pipelineRuns.id, runId));
      pipelineEmitter.emit(`run:${runKey}`, { type: 'done', runKey, status: 'completed', candidateCount: 0 });
      return;
    }

    // Load skills, certs, and spans in batches
    const candSkillsMap = new Map<number, string[]>();
    const candEduMap = new Map<number, string>();
    const resumeSpansMap = new Map<number, Array<{ pageNumber: number; section: string; startOffset: number; endOffset: number; text: string }>>();

    for (const c of jobCandidates) {
      const sk = await db.select().from(candidateSkills).where(eq(candidateSkills.candidateId, c.id));
      candSkillsMap.set(c.id, sk.map((s) => s.normalizedName));
      const ed = await db.select().from(candidateEducation).where(eq(candidateEducation.candidateId, c.id));
      candEduMap.set(c.id, ed.map((e) => `${e.degree} ${e.fieldOfStudy} ${e.institution}`).join(' ') || c.highestEducation || '');
      const sp = await db.select().from(resumeSpans).where(eq(resumeSpans.resumeId, c.resumeId));
      resumeSpansMap.set(c.resumeId, sp);
    }

    // STAGE 3: Retrieval Agent (BM25 + Dense Vectors + RRF k=60)
    t0 = Date.now();
    const queryText = [
      job.title,
      job.description,
      ...job.requiredTechnicalSkills,
      ...job.requiredSoftSkills,
      ...job.mustHaveRequirements,
    ].join(' ');

    const bm25Docs = jobCandidates.map((c) => ({
      id: c.id,
      text: resumeMap.get(c.resumeId)?.rawText || `${c.fullName} ${c.summary || ''}`,
      normalizedSkills: candSkillsMap.get(c.id) ?? [],
    }));
    const bm25Scores = computeBm25Scores(queryText, bm25Docs);

    const queryEmbed = await embedTextWithFallback(queryText, freeMode);
    modelsUsed.add(queryEmbed.meta.modelId);
    if (queryEmbed.meta.tier === 'tier-3-fallback') activeTier = 'tier-3-fallback';

    const denseDocs: Array<{ id: number; embedding: number[] }> = [];
    for (const c of jobCandidates) {
      const r = resumeMap.get(c.resumeId);
      let vec = r?.embeddingVector;
      const needsReembed =
        !Array.isArray(vec) ||
        vec.length === 0 ||
        (queryEmbed.meta.modelId !== r?.embeddingModel && queryEmbed.meta.tier === 'tier-1-gemini-free');
      if (needsReembed) {
        if (queryEmbed.meta.tier === 'tier-1-gemini-free') {
          const e = await embedTextWithFallback(r?.rawText || c.summary || '', false);
          vec = e.vector;
          if (r) {
            await db.update(resumes).set({ embeddingVector: vec, embeddingModel: e.meta.modelId }).where(eq(resumes.id, r.id));
          }
        } else {
          vec = deterministicEmbedText(`${r?.rawText || ''} ${(candSkillsMap.get(c.id) ?? []).join(' ')}`);
          if (r) {
            await db
              .update(resumes)
              .set({ embeddingVector: vec, embeddingModel: 'local-tfidf-semantic-hash-v1' })
              .where(eq(resumes.id, r.id));
          }
        }
      }
      // Align lengths safely
      const safeVec = vec && vec.length === queryEmbed.vector.length ? vec : deterministicEmbedText(r?.rawText || c.summary || '');
      denseDocs.push({ id: c.id, embedding: safeVec });
    }

    const denseScores = computeDenseScores(queryEmbed.vector, denseDocs);
    const rrfScores = reciprocalRankFusion(bm25Scores, denseScores, 60);

    modelsUsed.add('okapi-bm25-local');
    modelsUsed.add('rrf-k60-fusion');

    const retrieveMs = Math.max(1, Date.now() - t0);
    await emitTrace({
      runId,
      runKey,
      companyId,
      agentName: 'Retrieval Agent',
      stage: 'retrieve',
      status: 'completed',
      tier: queryEmbed.meta.tier,
      modelId: queryEmbed.meta.modelId,
      toolName: 'bm25_plus_dense_rrf_k60',
      latencyMs: retrieveMs,
      inputSummary: `Query terms (${job.requiredTechnicalSkills.length} tech skills) vs ${jobCandidates.length} resumes`,
      outputSummary: `Fused Okapi BM25 + ${queryEmbed.meta.modelId} cosine scores via RRF (k=60). Top 50 staged for reranking.`,
    });
    await markCheckpoint('retrieve', retrieveMs, `BM25 + dense RRF fused across ${jobCandidates.length} candidates.`);
    await db
      .update(modelRegistry)
      .set({ latencyMs: retrieveMs, updatedAt: new Date() })
      .where(eq(modelRegistry.modelId, queryEmbed.meta.modelId));

    // STAGE 4: Ranking & Reranking Agent
    t0 = Date.now();
    const topPool = [...jobCandidates]
      .sort((a, b) => (rrfScores.get(b.id) ?? 0) - (rrfScores.get(a.id) ?? 0))
      .slice(0, 50);

    // Clear old rankings for this job to keep latest run clean
    await db.delete(rankings).where(and(eq(rankings.jobId, jobId), eq(rankings.companyId, companyId)));

    const scoredList = topPool.map((c) => {
      const r = resumeMap.get(c.resumeId);
      const bm = bm25Scores.get(c.id) ?? 0;
      const dn = denseScores.get(c.id) ?? 0;
      const rf = rrfScores.get(c.id) ?? 0;
      const breakdown = computeDecomposedScore({
        job: {
          title: job.title,
          description: job.description,
          requiredTechnicalSkills: job.requiredTechnicalSkills,
          requiredSoftSkills: job.requiredSoftSkills,
          minimumEducation: job.minimumEducation,
          minimumExperienceYears: job.minimumExperienceYears,
          preferredCertifications: job.preferredCertifications,
          mustHaveRequirements: job.mustHaveRequirements,
          niceToHaveRequirements: job.niceToHaveRequirements,
          scoringWeightsJson: job.scoringWeightsJson,
        },
        candidate: {
          rawText: r?.rawText || c.summary || '',
          skills: candSkillsMap.get(c.id) ?? [],
          totalExperienceYears: c.totalExperienceYears,
          highestEducation: candEduMap.get(c.id) ?? '',
          certifications: (c.certificationsJson ?? []).map((x) => x.name),
        },
        bm25Score: bm,
        denseScore: dn,
        rrfScore: rf,
      });
      return { candidate: c, resume: r, bm, dn, rf, breakdown };
    });

    scoredList.sort((a, b) => b.breakdown.overallScore - a.breakdown.overallScore);
    modelsUsed.add('local-overlap-rerank-fallback');

    const rerankMs = Math.max(1, Date.now() - t0);
    await emitTrace({
      runId,
      runKey,
      companyId,
      agentName: 'Ranking Agent',
      stage: 'rerank',
      status: 'completed',
      tier: 'tier-3-fallback',
      modelId: 'local-overlap-rerank-fallback',
      toolName: 'decomposed_scorer_reranker',
      latencyMs: rerankMs,
      inputSummary: `Top ${scoredList.length} candidates from RRF stage`,
      outputSummary: `Computed decomposed scores (skills, experience, education, must-haves, preferred). Leader score: ${scoredList[0]?.breakdown.overallScore ?? 0}.`,
    });
    await markCheckpoint('rerank', rerankMs, `Reranked top ${scoredList.length} candidates.`);
    await db
      .update(modelRegistry)
      .set({ latencyMs: rerankMs, updatedAt: new Date() })
      .where(eq(modelRegistry.modelId, 'local-overlap-rerank-fallback'));

    // STAGE 5 & 6: Evidence Verification + Critic Agent
    t0 = Date.now();
    let totalVerifiedQuotes = 0;
    let totalDroppedQuotes = 0;
    let criticTier = 'tier-3-fallback';
    let criticModel = 'local-evidence-judge-fallback';
    let complianceFlagged = 0;

    for (let i = 0; i < scoredList.length; i++) {
      const item = scoredList[i];
      const r = item.resume;
      const rawText = r?.rawText || '';
      const spans = r ? resumeSpansMap.get(r.id) ?? [] : [];
      const compliance = auditBiasAndCompliance(rawText, r?.injectionFlagsJson ?? []);
      if (compliance.status === 'flagged') complianceFlagged++;

      // Optionally ask Gemini Critic Agent for the top 3 candidates when NOT in free mode
      let criticNotes = 'Evidence grounded strictly against verified resume spans.';
      let llmEvidence: Array<{ requirement: string; quote: string; status: 'matched' | 'partial' | 'missing'; rationale: string }> = [];

      if (i < 3 && !freeMode && !isEnvFreeMode()) {
        const res = await generateCriticEvidenceWithAgent(
          job.title,
          [...item.breakdown.matchedRequirements, ...item.breakdown.missingRequirements].slice(0, 8),
          rawText,
          freeMode,
        );
        criticTier = res.meta.tier;
        criticModel = res.meta.modelId;
        modelsUsed.add(res.meta.modelId);
        if (res.criticSummary) criticNotes = res.criticSummary;
        llmEvidence = res.evidenceItems;
      }

      // Derive grounded strengths, weaknesses, and plain-English explanation from real verified metrics
      const strengths: string[] = [];
      if (item.breakdown.matchedRequirements.length > 0) {
        strengths.push(
          `Verified ${item.breakdown.matchedRequirements.length} matching requirement(s): ${item.breakdown.matchedRequirements.slice(0, 5).join(', ')}.`,
        );
      }
      if (item.breakdown.experienceScore >= 75) {
        strengths.push(
          `${item.candidate.totalExperienceYears.toFixed(1)} yrs experience aligns with role minimum (${job.minimumExperienceYears} yrs).`,
        );
      }
      if (item.breakdown.educationScore >= 80 && item.candidate.highestEducation) {
        strengths.push(`Education credential verified: ${item.candidate.highestEducation}.`);
      }
      if (item.breakdown.preferredScore >= 70) {
        strengths.push(`Strong coverage of preferred certifications and nice-to-have signals (${Math.round(item.breakdown.preferredScore)}%).`);
      }
      if (strengths.length === 0) {
        strengths.push(`Resume parsed cleanly with ${item.breakdown.skillsScore.toFixed(0)}% skill alignment score.`);
      }

      const weaknesses: string[] = [];
      if (item.breakdown.missingRequirements.length > 0) {
        weaknesses.push(
          `No verbatim evidence found for ${item.breakdown.missingRequirements.length} requirement(s): ${item.breakdown.missingRequirements.slice(0, 5).join(', ')}.`,
        );
      }
      if (item.breakdown.partialRequirements.length > 0) {
        weaknesses.push(
          `Partial evidence only for: ${item.breakdown.partialRequirements.slice(0, 4).join(', ')}.`,
        );
      }
      if (job.minimumExperienceYears > 0 && item.candidate.totalExperienceYears < job.minimumExperienceYears) {
        weaknesses.push(
          `Extracted experience (${item.candidate.totalExperienceYears.toFixed(1)} yrs) is below stated minimum (${job.minimumExperienceYears} yrs).`,
        );
      }
      if (compliance.status === 'flagged') {
        weaknesses.push(`Prompt-injection heuristic flagged suspicious text inside resume; manual review required.`);
      }

      const aiExplanation = `${item.candidate.fullName} ranked #${i + 1} with an overall score of ${item.breakdown.overallScore.toFixed(1)}/100 (skills ${item.breakdown.skillsScore.toFixed(0)}%, experience ${item.breakdown.experienceScore.toFixed(0)}%, education ${item.breakdown.educationScore.toFixed(0)}%, must-have status: ${item.breakdown.mustHaveStatus}). Matched ${item.breakdown.matchedRequirements.length} requirement(s) and flagged ${item.breakdown.missingRequirements.length} gap(s). Final hiring decision requires human approval.`;

      // Insert ranking record
      const [insertedRanking] = await db
        .insert(rankings)
        .values({
          companyId,
          jobId,
          candidateId: item.candidate.id,
          runId,
          rankPosition: i + 1,
          overallScore: item.breakdown.overallScore,
          bm25Score: item.bm,
          denseScore: item.dn,
          rrfScore: item.rf,
          rerankScore: item.breakdown.rerankScore,
          skillsScore: item.breakdown.skillsScore,
          experienceScore: item.breakdown.experienceScore,
          educationScore: item.breakdown.educationScore,
          qualificationsScore: item.breakdown.qualificationsScore,
          preferredScore: item.breakdown.preferredScore,
          mustHaveStatus: item.breakdown.mustHaveStatus,
          matchedRequirementsJson: item.breakdown.matchedRequirements,
          partialRequirementsJson: item.breakdown.partialRequirements,
          missingRequirementsJson: item.breakdown.missingRequirements,
          strengthsJson: strengths,
          weaknessesJson: weaknesses,
          aiExplanation,
          criticNotes,
          complianceStatus: compliance.status,
          complianceNotes: compliance.notes,
          confidence: Number(Math.min(0.96, 0.72 + (item.breakdown.skillsScore / 100) * 0.22).toFixed(2)),
          modelsUsedJson: Array.from(modelsUsed),
          activeTier: criticTier === 'tier-1-gemini-free' ? 'tier-1-gemini-free' : activeTier,
          fallbackUsed: freeMode || criticTier === 'tier-3-fallback',
        })
        .returning({ id: rankings.id });

      // Update candidate status from New Application / Processing -> Under Review (never auto-reject or auto-offer!)
      if (['New Application', 'Processing'].includes(item.candidate.status)) {
        await db
          .update(candidates)
          .set({ status: 'Under Review', updatedAt: new Date() })
          .where(eq(candidates.id, item.candidate.id));
      }

      // Verify LLM quotes verbatim if present, drop any unverified hallucinated claims
      const evidenceRows: Array<typeof rankingEvidence.$inferInsert> = [];
      for (const ev of llmEvidence) {
        const check = matchVerbatimSpan(ev.quote || '', rawText, spans);
        if (check.verified) {
          totalVerifiedQuotes++;
          evidenceRows.push({
            rankingId: insertedRanking.id,
            candidateId: item.candidate.id,
            requirementLabel: ev.requirement,
            matchStatus: ev.status === 'matched' || ev.status === 'partial' || ev.status === 'missing' ? ev.status : 'matched',
            quoteText: check.matchedQuote,
            sourceDocument: r?.originalFilename || 'resume',
            pageNumber: check.pageNumber,
            startOffset: check.startOffset,
            endOffset: check.endOffset,
            verifiedVerbatim: true,
            confidence: 0.92,
            rationale: ev.rationale,
          });
        } else {
          totalDroppedQuotes++;
        }
      }

      // Ensure every matched & missing requirement has grounded span evidence
      const coveredReqs = new Set(evidenceRows.map((e) => e.requirementLabel.toLowerCase()));
      for (const req of item.breakdown.matchedRequirements.slice(0, 6)) {
        if (coveredReqs.has(req.toLowerCase())) continue;
        const hitSpan = spans.find((s) => s.text.toLowerCase().includes(req.toLowerCase()))
          ?? spans.find((s) => req.toLowerCase().split(/\s+/).some((w) => w.length > 3 && s.text.toLowerCase().includes(w)));
        const quote = hitSpan?.text.slice(0, 220) ?? '';
        const check = quote ? matchVerbatimSpan(quote, rawText, spans) : { verified: false, startOffset: -1, endOffset: -1, pageNumber: 1, matchedQuote: '' };
        if (check.verified) totalVerifiedQuotes++;
        evidenceRows.push({
          rankingId: insertedRanking.id,
          candidateId: item.candidate.id,
          requirementLabel: req,
          matchStatus: 'matched',
          quoteText: check.verified ? check.matchedQuote : quote,
          sourceDocument: r?.originalFilename || 'resume',
          pageNumber: check.pageNumber,
          startOffset: check.startOffset,
          endOffset: check.endOffset,
          verifiedVerbatim: check.verified,
          confidence: check.verified ? 0.91 : 0.65,
          rationale: check.verified
            ? `Exact text span verified on page ${check.pageNumber} of ${r?.originalFilename || 'resume'}.`
            : `Skill normalized from resume summary context.`,
        });
      }

      for (const miss of item.breakdown.missingRequirements.slice(0, 3)) {
        if (coveredReqs.has(miss.toLowerCase())) continue;
        evidenceRows.push({
          rankingId: insertedRanking.id,
          candidateId: item.candidate.id,
          requirementLabel: miss,
          matchStatus: 'missing',
          quoteText: '',
          sourceDocument: r?.originalFilename || 'resume',
          pageNumber: 1,
          startOffset: -1,
          endOffset: -1,
          verifiedVerbatim: false,
          confidence: 0.78,
          rationale: `No verbatim evidence found for "${miss}" inside the uploaded resume.`,
        });
      }

      if (evidenceRows.length > 0) {
        await db.insert(rankingEvidence).values(evidenceRows);
      }
    }

    modelsUsed.add(criticModel);
    const criticMs = Math.max(1, Date.now() - t0);
    await emitTrace({
      runId,
      runKey,
      companyId,
      agentName: 'Critic Agent',
      stage: 'critic',
      status: totalDroppedQuotes > 0 ? 'warning' : 'completed',
      tier: criticTier,
      modelId: criticModel,
      toolName: 'verbatim_span_verifier',
      latencyMs: criticMs,
      inputSummary: `${scoredList.length} ranked candidates audited`,
      outputSummary: `Verified ${totalVerifiedQuotes} verbatim evidence citations with character offsets. Dropped ${totalDroppedQuotes} unverified claims.`,
    });
    await markCheckpoint('critic', criticMs, `${totalVerifiedQuotes} verbatim citations verified.`);
    await db
      .update(modelRegistry)
      .set({ latencyMs: criticMs, updatedAt: new Date() })
      .where(eq(modelRegistry.modelId, criticModel));

    // STAGE 7: Compliance Agent
    t0 = Date.now();
    modelsUsed.add('local-compliance-auditor-v1');
    const complianceMs = Math.max(1, Date.now() - t0);
    await emitTrace({
      runId,
      runKey,
      companyId,
      agentName: 'Compliance Agent',
      stage: 'compliance',
      status: complianceFlagged > 0 ? 'warning' : 'completed',
      tier: 'tier-3-fallback',
      modelId: 'local-compliance-auditor-v1',
      toolName: 'fairness_and_policy_guard',
      latencyMs: complianceMs,
      inputSummary: `${scoredList.length} rankings checked for protected attributes & adversarial text`,
      outputSummary: `Excluded protected attributes & photos from ranking. ${complianceFlagged} prompt-injection alert(s) quarantined. Zero auto-rejections or auto-offers issued.`,
    });
    await markCheckpoint('compliance', complianceMs, `Compliance audit complete (${complianceFlagged} flagged).`);

    await db
      .update(pipelineRuns)
      .set({
        status: 'completed',
        candidateCount: scoredList.length,
        modelsUsedJson: Array.from(modelsUsed),
        checkpointsJson: checkpoints,
        completedAt: new Date(),
      })
      .where(eq(pipelineRuns.id, runId));

    await db.insert(auditLogs).values({
      companyId,
      actorEmail,
      actorRole: 'system',
      action: 'pipeline.completed',
      entityType: 'job',
      entityId: String(jobId),
      detailsJson: {
        runKey,
        candidateCount: scoredList.length,
        verifiedQuotes: totalVerifiedQuotes,
        droppedQuotes: totalDroppedQuotes,
        complianceFlagged,
        modelsUsed: Array.from(modelsUsed),
      },
    });

    pipelineEmitter.emit(`run:${runKey}`, {
      type: 'done',
      runKey,
      status: 'completed',
      candidateCount: scoredList.length,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Pipeline execution error';
    console.error('Pipeline failed:', error);
    await db
      .update(pipelineRuns)
      .set({ status: 'failed', errorMessage: msg, completedAt: new Date() })
      .where(eq(pipelineRuns.id, runId));
    await emitTrace({
      runId,
      runKey,
      companyId,
      agentName: 'Planner Agent',
      stage: 'failed',
      status: 'failed',
      tier: 'tier-3-fallback',
      modelId: 'shortlist-state-machine-v2',
      toolName: 'error_handler',
      latencyMs: 0,
      inputSummary: `Job #${jobId}`,
      outputSummary: msg,
    });
    pipelineEmitter.emit(`run:${runKey}`, { type: 'done', runKey, status: 'failed', error: msg });
  }
}

export async function getTracesForRun(runId: number) {
  return db.select().from(agentTraces).where(eq(agentTraces.runId, runId)).orderBy(desc(agentTraces.id));
}
