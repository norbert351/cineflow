import { licenseScore, validateLicense } from '@cineflow/licensing';
import type {
  AssetScore,
  CandidateAsset,
  ChannelConfig,
  CreativeBlueprint,
  MediaItem,
  SceneShot,
  VisualDirective,
} from '@cineflow/shared';

/**
 * Media ranking. Every candidate asset for a scene receives a ten-axis
 * score: narration match, visual quality, authenticity, motion quality,
 * emotional fit, technical quality, license confidence, provider
 * confidence, and generation cost, blended into an overall score.
 * Deterministic and pure: same inputs, same scores, no randomness.
 */

export const SCORE_WEIGHTS = {
  narrationMatch: 0.2,
  visualQuality: 0.15,
  authenticity: 0.1,
  motionQuality: 0.1,
  emotionalFit: 0.1,
  technicalQuality: 0.1,
  licenseConfidence: 0.1,
  providerConfidence: 0.05,
  generationCost: 0.1,
} as const;

/** Weights for the professional-editor relevance axes blended into the overall. */
export const RELEVANCE_WEIGHTS = {
  semanticRelevance: 0.2,
  narrationAlignment: 0.25,
  storyImportance: 0.15,
  novelty: 0.15,
  temporalFit: 0.25,
} as const;

/** Provider trust baseline. Unknown providers get a neutral 6. */
export const PROVIDER_REPUTATION: Record<string, number> = {
  pexels: 9,
  pixabay: 8,
  unsplash: 8,
  fal: 7,
};

export const HISTORICAL_TAGS = [
  'historical',
  'ancient',
  'vintage',
  'old',
  'roman',
  'medieval',
  'ruins',
  'archive',
  'museum',
] as const;

const STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'and', 'or', 'for', 'with', 'from', 'by', 'as', 'is', 'are', 'was',
  'were', 'be', 'its', 'it', 'this', 'that', 'show', 'shows', 'showing', 'see', 'make', 'use', 'using',
]);

export function significantWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 3 && !STOPWORDS.has(word));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function megapixels(item: MediaItem): number {
  if (!item.width || !item.height) return 0;
  return (item.width * item.height) / 1_000_000;
}

function isPortrait(item: MediaItem): boolean {
  if (!item.width || !item.height) return false;
  return item.height > item.width;
}

function prefersPortrait(channel: ChannelConfig): boolean {
  const targets = channel.platform.targets;
  if (targets.includes('youtube')) return false;
  return targets.some((target) => target === 'tiktok' || target === 'instagram' || target === 'x');
}

function tagOverlap(item: MediaItem, scene: SceneShot): number {
  const sceneTerms = new Set(significantWords(
    `${scene.visualGoal} ${scene.primarySubject} ${scene.secondarySubject} ${scene.location} ${scene.action}`,
  ));
  const tags = item.tags.map((tag) => tag.toLowerCase());
  if (tags.length === 0) return 0;
  const matched = tags.filter((tag) =>
    sceneTerms.has(tag) || [...sceneTerms].some((term) => tag.includes(term) || term.includes(tag)),
  ).length;
  return matched / Math.min(tags.length, 4);
}

function emotionMatches(item: MediaItem, scene: SceneShot): boolean {
  const emotion = scene.emotion.toLowerCase();
  return item.tags.some((tag) => tag.toLowerCase().includes(emotion));
}

/** Scene emotion or any of the blueprint's arc emotions appearing in tags. */
function emotionMatchesBlueprint(item: MediaItem, scene: SceneShot, blueprint: CreativeBlueprint): boolean {
  if (emotionMatches(item, scene)) return true;
  const arcEmotions = [blueprint.openingEmotion, blueprint.primaryEmotion, blueprint.secondaryEmotion, blueprint.endingEmotion];
  return item.tags.some((tag) => arcEmotions.some((emotion) => tag.toLowerCase().includes(emotion)));
}

function hasHistoricalTag(item: MediaItem): boolean {
  return item.tags.some((tag) => HISTORICAL_TAGS.some((term) => tag.toLowerCase().includes(term)));
}

/**
 * Score one candidate on all ten axes. source reflects where the item came
 * from (cache hits are free, stock is free, AI generation costs money).
 */
export function scoreCandidate(
  item: MediaItem,
  scene: SceneShot,
  directive: VisualDirective,
  blueprint: CreativeBlueprint,
  channel: ChannelConfig,
  source: 'cache' | 'stock' | 'ai' = 'stock',
  priorUses = 0,
): AssetScore {
  const license = licenseScore(validateLicense(item));
  const overlap = tagOverlap(item, scene);

  const narrationMatch = round(5 + 5 * overlap);
  const visualQuality = round(clamp((item.score ?? 5) + (megapixels(item) >= 2 ? 1 : megapixels(item) >= 0.9 ? 0.5 : -1), 0, 10));

  let authenticity: number;
  if (scene.historicalPeriod) {
    authenticity = 4 + (hasHistoricalTag(item) ? 4 : 0);
  } else {
    authenticity = 8;
  }
  authenticity = round(clamp(authenticity, 0, 10));

  let motionQuality: number;
  if (item.kind === 'video') {
    const durationMs = item.durationMs;
    if (durationMs === undefined) motionQuality = 6;
    else if (durationMs < 1000) motionQuality = 4;
    else if (durationMs < 3000) motionQuality = 7;
    else if (durationMs <= 30000) motionQuality = 9;
    else motionQuality = 6;
  } else {
    const staticMotion = /static|still|hold/.test(directive.reasoning.motionIntent);
    motionQuality = staticMotion ? 8 : 5;
  }

  const emotionalFit = emotionMatchesBlueprint(item, scene, blueprint) ? 9 : 6;

  let technicalQuality = 9;
  if (prefersPortrait(channel)) {
    technicalQuality = isPortrait(item) ? 9 : item.width === item.height ? 6 : 4;
  } else {
    technicalQuality = isPortrait(item) ? 4 : item.width === item.height ? 6 : 9;
  }
  technicalQuality = round(clamp(technicalQuality + (megapixels(item) >= 2 ? 1 : 0), 0, 10));

  const providerConfidence = PROVIDER_REPUTATION[item.provider] ?? 6;
  const generationCost = source === 'cache' ? 10 : source === 'stock' ? 9 : 4;

  // Professional-editor relevance axes. narrationAlignment derives from the
  // same tag-overlap evidence as narrationMatch (deterministic first pass;
  // an LLM vision pass can refine semanticRelevance later without changing
  // this contract). novelty starts at 10 and is discounted per prior use
  // (the visual memory feeds priorUses); storyImportance and temporalFit
  // derive from the scene's place in the story.
  const narrationAlignment = narrationMatch;
  const semanticRelevance = round(clamp(5 + 5 * overlap + (hasHistoricalTag(item) && scene.historicalPeriod ? 1 : 0), 0, 10));
  const storyImportance = round(scene.narrativePurpose === 'reveal' || scene.narrativePurpose === 'climax' ? 9 : scene.narrativePurpose === 'establish' ? 7 : 6);
  const novelty = round(clamp(10 - 2 * (priorUses ?? 0), 0, 10));
  const temporalFit = round(scene.startTimeSec < 30 ? 7 : ['climax', 'payoff'].includes(scene.revealStage) ? 9 : 8);

  const axes = {
    narrationMatch,
    semanticRelevance,
    narrationAlignment,
    storyImportance,
    novelty,
    temporalFit,
    visualQuality,
    authenticity,
    motionQuality,
    emotionalFit,
    technicalQuality,
    licenseConfidence: license,
    providerConfidence,
    generationCost,
  };

  const overall = round(
    axes.narrationMatch * SCORE_WEIGHTS.narrationMatch +
      axes.visualQuality * SCORE_WEIGHTS.visualQuality +
      axes.authenticity * SCORE_WEIGHTS.authenticity +
      axes.motionQuality * SCORE_WEIGHTS.motionQuality +
      axes.emotionalFit * SCORE_WEIGHTS.emotionalFit +
      axes.technicalQuality * SCORE_WEIGHTS.technicalQuality +
      axes.licenseConfidence * SCORE_WEIGHTS.licenseConfidence +
      axes.providerConfidence * SCORE_WEIGHTS.providerConfidence +
      axes.generationCost * SCORE_WEIGHTS.generationCost,
  );

  return { overall, ...axes };
}

/** Human rationale for a scored candidate. Deterministic summary. */
export function rationaleFor(item: MediaItem, score: AssetScore, source: string): string {
  const license = score.licenseConfidence >= 9 ? 'clean license' : 'attributed license';
  const motion = item.kind === 'video' ? `${Math.round((item.durationMs ?? 0) / 1000)}s clip` : 'still image';
  return `${source} ${motion}, ${license}, overall ${score.overall}`;
}

/** Build a full candidate: score plus rationale, one call. */
export function buildCandidate(
  item: MediaItem,
  query: string,
  source: 'cache' | 'stock' | 'ai',
  scene: SceneShot,
  directive: VisualDirective,
  blueprint: CreativeBlueprint,
  channel: ChannelConfig,
  priorUses = 0,
): CandidateAsset {
  const score = scoreCandidate(item, scene, directive, blueprint, channel, source, priorUses);
  return { asset: item, query, source, score, rationale: rationaleFor(item, score, source) };
}

/** Stable asset identity used by memory, dedupe, and review. */
export function assetKey(item: MediaItem): string {
  return `${item.provider}:${item.providerItemId}`;
}

/**
 * Remove exact duplicates by provider id and by URL. Near duplicates stay,
 * the review and shot selection handle repetition.
 */
export function dedupeCandidates(items: MediaItem[]): MediaItem[] {
  const seen = new Set<string>();
  const result: MediaItem[] = [];
  for (const item of items) {
    const urlKey = item.downloadUrl ?? item.url;
    if (seen.has(`id:${assetKey(item)}`) || seen.has(`url:${urlKey}`)) continue;
    seen.add(`id:${assetKey(item)}`);
    seen.add(`url:${urlKey}`);
    result.push(item);
  }
  return result;
}

function jaccard(a: string[], b: string[]): number {
  const setA = new Set(a);
  const setB = new Set(b);
  let intersection = 0;
  for (const tag of setA) {
    if (setB.has(tag)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export interface NearDuplicatePair {
  a: string;
  b: string;
  similarity: number;
}

/**
 * Detect near duplicates: same provider, same kind, same orientation, and
 * a tag Jaccard similarity of 0.7 or higher. Returns identity pairs.
 */
export function findNearDuplicates(items: MediaItem[], similarityThreshold = 0.7): NearDuplicatePair[] {
  const pairs: NearDuplicatePair[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const a = items[i];
    if (!a) continue;
    for (let j = i + 1; j < items.length; j += 1) {
      const b = items[j];
      if (!b) continue;
      if (a.provider !== b.provider || a.kind !== b.kind) continue;
      if (a.width && b.width && a.height && b.height && (a.width > a.height) !== (b.width > b.height)) continue;
      const similarity = jaccard(a.tags.map((t) => t.toLowerCase()), b.tags.map((t) => t.toLowerCase()));
      if (similarity >= similarityThreshold) {
        pairs.push({ a: assetKey(a), b: assetKey(b), similarity: round(similarity, 2) });
      }
    }
  }
  return pairs;
}

/** Sort candidates by overall score descending, stable for equal scores. */
export function rankCandidates(candidates: readonly CandidateAsset[]): CandidateAsset[] {
  return [...candidates].sort((a, b) => b.score.overall - a.score.overall);
}
