import type { ChannelBaseline, ChannelLearningProfile, LearningSignal, Recommendation, RecommendationCategory } from '@cineflow/shared';
import { recommendationSchema } from '@cineflow/shared';

/**
 * Recommendation engine (Phase 14). Recommendations are EXPERIMENTAL by
 * design: they always carry evidence, confidence, expected impact, risk,
 * applicability, and an expiry. The engine never emits "always do X" and
 * never promotes a recommendation with no or tiny-sample evidence.
 */

export interface RecommendationInputs {
  channelId: string;
  channelName: string;
  niche: string;
  signals: LearningSignal[];
  profile: ChannelLearningProfile;
  baseline?: ChannelBaseline;
  /** Default lifetime for recommendations, in days. */
  expiryDays?: number;
}

export interface RecommendationEngineOptions {
  /** Signals below this confidence never produce recommendations. */
  minConfidence?: LearningSignal['confidence'];
  /** Minimum sample size for any recommendation. */
  minSampleSize?: number;
}

const CONFIDENCE_ORDER: Array<LearningSignal['confidence']> = ['none', 'low', 'medium', 'high'];

const CATEGORY_BY_SIGNAL: Record<LearningSignal['type'], RecommendationCategory> = {
  HOOK_PERFORMANCE: 'hook',
  TOPIC_PERFORMANCE: 'topic',
  RETENTION_PATTERN: 'script',
  TITLE_PATTERN: 'packaging',
  VISUAL_PATTERN: 'visual',
  VIDEO_LENGTH_PATTERN: 'editing',
  ENDING_PATTERN: 'creative',
  ENGAGEMENT_PATTERN: 'publishing',
};

export class RecommendationEngine {
  private readonly options: Required<Pick<RecommendationEngineOptions, 'minConfidence' | 'minSampleSize'>> & RecommendationEngineOptions;

  constructor(options: RecommendationEngineOptions = {}) {
    this.options = { minConfidence: options.minConfidence ?? 'medium', minSampleSize: options.minSampleSize ?? 8, ...options };
  }

  recommend(inputs: RecommendationInputs): Recommendation[] {
    const minRank = CONFIDENCE_ORDER.indexOf(this.options.minConfidence);
    const eligible = inputs.signals.filter((s) => CONFIDENCE_ORDER.indexOf(s.confidence) >= minRank && s.sampleSize >= this.options.minSampleSize);

    return eligible.map((signal, index) => {
      const category = CATEGORY_BY_SIGNAL[signal.type];
      const action = buildAction(category, signal);
      const expiry = new Date(Date.now() + (inputs.expiryDays ?? 90) * 86_400_000).toISOString();
      return recommendationSchema.parse({
        schemaVersion: '1.0.0',
        recommendationId: `rec:${inputs.channelId}:${index + 1}`,
        channelId: inputs.channelId,
        category,
        evidence: signal.evidence,
        confidence: signal.confidence,
        expectedImpact: expectedImpactFor(category, signal),
        risk: riskFor(category, signal),
        applicableChannel: inputs.channelName,
        applicableNiche: inputs.niche,
        expiry,
        action,
      });
    });
  }
}

function buildAction(category: RecommendationCategory, signal: LearningSignal): string {
  const base = {
    hook: 'test stronger question-based openings in future videos',
    topic: 'test more videos in the observed topic before drawing conclusions',
    script: 'experiment with tighter openings in future scripts to test the retention pattern',
    creative: 'test alternative endings on the next videos to probe the ending pattern',
    scene: 'experiment with scene pacing in future plans',
    visual: 'test alternative visual treatments for future videos',
    editing: 'experiment with different video lengths in future edits',
    packaging: 'test alternative titles or thumbnails for future videos',
    research: 'test the observed research direction on more videos',
    publishing: 'test the publishing approach that aligned with engagement',
  }[category];
  return `experiment: ${base} (sample ${signal.sampleSize}, confidence ${signal.confidence})`;
}

function expectedImpactFor(category: RecommendationCategory, signal: LearningSignal): string {
  if (signal.type === 'TOPIC_PERFORMANCE') return 'potential watch time and retention gain if the topic repeats';
  if (signal.type === 'TITLE_PATTERN' || category === 'packaging') return 'potential CTR gain if packaging improves';
  if (signal.type === 'HOOK_PERFORMANCE') return 'potential retention gain from stronger hooks';
  if (signal.type === 'RETENTION_PATTERN' || signal.type === 'ENDING_PATTERN') return 'potential retention gain from addressing the observed drop';
  return 'potential improvement in the observed metric';
}

function riskFor(category: RecommendationCategory, signal: LearningSignal): string {
  if (signal.type === 'HOOK_PERFORMANCE') return 'hook fatigue if overused across many videos';
  if (signal.type === 'TOPIC_PERFORMANCE') return 'audience fatigue if the topic is repeated too often';
  if (signal.type === 'VIDEO_LENGTH_PATTERN') return 'length changes may shift retention and production cost';
  return 'experiment outcomes may not replicate; sample is limited';
}

/** Recommendations never escape the channel or niche they were learned for. */
export function filterForChannel(recommendations: Recommendation[], channelId: string): Recommendation[] {
  return recommendations.filter((recommendation) => recommendation.channelId === channelId);
}

/** Sanity: no recommendation may command an absolute. */
export function isExperimental(action: string): boolean {
  return !/\balways\b|\bnever\b/i.test(action);
}
