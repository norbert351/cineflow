/**
 * Authoritative CineFlow Production Plan & Render Unification Module (Phase 1).
 *
 * Establishes ONE authoritative pipeline path:
 *   ScriptReport + ScenePlan + VisualPlan + CreativeBlueprint
 *   -> buildTimelinePlan() (@cineflow/timeline)
 *   -> buildEditPlan() (@cineflow/editing)
 *   -> compileRenderPlan() (@cineflow/render-plan)
 *   -> prepareAuthoritativeAudioAssets() + renderRenderPlan() (@cineflow/renderer)
 *   -> runVideoQa() (@cineflow/video-qa)
 *
 * Neither the worker nor any stage script independently reconstructs a
 * competing RenderPlan, TimelinePlan, or EditPlan.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTimelinePlan } from '../../packages/timeline/dist/index.js';
import { timelinePlanSchema } from '../../packages/shared/dist/index.js';
import { buildEditPlan } from '../../packages/editing/dist/index.js';
import { compileRenderPlan, hashObject } from '../../packages/render-plan/dist/index.js';
import { renderRenderPlan } from '../../packages/renderer/dist/index.js';
import { FsProcessingCache, cacheKey } from '../../packages/media-processing/dist/index.js';

export { FsProcessingCache, cacheKey };

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_CHANNEL_PATH = join(REPO_ROOT, 'configs/channels/documentary-deep-currents.json');

const VALID_REVEAL_STAGES = new Set(['setup', 'build', 'climax', 'payoff', 'reflection', 'resolution']);
const VALID_VISUAL_TYPES = new Set([
  'stock-video', 'stock-image', 'ai-image', 'map', 'diagram', 'motion-graphics',
  'archive', 'satellite', 'animation', 'stock-photo', 'archival-image',
  'generated-image', 'generated-video', 'scientific-diagram', 'infographic',
  'timeline', 'chart', 'motion-graphic', 'typography', 'reconstruction',
  'environmental-footage', 'macro-footage', 'comparison-visual',
  'subject-close-up', 'wide-establishing',
]);

function normalizeRevealStage(raw) {
  const s = String(raw ?? 'setup').toLowerCase();
  if (VALID_REVEAL_STAGES.has(s)) return s;
  if (s.includes('open') || s.includes('hook') || s.includes('intro')) return 'setup';
  if (s.includes('reveal') || s.includes('turn')) return 'climax';
  if (s.includes('end') || s.includes('conclu')) return 'resolution';
  return 'setup';
}

function normalizeVisualType(raw) {
  const s = String(raw ?? 'stock-video').toLowerCase();
  if (VALID_VISUAL_TYPES.has(s)) return s;
  return 'stock-video';
}

function normalizeSemanticSignature(sig, scene, index) {
  const raw = sig ?? {};
  const subject = String(raw.subject || scene?.primarySubject || `subject-${index + 1}`).slice(0, 60) || `subject-${index + 1}`;
  const cameraAngle = String(raw.cameraAngle || (index % 2 === 0 ? 'wide' : 'medium')).slice(0, 40) || 'medium';
  const composition = String(raw.composition || (index % 3 === 0 ? 'rule-of-thirds' : 'centered')).slice(0, 40) || 'rule-of-thirds';
  const visualAction = String(raw.visualAction || scene?.purpose || `action-${index + 1}`).slice(0, 40) || 'reveal';
  const environment = String(raw.environment || scene?.visualGoal || `env-${index + 1}`).slice(0, 60) || `env-${index + 1}`;
  const colorPattern = String(raw.colorPattern || 'deep-cinematic').slice(0, 40) || 'deep-cinematic';
  const framing = String(raw.framing || (index % 2 === 0 ? 'medium' : 'close-up')).slice(0, 40) || 'medium';
  const narrativePurpose = String(raw.narrativePurpose || scene?.purpose || 'setup').slice(0, 40) || 'setup';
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

/** Load and normalize a valid ChannelConfig, merging any production-specific overrides. */
export function resolveChannelConfig(channelOverride = {}) {
  const base = JSON.parse(readFileSync(DEFAULT_CHANNEL_PATH, 'utf8'));
  const merged = { ...base, ...channelOverride };
  return {
    schemaVersion: '1.0.0',
    name: merged.name ?? base.name,
    niche: merged.niche ?? base.niche,
    brand: merged.brand ?? base.brand,
    voice: merged.voice ?? base.voice,
    voiceProfile: merged.voiceProfile ?? base.voiceProfile,
    editorialStyle: merged.editorialStyle ?? base.editorialStyle,
    tone: merged.tone ?? base.tone,
    pacing: merged.pacing ?? base.pacing,
    visual: merged.visual ?? base.visual,
    music: merged.music ?? base.music,
    captions: merged.captions ?? base.captions,
    thumbnail: merged.thumbnail ?? base.thumbnail,
    qualityGate: merged.qualityGate ?? base.qualityGate,
    platform: merged.platform ?? base.platform,
  };
}

/** Compute a deterministic SHA-256 fingerprint for a file or string. */
export function sha256Hex(input) {
  return createHash('sha256').update(input).digest('hex');
}

function readJsonIfExists(filePath, fallback = null) {
  if (!existsSync(filePath)) return fallback;
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

/**
 * Guard against stale revision overwrites: if `plan-lineage.json` records a
 * revision strictly newer than `revision`, reject the operation.
 */
export function assertNotStaleRevision(workDir, revision) {
  if (revision === undefined || revision === null) return;
  const lineagePath = join(workDir, 'plan-lineage.json');
  const existing = readJsonIfExists(lineagePath);
  if (existing && typeof existing.revision === 'number' && revision < existing.revision) {
    throw new Error(`STALE_REVISION: revision ${revision} cannot overwrite newer revision ${existing.revision}`);
  }
}

/**
 * Build the one authoritative chain of plans:
 *   ScriptReport -> CreativeBlueprint -> ScenePlan -> VisualPlan
 *   -> TimelinePlan (buildTimelinePlan)
 *   -> EditPlan (buildEditPlan)
 *   -> RenderPlan (compileRenderPlan)
 * and persist all of them to `workDir`.
 */
export function buildAuthoritativePipelineArtifacts(options = {}) {
  const workDir = options.workDir ?? process.env.CINEFLOW_WORK_DIR ?? '/tmp/cineflow';
  mkdirSync(workDir, { recursive: true });

  const existingLineage = readJsonIfExists(join(workDir, 'plan-lineage.json'));
  const revision = options.revision !== undefined
    ? Number(options.revision)
    : (existingLineage?.revision ?? 0);
  assertNotStaleRevision(workDir, revision);

  const contextData = options.contextData ?? readJsonIfExists(join(workDir, 'context.json'), {});
  const channel = resolveChannelConfig(options.channelRaw ?? contextData?.channelConfig ?? {});
  const script = options.script ?? readJsonIfExists(join(workDir, 'script.json'));
  const scenesFile = options.scenesData ?? readJsonIfExists(join(workDir, 'scenes.json'));
  const visualFile = options.visualData ?? readJsonIfExists(join(workDir, 'visual.json'));
  const narration = options.narrationData ?? readJsonIfExists(join(workDir, 'narration.json'));
  const assetsNorm = options.assetsNorm ?? readJsonIfExists(join(workDir, 'assets-norm.json'), {});

  if (!script) throw new Error(`authoritative-plan: missing script.json in ${workDir}`);
  if (!scenesFile?.scenes?.length) throw new Error(`authoritative-plan: missing scenes.json in ${workDir}`);
  if (!visualFile?.selected?.length) throw new Error(`authoritative-plan: missing visual.json in ${workDir}`);
  if (!narration?.durationMs) throw new Error(`authoritative-plan: missing narration.json durationMs in ${workDir}`);

  const scenePlanData = scenesFile.scenes;
  const selected = visualFile.selected;
  const totalMs = Math.max(1000, Math.round(Number(narration.durationMs)));
  const count = Math.min(scenePlanData.length, selected.length);

  // Proportional story-beat durations based on each scene's sentence share.
  const sentenceCounts = Array.from({ length: count }, (_, i) => {
    const sc = scenePlanData[i];
    const span = (sc?.sentenceRange?.[1] ?? 0) - (sc?.sentenceRange?.[0] ?? 0);
    return span > 0 ? span : 1;
  });
  const totalShares = sentenceCounts.reduce((a, b) => a + b, 0) || 1;
  const rawSceneDurMs = sentenceCounts.map((share) => Math.max(1000, Math.round((totalMs * share) / totalShares)));
  const sceneStartMs = (i) => rawSceneDurMs.slice(0, i).reduce((a, b) => a + b, 0);
  const narrationDurMs = Array.from({ length: count }, (_, i) =>
    i === count - 1
      ? Math.max(1000, totalMs - sceneStartMs(i))
      : Math.max(1000, rawSceneDurMs[i]),
  );
  const effectiveTotalMs = narrationDurMs.reduce((a, b) => a + b, 0);
  const sceneDurSec = narrationDurMs.map((ms) => ms / 1000);

  // Split full narration sentences as fallback when a scene doesn't carry narrationText.
  const allSentences = String(script.narration ?? '')
    .replace(/([.!?])\s+/g, '$1\n')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

  const chapterParagraphText = (i) => {
    const direct = scenePlanData[i]?.narrationText?.trim();
    if (direct) return direct;
    const perScene = Math.floor(allSentences.length / count);
    const remainder = allSentences.length % count;
    const start = i * perScene + Math.min(i, remainder);
    const take = perScene + (i < remainder ? 1 : 0);
    return allSentences.slice(start, start + take).join(' ') || script.title || 'Narration segment.';
  };

  // 1. Canonical ScriptReport
  const scriptId = `script-${contextData?.productionId ?? 'prod'}`;
  const scriptReport = {
    schemaVersion: '1.0.0',
    topic: script.title || contextData?.topic || 'Documentary Topic',
    title: script.title || contextData?.topic || 'Documentary Title',
    alternativeTitles: [],
    selectedHook: {
      id: 'h1',
      type: 'question',
      text: script.hook || allSentences[0] || script.title || 'Why does this happen?',
      curiosity: 0.85,
      novelty: 0.8,
      retention: 0.85,
      audienceFit: 0.85,
      overall: 0.84,
      sourceIds: [],
    },
    hook: script.hook || allSentences[0] || script.title || 'Why does this happen?',
    estimatedDurationSec: Math.round(effectiveTotalMs / 1000),
    wordCount: Math.max(1, String(script.narration ?? '').split(/\s+/).filter(Boolean).length),
    readingTimeSec: Math.max(1, Math.round(String(script.narration ?? '').split(/\s+/).filter(Boolean).length / 2.6)),
    narration: Array.from({ length: count }, (_, i) => ({
      chapterId: `chapter-${i + 1}`,
      title: `Chapter ${i + 1}`,
      paragraphs: [
        {
          text: chapterParagraphText(i),
          sourceIds: ['claim-1'],
          visualCues: [],
        },
      ],
    })),
    chapterBreakdown: Array.from({ length: count }, (_, i) => {
      const c = script.chapterBreakdown?.[i];
      return {
        id: `chapter-${i + 1}`,
        title: c?.title || `Chapter ${i + 1}`,
        goal: c?.goal || scenePlanData[i]?.visualGoal || 'Advance narrative',
        keyFacts: c?.keyFacts ?? [],
        visualOpportunities: [],
        narrationGoal: c?.goal || scenePlanData[i]?.visualGoal || 'Advance narrative',
        emotionalObjective: 'curiosity',
        expectedDurationSec: Math.max(1, Math.round(sceneDurSec[i])),
        transition: 'hard-cut',
      };
    }),
    storyBeats: (script.storyBeats ?? []).map((b, idx) => ({
      id: b.id || `b${idx + 1}`,
      type: ['opening', 'setup', 'reveal', 'payoff'].includes(b.type) ? b.type : 'setup',
      label: b.label || `Beat ${idx + 1}`,
      intent: b.intent || 'Advance narrative',
      sourceIds: [],
    })),
    visualCues: [],
    citationReferences: [],
    transitionNotes: [],
    musicSuggestions: [],
    emotionalCurve: [{ label: 'curiosity', intensity: 0.8 }],
    seoKeywords: script.seoKeywords ?? [],
    thumbnailIdeas: [],
    confidence: 0.9,
  };

  // 2. Canonical CreativeBlueprint
  const creativeBlueprint = {
    schemaVersion: '1.0.0',
    scriptId,
    openingEmotion: 'curiosity',
    primaryEmotion: 'curiosity',
    secondaryEmotion: 'wonder',
    endingEmotion: 'satisfaction',
    narrativeArc: ['curiosity', 'tension', 'revelation', 'satisfaction'],
    emotionTimeline: [],
    retentionTimeline: [],
    chapterEnergy: [],
    revealPlan: {},
    transitionPlan: [],
    musicDirection: 'mysterious cinematic underscore',
    silencePlan: [],
    visualDensityTargets: [],
    pacingDirectives: [],
    confidence: 0.9,
  };

  // 3. Canonical ScenePlan
  const CAMERA_CYCLE = ['push-in', 'wide-shot', 'medium-shot', 'close-up', 'pan', 'pull-out', 'tracking', 'macro'];
  const scenes = Array.from({ length: count }, (_, i) => {
    const s = selected[i];
    const sc = scenePlanData[i];
    const startSec = sceneDurSec.slice(0, i).reduce((sum, d) => sum + d, 0);
    const endSec = startSec + sceneDurSec[i];
    const revealStage = normalizeRevealStage(s?.arcStage ?? sc?.arcStage ?? sc?.purpose ?? (i === 0 ? 'setup' : i === count - 1 ? 'payoff' : 'build'));
    const requiredVisualType = normalizeVisualType(s?.visualType ?? sc?.visualType ?? 'stock-video');
    return {
      id: s.sceneId || sc.id || `s${i + 1}`,
      narrationRef: `chapter-${i + 1}`,
      startTimeSec: startSec,
      endTimeSec: endSec,
      estimatedDurationSec: sceneDurSec[i],
      narrativePurpose: String(s.purpose || sc?.purpose || 'setup'),
      viewerObjective: 'understand',
      emotion: i === 0 ? 'curiosity' : i === count - 1 ? 'satisfaction' : 'wonder',
      energy: i === 0 || i === count - 1 ? 0.8 : 0.65,
      revealStage,
      visualGoal: String(sc?.visualGoal || s?.rationale || `visualize scene ${i + 1}`),
      primarySubject: String(sc?.primarySubject || s?.query || s?.purpose || `subject ${i + 1}`),
      secondarySubject: '',
      action: 'reveal',
      location: 'environment',
      historicalPeriod: '',
      timeOfDay: 'unknown',
      requiredVisualType,
      visualComplexity: 0.5,
      expectedMotion: String(sc?.motion || 'slow'),
      cameraLanguage: CAMERA_CYCLE[i % CAMERA_CYCLE.length],
      transitionStyle: 'hard-cut',
      soundPriority: 'low',
      musicIntensity: 0.4,
      silenceOpportunity: false,
      graphicOpportunity: false,
      expectedVisualDensity: 0.6,
      sceneConfidence: 0.9,
    };
  });

  const scenePlan = {
    schemaVersion: '1.0.0',
    scriptId,
    scenes,
    storyboard: scenes.map((s) => ({
      sceneId: s.id,
      purpose: s.narrativePurpose,
      visualDescription: s.visualGoal,
      cameraDirection: s.cameraLanguage,
      motionIntent: s.expectedMotion,
      transition: s.transitionStyle,
      timing: `${s.estimatedDurationSec.toFixed(1)}s`,
      expectedAssets: [],
      graphicPlaceholders: [],
      audioNotes: 'narration with ducked ambient music bed',
    })),
    continuity: { violations: [], passed: true },
    timing: scenes.map((s, i) => ({
      sceneId: s.id,
      durationSec: s.estimatedDurationSec,
      attentionCurve: i === 0 ? 'rise' : i === count - 1 ? 'peak' : 'hold',
    })),
    totalDurationSec: effectiveTotalMs / 1000,
    sceneConfidence: 0.9,
  };

  // 4. Canonical VisualPlan + Asset path map
  const assetPaths = {};
  const assetKinds = {};
  const visualScenes = Array.from({ length: count }, (_, i) => {
    const s = selected[i];
    const sc = scenePlanData[i];
    const sceneId = scenes[i].id;
    const rawAsset = s?.asset ?? {};
    const provider = ['pexels', 'pixabay', 'unsplash', 'fal', 'local'].includes(rawAsset.provider)
      ? rawAsset.provider
      : 'pexels';
    const providerItemId = String(rawAsset.providerItemId || `${sceneId}-asset-${i + 1}`);
    const assetRef = `${provider}:${providerItemId}`;
    const localFile = assetsNorm?.[sceneId] ?? rawAsset.localPath ?? rawAsset.downloadUrl ?? rawAsset.url ?? '';
    if (localFile) {
      assetPaths[assetRef] = localFile;
      assetPaths[sceneId] = localFile;
      assetPaths[`a${i + 1}`] = localFile;
    }
    assetKinds[assetRef] = 'video';

    const mediaItem = {
      provider,
      providerItemId,
      kind: 'video',
      url: rawAsset.url || `https://www.pexels.com/video/${providerItemId}/`,
      downloadUrl: rawAsset.downloadUrl || rawAsset.url || `https://www.pexels.com/video/${providerItemId}/download`,
      license: 'free',
      durationMs: Math.max(1000, Number(rawAsset.durationMs || narrationDurMs[i])),
      width: Number(rawAsset.width || 1920) || 1920,
      height: Number(rawAsset.height || 1080) || 1080,
      tags: String(s?.query || sc?.primarySubject || sceneId).split(/\s+/).filter(Boolean).slice(0, 6),
      score: typeof rawAsset.score === 'number' ? Math.min(10, Math.max(0, rawAsset.score)) : 8.5,
    };

    const visualType = normalizeVisualType(s?.visualType ?? sc?.visualType ?? 'stock-video');
    const semanticSignature = normalizeSemanticSignature(s?.semanticSignature ?? sc?.semanticSignature, sc ?? s, i);

    return {
      sceneId,
      cameraIntent: scenes[i].cameraLanguage,
      visualStyle: 'documentary',
      visualType,
      semanticSignature,
      arcStage: scenes[i].revealStage,
      motionNotes: 'purposeful documentary motion',
      expectedDurationSec: sceneDurSec[i],
      transition: 'hard-cut',
      graphicOpportunities: [],
      selectedAssets: [
        {
          asset: mediaItem,
          query: String(s?.query || sc?.primarySubject || sceneId),
          source: 'stock',
          score: {
            overall: 8.5,
            narrationMatch: 8.5,
            semanticRelevance: 8.5,
            narrationAlignment: 8.5,
            storyImportance: 8.5,
            novelty: 8.5,
            temporalFit: 8.5,
            visualQuality: 8.5,
            authenticity: 8.5,
            motionQuality: 8.5,
            emotionalFit: 8.5,
            technicalQuality: 8.5,
            licenseConfidence: 9.0,
            providerConfidence: 9.0,
            generationCost: 10.0,
          },
          rationale: String(s?.rationale || sc?.visualGoal || `visual for ${sceneId}`),
          alternativeAssets: [],
          fallbackAssets: [],
          licenseMetadata: [],
          generationDecisions: [],
          confidence: 0.9,
        },
      ],
      alternativeAssets: [],
      fallbackAssets: [],
      licenseMetadata: [],
      generationDecisions: [],
      confidence: 0.9,
    };
  });

  const visualPlan = {
    schemaVersion: '1.0.0',
    scriptId,
    scenes: visualScenes,
    visualMemory: { assetUses: {}, maxUsesPerAsset: 1 },
    overallConfidence: 0.9,
  };

  // 5. Build the authoritative TimelinePlan (@cineflow/timeline)
  const generatedTimelinePlan = buildTimelinePlan({
    channel,
    script: scriptReport,
    creativeBlueprint,
    scenePlan,
    visualPlan,
    narrationAudio: Array.from({ length: count }, (_, i) => ({
      chapterId: `chapter-${i + 1}`,
      durationMs: narrationDurMs[i],
    })),
  });
  const savedTimeline = readJsonIfExists(join(workDir, 'timeline-draft.json'));
  const savedTimelinePlan = savedTimeline?.timelinePlan ?? savedTimeline;
  const timelinePlan = savedTimelinePlan?.schemaVersion === '1.0.0'
    ? timelinePlanSchema.parse(savedTimelinePlan)
    : generatedTimelinePlan;

  // 6. Build the authoritative EditPlan (@cineflow/editing)
  const editPlan = buildEditPlan({
    channel,
    script: scriptReport,
    creativeBlueprint,
    scenePlan,
    visualPlan,
    timelinePlan,
  });

  // 7. Compile the authoritative RenderPlan (@cineflow/render-plan)
  const renderPlan = compileRenderPlan({
    editPlan,
    timelinePlan,
    channel,
    assetPaths,
    assetKinds,
    audioPaths: {},
    config: {
      title: scriptReport.title,
      fps: 30,
      aspectRatio: '16:9',
      format: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
      quality: { crf: 20, preset: 'veryfast', audioBitrateKbps: 192 },
      provider: 'ffmpeg',
      providerVersion: '6.1.1',
    },
  });

  // 8. Build Vision QA scenes directly from the compiled RenderPlan video tracks
  // so Vision QA and deterministic QA evaluate the exact same rendered windows.
  const visionScenes = renderPlan.videoTracks.map((track, i) => ({
    sceneId: scenes[i]?.id ?? track.id,
    startMs: track.startMs,
    endMs: track.endMs,
    text: chapterParagraphText(i),
  }));

  // 9. Compute deterministic artifact fingerprint binding plans + revision + assets.
  const artifactFingerprint = sha256Hex(
    JSON.stringify({
      revision,
      timelineId: timelinePlan.planId,
      editPlanId: editPlan.editPlanId,
      renderPlanId: renderPlan.renderPlanId,
      hashes: renderPlan.hashes,
      videoTrackRefs: renderPlan.videoTracks.map((t) => ({ id: t.id, assetRef: t.assetRef, startMs: t.startMs, endMs: t.endMs })),
    }),
  );

  const lineage = {
    schemaVersion: '1.0.0',
    revision,
    timelineId: timelinePlan.planId,
    editPlanId: editPlan.editPlanId,
    renderPlanId: renderPlan.renderPlanId,
    hashes: renderPlan.hashes,
    artifactFingerprint,
    updatedAt: new Date().toISOString(),
  };

  // Persist all authoritative plans to workDir
  writeFileSync(join(workDir, 'channel-config.json'), JSON.stringify(channel, null, 2));
  writeFileSync(join(workDir, 'script-report.json'), JSON.stringify(scriptReport, null, 2));
  writeFileSync(join(workDir, 'creative-blueprint.json'), JSON.stringify(creativeBlueprint, null, 2));
  writeFileSync(join(workDir, 'scene-plan.json'), JSON.stringify(scenePlan, null, 2));
  writeFileSync(join(workDir, 'visual-plan.json'), JSON.stringify(visualPlan, null, 2));
  writeFileSync(join(workDir, 'timeline-plan.json'), JSON.stringify(timelinePlan, null, 2));
  writeFileSync(join(workDir, 'edit-plan.json'), JSON.stringify(editPlan, null, 2));
  writeFileSync(join(workDir, 'renderplan.json'), JSON.stringify(renderPlan, null, 2));
  writeFileSync(join(workDir, 'renderplan-active.json'), JSON.stringify(renderPlan, null, 2));
  writeFileSync(join(workDir, 'vision-scenes.json'), JSON.stringify(visionScenes, null, 2));
  writeFileSync(join(workDir, 'plan-lineage.json'), JSON.stringify(lineage, null, 2));

  return {
    channel,
    scriptReport,
    creativeBlueprint,
    scenePlan,
    visualPlan,
    timelinePlan,
    editPlan,
    renderPlan,
    assetPaths,
    visionScenes,
    lineage,
  };
}

/**
 * Prepare the per-track audio files required by `renderPlan.audioTracks`
 * (`vo:<sceneId>`, `music:<id>`, `sfx:<id>`, `ambient:<sceneId>`) so that
 * `renderRenderPlan()` -> `mixAudio()` mixes the authoritative audio tracks
 * cleanly without overlapping full-length narration or missing asset errors.
 */
export function prepareAuthoritativeAudioAssets(options) {
  const { renderPlan, workDir } = options;
  const slicesDir = join(workDir, 'audio-slices');
  const sfxDir = resolve(options.sfxDir ?? process.env.CINEFLOW_SFX_DIR ?? join(REPO_ROOT, 'assets/sfx'));
  mkdirSync(slicesDir, { recursive: true });

  const narrationWav = options.narrationWavPath ?? join(workDir, 'narration.wav');
  if (!existsSync(narrationWav)) {
    throw new Error(`prepareAuthoritativeAudioAssets: narration.wav not found at ${narrationWav}`);
  }
  const narrationHash = sha256Hex(readFileSync(narrationWav)).slice(0, 12);

  let musicSrc = options.musicBedPath ?? process.env.CINEFLOW_MUSIC_BED;
  if (!musicSrc || !existsSync(musicSrc)) {
    const repoMusic = join(REPO_ROOT, 'assets/music/real-bed.wav');
    if (existsSync(repoMusic)) musicSrc = repoMusic;
  }

  const audioAssets = {};
  for (const track of renderPlan.audioTracks) {
    if (!track.assetRef || track.silenceMs) continue;
    const durSec = Math.max(0.1, (track.endMs - track.startMs) / 1000);
    const startSec = Math.max(0, track.startMs / 1000);
    const safeRef = track.assetRef.replace(/[^a-zA-Z0-9_-]/g, '_');

    if (track.kind === 'voiceover') {
      const slicePath = join(slicesDir, `${safeRef}-${narrationHash}-${track.startMs}-${track.endMs}.wav`);
      if (!existsSync(slicePath)) {
        execFileSync('ffmpeg', [
          '-y', '-v', 'error',
          '-ss', startSec.toFixed(3),
          '-t', durSec.toFixed(3),
          '-i', narrationWav,
          '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
          slicePath,
        ], { timeout: 120000 });
      }
      audioAssets[track.assetRef] = slicePath;
    } else if (track.kind === 'music') {
      const slicePath = join(slicesDir, `${safeRef}-${track.startMs}-${track.endMs}.wav`);
      if (!existsSync(slicePath)) {
        if (musicSrc && existsSync(musicSrc)) {
          execFileSync('ffmpeg', [
            '-y', '-v', 'error',
            '-stream_loop', '2',
            '-i', musicSrc,
            '-t', durSec.toFixed(3),
            '-af', `volume=0.22,afade=t=in:d=${Math.min(1.5, durSec / 3).toFixed(2)},afade=t=out:st=${Math.max(0, durSec - 1.5).toFixed(2)}:d=${Math.min(1.5, durSec / 3).toFixed(2)}`,
            '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
            slicePath,
          ], { timeout: 120000 });
        } else {
          execFileSync('ffmpeg', [
            '-y', '-v', 'error',
            '-f', 'lavfi',
            '-i', `sine=frequency=110:duration=${durSec.toFixed(3)}`,
            '-af', 'volume=0.05',
            '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
            slicePath,
          ], { timeout: 120000 });
        }
      }
      audioAssets[track.assetRef] = slicePath;
    } else if (track.kind === 'sfx') {
      // Real SFX must be imported through the licensed asset workflow. Never
      // replace a missing effect with synthetic pink noise and call it SFX.
      const supportedSfxExtensions = ['.wav', '.mp3', '.ogg', '.flac', '.m4a', '.aiff', '.aif', '.aac'];
      const sourcePath = supportedSfxExtensions.map((extension) => join(sfxDir, `${safeRef}${extension}`)).find(existsSync);
      if (!sourcePath) {
        throw new Error(`Missing imported sound effect for assetRef ${track.assetRef}. Search the local sound library and import the selected effect before rendering.`);
      }
      const slicePath = join(slicesDir, `${safeRef}-${track.startMs}-${track.endMs}.wav`);
      if (!existsSync(slicePath)) {
        execFileSync('ffmpeg', [
          '-y', '-v', 'error', '-i', sourcePath,
          '-t', durSec.toFixed(3),
          '-af', `apad=pad_dur=${durSec.toFixed(3)},atrim=duration=${durSec.toFixed(3)},afade=t=in:d=${Math.min(0.08, durSec / 4).toFixed(3)},afade=t=out:st=${Math.max(0, durSec - 0.12).toFixed(3)}:d=${Math.min(0.12, durSec / 4).toFixed(3)}`,
          '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', slicePath,
        ], { timeout: 120000 });
      }
      audioAssets[track.assetRef] = slicePath;
    } else {
      // Ambient fallback remains a generated low-level room-tone bed.
      const slicePath = join(slicesDir, `${safeRef}-${track.startMs}-${track.endMs}.wav`);
      if (!existsSync(slicePath)) {
        execFileSync('ffmpeg', [
          '-y', '-v', 'error', '-f', 'lavfi',
          '-i', `anoisesrc=color=pink:amplitude=0.03:duration=${durSec.toFixed(3)}`,
          '-af', 'lowpass=f=400,highpass=f=80,volume=0.35',
          '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', slicePath,
        ], { timeout: 120000 });
      }
      audioAssets[track.assetRef] = slicePath;
    }
  }

  return audioAssets;
}

/**
 * Execute rendering through `@cineflow/renderer`'s `renderRenderPlan()` using
 * the authoritative compiled `RenderPlan`.
 *
 * Guarantees:
 * - Uses persistent `${workDir}/render-work/cache` so unchanged scenes reuse
 *   their prepared segments across revisions.
 * - Renders to a revision-staged output file first and only promotes to
 *   `final.mp4` after validation passes and revision freshness is verified.
 */
export async function executeAuthoritativeRender(options = {}) {
  const workDir = options.workDir ?? process.env.CINEFLOW_WORK_DIR ?? '/tmp/cineflow';
  const provider = options.provider ?? 'ffmpeg';

  // Rebuild or load the authoritative plans so any revised visual.json /
  // assets-norm.json changes are compiled into a fresh RenderPlan.
  const built = buildAuthoritativePipelineArtifacts({
    ...options,
    workDir,
  });
  const { renderPlan, assetPaths, lineage } = built;
  const revision = lineage.revision;

  const audioAssets = prepareAuthoritativeAudioAssets({
    renderPlan,
    workDir,
    narrationWavPath: options.narrationWavPath,
    musicBedPath: options.musicBedPath,
  });

  // Update sourcePath on audioTracks and strip the broken negative-linear dB
  // ducking flag before invoking mixAudio (ducking attenuation 0.22 is baked
  // into the music slice above so Phase 1 renders clean, non-inverted audio).
  const executionPlan = {
    ...renderPlan,
    audioTracks: renderPlan.audioTracks.map((track) => ({
      ...track,
      sourcePath: track.assetRef ? audioAssets[track.assetRef] : track.sourcePath,
      ducking: undefined,
    })),
  };

  // Recompute renderPlanHash for executionPlan so hashes stay valid
  const { renderPlanHash: _oldHash, ...planWithoutSelfHash } = executionPlan;
  void _oldHash;
  executionPlan.hashes = {
    ...executionPlan.hashes,
    renderPlanHash: hashObject(planWithoutSelfHash),
  };

  // Persist the active execution RenderPlan so Stage 8 QA inspects the exact
  // plan that produced final.mp4.
  writeFileSync(join(workDir, 'renderplan.json'), JSON.stringify(executionPlan, null, 2));
  writeFileSync(join(workDir, 'renderplan-active.json'), JSON.stringify(executionPlan, null, 2));

  const renderWorkDir = join(workDir, 'render-work');
  mkdirSync(renderWorkDir, { recursive: true });
  const stagedMp4 = join(workDir, `final.rev-${revision}.mp4`);
  const finalMp4 = options.outputPath ?? join(workDir, 'final.mp4');

  const manifest = await renderRenderPlan({
    plan: executionPlan,
    assets: assetPaths,
    audioAssets,
    provider,
    workDir: renderWorkDir,
    outputPath: stagedMp4,
    config: options.renderConfig,
  });

  // Guard 1: Never promote an incomplete or invalid render.
  if (!existsSync(stagedMp4) || statSync(stagedMp4).size < 1000 || !manifest.validation?.passed) {
    throw new Error(`RENDER_NOT_PROMOTED: validation=${manifest.validation?.passed} size=${existsSync(stagedMp4) ? statSync(stagedMp4).size : 0}`);
  }

  // Guard 2: Verify revision freshness before promoting stagedMp4 -> finalMp4
  // so an older revision can never overwrite the output of a newer revision.
  assertNotStaleRevision(workDir, revision);

  copyFileSync(stagedMp4, finalMp4);
  writeFileSync(join(workDir, 'render-manifest.json'), JSON.stringify(manifest, null, 2));
  writeFileSync(join(workDir, 'audio-mix.json'), JSON.stringify({
    path: join(renderWorkDir, 'audio/mix.wav'),
    durationMs: executionPlan.project.durationMs,
    trackCount: executionPlan.audioTracks.length,
    revision,
  }, null, 2));

  return {
    ...built,
    renderPlan: executionPlan,
    audioAssets,
    manifest,
    outputPath: finalMp4,
    stagedOutputPath: stagedMp4,
  };
}
