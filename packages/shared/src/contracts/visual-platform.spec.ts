import { describe, expect, it } from 'vitest';
import {
  GENERATION_CATEGORIES,
  VISUAL_OBJECTIVES,
  VISUAL_REVIEW_ISSUES,
  VISUAL_REVIEW_METRICS,
  VISUAL_STYLES,
  assetScoreSchema,
  candidateAssetSchema,
  generationDecisionSchema,
  licenseMetadataSchema,
  shotSelectionSchema,
  visualMemorySchema,
  visualPlanSceneSchema,
  visualPlanSchema,
  visualReasoningSchema,
  visualReviewSchema,
} from './visual-platform.js';

/** Minimal valid media item reused across the platform contract tests. */
export function makeMediaItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    provider: 'pexels',
    providerItemId: 'vid-1',
    kind: 'video',
    url: 'https://example.com/vid-1.mp4',
    license: 'free',
    tags: ['deep ocean', 'trench'],
    score: 8,
    ...overrides,
  };
}

export function makeCandidate(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    asset: makeMediaItem(),
    query: 'deep ocean trench',
    source: 'stock',
    score: {
      overall: 8.2,
      narrationMatch: 8, semanticRelevance: 8, narrationAlignment: 8, storyImportance: 8, novelty: 8, temporalFit: 8,
      visualQuality: 9,
      authenticity: 7,
      motionQuality: 9,
      emotionalFit: 8,
      technicalQuality: 9,
      licenseConfidence: 9,
      providerConfidence: 9,
      generationCost: 9,
    },
    rationale: 'tag overlap with scene subject',
    ...overrides,
  };
}

export function makeReasoning(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    primaryVisualObjective: 'reveal',
    supportingVisuals: ['bioluminescent plankton'],
    motionIntent: 'slow push over the trench',
    historicalAuthenticity: 0.2,
    expectedRealism: 1,
    animationOpportunity: false,
    diagramOpportunity: false,
    mapOpportunity: false,
    infographicOpportunity: false,
    coverage: 'macro',
    requiredBroll: ['plankton bloom'],
    expectedEmotionalImpact: 'awe at the scale of the trench',
    ...overrides,
  };
}

describe('visual platform contracts', () => {
  it('defines canonical enums', () => {
    expect(VISUAL_OBJECTIVES).toHaveLength(10);
    expect(VISUAL_STYLES).toHaveLength(8);
    expect(GENERATION_CATEGORIES).toContain('historical-reconstruction');
    expect(GENERATION_CATEGORIES).toContain('none');
    expect(VISUAL_REVIEW_METRICS).toHaveLength(10);
    expect(VISUAL_REVIEW_ISSUES).toContain('coverage-gap');
  });

  it('accepts a visual reasoning block', () => {
    expect(visualReasoningSchema.parse(makeReasoning()).coverage).toBe('macro');
  });

  it('accepts a ten-axis asset score', () => {
    expect(assetScoreSchema.parse(makeCandidate().score as Record<string, unknown>).overall).toBe(8.2);
  });

  it('accepts a candidate asset', () => {
    expect(candidateAssetSchema.parse(makeCandidate()).source).toBe('stock');
  });

  it('accepts license metadata', () => {
    const parsed = licenseMetadataSchema.parse({
      license: 'free',
      commercialUse: true,
      attributionRequired: false,
      aiGenerationAllowed: true,
      verified: true,
    });
    expect(parsed.commercialUse).toBe(true);
  });

  it('accepts a generation decision', () => {
    const parsed = generationDecisionSchema.parse({
      generate: true,
      category: 'microscopic',
      reason: 'no stock footage of the creature exists',
      prompt: 'close-up of bioluminescent deep sea creature',
      negativePrompt: '',
      aspectRatio: 'landscape',
      estimatedCostUsd: 0.05,
      fallbackToStock: true,
    });
    expect(parsed.generate).toBe(true);
    expect(parsed.estimatedCostUsd).toBe(0.05);
  });

  it('accepts a shot selection', () => {
    const parsed = shotSelectionSchema.parse({
      sceneId: 'scene-1',
      selected: [makeCandidate()],
      alternatives: [makeCandidate({ asset: makeMediaItem({ providerItemId: 'vid-2' }) })],
      fallbacks: [],
      coverageRatio: 0.5,
      sufficient: false,
      notes: 'one of two slots covered',
    });
    expect(parsed.coverageRatio).toBe(0.5);
    expect(parsed.sufficient).toBe(false);
  });

  it('accepts visual memory', () => {
    expect(visualMemorySchema.parse({ assetUses: { 'pexels:vid-1': 1 }, maxUsesPerAsset: 3 }).maxUsesPerAsset).toBe(3);
  });

  it('accepts a complete visual plan scene', () => {
    const parsed = visualPlanSceneSchema.parse({
      sceneId: 'scene-1',
      cameraIntent: 'push-in with slow push over the subject',
      visualStyle: 'atmospheric',
      motionNotes: 'slow push, subject centered',
      expectedDurationSec: 12,
      transition: 'fade',
      graphicOpportunities: ['location label'],
      selectedAssets: [makeCandidate()],
      alternativeAssets: [],
      fallbackAssets: [],
      licenseMetadata: [
        { license: 'free', commercialUse: true, attributionRequired: false, aiGenerationAllowed: true, verified: true },
      ],
      generationDecisions: [],
      confidence: 0.85,
    });
    expect(parsed.sceneId).toBe('scene-1');
    expect(parsed.selectedAssets).toHaveLength(1);
  });

  it('accepts a complete visual plan', () => {
    const parsed = visualPlanSchema.parse({
      schemaVersion: '1.0.0',
      scriptId: 'deep-ocean-trench',
      scenes: [
        {
          sceneId: 'scene-1',
          cameraIntent: 'push-in with slow push over the subject',
          visualStyle: 'atmospheric',
          motionNotes: 'slow push, subject centered',
          expectedDurationSec: 12,
          transition: 'fade',
          graphicOpportunities: ['location label'],
          selectedAssets: [makeCandidate()],
          alternativeAssets: [],
          fallbackAssets: [],
          licenseMetadata: [
            { license: 'free', commercialUse: true, attributionRequired: false, aiGenerationAllowed: true, verified: true },
          ],
          generationDecisions: [],
          confidence: 0.85,
        },
      ],
      visualMemory: { assetUses: { 'pexels:vid-1': 1 }, maxUsesPerAsset: 3 },
      overallConfidence: 0.85,
    });
    expect(parsed.scenes).toHaveLength(1);
    expect(parsed.visualMemory.assetUses['pexels:vid-1']).toBe(1);
  });

  it('rejects a plan scene without selected assets', () => {
    const bad = {
      sceneId: 'scene-1',
      cameraIntent: 'push-in',
      visualStyle: 'atmospheric',
      motionNotes: 'slow push',
      expectedDurationSec: 12,
      transition: 'fade',
      selectedAssets: [],
      licenseMetadata: [],
      confidence: 0.8,
    };
    expect(visualPlanSceneSchema.safeParse(bad).success).toBe(false);
  });

  it('rejects a plan scene with an unknown visual style', () => {
    const bad = {
      sceneId: 'scene-1',
      cameraIntent: 'push-in',
      visualStyle: 'neon-dream',
      motionNotes: 'slow push',
      expectedDurationSec: 12,
      transition: 'fade',
      selectedAssets: [makeCandidate()],
      licenseMetadata: [
        { license: 'free', commercialUse: true, attributionRequired: false, aiGenerationAllowed: true, verified: true },
      ],
      confidence: 0.8,
    };
    expect(visualPlanSceneSchema.safeParse(bad).success).toBe(false);
  });

  it('accepts a visual review', () => {
    const parsed = visualReviewSchema.parse({
      schemaVersion: '1.0.0',
      planId: 'deep-ocean-trench',
      scores: {
        narrationAlignment: 0.8,
        creativeConsistency: 0.9,
        visualDiversity: 0.8,
        historicalAccuracy: 0.7,
        technicalQuality: 0.9,
        licensing: 1,
        continuity: 0.9,
        viewerEngagement: 0.8,
        coverage: 1,
        generationNecessity: 1,
        overall: 0.85,
      },
      issues: [{ type: 'coverage-gap', severity: 'medium', detail: 'b-roll slot empty', sceneId: 'scene-2' }],
      affectedSceneIds: ['scene-2'],
      passed: true,
      revision: 1,
    });
    expect(parsed.scores.overall).toBe(0.85);
  });

  it('rejects extra keys on the review', () => {
    const base = {
      schemaVersion: '1.0.0',
      planId: 'deep-ocean-trench',
      scores: {
        narrationAlignment: 0.8,
        creativeConsistency: 0.9,
        visualDiversity: 0.8,
        historicalAccuracy: 0.7,
        technicalQuality: 0.9,
        licensing: 1,
        continuity: 0.9,
        viewerEngagement: 0.8,
        coverage: 1,
        generationNecessity: 1,
        overall: 0.85,
      },
      issues: [],
      affectedSceneIds: [],
      passed: true,
      revision: 0,
      bonus: 'nope',
    };
    expect(visualReviewSchema.safeParse(base).success).toBe(false);
  });
});
