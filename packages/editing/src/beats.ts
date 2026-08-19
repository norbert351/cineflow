import type {
  BeatSfx,
  ChannelConfig,
  EditorialBeat,
  MusicState,
  ScenePlan,
  SceneShot,
  SemanticSignature,
  ShotType,
  TimelinePlan,
  VisualPlan,
  VisualType,
} from '@cineflow/shared';
import { clamp01, narrationByScene, sceneRegions } from '@cineflow/edit-decisions';
import type { EditAnalysis } from './analysis.js';

/**
 * Editorial beat builder. The professional editor layer: every narration beat
 * receives a complete shot design — story, emotional and visual purpose, shot
 * type, exact asset with crop and motion, transition with reason, music state,
 * SFX with timestamps, ambience, caption behavior, emphasis, silence, visual
 * intensity, retention importance, confidence and a source trace back to the
 * upstream plans. No scene exists merely to fill the screen: every beat must
 * justify itself against the narration it serves.
 */

export interface BeatBuildInput {
  channel: ChannelConfig;
  timelinePlan: TimelinePlan;
  scenePlan?: ScenePlan;
  visualPlan?: VisualPlan;
  analysis: EditAnalysis;
  /** assetRef -> prior use count (for reuse enforcement). */
  priorUses?: Map<string, number>;
  /** Maximum uses of one asset before a reuseReason is mandatory. */
  maxUsesPerAsset?: number;
}

export interface BeatBuildResult {
  beats: EditorialBeat[];
  /** Assets whose reuse exceeded the limit without an acceptable reason. */
  reuseViolations: string[];
  /** Narration entries that could not be matched to a beat (VISUAL_GAP). */
  visualGaps: string[];
  /**
   * Semantic reuse violations: DIFFERENT assets that still look the same
   * (same subject/angle/action/environment/framing). Different file ids are
   * not automatically different visual experiences.
   */
  semanticReuseViolations: Array<{ sceneId: string; signature: string }>;
  /**
   * Contrast violations: runs of beats that would show the same visual
   * modality consecutively (diagram → diagram → diagram).
   */
  contrastViolations: Array<{ sceneId: string; visualType: string; run: number }>;
}

/** Map an asset provider+id to the timeline assetRef convention. */
export function assetRefFor(provider: string, providerItemId: string): string {
  return `${provider}:${providerItemId}`;
}

/**
 * Resolve the visual modality for a beat. Priority: the VisualPlan's chosen
 * visualType, then the scene's requiredVisualType, then a content-derived
 * guess from the camera intent and visual goal. Never defaults silently to
 * stock footage when the narration demands a diagram, map, or comparison.
 */
export function visualTypeFor(scene: SceneShot | undefined, visual: VisualPlan['scenes'][number] | undefined, cameraIntent: string, visualStyle: string): VisualType {
  const explicit = visual?.visualType ?? scene?.requiredVisualType;
  if (explicit && explicit !== 'stock-image') {
    // Map legacy scene values to the canonical vocabulary where needed.
    if (explicit === 'ai-image' || explicit === 'generated-image') return 'generated-image';
    if (explicit === 'motion-graphics' || explicit === 'motion-graphic') return 'motion-graphic';
    return explicit;
  }
  const hay = `${cameraIntent} ${scene?.visualGoal ?? ''} ${scene?.cameraLanguage ?? ''} ${visualStyle}`.toLowerCase();
  if (scene?.requiredVisualType === 'map' || /map|geography|ocean basin|continent/.test(hay)) return 'map';
  if (scene?.requiredVisualType === 'diagram' || /diagram|anatomy|skeleton|mechanism|cutaway|x-ray|section/.test(hay)) return 'scientific-diagram';
  if (scene?.requiredVisualType === 'infographic' || /infographic|statistic|percentage|number/.test(hay)) return 'infographic';
  if (scene?.requiredVisualType === 'animation' || /animation|simulation|process/.test(hay)) return 'animation';
  if (scene?.requiredVisualType === 'archive' || /archive|historical|period|vintage|old/.test(hay)) return 'archival-image';
  if (scene?.narrativePurpose === 'compare' || /comparison|versus|vs\.|compared|unlike|unlike humans/.test(hay)) return 'comparison-visual';
  if (scene?.narrativePurpose === 'reveal' || /reveal|surprise|twist/.test(hay)) return 'subject-close-up';
  return 'stock-video';
}

/**
 * Semantic signature of a beat: the dimensions that make two visuals FEEL
 * the same. Two beats sharing a signature are visually repetitive even with
 * different files — this is what reuse enforcement must compare.
 */
export function semanticSignatureFor(beat: {
  scene: SceneShot | undefined;
  visual: VisualPlan['scenes'][number] | undefined;
  shotType: ShotType;
  visualType: VisualType;
}): SemanticSignature {
  const scene = beat.scene;
  const visual = beat.visual;
  const subject = scene?.primarySubject?.toLowerCase() || visual?.cameraIntent?.toLowerCase() || 'subject';
  const cameraAngle = (scene?.cameraLanguage ?? visual?.cameraIntent ?? 'medium').toLowerCase();
  const composition = (scene?.visualGoal ?? visual?.motionNotes ?? '').toLowerCase().slice(0, 40) || 'standard';
  const visualAction = (scene?.action ?? 'still').toLowerCase();
  const environment = (scene?.location ?? 'ocean').toLowerCase();
  const colorPattern = (visual?.visualStyle ?? 'cinematic').toLowerCase();
  const framing = beat.shotType;
  const narrativePurpose = scene?.narrativePurpose ?? 'advance';
  return {
    subject,
    cameraAngle,
    composition,
    visualAction,
    environment,
    colorPattern,
    framing,
    narrativePurpose,
  };
}

/** Deterministic signature string for comparisons. */
export function signatureKey(signature: SemanticSignature): string {
  return [
    signature.subject,
    signature.cameraAngle,
    signature.composition,
    signature.visualAction,
    signature.environment,
    signature.colorPattern,
    signature.framing,
  ].join('|');
}

/**
 * Story arc stage for a beat. The arc is derived from the scene's narrative
 * purpose and reveal stage — HOOK → ESTABLISHMENT → QUESTION → EXPLANATION
 * → EVIDENCE → ESCALATION → REVEAL → PAYOFF. The exact structure comes from
 * the CreativeBlueprint/ScenePlan, not hardcoded; this mapping is only the
 * deterministic fallback when the scene plan already encodes the beats.
 */
export function arcStageFor(scene: SceneShot | undefined): string {
  const purpose = (scene?.narrativePurpose ?? '').toLowerCase();
  const stage = scene?.revealStage;
  if (purpose.includes('hook') || stage === 'setup' && purpose.includes('open')) return 'HOOK';
  if (purpose.includes('establish') || purpose.includes('context') || purpose.includes('setup')) return 'ESTABLISHMENT';
  if (purpose.includes('question') || purpose.includes('mystery') || purpose.includes('curiosity')) return 'QUESTION';
  if (purpose.includes('explain') || purpose.includes('anatomy') || purpose.includes('mechanism') || purpose.includes('process')) return 'EXPLANATION';
  if (purpose.includes('evidence') || purpose.includes('fact') || purpose.includes('proof') || purpose.includes('comparison') || purpose.includes('compare')) return 'EVIDENCE';
  if (purpose.includes('escalat') || purpose.includes('build') || stage === 'build') return 'ESCALATION';
  if (purpose.includes('reveal') || stage === 'climax') return 'REVEAL';
  if (purpose.includes('payoff') || purpose.includes('conclusion') || purpose.includes('ending') || stage === 'payoff' || stage === 'resolution') return 'PAYOFF';
  return purpose.toUpperCase() || 'EXPLANATION';
}

/** Narration delivery direction from the channel voice profile. */
export function narrationDirectionFor(channel: ChannelConfig, scene: SceneShot | undefined, emphasisHint?: string[]): EditorialBeat['narrationDirection'] {
  const profile = channel.voiceProfile;
  const delivery = profile?.delivery ?? 'measured documentary narration';
  const rhythm = profile?.pace ?? 'deliberate';
  const emphasis = [...(emphasisHint ?? [])];
  // Key facts in reveal/payoff beats deserve emphasis.
  if (scene?.revealStage === 'climax' || scene?.revealStage === 'payoff') {
    emphasis.push('key fact');
  }
  return {
    emphasis,
    pauseBeforeMs: scene?.silenceOpportunity ? 500 : 0,
    pauseAfterMs: scene?.revealStage === 'payoff' ? 400 : 0,
    delivery,
    sentenceRhythm: rhythm,
  };
}

const WIDE_KEYWORDS = ['wide', 'establish', 'environment', 'aerial', 'overview', 'landscape'];
const CLOSE_KEYWORDS = ['close', 'macro', 'detail', 'face', 'eye', 'extreme'];

/** Deterministic shot-type assignment from the scene's camera language and intent. */
export function shotTypeFor(scene: SceneShot | undefined, cameraIntent: string, visualStyle: string, fallback: ShotType = 'medium'): ShotType {
  const hay = `${cameraIntent} ${scene?.cameraLanguage ?? ''} ${scene?.visualGoal ?? ''} ${visualStyle}`.toLowerCase();
  if (scene?.requiredVisualType === 'map') return 'map';
  if (scene?.requiredVisualType === 'diagram' || scene?.requiredVisualType === 'motion-graphics') return 'diagram';
  if (scene?.requiredVisualType === 'ai-image' && scene.narrativePurpose === 'reveal') return 'generated-reconstruction';
  if (hay.includes('macro') || scene?.visualComplexity === 1) return 'macro';
  if (hay.includes('extreme close') || hay.includes('extreme-close')) return 'extreme-close-up';
  if (hay.includes('close-up') || hay.includes('close up')) return 'close-up';
  if (hay.includes('overhead')) return 'overhead';
  if (hay.includes('low angle')) return 'low-angle';
  if (hay.includes('high angle')) return 'high-angle';
  if (hay.includes('pov')) return 'pov';
  if (hay.includes('tracking')) return 'tracking';
  if (CLOSE_KEYWORDS.some((word) => hay.includes(word))) return 'detail-insert';
  if (WIDE_KEYWORDS.some((word) => hay.includes(word))) return 'wide';
  if (scene?.revealStage === 'climax' || scene?.revealStage === 'payoff') return 'close-up';
  if (scene?.revealStage === 'setup' || scene?.revealStage === 'build') return 'establishing';
  return fallback;
}

/** Music state for a beat from the scene's energy, emotion and reveal stage. */
export function musicStateFor(energy: number, emotion: string, revealStage?: string, musicIntensity?: number): MusicState {
  if ((musicIntensity ?? 0) <= 0.05) return 'none';
  if (revealStage === 'climax') return energy >= 0.7 ? 'drop' : 'riser';
  if (revealStage === 'payoff') return 'resolve';
  if (revealStage === 'build') return 'riser';
  const tone = emotion.toLowerCase();
  if (tone.includes('fear') || tone.includes('dread') || tone.includes('danger') || tone.includes('mystery')) return 'suspense';
  return energy >= 0.6 ? 'bed' : 'bed';
}

/** Contextual SFX for a beat: only where the story supports it. */
export function sfxFor(input: {
  sceneId: string;
  regionId: string;
  energy: number;
  emotion: string;
  revealStage?: string;
  soundPriority?: 'none' | 'low' | 'medium' | 'high';
  transitionType?: string;
  silenceOpportunity?: boolean;
}): BeatSfx[] {
  const sfx: BeatSfx[] = [];
  const tone = (input.emotion ?? '').toLowerCase();
  if (input.soundPriority === 'none') return sfx;

  if (input.transitionType && input.transitionType !== 'hard-cut') {
    sfx.push({
      sfxId: `sfx-${input.sceneId}-transition`,
      kind: 'transition-cue',
      atMs: 0,
      durationMs: 300,
      purpose: `${input.transitionType} transition needs a whoosh to land`,
      gain: 0.4,
      source: 'editorial-beat',
    });
  }
  if (input.revealStage === 'climax' && input.energy >= 0.6) {
    sfx.push({
      sfxId: `sfx-${input.sceneId}-riser`,
      kind: 'riser',
      atMs: 0,
      durationMs: 700,
      purpose: 'climax beat builds tension before the reveal',
      gain: 0.5,
      source: 'editorial-beat',
    });
  }
  if (input.energy >= 0.75 && input.soundPriority === 'high') {
    sfx.push({
      sfxId: `sfx-${input.sceneId}-impact`,
      kind: 'impact',
      atMs: Math.max(0, 0),
      durationMs: 200,
      purpose: 'high-energy beat earns an impact hit',
      gain: 0.55,
      source: 'editorial-beat',
    });
  }
  if (tone.includes('fear') || tone.includes('danger')) {
    sfx.push({
      sfxId: `sfx-${input.sceneId}-tension`,
      kind: 'tension',
      atMs: 0,
      durationMs: 1200,
      purpose: 'dread-driven narration needs a tension bed',
      gain: 0.3,
      source: 'editorial-beat',
    });
  }
  return sfx;
}

/** Ambience label for a beat derived from the scene's location and emotion. */
export function ambienceFor(location: string | undefined, emotion: string, energy: number): string {
  const loc = (location ?? '').toLowerCase();
  const tone = emotion.toLowerCase();
  if (loc.includes('ocean') || loc.includes('sea') || loc.includes('water') || loc.includes('underwater')) return 'water';
  if (loc.includes('city') || loc.includes('street') || loc.includes('urban') || loc.includes('crowd')) return 'crowd';
  if (loc.includes('forest') || loc.includes('jungle') || loc.includes('wild')) return 'nature';
  if (loc.includes('factory') || loc.includes('machine') || loc.includes('industrial')) return 'machinery';
  if (tone.includes('silence') || tone.includes('quiet') || tone.includes('calm')) return 'quiet';
  if (energy >= 0.7) return 'wind';
  return 'quiet';
}

/** Retention importance: hooks, chapter transitions and endings weigh more. */
export function retentionImportanceFor(index: number, total: number, chapterBoundary: boolean): number {
  if (index === 0) return 1; // hook
  if (index === total - 1) return 0.9; // ending
  if (chapterBoundary) return 0.8; // chapter transition
  return 0.6;
}

/**
 * Build the complete beat list. Narration entries are the only source of
 * beats; every beat is anchored to a sentence it must serve.
 */
export function buildBeats(input: BeatBuildInput): BeatBuildResult {
  const { channel, timelinePlan, scenePlan, visualPlan, analysis } = input;
  const maxUses = input.maxUsesPerAsset ?? channel.visual.diversity.maxUsesPerAsset ?? 3;
  const priorUses = new Map(input.priorUses ?? []);
  const reuseViolations: string[] = [];
  const visualGaps: string[] = [];
  const semanticReuseViolations: Array<{ sceneId: string; signature: string }> = [];
  const contrastViolations: Array<{ sceneId: string; visualType: string; run: number }> = [];

  const scenes = sceneRegions(timelinePlan);
  const narration = narrationByScene(timelinePlan);
  const sceneById = new Map((scenePlan?.scenes ?? []).map((scene) => [scene.id, scene]));
  const visualById = new Map((visualPlan?.scenes ?? []).map((scene) => [scene.sceneId, scene]));
  const sceneRegionById = new Map(scenes.map((scene) => [scene.sceneId, scene]));
  const analysisById = new Map(analysis.scenes.map((scene) => [scene.sceneId, scene]));

  const narrationEntries = [...narration.entries()]
    .sort((a, b) => {
      const aStart = a[1][0]?.startMs ?? 0;
      const bStart = b[1][0]?.startMs ?? 0;
      return aStart - bStart;
    })
    .flatMap(([, entries]) => entries);

  const chapterBoundaryAt = new Set<string>();
  let lastChapter: string | undefined;
  for (const entry of narrationEntries) {
    if (entry.chapterId !== lastChapter && lastChapter !== undefined) chapterBoundaryAt.add(entry.sceneId);
    lastChapter = entry.chapterId;
  }

  const beats: EditorialBeat[] = [];
  const seenSignatureScenes = new Map<string, string>();
  const seenVisualTypes: string[] = [];
  let lastVisualTypeRun = 0;
  let index = 0;
  for (const entry of narrationEntries) {
    const scene = sceneById.get(entry.sceneId);
    const visual = visualById.get(entry.sceneId);
    const region = sceneRegionById.get(entry.sceneId);
    const analyzed = analysisById.get(entry.sceneId);
    if (!region) {
      visualGaps.push(entry.sentenceId);
      continue;
    }

    // Primary asset: the VisualPlan's first selected asset, else the region's ref.
    const selected = visual?.selectedAssets[0];
    let assetRef = selected ? assetRefFor(selected.asset.provider, selected.asset.providerItemId) : region.assetRefs[0] ?? '';
    if (!assetRef) {
      visualGaps.push(entry.sentenceId);
      continue;
    }

    // Hard reuse prevention: if the asset is already at the limit, try the
    // alternatives from the VisualPlan; only then allow reuse WITH a reason.
    const uses = priorUses.get(assetRef) ?? 0;
    let reuseReason: string | undefined;
    if (uses >= maxUses) {
      const alternative = visual?.alternativeAssets.find(
        (candidate) => (priorUses.get(assetRefFor(candidate.asset.provider, candidate.asset.providerItemId)) ?? 0) < maxUses,
      );
      if (alternative) {
        assetRef = assetRefFor(alternative.asset.provider, alternative.asset.providerItemId);
      } else {
        reuseReason = `no alternative available in the visual plan; reuse of ${assetRef} is the only option for this beat`;
        if (uses >= maxUses + 1) reuseViolations.push(`${entry.sceneId}:${assetRef}`);
      }
    }
    priorUses.set(assetRef, (priorUses.get(assetRef) ?? 0) + 1);

    const cameraIntent = visual?.cameraIntent ?? scene?.cameraLanguage ?? '';
    const visualStyle = visual?.visualStyle ?? 'cinematic';
    const shotType = shotTypeFor(scene, cameraIntent, visualStyle);
    const visualType = visualTypeFor(scene, visual, cameraIntent, visualStyle);
    const signature = semanticSignatureFor({ scene, visual, shotType, visualType });
    const signatureKeyValue = signatureKey(signature);
    // Semantic reuse: DIFFERENT assets that still look the same. A second
    // occurrence of the same signature in a DIFFERENT scene is a violation —
    // the viewer sees the same visual experience twice even though the files
    // differ. Sentences within ONE scene share a visual by design; they are
    // the same beat, not a repeat.
    const signatureSceneId = seenSignatureScenes.get(signatureKeyValue);
    if (signatureSceneId && signatureSceneId !== entry.sceneId) {
      semanticReuseViolations.push({ sceneId: entry.sceneId, signature: signatureKeyValue });
    }
    if (!signatureSceneId) {
      seenSignatureScenes.set(signatureKeyValue, entry.sceneId);
    }

    // Visual contrast: track CONSECUTIVE runs of the same modality. A run
    // of 3+ beats showing the same visual type is a contrast violation
    // (shark → shark → shark) unless the narration legitimately repeats it.
    const prevType = seenVisualTypes[seenVisualTypes.length - 1];
    let run = 1;
    if (prevType === visualType && lastVisualTypeRun) {
      run = lastVisualTypeRun + 1;
    }
    lastVisualTypeRun = run;
    seenVisualTypes.push(visualType);
    if (prevType === visualType && run >= 3) {
      contrastViolations.push({ sceneId: entry.sceneId, visualType, run });
    }

    const energy = analyzed?.energy ?? scene?.energy ?? 0.5;
    const emotion = scene?.emotion ?? analyzed?.emotion ?? 'neutral';
    const transition = timelinePlan.transitions.find(
      (t) => t.fromSceneId === entry.sceneId || t.toSceneId === entry.sceneId,
    );

    const beatSfx = sfxFor({
      sceneId: entry.sceneId,
      regionId: region.regionId,
      energy,
      emotion,
      revealStage: scene?.revealStage,
      soundPriority: scene?.soundPriority,
      transitionType: transition?.type,
      silenceOpportunity: scene?.silenceOpportunity,
    });

    // Motion must have purpose: stills that need life get a deliberate move;
    // footage with its own motion gets no artificial movement; diagrams/maps
    // stay calm. Never blanket Ken Burns.
    const hasInherentMotion = ['tracking', 'drift', 'following', 'moving'].some((word) => `${cameraIntent} ${visual?.motionNotes ?? ''}`.toLowerCase().includes(word));
    const cameraMotion =
      visual?.motionNotes && !hasInherentMotion
        ? visual.motionNotes
        : shotType === 'diagram' || shotType === 'map' || shotType === 'infographic'
          ? 'static'
          : hasInherentMotion
            ? 'none (source footage carries the motion)'
            : 'slow purposeful push';

    beats.push({
      beatId: `beat-${entry.sentenceId}`,
      sceneId: entry.sceneId,
      regionId: region.regionId,
      narrationRef: entry.sentenceId,
      narrationStartMs: entry.startMs,
      narrationEndMs: entry.endMs,
      storyPurpose: scene?.narrativePurpose ?? analyzed?.purpose ?? 'advance the story',
      emotionalPurpose: emotion,
      visualPurpose: visual?.cameraIntent ?? `show ${scene?.visualGoal ?? 'the subject'} for this beat`,
      primaryVisual: assetRef,
      shotType,
      visualType,
      arcStage: arcStageFor(scene),
      semanticSignature: signature,
      narrationDirection: narrationDirectionFor(channel, scene),
      assetRef,
      assetStartMs: entry.startMs,
      assetEndMs: Math.max(entry.startMs + 500, entry.endMs),
      cameraMotion,
      transition: transition?.type ?? 'hard-cut',
      transitionDurationMs: transition?.durationMs ?? 0,
      transitionReason: transition ? (transition.type === 'hard-cut' ? 'clean cut keeps the beat rhythm' : `${transition.type} serves the story change`) : 'hard-cut default',
      musicState: musicStateFor(energy, emotion, scene?.revealStage, scene?.musicIntensity),
      musicIntensity: scene?.musicIntensity ?? Math.min(1, energy),
      sfx: beatSfx,
      ambience: ambienceFor(scene?.location, emotion, energy),
      captionBehavior: scene?.graphicOpportunity ? 'highlight-keywords' : 'default',
      emphasisMomentsMs: scene?.revealStage === 'climax' || scene?.revealStage === 'payoff' ? [Math.round((entry.startMs + entry.endMs) / 2)] : [],
      silenceBehavior: scene?.silenceOpportunity ? 'beat-before-reveal' : 'none',
      visualIntensity: Math.min(1, Math.max(0, energy)),
      retentionImportance: retentionImportanceFor(index, narrationEntries.length, chapterBoundaryAt.has(entry.sceneId)),
      confidence: Math.min(1, Math.max(0.4, (visual?.confidence ?? 0.8) * (analyzed ? 0.9 : 1))),
      sourceTrace: `timeline:${entry.sentenceId};scene-plan:${scene?.id ?? 'n/a'};visual-plan:${visual?.sceneId ?? 'n/a'}`,
      ...(reuseReason ? { reuseReason } : {}),
    });
    index += 1;
  }

  return { beats, reuseViolations, visualGaps, semanticReuseViolations, contrastViolations };
}

/** Total narration duration in the timeline, used for beat coverage checks. */
export function narrationCoverage(beats: EditorialBeat[], timeline: TimelinePlan): number {
  const narrationMs = timeline.synchronization.narration.reduce((sum, entry) => sum + (entry.endMs - entry.startMs), 0);
  const beatMs = beats.reduce((sum, beat) => sum + (beat.narrationEndMs - beat.narrationStartMs), 0);
  return narrationMs > 0 ? clamp01(beatMs / narrationMs) : 0;
}
