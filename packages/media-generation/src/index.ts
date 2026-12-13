import type {
  ChannelConfig,
  GenerationCategory,
  GenerationDecision,
  SceneShot,
  VisualDirective,
} from '@cineflow/shared';

/**
 * AI generation policy. Generation is always a fallback: authentic footage
 * wins whenever it satisfies the creative goal. A decision is documented
 * for every scene, including the refusals, so every AI asset carries its
 * justification and every scene without one records why not.
 */

export const GENERATION_COST_PER_IMAGE_USD = 0.05;

const ANCIENT_TERMS = ['roman', 'greek', 'egypt', 'ancient', 'medieval', 'viking', 'mesopotamia', 'persian', 'pharaoh'];

const DIAGRAM_TYPES = ['map', 'diagram', 'animation', 'motion-graphics'] as const;
const IMPOSSIBLE_CAMERAS = ['pov', 'drone', 'orbit', 'time-lapse', 'slow-motion'] as const;

/** The documented justification category for a scene. */
export function generationCategoryFor(scene: SceneShot, _directive: VisualDirective): GenerationCategory {
  if (scene.historicalPeriod) {
    const period = scene.historicalPeriod.toLowerCase();
    if (ANCIENT_TERMS.some((term) => period.includes(term))) return 'ancient-civilizations';
    return 'historical-reconstruction';
  }
  if ((DIAGRAM_TYPES as readonly string[]).includes(scene.requiredVisualType)) return 'conceptual-diagram';
  if (scene.cameraLanguage === 'macro') {
    return scene.visualComplexity >= 0.6 ? 'microscopic' : 'impossible-camera';
  }
  if ((IMPOSSIBLE_CAMERAS as readonly string[]).includes(scene.cameraLanguage)) return 'impossible-camera';
  return 'unavailable-footage';
}

/** Aspect ratio for generation, from the channel platform targets. */
export function aspectRatioFor(channel: ChannelConfig): 'landscape' | 'portrait' | 'square' {
  const targets = channel.platform.targets;
  if (targets.includes('youtube')) return 'landscape';
  if (targets.some((target) => target === 'tiktok' || target === 'instagram' || target === 'x')) return 'portrait';
  return 'landscape';
}

/** Deterministic prompt built from the scene, the direction, and the category. */
export function buildGenerationPrompt(scene: SceneShot, directive: VisualDirective): string {
  const category = generationCategoryFor(scene, directive);
  const subject = `${scene.primarySubject} ${scene.action} in ${scene.location}`;
  const period = scene.historicalPeriod ? `, ${scene.historicalPeriod}` : '';
  const light = `, ${scene.timeOfDay} light`;
  const motion = `, ${directive.cameraIntent} framing`;
  const style =
    category === 'conceptual-diagram'
      ? ', clean labeled diagram style, high contrast, infographic'
      : ', photorealistic, high detail';
  return `${scene.visualGoal}. ${subject}${period}${light}${motion}${style}.`;
}

/**
 * Decide generation for one scene. When coverage is sufficient the decision
 * documents the refusal. When it is not, the decision documents the
 * category, prompt, and cost estimate.
 */
export function decideGeneration(
  scene: SceneShot,
  directive: VisualDirective,
  coverage: { sufficient: boolean; coverageRatio: number; candidateCount: number },
  channel: ChannelConfig,
): GenerationDecision {
  const aspectRatio = aspectRatioFor(channel);
  const prompt = buildGenerationPrompt(scene, directive);

  if (coverage.sufficient) {
    return {
      generate: false,
      category: 'none',
      reason: `stock coverage sufficient: ${Math.round(coverage.coverageRatio * 100)}% of required assets covered`,
      prompt,
      negativePrompt: '',
      aspectRatio,
      estimatedCostUsd: 0,
      fallbackToStock: true,
    };
  }

  const category = generationCategoryFor(scene, directive);
  return {
    generate: true,
    category,
    reason: `stock coverage insufficient (${Math.round(coverage.coverageRatio * 100)}% of required assets, ${coverage.candidateCount} candidates), ${category.replace(/-/g, ' ')} justified`,
    prompt,
    negativePrompt: 'watermark, text, logo, distorted anatomy',
    aspectRatio,
    estimatedCostUsd: GENERATION_COST_PER_IMAGE_USD,
    fallbackToStock: true,
  };
}

/** Cost estimate for a batch of generations. */
export function estimateGenerationCost(count: number): number {
  return Math.round(GENERATION_COST_PER_IMAGE_USD * Math.max(0, count) * 100) / 100;
}

export * from './jobs.js';
export * from './video-jobs.js';
