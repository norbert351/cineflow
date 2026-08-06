import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';

/**
 * Phase 4 research platform contracts. Single source of truth for the
 * research pipeline: planning, search, extraction, knowledge graph, fact
 * checking, citation tracking, ranking, and the final research report.
 * Every package in the research platform validates against these.
 */

// ---------------------------------------------------------------------------
// Topics and planning
// ---------------------------------------------------------------------------

export const researchDepthSchema = z.enum(['overview', 'standard', 'deep', 'exhaustive']);
export type ResearchDepth = z.infer<typeof researchDepthSchema>;

export const factSensitivitySchema = z.enum(['low', 'medium', 'high', 'critical']);
export type FactSensitivity = z.infer<typeof factSensitivitySchema>;

export const researchStrategySchema = z.enum(['balanced', 'depth-first', 'breadth-first', 'controversy-focused', 'novelty-focused']);
export type ResearchStrategy = z.infer<typeof researchStrategySchema>;

export const topicSpecSchema = z
  .object({
    topic: z.string().min(1),
    channel: channelConfigSchema,
    targetAudience: z.string().min(1),
    videoType: z.enum(['documentary', 'explainer', 'podcast-clip', 'short-form', 'long-form']),
    lengthMinutes: z.number().int().positive(),
    language: z.string().min(2).default('en'),
  })
  .strict();

export type TopicSpec = z.infer<typeof topicSpecSchema>;

export const researchPassSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    goal: z.string().min(1),
    queries: z.array(z.string().min(1)).min(1),
  })
  .strict();

export type ResearchPass = z.infer<typeof researchPassSchema>;

export const researchPlanSchema = z
  .object({
    topic: z.string().min(1),
    depth: researchDepthSchema,
    strategy: researchStrategySchema,
    factSensitivity: factSensitivitySchema,
    requiredSources: z.number().int().positive(),
    passes: z.array(researchPassSchema).min(1),
  })
  .strict();

export type ResearchPlan = z.infer<typeof researchPlanSchema>;

// ---------------------------------------------------------------------------
// Sources and extraction
// ---------------------------------------------------------------------------

export const sourceTypeSchema = z.enum(['web', 'video', 'image', 'book', 'paper', 'other']);
export type SourceType = z.infer<typeof sourceTypeSchema>;

export const extractedSectionSchema = z
  .object({
    heading: z.string().min(1),
    paragraphs: z.array(z.string().min(1)),
  })
  .strict();

export type ExtractedSection = z.infer<typeof extractedSectionSchema>;

export const extractedSourceSchema = z
  .object({
    id: z.string().min(1),
    url: z.string().url(),
    title: z.string().min(1),
    author: z.string().optional(),
    publication: z.string().optional(),
    publishedAt: z.string().optional(),
    content: z.string().min(1),
    sections: z.array(extractedSectionSchema).default([]),
    images: z.array(z.string().url()).default([]),
    references: z.array(z.string().url()).default([]),
    language: z.string().min(2).default('en'),
    sourceType: sourceTypeSchema.default('web'),
    provider: z.string().min(1),
    confidence: z.number().min(0).max(1).default(0.5),
    extractedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export type ExtractedSource = z.infer<typeof extractedSourceSchema>;

// ---------------------------------------------------------------------------
// Citations
// ---------------------------------------------------------------------------

export const citationSchema = z
  .object({
    sourceId: z.string().min(1),
    url: z.string().url(),
    section: z.string().optional(),
    paragraphIndex: z.number().int().nonnegative().optional(),
    evidence: z.string().min(1),
    confidence: z.number().min(0).max(1),
    extractedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export type Citation = z.infer<typeof citationSchema>;

// ---------------------------------------------------------------------------
// Knowledge graph
// ---------------------------------------------------------------------------

export const entityTypeSchema = z.enum([
  'person',
  'place',
  'organization',
  'event',
  'animal',
  'concept',
  'technology',
]);
export type EntityType = z.infer<typeof entityTypeSchema>;

export const entitySchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    type: entityTypeSchema,
    aliases: z.array(z.string()).default([]),
    description: z.string().optional(),
  })
  .strict();

export type Entity = z.infer<typeof entitySchema>;

export const relationshipTypeSchema = z.enum([
  'born_in',
  'died_in',
  'founded',
  'part_of',
  'located_in',
  'occurred_during',
  'caused',
  'influenced',
  'discovered',
  'studies',
  'related_to',
  'created',
]);
export type RelationshipType = z.infer<typeof relationshipTypeSchema>;

export const relationshipSchema = z
  .object({
    source: z.string().min(1),
    target: z.string().min(1),
    type: relationshipTypeSchema,
    citationIds: z.array(z.string()).default([]),
  })
  .strict();

export type Relationship = z.infer<typeof relationshipSchema>;

export const timelineEventSchema = z
  .object({
    date: z.string().min(1),
    label: z.string().min(1),
    entityIds: z.array(z.string()).default([]),
    citationIds: z.array(z.string()).default([]),
  })
  .strict();

export type TimelineEvent = z.infer<typeof timelineEventSchema>;

export const knowledgeGraphSchema = z
  .object({
    topic: z.string().min(1),
    entities: z.array(entitySchema),
    relationships: z.array(relationshipSchema).default([]),
    timeline: z.array(timelineEventSchema).default([]),
  })
  .strict();

export type KnowledgeGraph = z.infer<typeof knowledgeGraphSchema>;

// ---------------------------------------------------------------------------
// Fact checking
// ---------------------------------------------------------------------------

export const claimSchema = z
  .object({
    id: z.string().min(1),
    statement: z.string().min(1),
    importance: z.number().int().min(1).max(10),
    entityIds: z.array(z.string()).default([]),
  })
  .strict();

export type Claim = z.infer<typeof claimSchema>;

export const claimVerdictSchema = z
  .object({
    claimId: z.string().min(1),
    status: z.enum(['supported', 'contradicted', 'unverified']),
    confidence: z.number().min(0).max(1),
    supporting: z.array(citationSchema).default([]),
    contradicting: z.array(citationSchema).default([]),
    note: z.string().optional(),
  })
  .strict();

export type ClaimVerdict = z.infer<typeof claimVerdictSchema>;

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------

export const sourceRankingSchema = z
  .object({
    sourceId: z.string().min(1),
    authority: z.number().min(0).max(1),
    freshness: z.number().min(0).max(1),
    completeness: z.number().min(0).max(1),
    originality: z.number().min(0).max(1),
    relevance: z.number().min(0).max(1),
    citationQuality: z.number().min(0).max(1),
    trustworthiness: z.number().min(0).max(1),
    overall: z.number().min(0).max(1),
  })
  .strict();

export type SourceRanking = z.infer<typeof sourceRankingSchema>;

export const qualityMetricsSchema = z
  .object({
    coverage: z.number().min(0).max(1),
    accuracy: z.number().min(0).max(1),
    novelty: z.number().min(0).max(1),
    sourceDiversity: z.number().min(0).max(1),
    factConfidence: z.number().min(0).max(1),
    visualRichness: z.number().min(0).max(1),
    narrativePotential: z.number().min(0).max(1),
    seoPotential: z.number().min(0).max(1),
  })
  .strict();

export type QualityMetrics = z.infer<typeof qualityMetricsSchema>;

// ---------------------------------------------------------------------------
// Visual opportunities and report
// ---------------------------------------------------------------------------

export const visualOpportunitySchema = z
  .object({
    subject: z.string().min(1),
    description: z.string().min(1),
    visualTypes: z.array(z.enum(['animation', 'satellite', 'map', 'reconstruction', 'archive', 'photography', 'diagram'])),
    citationIds: z.array(z.string()).default([]),
  })
  .strict();

export type VisualOpportunity = z.infer<typeof visualOpportunitySchema>;

export const researchReportSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    topic: z.string().min(1),
    executiveSummary: z.string().min(1),
    knowledgeGraph: knowledgeGraphSchema,
    timeline: z.array(timelineEventSchema).default([]),
    importantFacts: z.array(claimSchema),
    interestingFacts: z.array(claimSchema),
    viewerHooks: z.array(z.string().min(1)),
    visualOpportunities: z.array(visualOpportunitySchema).default([]),
    suggestedChapters: z.array(z.string().min(1)).default([]),
    suggestedStoryArc: z.array(z.string().min(1)).default([]),
    questionsRaised: z.array(z.string().min(1)).default([]),
    knowledgeGaps: z.array(z.string().min(1)).default([]),
    citations: z.array(citationSchema),
    verdicts: z.array(claimVerdictSchema).default([]),
    quality: qualityMetricsSchema,
    confidence: z.number().min(0).max(1),
  })
  .strict();

export type ResearchReport = z.infer<typeof researchReportSchema>;
