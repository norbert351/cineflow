import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { channelConfigSchema, editPlanSchema, qaConfigSchema, renderPlanSchema, timelinePlanSchema, type QualityScores } from '@cineflow/shared';
import { decideGate } from '@cineflow/quality-aggregation';
import { detectEditorialSceneChanges } from '@cineflow/video-analysis';
import { runVideoQa } from './orchestrator.js';

/**
 * Artifact-level editorial regression suite (professional editor phase).
 * Every test reproduces a REAL failure class found in production against the
 * ACTUAL rendered artifact: editorial cuts vs technical frame changes, the
 * creative gate, missing final MP4s, narration duration mismatch, and
 * black/frozen sections. These are behavior tests, not implementation
 * assertions.
 */

let work: string;
let twoSceneVideo: string; // two distinct moving segments, one planned cut at 3s
let blackVideo: string; // moving -> black -> moving
let imageFile: string; // a PNG: an intermediate, NOT a final video

function channel() {
  return channelConfigSchema.parse({
    schemaVersion: '1.0.0', name: 'Regression', niche: 'science',
    brand: { name: 'QA', colors: ['#ff00ff'], fonts: { heading: 'Inter', body: 'Inter' }, watermark: { enabled: false } },
    voice: { provider: 'google-tts', voice: 'en-US-Wavenet-D' }, tone: { style: 'documentary', pacing: 'measured', language: 'en' },
    pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 6 },
    visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 2, maxUsesPerAsset: 1 } },
    music: { provider: 'pixabay-music', defaultMood: 'ambient', duckingDb: 6 },
    captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
    thumbnail: { palette: 'channel', textStyle: 'bold headline' },
    qualityGate: { passThreshold: 8, maxRevisions: 3 },
    platform: { targets: ['youtube'] },
  });
}

function timeline(durationMs: number, sceneCount: number, lastNarrationEndMs?: number) {
  const half = durationMs / sceneCount;
  const regions = Array.from({ length: sceneCount }, (_, i) => ({
    id: `region-sc${i + 1}`, kind: 'scene' as const, startMs: i * half, endMs: (i + 1) * half,
    sceneId: `sc${i + 1}`, assetRefs: [`a${i + 1}`], label: `sc${i + 1}`,
  }));
  const narration = Array.from({ length: sceneCount }, (_, i) => {
    const endMs = lastNarrationEndMs !== undefined && i === sceneCount - 1 ? lastNarrationEndMs : (i + 1) * half;
    return {
      sentenceId: `s${i + 1}`, chapterId: `chapter-${i + 1}`, sceneId: `sc${i + 1}`,
      text: `Sentence ${i + 1} narration for the regression video.`, startMs: i * half, endMs, wpm: 120,
    };
  });
  return timelinePlanSchema.parse({
    schemaVersion: '1.0.0', planId: 'timeline-reg', scriptId: 'script-1',
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0' },
    metadata: { fps: 24, timecodeMode: 'non-drop-frame', vfrAware: false, timebase: 'milliseconds', resolution: { width: 320, height: 180 }, aspectRatio: '16:9', durationMs },
    tracks: [{ id: 'video-1', kind: 'video', name: 'Video 1', index: 0 }, { id: 'voiceover-1', kind: 'voiceover', name: 'Voiceover 1', index: 2 }],
    layers: [{ id: 'video-base', name: 'Base', kind: 'video', trackId: 'video-1', startMs: 0, endMs: durationMs, priority: 0 }],
    regions,
    cuePoints: [], transitions: [], effects: [],
    captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42, entries: narration.map((n, i) => ({ id: `cap-${i + 1}`, sentenceId: n.sentenceId, sceneId: n.sceneId, groupId: `g${i + 1}`, startMs: n.startMs, endMs: n.endMs, text: n.text, lines: [n.text] })) },
    graphics: { entries: [] },
    synchronization: { narration, music: [{ id: 'm1', kind: 'music', startMs: 0, endMs: durationMs, label: 'bed' }], sfx: [], silence: [] },
    validation: { passed: true, issues: [] },
    confidence: { overall: 0.9, scores: { synchronization: 0.9, continuity: 0.9, timelineEfficiency: 0.9, captionTiming: 0.9, graphicTiming: 0.9, visualRhythm: 0.9, audioRhythm: 0.9, scenePacing: 0.9, completeness: 0.9 }, revision: 0 },
  });
}

function renderPlan(durationMs: number, sceneCount: number) {
  const half = durationMs / sceneCount;
  return renderPlanSchema.parse({
    schemaVersion: '1.0.0', renderPlanId: 'rp-reg', editPlanId: 'edit-reg', timelineId: 'timeline-reg',
    project: { title: 'Regression', durationMs, resolution: { width: 320, height: 180 }, fps: 24, aspectRatio: '16:9', timecodeMode: 'non-drop-frame' },
    output: { format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', quality: { crf: 23, preset: 'veryfast' } },
    videoTracks: Array.from({ length: sceneCount }, (_, i) => ({ id: `sc${i + 1}`, kind: 'video' as const, assetRef: `a${i + 1}`, sourcePath: 'fixture', startMs: i * half, endMs: (i + 1) * half, sourceInMs: 0, sourceOutMs: half })),
    transitions: [], audioTracks: [{ id: 'at-1', kind: 'voiceover', assetRef: 'vo', startMs: 0, endMs: durationMs, volume: 1, fadeInMs: 0, fadeOutMs: 0 }],
    captions: { enabled: true, style: { position: 'bottom-center', fontFamily: 'Inter', fontSize: 12, fontWeight: 700, color: '#ffffff', highlightColor: '#ff00ff', backgroundOpacity: 0.5, safeZone: 'tv' }, entries: [] },
    graphics: [], fonts: [],
    hashes: { editPlanHash: 'a'.repeat(64), configHash: 'b'.repeat(64) },
    versions: { renderVersion: '12.0.0', provider: 'ffmpeg', providerVersion: '6.1.1' },
  });
}

function editPlan() {
  return editPlanSchema.parse({
    schemaVersion: '1.0.0', editPlanId: 'edit-reg', timelineId: 'timeline-reg', scriptId: 'script-1', editVersion: 1,
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0', timelinePlan: '1.0.0' },
    decisions: [],
    rhythmMap: { metrics: { averageShotDurationMs: 3000, shotDurationVarianceMs: 0, cutFrequencyPerMin: 10, sceneCount: 2, sceneDensityPerMin: 10, narrationDensityWpm: 120, informationDensity: 0.5, visualChangeFrequencyPerMin: 10, emotionalIntensity: 0.5 }, issues: [] },
    transitionMap: { entries: [] }, motionMap: { entries: [] }, attentionMap: { risks: [], predictedRetention: 0.8 }, audioInteractionMap: { entries: [] },
    revisionHistory: { entries: [] }, beats: [],
    boredomMetrics: { visualVariety: 0.9, assetNovelty: 0.9, shotVariety: 0.9, shotDurationVariance: 0.5, motionVariety: 0.9, audioVariety: 0.9, transitionVariety: 0.9, chapterProgression: 0.9, openingStrength: 0.9, repetitionRate: 0.1 },
    openingAlignment: { checked: true, passed: true, detail: 'fixture opening aligns', issues: [] },
    qualityScore: 0.9, confidence: 0.9, approvalStatus: 'approved',
    review: { schemaVersion: '1.0.0', editVersion: 1, scores: { narrationAlignment: 1, pacing: 1, rhythm: 1, visualDiversity: 1, continuity: 1, emotionalAlignment: 1, transitionQuality: 1, motionQuality: 1, attentionRisk: 1, effectDiscipline: 1, audioInteraction: 1, blueprintCompliance: 1, timelineIntegrity: 1 }, overall: 0.92, issues: [], passed: true, revision: 0 },
  });
}

beforeAll(() => {
  work = join(tmpdir(), `vqa-reg-${Date.now()}`);
  mkdirSync(work, { recursive: true });
  const segA = join(work, 'a.mp4');
  const segB = join(work, 'b.mp4');
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=3:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', segA], { stdio: 'ignore' });
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=3:r=24', '-vf', 'hue=h=90', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', segB], { stdio: 'ignore' });
  writeFileSync(join(work, 'two.txt'), `file '${segA}'\nfile '${segB}'\n`);
  twoSceneVideo = join(work, 'two-scene.mp4');
  execFileSync('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', join(work, 'two.txt'), '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', twoSceneVideo], { stdio: 'ignore' });
  // moving -> black -> moving: an unplanned black section in the middle.
  execFileSync('ffmpeg', ['-y',
    '-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=2:r=24',
    '-f', 'lavfi', '-i', 'color=black:s=320x180:d=2:r=24',
    '-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=2:r=24,hue=h=180',
    '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6',
    '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[out]',
    '-map', '[out]', '-map', '3:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
    blackVideo = join(work, 'black-video.mp4')], { stdio: 'ignore' });
  // A PNG: an image intermediate is NOT a deliverable video.
  imageFile = join(work, 'frame.png');
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc=s=320x180:d=1', '-frames:v', '1', imageFile], { stdio: 'ignore' });
});

afterAll(() => {
  try { execFileSync('rm', ['-rf', work]); } catch { /* best effort */ }
});

describe('editorial regression: cuts and creative gate', () => {
  it('REGRESSION #7: technical frame changes are never counted as editorial cuts', async () => {
    // One planned boundary at 3s. The render has exactly one editorial cut
    // (hard scene change at the concat boundary). Raw scdet events that do
    // not coincide with the planned boundary are technical changes.
    const stats = await detectEditorialSceneChanges(twoSceneVideo, [3.0], { threshold: 1.0, boundaryToleranceSec: 0.45 });
    expect(stats.plannedScenes).toBe(2);
    expect(stats.editorialBoundaries).toBe(1);
    // No extra raw changes in a clean two-clip concat: technical count 0.
    expect(stats.technicalFrameChanges).toBe(0);
    expect(stats.missingBoundaries).toBe(0);

    // Now treat the SAME render as if only the END were planned: the only raw
    // change (at 3s) is 3s away from the 6s boundary, so it must be counted
    // as a technical frame change, never as an editorial cut.
    const wrongPlan = await detectEditorialSceneChanges(twoSceneVideo, [6.0], { threshold: 1.0, boundaryToleranceSec: 0.45 });
    expect(wrongPlan.editorialBoundaries).toBe(0);
    expect(wrongPlan.technicalFrameChanges).toBeGreaterThanOrEqual(1);
  }, 120000);

  it('REGRESSION #9: a low creative score can never yield VIDEO_READY (PASS)', () => {
    const config = qaConfigSchema.parse({ minOverallScore: 8, maxRevisions: 3 });
    const issues = [
      { issueId: 'i1', category: 'creative' as const, severity: 'high' as const, startMs: 0, endMs: 6000, description: 'Weak opening: no visual change in the first seconds', evidence: { method: 'x', detail: 'y' }, expectedBehavior: 'x', actualBehavior: 'y', source: 'creative-qa', confidence: 0.9, recommendedAction: 're-cut the opening' },
      { issueId: 'i2', category: 'creative' as const, severity: 'high' as const, startMs: 0, endMs: 6000, description: 'Ending drags: final scene holds too long', evidence: { method: 'x', detail: 'y' }, expectedBehavior: 'x', actualBehavior: 'y', source: 'creative-qa', confidence: 0.9, recommendedAction: 'trim the ending' },
    ];
    const scores: QualityScores = {
      technical: 9, visual: 8, narrationAlignment: 8, audio: 8, caption: 9, creative: 3, editorial: 3, pacing: 6, retentionPotential: 5, overall: 6,
    };
    const gate = decideGate(issues, scores, config);
    // High creative defects force revision; the decision is never PASS.
    expect(gate.decision).toBe('REVISION_REQUIRED');
    expect(gate.gates.find((g) => g.gate === 'CREATIVE')?.passed).toBe(false);
  });
});

describe('editorial regression: artifact and duration gates', () => {
  it('REGRESSION #10: an image intermediate (no final MP4) can never be VIDEO_READY', async () => {
    const { report } = await runVideoQa({
      videoPath: imageFile,
      renderPlan: renderPlan(6000, 2),
      timelinePlan: timeline(6000, 2),
      channel: channel(),
      editPlan: editPlan(),
    });
    expect(report.decision).toBe('REJECTED');
    expect(report.issues.some((issue) => issue.severity === 'critical' && issue.category === 'technical')).toBe(true);
  }, 120000);

  it('REGRESSION #14: narration ending early is a duration mismatch, never VIDEO_READY', async () => {
    // Narration stops at 4s of a 6s video; the tail is a scheduled-audio
    // region with no narration energy, which the audio gate must catch.
    const tl = timeline(6000, 2, 4000);
    const { report } = await runVideoQa({
      videoPath: twoSceneVideo,
      renderPlan: renderPlan(6000, 2),
      timelinePlan: tl,
      channel: channel(),
      editPlan: editPlan(),
    });
    expect(report.decision).not.toBe('PASS');
    expect(report.issues.some((issue) => issue.description === 'Narration ends early')).toBe(true);
    expect(report.issues.some((issue) => issue.category === 'narration' && issue.severity === 'high')).toBe(true);
  }, 120000);

  it('REGRESSION #15: black/frozen/dead sections fail the final gate', async () => {
    const { report } = await runVideoQa({
      videoPath: blackVideo,
      renderPlan: renderPlan(6000, 3),
      timelinePlan: timeline(6000, 3),
      channel: channel(),
      editPlan: editPlan(),
    });
    // A 2s black section is a high visual defect: the video can never reach
    // VIDEO_READY. decision must be REVISION_REQUIRED or REJECTED, and the
    // viewer quality must fail.
    expect(report.viewerQuality).toBe('FAIL');
    expect(report.decision).not.toBe('PASS');
    expect(report.issues.some((issue) => issue.category === 'visual' && issue.description.includes('black'))).toBe(true);
  }, 120000);
});
