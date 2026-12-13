import { z } from 'zod';

/**
 * Channel-level intelligence is deliberately separate from per-video research.
 * A channel strategy changes only through an explicit approval transition.
 */

export const channelResearchModeSchema = z.enum(['new_channel', 'niche_review']);
export type ChannelResearchMode = z.infer<typeof channelResearchModeSchema>;

export const channelResearchStatusSchema = z.enum([
  'researching',
  'awaiting_approval',
  'approved',
  'cancelled',
]);
export type ChannelResearchStatus = z.infer<typeof channelResearchStatusSchema>;

export const nicheEvidenceSchema = z.object({
  id: z.string().min(1),
  sourceType: z.enum(['youtube_video', 'youtube_channel', 'youtube_search', 'trend', 'community', 'web']),
  sourceUrl: z.string().url(),
  observedAt: z.string().datetime({ offset: true }),
  claim: z.string().min(1),
  metricName: z.string().optional(),
  metricValue: z.number().finite().optional(),
}).strict();
export type NicheEvidence = z.infer<typeof nicheEvidenceSchema>;

export const nicheSignalsSchema = z.object({
  audienceDemand: z.number().min(0).max(100),
  competitorGap: z.number().min(0).max(100),
  momentum: z.number().min(0).max(100),
  engagement: z.number().min(0).max(100),
  monetizationFit: z.number().min(0).max(100),
  productionFeasibility: z.number().min(0).max(100),
}).strict();
export type NicheSignals = z.infer<typeof nicheSignalsSchema>;

export const nicheCandidateSchema = z.object({
  id: z.string().min(1),
  niche: z.string().min(2),
  subNiche: z.string().min(2),
  audience: z.string().min(2),
  rationale: z.string().min(20),
  signals: nicheSignalsSchema,
  evidence: z.array(nicheEvidenceSchema).min(1),
  risks: z.array(z.string()),
  contentAngles: z.array(z.string()),
  score: z.number().min(0).max(100).optional(),
  evidenceReady: z.boolean().optional(),
}).strict();
export type NicheCandidate = z.infer<typeof nicheCandidateSchema>;

export const channelResearchRunSchema = z.object({
  id: z.string().min(1),
  organizationId: z.string().min(1),
  channelId: z.string().min(1),
  mode: channelResearchModeSchema,
  status: channelResearchStatusSchema,
  startedAt: z.string().datetime({ offset: true }),
  completedAt: z.string().datetime({ offset: true }).optional(),
  candidates: z.array(nicheCandidateSchema),
  approvedCandidateId: z.string().optional(),
  replacesStrategyVersion: z.number().int().positive().optional(),
}).strict();
export type ChannelResearchRun = z.infer<typeof channelResearchRunSchema>;

export const channelStrategySchema = z.object({
  organizationId: z.string().min(1),
  channelId: z.string().min(1),
  version: z.number().int().positive(),
  niche: z.string().min(2),
  subNiche: z.string().min(2),
  audience: z.string().min(2),
  approvedAt: z.string().datetime({ offset: true }),
  sourceResearchRunId: z.string().min(1),
  status: z.enum(['active', 'superseded']),
}).strict();
export type ChannelStrategy = z.infer<typeof channelStrategySchema>;

export const NICHE_SCORE_WEIGHTS = {
  audienceDemand: 25,
  competitorGap: 20,
  momentum: 15,
  engagement: 15,
  monetizationFit: 15,
  productionFeasibility: 10,
} as const;

/** Weighted 0-100 score. The inputs must come from collected evidence. */
export function scoreNiche(signalsInput: NicheSignals): number {
  const signals = nicheSignalsSchema.parse(signalsInput);
  const weighted =
    signals.audienceDemand * NICHE_SCORE_WEIGHTS.audienceDemand +
    signals.competitorGap * NICHE_SCORE_WEIGHTS.competitorGap +
    signals.momentum * NICHE_SCORE_WEIGHTS.momentum +
    signals.engagement * NICHE_SCORE_WEIGHTS.engagement +
    signals.monetizationFit * NICHE_SCORE_WEIGHTS.monetizationFit +
    signals.productionFeasibility * NICHE_SCORE_WEIGHTS.productionFeasibility;
  return Math.round(weighted / 100);
}

/**
 * Reject thin recommendations. Three evidence items from at least two source
 * classes are the minimum to present a candidate for approval.
 */
export function hasMinimumNicheEvidence(candidateInput: NicheCandidate): boolean {
  const candidate = nicheCandidateSchema.parse(candidateInput);
  const sourceTypes = new Set(candidate.evidence.map((item) => item.sourceType));
  const sourceHosts = new Set(candidate.evidence.map((item) => {
    try { return new URL(item.sourceUrl).hostname.toLowerCase().replace(/^www\\./, ''); }
    catch { return ''; }
  }).filter(Boolean));
  return candidate.evidence.length >= 3 && sourceTypes.size >= 2 && sourceHosts.size >= 2;
}

export function rankNicheCandidates(candidatesInput: readonly NicheCandidate[]): Array<NicheCandidate & {
  score: number;
  evidenceReady: boolean;
}> {
  return candidatesInput
    .map((input) => {
      const candidate = nicheCandidateSchema.parse(input);
      return {
        ...candidate,
        score: scoreNiche(candidate.signals),
        evidenceReady: hasMinimumNicheEvidence(candidate),
      };
    })
    .sort((a, b) => b.score - a.score);
}

export function startChannelResearch(input: {
  id: string;
  organizationId: string;
  channelId: string;
  mode: ChannelResearchMode;
  activeStrategy?: ChannelStrategy;
  startedAt?: string;
}): ChannelResearchRun {
  const mode = channelResearchModeSchema.parse(input.mode);
  if (mode === 'new_channel' && input.activeStrategy?.status === 'active') {
    throw new Error('A channel with an active niche must use niche_review research.');
  }
  if (mode === 'niche_review' && input.activeStrategy?.status !== 'active') {
    throw new Error('Niche review requires an active channel strategy.');
  }
  return channelResearchRunSchema.parse({
    id: input.id,
    organizationId: input.organizationId,
    channelId: input.channelId,
    mode,
    status: 'researching',
    startedAt: input.startedAt ?? new Date().toISOString(),
    candidates: [],
    ...(input.activeStrategy ? { replacesStrategyVersion: input.activeStrategy.version } : {}),
  });
}

export function completeChannelResearch(
  runInput: ChannelResearchRun,
  candidatesInput: readonly NicheCandidate[],
  completedAt = new Date().toISOString(),
): ChannelResearchRun {
  const run = channelResearchRunSchema.parse(runInput);
  if (run.status !== 'researching') throw new Error('Only a researching run can be completed.');
  const candidates = candidatesInput.map((candidate) => nicheCandidateSchema.parse(candidate));
  if (candidates.length === 0) throw new Error('Research must produce at least one niche candidate.');
  return channelResearchRunSchema.parse({
    ...run,
    status: 'awaiting_approval',
    completedAt,
    candidates,
  });
}

export function approveNicheSelection(input: {
  run: ChannelResearchRun;
  candidateId: string;
  approvedAt?: string;
  currentStrategy?: ChannelStrategy;
}): { run: ChannelResearchRun; previousStrategy?: ChannelStrategy; strategy: ChannelStrategy } {
  const run = channelResearchRunSchema.parse(input.run);
  if (run.status !== 'awaiting_approval') throw new Error('Only completed research can be approved.');
  if (run.mode === 'new_channel' && input.currentStrategy?.status === 'active') {
    throw new Error('A new-channel research run cannot replace an active strategy.');
  }
  if (run.mode === 'niche_review' && input.currentStrategy?.status !== 'active') {
    throw new Error('Niche review approval requires the current active strategy.');
  }
  const candidate = run.candidates.find((item) => item.id === input.candidateId);
  if (!candidate) throw new Error('The selected niche candidate is not part of this research run.');
  if (!hasMinimumNicheEvidence(candidate)) {
    throw new Error('The selected niche does not have enough independent evidence for approval.');
  }
  if (run.replacesStrategyVersion && input.currentStrategy?.version !== run.replacesStrategyVersion) {
    throw new Error('The active channel strategy changed during research. Refresh before approving.');
  }

  const approvedAt = input.approvedAt ?? new Date().toISOString();
  const previousStrategy = input.currentStrategy
    ? channelStrategySchema.parse({ ...input.currentStrategy, status: 'superseded' })
    : undefined;
  const strategy = channelStrategySchema.parse({
    organizationId: run.organizationId,
    channelId: run.channelId,
    version: (input.currentStrategy?.version ?? 0) + 1,
    niche: candidate.niche,
    subNiche: candidate.subNiche,
    audience: candidate.audience,
    approvedAt,
    sourceResearchRunId: run.id,
    status: 'active',
  });
  return {
    run: channelResearchRunSchema.parse({ ...run, status: 'approved', approvedCandidateId: candidate.id }),
    ...(previousStrategy ? { previousStrategy } : {}),
    strategy,
  };
}
