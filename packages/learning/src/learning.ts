import type { ChannelBaseline, ChannelLearningProfile, ContentAnalysis, CtrAnalysis, Experiment, LearningSignal, MetricsWindow, PerformanceSnapshot, RetentionAnalysis, TopicAnalysis } from '@cineflow/shared';
import { channelLearningProfileSchema, learningSignalSchema } from '@cineflow/shared';
import { confidenceForSampleSize } from '@cineflow/topic-analysis';

/**
 * Learning signals and channel profile (Phase 14). Signals are the ONLY
 * structured output of learning; the profile is the ONLY interface downstream
 * stages may consume. Both are channel-scoped: a pattern from Channel A is
 * never automatically valid for Channel B.
 */

export interface LearningInputs {
  channelId: string;
  snapshots: PerformanceSnapshot[];
  retention?: RetentionAnalysis[];
  ctr?: CtrAnalysis[];
  topics?: TopicAnalysis;
  content?: ContentAnalysis;
  baseline?: ChannelBaseline;
  experiments?: Experiment[];
  window: MetricsWindow;
}

export interface SignalRule {
  type: LearningSignal['type'];
  evidence: string;
  sampleSize: number;
  confidence: LearningSignal['confidence'];
  affectedContent: string[];
}

let signalCounter = 0;

function signal(input: LearningInputs, rule: SignalRule): LearningSignal {
  signalCounter += 1;
  return learningSignalSchema.parse({
    schemaVersion: '1.0.0',
    signalId: `${input.channelId}:${rule.type}:${signalCounter}`,
    channelId: input.channelId,
    type: rule.type,
    evidence: rule.evidence,
    sampleSize: rule.sampleSize,
    confidence: rule.confidence,
    window: input.window,
    affectedContent: rule.affectedContent,
  });
}

export function generateLearningSignals(inputs: LearningInputs): LearningSignal[] {
  const signals: LearningSignal[] = [];
  const minSample = 5;

  // HOOK_PERFORMANCE: ctr patterns hint at packaging/hook alignment.
  if (inputs.ctr && inputs.ctr.length >= minSample) {
    const strong = inputs.ctr.filter((c) => c.pattern === 'high-ctr-high-retention').length;
    const mismatch = inputs.ctr.filter((c) => c.pattern === 'high-ctr-low-retention').length;
    if (strong >= minSample) {
      signals.push(signal(inputs, {
        type: 'HOOK_PERFORMANCE',
        evidence: `${strong} videos showed aligned packaging and retention (high CTR + high retention)`,
        sampleSize: inputs.ctr.length,
        confidence: confidenceForSampleSize(inputs.ctr.length, minSample),
        affectedContent: [],
      }));
    }
    if (mismatch >= minSample) {
      signals.push(signal(inputs, {
        type: 'HOOK_PERFORMANCE',
        evidence: `${mismatch} videos showed an expectation mismatch pattern (high CTR, low retention); hypothesis only`,
        sampleSize: inputs.ctr.length,
        confidence: confidenceForSampleSize(inputs.ctr.length, minSample),
        affectedContent: [],
      }));
    }
  }

  // TOPIC_PERFORMANCE: from topic outcomes with sample discipline.
  if (inputs.topics) {
    for (const outcome of inputs.topics.outcomes) {
      if (outcome.sampleSize < minSample) continue;
      if ((outcome.averagePercentageViewed ?? 0) >= 50) {
        signals.push(signal(inputs, {
          type: 'TOPIC_PERFORMANCE',
          evidence: `topic "${outcome.topic}" averaged ${outcome.averagePercentageViewed?.toFixed(1)}% retention across ${outcome.sampleSize} videos`,
          sampleSize: outcome.sampleSize,
          confidence: confidenceForSampleSize(outcome.sampleSize, minSample),
          affectedContent: outcome.videoIds,
        }));
      }
    }
  }

  // RETENTION_PATTERN: from retention events.
  if (inputs.retention && inputs.retention.length >= minSample) {
    const openingDrops = inputs.retention.flatMap((analysis) => analysis.events.filter((event) => event.type === 'opening-drop' && event.severity === 'high'));
    if (openingDrops.length >= minSample) {
      signals.push(signal(inputs, {
        type: 'RETENTION_PATTERN',
        evidence: `${openingDrops.length} videos showed high-severity opening drops (observed); cause not inferred`,
        sampleSize: openingDrops.length,
        confidence: confidenceForSampleSize(openingDrops.length, minSample),
        affectedContent: [],
      }));
    }
  }

  // TITLE_PATTERN: from ctr hypotheses about packaging.
  if (inputs.ctr && inputs.ctr.length >= minSample) {
    const lowCtrHighRetention = inputs.ctr.filter((c) => c.pattern === 'low-ctr-high-retention').length;
    if (lowCtrHighRetention >= minSample) {
      signals.push(signal(inputs, {
        type: 'TITLE_PATTERN',
        evidence: `${lowCtrHighRetention} videos retained well but under-performed on CTR; possible packaging problem (hypothesis)`,
        sampleSize: inputs.ctr.length,
        confidence: confidenceForSampleSize(inputs.ctr.length, minSample),
        affectedContent: [],
      }));
    }
  }

  // VIDEO_LENGTH_PATTERN: from content analysis correlations (correlation only).
  if (inputs.content) {
    const lengthPattern = inputs.content.patterns.find((pattern) => pattern.feature === 'videoLengthMs' || pattern.feature === 'durationMs');
    if (lengthPattern && lengthPattern.sampleSize >= minSample && Math.abs(lengthPattern.correlation) >= 0.3) {
      signals.push(signal(inputs, {
        type: 'VIDEO_LENGTH_PATTERN',
        evidence: lengthPattern.note,
        sampleSize: lengthPattern.sampleSize,
        confidence: confidenceForSampleSize(lengthPattern.sampleSize, minSample),
        affectedContent: [],
      }));
    }
  }

  // ENDING_PATTERN: from ending-behavior events.
  if (inputs.retention && inputs.retention.length >= minSample) {
    const cliffs = inputs.retention.flatMap((analysis) => analysis.events.filter((event) => event.type === 'ending-behavior' && event.severity === 'high'));
    if (cliffs.length >= minSample) {
      signals.push(signal(inputs, {
        type: 'ENDING_PATTERN',
        evidence: `${cliffs.length} videos ended with high-severity ending drops (observed)`,
        sampleSize: cliffs.length,
        confidence: confidenceForSampleSize(cliffs.length, minSample),
        affectedContent: [],
      }));
    }
  }

  // ENGAGEMENT_PATTERN: engagement rate above baseline.
  if (inputs.baseline && inputs.baseline.sampleSize >= minSample) {
    const baselineEngagement = inputs.baseline.metrics.engagementRate;
    const videos = inputs.snapshots.filter((snapshot) => {
      const engagement = snapshot.metrics.engagementRate;
      return engagement !== undefined && baselineEngagement !== undefined && engagement > baselineEngagement * 1.2;
    });
    if (videos.length >= minSample) {
      signals.push(signal(inputs, {
        type: 'ENGAGEMENT_PATTERN',
        evidence: `${videos.length} videos exceeded the channel engagement baseline by 20%+`,
        sampleSize: videos.length,
        confidence: confidenceForSampleSize(videos.length, minSample),
        affectedContent: videos.map((snapshot) => snapshot.videoId),
      }));
    }
  }

  return signals;
}

export interface LearningProfileOptions {
  /** Signals below this confidence never enter the profile. */
  minConfidence?: LearningSignal['confidence'];
}

const CONFIDENCE_ORDER: Array<LearningSignal['confidence']> = ['none', 'low', 'medium', 'high'];

export function buildChannelLearningProfile(
  channelId: string,
  signals: LearningSignal[],
  experiments: Experiment[] = [],
  options: LearningProfileOptions = {},
): ChannelLearningProfile {
  const opts = { minConfidence: options.minConfidence ?? 'low' };
  const minRank = CONFIDENCE_ORDER.indexOf(opts.minConfidence);
  const eligible = signals.filter((s) => CONFIDENCE_ORDER.indexOf(s.confidence) >= minRank);

  const byType = new Map<LearningSignal['type'], LearningSignal[]>();
  for (const signal of eligible) {
    const bucket = byType.get(signal.type) ?? [];
    bucket.push(signal);
    byType.set(signal.type, bucket);
  }

  const patternsFor = (types: LearningSignal['type'][]): string[] =>
    types.flatMap((type) => (byType.get(type) ?? []).map((s) => s.evidence)).slice(0, 10);

  const topConfidence = (types: LearningSignal['type'][]): LearningSignal['confidence'] => {
    const candidates = types.flatMap((type) => byType.get(type) ?? []);
    if (candidates.length === 0) return 'none';
    return CONFIDENCE_ORDER[Math.max(...candidates.map((c) => CONFIDENCE_ORDER.indexOf(c.confidence)))] as LearningSignal['confidence'];
  };

  const overall = topConfidence(['HOOK_PERFORMANCE', 'TOPIC_PERFORMANCE', 'RETENTION_PATTERN', 'TITLE_PATTERN', 'VISUAL_PATTERN', 'VIDEO_LENGTH_PATTERN', 'ENDING_PATTERN', 'ENGAGEMENT_PATTERN']);

  return channelLearningProfileSchema.parse({
    schemaVersion: '1.0.0',
    channelId,
    successfulPatterns: patternsFor(['HOOK_PERFORMANCE', 'TOPIC_PERFORMANCE', 'ENGAGEMENT_PATTERN']),
    weakPatterns: patternsFor(['RETENTION_PATTERN', 'ENDING_PATTERN']),
    experimentalPatterns: experiments.map((experiment) => `experiment ${experiment.experimentId}: ${experiment.variable} ${experiment.control} vs ${experiment.variant}`),
    topicPreferences: { patterns: patternsFor(['TOPIC_PERFORMANCE']), confidence: topConfidence(['TOPIC_PERFORMANCE']) },
    hookPatterns: { patterns: patternsFor(['HOOK_PERFORMANCE']), confidence: topConfidence(['HOOK_PERFORMANCE']) },
    retentionPatterns: { patterns: patternsFor(['RETENTION_PATTERN']), confidence: topConfidence(['RETENTION_PATTERN']) },
    packagingPatterns: { patterns: patternsFor(['TITLE_PATTERN']), confidence: topConfidence(['TITLE_PATTERN']) },
    visualPatterns: { patterns: patternsFor(['VISUAL_PATTERN']), confidence: topConfidence(['VISUAL_PATTERN']) },
    editingPatterns: { patterns: patternsFor(['VIDEO_LENGTH_PATTERN']), confidence: topConfidence(['VIDEO_LENGTH_PATTERN']) },
    confidence: overall,
    lastUpdated: new Date().toISOString(),
  });
}

/** Channel isolation: refuse to blend signals across channels. */
export function assertSingleChannel(channelId: string, signals: LearningSignal[]): void {
  const channels = new Set(signals.map((s) => s.channelId));
  if (channels.size > 1 || (channels.size === 1 && !channels.has(channelId))) {
    throw new Error(`learning profile for ${channelId} cannot consume signals from other channels; cross-channel transfer is disabled by default`);
  }
}
