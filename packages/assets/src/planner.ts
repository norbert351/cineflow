import type { MediaSearchCache } from '@cineflow/media-cache';
import { decideGeneration } from '@cineflow/media-generation';
import { buildCandidate, dedupeCandidates } from '@cineflow/media-ranking';
import { recordUses, releaseUses, selectShots } from '@cineflow/shot-selection';
import { validateLicense } from '@cineflow/licensing';
import { applyVisualRevision, evaluateVisualPlan } from '@cineflow/visual-review';
import {
  visualPlanSchema,
  type AssetCollectionInput,
  type CandidateAsset,
  type LicenseMetadata,
  type MediaItem,
  type SceneShot,
  type VisualDirective,
  type VisualMemory,
  type VisualPlan,
  type VisualPlanScene,
  type VisualReview,
} from '@cineflow/shared';

/**
 * Asset Selector. For every scene: search the cache first, then the stock
 * providers, merge, dedupe, rank, validate licenses, determine coverage,
 * decide AI generation only where stock cannot satisfy the creative goal,
 * and select shots. Assembles the VisualPlan, reviews it, and revises ONLY
 * the affected scenes until the quality gate passes or the revision budget
 * is spent. The plan is the single source of truth for every downstream
 * package. The selector never downloads, edits, or renders anything.
 */

export interface SearchOptions {
  limit?: number;
  orientation?: 'landscape' | 'portrait' | 'square';
}

export interface GenerateOptions {
  aspectRatio: 'landscape' | 'portrait' | 'square';
}

export interface AssetDependencies {
  /** Cache-first search wrapper over the media namespace. */
  cache: MediaSearchCache;
  searchVideo: (query: string, options?: SearchOptions) => Promise<MediaItem[]>;
  searchImages: (query: string, options?: SearchOptions) => Promise<MediaItem[]>;
  /** Optional AI image generator. Absent means decisions are recorded but stock fallback wins. */
  generateImage?: (prompt: string, options?: GenerateOptions) => Promise<MediaItem>;
  /** Coverage ratio that counts as sufficient, default 0.6. */
  minCoverage?: number;
}

export interface PlanAssetsOptions {
  /** Review pass threshold 0..1, default 0.7. */
  threshold?: number;
  /** Max revision passes, default 3. */
  maxRevisions?: number;
}

export interface PlanAssetsResult {
  plan: VisualPlan;
  review: VisualReview;
  revisions: number;
}

/**
 * Everything one scene needs to build its VisualPlan entry.
 */
export interface SceneAssembly {
  selectedAssets: CandidateAsset[];
  alternativeAssets: CandidateAsset[];
  fallbackAssets: CandidateAsset[];
  licenseMetadata: LicenseMetadata[];
  generationDecisions: VisualPlanScene['generationDecisions'];
  confidence: number;
  coverageRatio: number;
  sufficient: boolean;
  notes: string;
}

/** Raised when a scene ends with zero assets and no way to produce one. */
export class VisualPlanError extends Error {
  constructor(sceneId: string, reason: string) {
    super(`no assets available for scene ${sceneId}: ${reason}`);
    this.name = 'VisualPlanError';
  }
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function directiveForScene(input: AssetCollectionInput, sceneId: string): VisualDirective | undefined {
  return input.visualDirection.directives.find((directive) => directive.sceneId === sceneId);
}

function searchKindFor(scene: SceneShot): 'video' | 'image' {
  const videoTypes = ['stock-video', 'archive', 'animation', 'motion-graphics'];
  return videoTypes.includes(scene.requiredVisualType) ? 'video' : 'image';
}

function orientationFor(input: AssetCollectionInput): 'landscape' | 'portrait' | 'square' | undefined {
  const targets = input.channel.platform.targets;
  if (targets.includes('youtube')) return 'landscape';
  if (targets.some((target) => target === 'tiktok' || target === 'instagram' || target === 'x')) return 'portrait';
  return undefined;
}

function queriesForScene(scene: SceneShot, directive: VisualDirective): string[] {
  const queries = [...directive.assetQueries];
  for (const broll of directive.reasoning.requiredBroll) {
    queries.push(`${broll} ${scene.location}`);
  }
  return [...new Set(queries.map((query) => query.toLowerCase()))];
}

async function searchPool(
  input: AssetCollectionInput,
  deps: AssetDependencies,
  queries: string[],
  kind: 'video' | 'image',
): Promise<Array<{ item: MediaItem; source: 'cache' | 'stock' }>> {
  const orientation = orientationFor(input);
  const searchFn = kind === 'video' ? deps.searchVideo : deps.searchImages;
  const pool: Array<{ item: MediaItem; source: 'cache' | 'stock' }> = [];

  for (const query of queries) {
    const result = await deps.cache.search({ query, kind, orientation }, () => searchFn(query, { limit: 10, orientation }));
    for (const item of result.items) {
      pool.push({ item, source: result.fromCache ? 'cache' : 'stock' });
    }
  }
  return pool;
}

/**
 * Collect and rank every candidate for one scene. Steps: cache first,
 * stock providers, merge, dedupe, score, license, coverage, generation
 * decision, shot selection. Returns the assembly plus the updated memory.
 */
export async function collectSceneAssets(
  scene: SceneShot,
  directive: VisualDirective,
  input: AssetCollectionInput,
  deps: AssetDependencies,
  memory: VisualMemory,
  queriesOverride?: string[],
): Promise<{ assembly: SceneAssembly; memory: VisualMemory }> {
  const minCoverage = deps.minCoverage ?? 0.6;
  const kind = searchKindFor(scene);
  const queries = queriesOverride ?? queriesForScene(scene, directive);
  const pool = await searchPool(input, deps, queries, kind);

  const unique = dedupeCandidates(pool.map((entry) => entry.item));
  const sourceByKey = new Map(pool.map((entry) => [`${entry.item.provider}:${entry.item.providerItemId}`, entry.source]));
  const candidates = unique.map((item) => {
    const source = sourceByKey.get(`${item.provider}:${item.providerItemId}`) ?? 'stock';
    return buildCandidate(item, queries[0] ?? '', source, scene, directive, input.creativeDirection, input.channel);
  });

  const selection = selectShots(scene, directive, candidates, memory, input.channel, { minCoverage });
  let selected = [...selection.selected];
  let sufficient = selection.sufficient;
  let coverageRatio = selection.coverageRatio;
  const generationDecisions = [
    decideGeneration(scene, directive, { sufficient, coverageRatio, candidateCount: candidates.length }, input.channel),
  ];

  if (!sufficient && deps.generateImage && generationDecisions[0]?.generate) {
    const decision = generationDecisions[0];
    try {
      const generated = await deps.generateImage(decision.prompt, { aspectRatio: decision.aspectRatio });
      const candidate = buildCandidate(generated, decision.prompt, 'ai', scene, directive, input.creativeDirection, input.channel);
      selected = [candidate, ...selected];
      const needed = 1 + directive.reasoning.requiredBroll.length;
      coverageRatio = round(Math.min(1, selected.length / Math.max(needed, 1)));
      sufficient = coverageRatio >= minCoverage;
    } catch {
      // Generation failed. The decision stays documented and stock wins.
    }
  }

  const licenseMetadata = selected.map((candidate) => validateLicense(candidate.asset));
  const averageQuality = selected.reduce((sum, candidate) => sum + candidate.score.overall, 0) / Math.max(selected.length, 1);
  const confidence = round(0.6 * (averageQuality / 10) + 0.4 * coverageRatio);

  if (selected.length === 0) {
    const decision = generationDecisions[0];
    throw new VisualPlanError(
      scene.id,
      decision?.generate ? `generation decided (${decision.category}) but no generator produced an asset` : 'stock search returned nothing',
    );
  }

  return {
    assembly: {
      selectedAssets: selected,
      alternativeAssets: selection.alternatives,
      fallbackAssets: selection.fallbacks,
      licenseMetadata,
      generationDecisions,
      confidence,
      coverageRatio,
      sufficient,
      notes: selection.notes,
    },
    memory: recordUses(memory, selected),
  };
}

function buildPlanScene(input: AssetCollectionInput, sceneId: string, assembly: SceneAssembly): VisualPlanScene {
  const directive = directiveForScene(input, sceneId);
  if (!directive) throw new Error(`no visual directive for scene ${sceneId}`);
  return {
    sceneId,
    cameraIntent: directive.cameraIntent,
    visualStyle: directive.visualStyle,
    motionNotes: directive.motionNotes,
    expectedDurationSec: directive.durationSec,
    transition: directive.transition,
    graphicOpportunities: directive.graphicOpportunities,
    selectedAssets: assembly.selectedAssets,
    alternativeAssets: assembly.alternativeAssets,
    fallbackAssets: assembly.fallbackAssets,
    licenseMetadata: assembly.licenseMetadata,
    generationDecisions: assembly.generationDecisions,
    confidence: assembly.confidence,
  };
}

function assemblePlan(input: AssetCollectionInput, assemblies: Map<string, SceneAssembly>, memory: VisualMemory): VisualPlan {
  const scenes = input.scenePlan.scenes.map((scene) => {
    const assembly = assemblies.get(scene.id);
    if (!assembly) throw new Error(`no assembly for scene ${scene.id}`);
    return buildPlanScene(input, scene.id, assembly);
  });
  const overallConfidence = round(scenes.reduce((sum, scene) => sum + scene.confidence, 0) / Math.max(scenes.length, 1));
  return visualPlanSchema.parse({
    schemaVersion: '1.0.0',
    scriptId: input.scenePlan.scriptId,
    scenes,
    visualMemory: memory,
    overallConfidence,
  });
}

/**
 * Run the full asset collection stage: assemble every scene, review the
 * plan, and revise only the affected scenes until the gate passes or the
 * revision budget is spent. Returns the approved VisualPlan.
 */
export async function planAssets(input: AssetCollectionInput, deps: AssetDependencies, options: PlanAssetsOptions = {}): Promise<PlanAssetsResult> {
  const threshold = options.threshold ?? 0.7;
  const maxRevisions = options.maxRevisions ?? 3;

  let memory: VisualMemory = { assetUses: {}, maxUsesPerAsset: input.channel.visual.diversity.maxUsesPerAsset };
  const assemblies = new Map<string, SceneAssembly>();

  for (const scene of input.scenePlan.scenes) {
    const directive = directiveForScene(input, scene.id);
    if (!directive) throw new Error(`no visual directive for scene ${scene.id}`);
    const result = await collectSceneAssets(scene, directive, input, deps, memory);
    assemblies.set(scene.id, result.assembly);
    memory = result.memory;
  }

  let plan = assemblePlan(input, assemblies, memory);
  let review = evaluateVisualPlan(plan, input, { threshold, minCoverage: deps.minCoverage });
  let revisions = 0;

  while (!review.passed && revisions < maxRevisions) {
    const revision = applyVisualRevision(plan, review, input);

    for (const [sceneId, queries] of Object.entries(revision.recollectionQueries)) {
      const scene = input.scenePlan.scenes.find((entry) => entry.id === sceneId);
      const directive = directiveForScene(input, sceneId);
      if (!scene || !directive) continue;
      const previous = assemblies.get(sceneId);
      if (previous) memory = releaseUses(memory, previous.selectedAssets);
      const result = await collectSceneAssets(scene, { ...directive, assetQueries: queries }, input, deps, memory, queries);
      assemblies.set(sceneId, result.assembly);
      memory = result.memory;
    }

    const scenes = revision.scenes.map((entry) => {
      const fresh = revision.recollectionQueries[entry.sceneId] ? assemblies.get(entry.sceneId) : undefined;
      if (fresh) return buildPlanScene(input, entry.sceneId, fresh);
      return entry;
    });
    const overallConfidence = round(scenes.reduce((sum, scene) => sum + scene.confidence, 0) / Math.max(scenes.length, 1));
    plan = visualPlanSchema.parse({
      schemaVersion: '1.0.0',
      scriptId: input.scenePlan.scriptId,
      scenes,
      visualMemory: memory,
      overallConfidence,
    });
    review = evaluateVisualPlan(plan, input, { threshold, minCoverage: deps.minCoverage });
    revisions += 1;
  }

  return { plan, review: { ...review, revision: revisions }, revisions };
}
