import { z } from 'zod';

/**
 * Analytics and continuous learning contracts (Phase 14). The platform
 * observes published content, measures outcomes, explains patterns and
 * recommends experiments. It never silently rewrites production decisions:
 * downstream systems consume structured LearningProfiles, never raw tables.
 */

/** Read-only platform identity used to analyze videos uploaded manually by the channel owner. */
export const platformIdSchema = z.enum(['youtube', 'tiktok', 'instagram', 'x', 'facebook', 'podcast']);
export type PlatformId = z.infer<typeof platformIdSchema>;

export const analyticsIdentitySchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    platform: platformIdSchema,
    videoId: z.string().min(1),
    url: z.string().url(),
    publishedAt: z.string().datetime({ offset: true }).optional(),
    channel: z.string().min(1),
    title: z.string().min(1),
    thumbnailRef: z.string().optional(),
    durationMs: z.number().int().positive(),
    state: z.enum(['PUBLISHED', 'UNKNOWN']),
  })
  .strict();

export type AnalyticsIdentity = z.infer<typeof analyticsIdentitySchema>;

export const metricsWindowSchema = z.enum(['24h', '48h', '7d', '28d', '90d', 'lifetime']);

export const METRIC_IDS = [
  'impressions',
  'views',
  'ctr',
  'averageViewDurationMs',
  'averagePercentageViewed',
  'watchTimeMs',
  'likes',
  'comments',
  'shares',
  'subscribersGained',
  'subscribersLost',
  'returningViewers',
  'newViewers',
  'engagementRate',
] as const;

export const metricIdSchema = z.enum(METRIC_IDS);

/** Partial by design: snapshots may lack metrics; data quality flags gaps. */
export const metricsRecordSchema = z
  .record(z.string(), z.number())
  .refine((record) => Object.keys(record).every((key) => METRIC_IDS.includes(key as MetricId)), 'unknown metric id');

export const trafficSourceSchema = z.object({
  source: z.string().min(1),
  share: z.number().min(0).max(1),
});

export const retentionPointSchema = z.object({
  timeMs: z.number().int().nonnegative(),
  /** Percentage of viewers still watching at timeMs (0-100). */
  value: z.number().min(0).max(100),
});

export const retentionCurveSchema = z.array(retentionPointSchema).min(1);

export const evidenceLevelSchema = z.enum(['observed', 'inferred', 'speculative']);

/** A single measurement window for one video. Immutable once stored. */
export const performanceSnapshotSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    snapshotId: z.string().min(1),
    videoId: z.string().min(1),
    channelId: z.string().min(1),
    platform: z.string().min(1),
    publishedAt: z.string().datetime({ offset: true }),
    window: metricsWindowSchema,
    metrics: metricsRecordSchema,
    trafficSources: z.array(trafficSourceSchema).default([]),
    retentionCurve: retentionCurveSchema,
    /** When the data was captured. Never overwrites history. */
    capturedAt: z.string().datetime({ offset: true }),
    source: z.string().min(1),
  })
  .strict();

export const channelBaselineSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    channelId: z.string().min(1),
    window: metricsWindowSchema,
    metrics: metricsRecordSchema,
    sampleSize: z.number().int().nonnegative(),
    calculatedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const audienceRetentionEventTypeSchema = z.enum([
  'opening-drop',
  'early-drop-off',
  'stable-section',
  'spike',
  'rewatch',
  'abrupt-exit',
  'strong-section',
  'ending-behavior',
]);

export const audienceRetentionEventSchema = z
  .object({
    type: audienceRetentionEventTypeSchema,
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().positive(),
    /** Absolute percentage change across the event. */
    delta: z.number(),
    severity: z.enum(['low', 'medium', 'high']),
    evidence: evidenceLevelSchema,
    /** What the event maps to, when the plans are available. Never claims why. */
    mappedTo: z
      .array(
        z.object({
          kind: z.enum(['chapter', 'scene', 'narration-beat', 'visual-region', 'edit-region']),
          ref: z.string().min(1),
          label: z.string().min(1),
        }),
      )
      .default([]),
  })
  .strict();

export const retentionAnalysisSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    snapshotId: z.string().min(1),
    events: z.array(audienceRetentionEventSchema),
    analyzedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const ctrPatternSchema = z.enum([
  'high-ctr-low-retention',
  'low-ctr-high-retention',
  'high-ctr-high-retention',
  'low-ctr-low-retention',
]);

export const ctrAnalysisSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    snapshotId: z.string().min(1),
    pattern: ctrPatternSchema,
    impressions: z.number().nonnegative(),
    ctr: z.number().min(0).max(1),
    averagePercentageViewed: z.number().min(0).max(100),
    /** Hypotheses only: packaging mismatch, expectation mismatch, healthy, weak. */
    hypothesis: z.string().min(1),
    evidence: evidenceLevelSchema,
  })
  .strict();

export const topicOutcomeSchema = z
  .object({
    topic: z.string().min(1),
    subtopic: z.string().optional(),
    videoIds: z.array(z.string().min(1)),
    sampleSize: z.number().int().nonnegative(),
    averagePercentageViewed: z.number().min(0).max(100).optional(),
    averageCtr: z.number().min(0).max(1).optional(),
    averageWatchTimeMs: z.number().nonnegative().optional(),
    subscribersGained: z.number().int().nonnegative().optional(),
    confidence: z.enum(['none', 'low', 'medium', 'high']),
  })
  .strict();

export const topicAnalysisSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    channelId: z.string().min(1),
    outcomes: z.array(topicOutcomeSchema),
    analyzedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const contentPatternSchema = z
  .object({
    feature: z.string().min(1),
    correlation: z.number().min(-1).max(1),
    sampleSize: z.number().int().nonnegative(),
    /** Correlation is never presented as causation. */
    causalClaim: z.literal(false),
    note: z.string().min(1),
  })
  .strict();

export const contentAnalysisSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    channelId: z.string().min(1),
    patterns: z.array(contentPatternSchema),
    analyzedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const learningSignalTypeSchema = z.enum([
  'HOOK_PERFORMANCE',
  'TOPIC_PERFORMANCE',
  'RETENTION_PATTERN',
  'TITLE_PATTERN',
  'VISUAL_PATTERN',
  'VIDEO_LENGTH_PATTERN',
  'ENDING_PATTERN',
  'ENGAGEMENT_PATTERN',
]);

export const learningSignalSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    signalId: z.string().min(1),
    channelId: z.string().min(1),
    type: learningSignalTypeSchema,
    evidence: z.string().min(1),
    sampleSize: z.number().int().nonnegative(),
    confidence: z.enum(['none', 'low', 'medium', 'high']),
    window: metricsWindowSchema,
    /** Affected production content refs (e.g. scriptId, creativeId). */
    affectedContent: z.array(z.string().min(1)).default([]),
  })
  .strict();

export const learningProfileSectionSchema = z
  .object({
    patterns: z.array(z.string().min(1)),
    confidence: z.enum(['none', 'low', 'medium', 'high']),
  })
  .strict();

export const channelLearningProfileSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    channelId: z.string().min(1),
    successfulPatterns: z.array(z.string().min(1)),
    weakPatterns: z.array(z.string().min(1)),
    experimentalPatterns: z.array(z.string().min(1)),
    topicPreferences: learningProfileSectionSchema,
    hookPatterns: learningProfileSectionSchema,
    retentionPatterns: learningProfileSectionSchema,
    packagingPatterns: learningProfileSectionSchema,
    visualPatterns: learningProfileSectionSchema,
    editingPatterns: learningProfileSectionSchema,
    confidence: z.enum(['none', 'low', 'medium', 'high']),
    lastUpdated: z.string().datetime({ offset: true }),
  })
  .strict();

export const recommendationCategorySchema = z.enum([
  'research',
  'topic',
  'hook',
  'script',
  'creative',
  'scene',
  'visual',
  'editing',
  'packaging',
  'publishing',
]);

export const recommendationSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    recommendationId: z.string().min(1),
    channelId: z.string().min(1),
    category: recommendationCategorySchema,
    evidence: z.string().min(1),
    confidence: z.enum(['none', 'low', 'medium', 'high']),
    expectedImpact: z.string().min(1),
    risk: z.string().min(1),
    applicableChannel: z.string().min(1),
    applicableNiche: z.string().min(1),
    /** ISO expiry; recommendations decay and are never permanent truths. */
    expiry: z.string().datetime({ offset: true }),
    /** Always experimental: never "always do X". */
    action: z.string().min(1),
  })
  .strict();

export const experimentSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    experimentId: z.string().min(1),
    channelId: z.string().min(1),
    hypothesis: z.string().min(1),
    variable: z.string().min(1),
    control: z.string().min(1),
    variant: z.string().min(1),
    startedAt: z.string().datetime({ offset: true }),
    endedAt: z.string().datetime({ offset: true }).optional(),
    sampleSize: z.number().int().nonnegative(),
    result: z.string().optional(),
    confidence: z.enum(['none', 'low', 'medium', 'high']).default('none'),
  })
  .strict();

export type MetricsWindow = z.infer<typeof metricsWindowSchema>;
export type MetricId = z.infer<typeof metricIdSchema>;
export type PerformanceSnapshot = z.infer<typeof performanceSnapshotSchema>;
export type ChannelBaseline = z.infer<typeof channelBaselineSchema>;
export type AudienceRetentionEvent = z.infer<typeof audienceRetentionEventSchema>;
export type RetentionAnalysis = z.infer<typeof retentionAnalysisSchema>;
export type CtrPattern = z.infer<typeof ctrPatternSchema>;
export type CtrAnalysis = z.infer<typeof ctrAnalysisSchema>;
export type TopicOutcome = z.infer<typeof topicOutcomeSchema>;
export type TopicAnalysis = z.infer<typeof topicAnalysisSchema>;
export type ContentPattern = z.infer<typeof contentPatternSchema>;
export type ContentAnalysis = z.infer<typeof contentAnalysisSchema>;
export type LearningSignal = z.infer<typeof learningSignalSchema>;
export type ChannelLearningProfile = z.infer<typeof channelLearningProfileSchema>;
export type Recommendation = z.infer<typeof recommendationSchema>;
export type RecommendationCategory = z.infer<typeof recommendationCategorySchema>;
export type Experiment = z.infer<typeof experimentSchema>;
export type EvidenceLevel = z.infer<typeof evidenceLevelSchema>;
