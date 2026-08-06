import { z } from 'zod';

/**
 * Phase 5 script platform contracts. Single source of truth for the script
 * pipeline: story planning, hooks, chapters, narration, style, personas,
 * and review. Every narration statement must map back to the ResearchReport.
 */

// ---------------------------------------------------------------------------
// Style
// ---------------------------------------------------------------------------

export const SCRIPT_STYLES = [
  'documentary',
  'educational',
  'storytelling',
  'finance',
  'technology',
  'entertainment',
  'podcast',
  'news',
  'historical',
  'curiosity',
  'professional',
] as const;

export type ScriptStyle = (typeof SCRIPT_STYLES)[number];

export const styleConfigSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    /** Base tone of the narration. */
    tone: z.string().min(1),
    /** Target sentence length bucket. */
    sentenceLength: z.enum(['short', 'medium', 'long']),
    /** Vocabulary register. */
    vocabulary: z.enum(['simple', 'neutral', 'rich']),
    /** Humor level 0..1. */
    humor: z.number().min(0).max(1),
    /** Energy level 0..1. */
    energy: z.number().min(0).max(1),
    /** Narrative rhythm: how sentence variety is used. */
    rhythm: z.enum(['even', 'varied']),
    /** Curiosity level 0..1. */
    curiosity: z.number().min(0).max(1),
    /** Music mood suggestion per chapter position. */
    musicMood: z.string().min(1),
    /** Distinctive openers per style. */
    openers: z.array(z.string().min(1)).default([]),
    /** Closing line template for the CTA. */
    closer: z.string().optional(),
    /** Narration reading speed in words per minute. */
    wordsPerMinute: z.number().int().positive().default(150),
  })
  .strict();

export type StyleConfig = z.infer<typeof styleConfigSchema>;

// ---------------------------------------------------------------------------
// Persona
// ---------------------------------------------------------------------------

export const personaSchema = z
  .object({
    channelId: z.string().min(1),
    voice: z.string().min(1),
    tone: z.string().min(1),
    sentenceLength: z.enum(['short', 'medium', 'long']),
    vocabulary: z.enum(['simple', 'neutral', 'rich']),
    humor: z.number().min(0).max(1),
    energy: z.number().min(0).max(1),
    narrativeRhythm: z.enum(['even', 'varied']),
    curiosityLevel: z.number().min(0).max(1),
  })
  .strict();

export type Persona = z.infer<typeof personaSchema>;

// ---------------------------------------------------------------------------
// Story beats
// ---------------------------------------------------------------------------

export const STORY_BEAT_TYPES = [
  'opening',
  'hook',
  'curiosity-progression',
  'emotional-pacing',
  'information-flow',
  'reveal',
  'ending',
  'call-to-action',
] as const;

export type StoryBeatType = (typeof STORY_BEAT_TYPES)[number];

export const storyBeatSchema = z
  .object({
    id: z.string().min(1),
    type: z.enum(STORY_BEAT_TYPES),
    label: z.string().min(1),
    /** What this beat does. */
    intent: z.string().min(1),
    /** Research anchors this beat traces back to. */
    sourceIds: z.array(z.string()).default([]),
  })
  .strict();

export type StoryBeat = z.infer<typeof storyBeatSchema>;

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

export const HOOK_TYPES = [
  'question',
  'contradiction',
  'mystery',
  'unexpected-fact',
  'problem',
  'narrative',
  'statistics',
  'curiosity',
] as const;

export type HookType = (typeof HOOK_TYPES)[number];

export const hookCandidateSchema = z
  .object({
    id: z.string().min(1),
    type: z.enum(HOOK_TYPES),
    text: z.string().min(1),
    /** Curiosity 0..1. */
    curiosity: z.number().min(0).max(1),
    /** Novelty 0..1. */
    novelty: z.number().min(0).max(1),
    /** Predicted retention 0..1. */
    retention: z.number().min(0).max(1),
    /** Audience fit 0..1. */
    audienceFit: z.number().min(0).max(1),
    /** Weighted overall score 0..1. */
    overall: z.number().min(0).max(1),
    /** Research anchors the hook draws from. */
    sourceIds: z.array(z.string()).default([]),
  })
  .strict();

export type HookCandidate = z.infer<typeof hookCandidateSchema>;

// ---------------------------------------------------------------------------
// Narrative plan
// ---------------------------------------------------------------------------

export const emotionalPointSchema = z
  .object({
    label: z.string().min(1),
    intensity: z.number().min(0).max(1),
  })
  .strict();

export type EmotionalPoint = z.infer<typeof emotionalPointSchema>;

export const narrativePlanSchema = z
  .object({
    /** Ordered emotional beats: label + intensity 0..1. */
    emotionalCurve: z.array(emotionalPointSchema).min(1),
    /** Pacing: average sentence length bucket per section. */
    pacing: z
      .array(
        z
          .object({
            section: z.string().min(1),
            sentenceLength: z.enum(['short', 'medium', 'long']),
            energy: z.number().min(0).max(1),
          })
          .strict(),
      )
      .default([]),
    /** How information is released across the script. */
    informationFlow: z.array(z.string()).default([]),
  })
  .strict();

export type NarrativePlan = z.infer<typeof narrativePlanSchema>;

// ---------------------------------------------------------------------------
// Chapter plan
// ---------------------------------------------------------------------------

export const chapterPlanSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    goal: z.string().min(1),
    keyFacts: z.array(z.string()).default([]),
    visualOpportunities: z.array(z.string()).default([]),
    narrationGoal: z.string().min(1),
    emotionalObjective: z.string().min(1),
    expectedDurationSec: z.number().min(0),
    transition: z.string().min(1),
  })
  .strict();

export type ChapterPlan = z.infer<typeof chapterPlanSchema>;

// ---------------------------------------------------------------------------
// Narration paragraph
// ---------------------------------------------------------------------------

export const narrationParagraphSchema = z
  .object({
    text: z.string().min(1),
    /** ResearchReport anchors, e.g. claim ids or citation source ids. */
    sourceIds: z.array(z.string()).default([]),
    /** Visual cues referenced by this paragraph. */
    visualCues: z.array(z.string()).default([]),
  })
  .strict();

export type NarrationParagraph = z.infer<typeof narrationParagraphSchema>;

export const narrationChapterSchema = z
  .object({
    chapterId: z.string().min(1),
    title: z.string().min(1),
    paragraphs: z.array(narrationParagraphSchema).min(1),
  })
  .strict();

export type NarrationChapter = z.infer<typeof narrationChapterSchema>;

// ---------------------------------------------------------------------------
// Script output
// ---------------------------------------------------------------------------

export const scriptReportSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    topic: z.string().min(1),
    title: z.string().min(1),
    alternativeTitles: z.array(z.string().min(1)).default([]),
    selectedHook: hookCandidateSchema,
    hook: z.string().min(1),
    estimatedDurationSec: z.number().min(0),
    wordCount: z.number().int().nonnegative(),
    readingTimeSec: z.number().min(0),
    narration: z.array(narrationChapterSchema).min(1),
    chapterBreakdown: z.array(chapterPlanSchema).min(1),
    storyBeats: z.array(storyBeatSchema).min(1),
    visualCues: z.array(z.string()).default([]),
    citationReferences: z.array(z.string()).default([]),
    transitionNotes: z.array(z.string()).default([]),
    musicSuggestions: z.array(z.string()).default([]),
    emotionalCurve: z.array(emotionalPointSchema).min(1),
    seoKeywords: z.array(z.string()).default([]),
    thumbnailIdeas: z.array(z.string()).default([]),
    confidence: z.number().min(0).max(1),
  })
  .strict();

export type ScriptReport = z.infer<typeof scriptReportSchema>;

// ---------------------------------------------------------------------------
// Review
// ---------------------------------------------------------------------------

export const REVIEW_METRICS = [
  'clarity',
  'flow',
  'curiosity',
  'pacing',
  'factConsistency',
  'audienceSuitability',
  'repetition',
  'transitions',
  'hookStrength',
  'endingStrength',
] as const;

export type ReviewMetric = (typeof REVIEW_METRICS)[number];

export const REVIEW_ISSUES = [
  'weak-hook',
  'repeated-wording',
  'unsupported-fact',
  'awkward-transition',
  'weak-ending',
  'slow-pacing',
  'poor-emotional-flow',
] as const;

export type ReviewIssueType = (typeof REVIEW_ISSUES)[number];

export const scriptIssueSchema = z
  .object({
    type: z.enum(REVIEW_ISSUES),
    severity: z.enum(['low', 'medium', 'high']),
    detail: z.string().min(1),
    location: z.string().optional(),
  })
  .strict();

export type ScriptIssue = z.infer<typeof scriptIssueSchema>;

export const reviewScoresSchema = z
  .object({
    clarity: z.number().min(0).max(1),
    flow: z.number().min(0).max(1),
    curiosity: z.number().min(0).max(1),
    pacing: z.number().min(0).max(1),
    factConsistency: z.number().min(0).max(1),
    audienceSuitability: z.number().min(0).max(1),
    repetition: z.number().min(0).max(1),
    transitions: z.number().min(0).max(1),
    hookStrength: z.number().min(0).max(1),
    endingStrength: z.number().min(0).max(1),
    overall: z.number().min(0).max(1),
  })
  .strict();

export type ReviewScores = z.infer<typeof reviewScoresSchema>;

export const scriptReviewSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    scriptId: z.string().min(1),
    scores: reviewScoresSchema,
    issues: z.array(scriptIssueSchema).default([]),
    passed: z.boolean(),
    revision: z.number().int().nonnegative(),
  })
  .strict();

export type ScriptReview = z.infer<typeof scriptReviewSchema>;
