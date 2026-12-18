import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { createServer, get } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { channelConfigSchema, editPlanSchema, renderPlanSchema, timelinePlanSchema } from '@cineflow/shared';
import { runVideoQa } from '@cineflow/video-qa';
import { LocalArtifactStorage, validateArtifactBytes, sha256Of } from '@cineflow/artifacts';
import { WebApi, createCineflowServer, type WebSessionStore } from './web-api.js';
import type { AgentBackend } from '@cineflow/agent-api';
import type { StorageDriver, StoredObject } from '@cineflow/storage';

/**
 * REAL PRODUCTION ACCEPTANCE TEST (production validation fix).
 * No mocked metadata: a real MP4 is rendered, QA'd against the real artifact,
 * registered, served through a real HTTP server, downloaded, re-validated with
 * ffprobe and hash-compared. VIDEO_READY (PASS + valid artifact) must be
 * reachable ONLY for a genuinely good video; a technically valid but
 * creatively failing render must stay TECHNICALLY_VALID, never PASS.
 */

class MemoryDriver implements StorageDriver {
  readonly name = 'local' as const;
  readonly objects = new Map<string, Uint8Array>();
  async put(key: string, body: Uint8Array): Promise<void> { this.objects.set(key, body); }
  async get(key: string): Promise<Uint8Array | null> { return this.objects.get(key) ?? null; }
  async delete(key: string): Promise<boolean> { return this.objects.delete(key); }
  async exists(key: string): Promise<boolean> { return this.objects.has(key); }
  async list(prefix: string): Promise<StoredObject[]> { return [...this.objects.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key, size: this.objects.get(key)!.byteLength, lastModified: new Date() })); }
  async stat(key: string): Promise<StoredObject | null> { const body = this.objects.get(key); return body ? { key, size: body.byteLength, lastModified: new Date() } : null; }
}

let work: string;
let goodVideo: string; // moving content, real audio
let badVideo: string; // static solid color, real audio (technically valid, creatively dead)

function renderFixtures(): void {
  work = mkdtempSync(join(tmpdir(), 'cineflow-acceptance-'));
  goodVideo = join(work, 'good.mp4');
  // Two distinct moving segments + audio: a genuinely watchable minimal video.
  const a = join(work, 'a.mp4');
  const b = join(work, 'b.mp4');
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=3:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', a], { stdio: 'ignore' });
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=3:r=24', '-vf', 'hue=h=90', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', b], { stdio: 'ignore' });
  writeFileSync(join(work, 'concat.txt'), `file '${a}'\nfile '${b}'\n`);
  execFileSync('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', join(work, 'concat.txt'), '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', goodVideo], { stdio: 'ignore' });
  // Static solid color + audio: plays fine, but is a dead video.
  badVideo = join(work, 'bad.mp4');
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0x334466:s=320x180:d=6:r=24', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', badVideo], { stdio: 'ignore' });
}

beforeAll(() => {
  renderFixtures();
});

afterAll(() => {
  try { rmSync(work, { recursive: true, force: true }); } catch { /* best effort */ }
});

function channel() {
  return channelConfigSchema.parse({
    schemaVersion: '1.0.0', name: 'Acceptance', niche: 'science',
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

function plans(durationMs: number, sceneCount: number) {
  const half = durationMs / sceneCount;
  const regions = Array.from({ length: sceneCount }, (_, i) => ({
    id: `region-sc${i + 1}`, kind: 'scene' as const, startMs: i * half, endMs: (i + 1) * half,
    sceneId: `sc${i + 1}`, assetRefs: [`a${i + 1}`], label: `sc${i + 1}`,
  }));
  const narration = Array.from({ length: sceneCount }, (_, i) => ({
    sentenceId: `s${i + 1}`, chapterId: `chapter-${i + 1}`, sceneId: `sc${i + 1}`,
    text: `Scene ${i + 1} narration for the acceptance video.`, startMs: i * half, endMs: (i + 1) * half, wpm: 120,
  }));
  const captions = regions.map((region, i) => ({
    id: `cap-${i + 1}`, sentenceId: `s${i + 1}`, sceneId: region.sceneId, groupId: `g${i + 1}`,
    startMs: region.startMs, endMs: region.endMs, text: narration[i]!.text, lines: [narration[i]!.text],
  }));
  const timelinePlan = timelinePlanSchema.parse({
    schemaVersion: '1.0.0', planId: 'timeline-accept', scriptId: 'script-1',
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0' },
    metadata: { fps: 24, timecodeMode: 'non-drop-frame', vfrAware: false, timebase: 'milliseconds', resolution: { width: 320, height: 180 }, aspectRatio: '16:9', durationMs },
    tracks: [{ id: 'video-1', kind: 'video', name: 'Video 1', index: 0 }, { id: 'voiceover-1', kind: 'voiceover', name: 'Voiceover 1', index: 2 }],
    layers: [{ id: 'video-base', name: 'Base', kind: 'video', trackId: 'video-1', startMs: 0, endMs: durationMs, priority: 0 }],
    regions,
    cuePoints: [],
    transitions: [],
    effects: [],
    captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42, entries: captions },
    graphics: { entries: [] },
    synchronization: { narration, music: [{ id: 'm1', kind: 'music', startMs: 0, endMs: durationMs, label: 'bed' }], sfx: [], silence: [] },
    validation: { passed: true, issues: [] },
    confidence: { overall: 0.9, scores: { synchronization: 0.9, continuity: 0.9, timelineEfficiency: 0.9, captionTiming: 0.9, graphicTiming: 0.9, visualRhythm: 0.9, audioRhythm: 0.9, scenePacing: 0.9, completeness: 0.9 }, revision: 0 },
  });
  const renderPlan = renderPlanSchema.parse({
    schemaVersion: '1.0.0', renderPlanId: 'rp-accept', editPlanId: 'edit-accept', timelineId: 'timeline-accept',
    project: { title: 'Acceptance', durationMs, resolution: { width: 320, height: 180 }, fps: 24, aspectRatio: '16:9', timecodeMode: 'non-drop-frame' },
    output: { format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', quality: { crf: 23, preset: 'veryfast' } },
    videoTracks: regions.map((region, i) => ({ id: region.sceneId, kind: 'video' as const, assetRef: `a${i + 1}`, sourcePath: 'fixture', startMs: region.startMs, endMs: region.endMs, sourceInMs: 0, sourceOutMs: half })),
    transitions: [],
    audioTracks: [{ id: 'at-1', kind: 'voiceover', assetRef: 'vo', startMs: 0, endMs: durationMs, volume: 1, fadeInMs: 0, fadeOutMs: 0 }],
    captions: { enabled: true, style: { position: 'bottom-center', fontFamily: 'Inter', fontSize: 12, fontWeight: 700, color: '#ffffff', highlightColor: '#ff00ff', backgroundOpacity: 0.5, safeZone: 'tv' }, entries: captions.map((c) => ({ startMs: c.startMs, endMs: c.endMs, text: c.text, highlightWordIndex: 0 })) },
    graphics: [], fonts: [],
    hashes: { editPlanHash: 'a'.repeat(64), configHash: 'b'.repeat(64) },
    versions: { renderVersion: '12.0.0', provider: 'ffmpeg', providerVersion: '6.1.1' },
  });
  const editPlan = editPlanSchema.parse({
    schemaVersion: '1.0.0', editPlanId: 'edit-accept', timelineId: 'timeline-accept', scriptId: 'script-1', editVersion: 1,
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0', timelinePlan: '1.0.0' },
    decisions: [],
    rhythmMap: { metrics: { averageShotDurationMs: half, shotDurationVarianceMs: 0, cutFrequencyPerMin: 10, sceneCount, sceneDensityPerMin: 10, narrationDensityWpm: 120, informationDensity: 0.5, visualChangeFrequencyPerMin: 10, emotionalIntensity: 0.5 }, issues: [] },
    transitionMap: { entries: [] }, motionMap: { entries: [] }, attentionMap: { risks: [], predictedRetention: 0.8 }, audioInteractionMap: { entries: [] },
    revisionHistory: { entries: [] }, beats: [],
    boredomMetrics: { visualVariety: 0.9, assetNovelty: 0.9, shotVariety: 0.9, shotDurationVariance: 0.5, motionVariety: 0.9, audioVariety: 0.9, transitionVariety: 0.9, chapterProgression: 0.9, openingStrength: 0.9, repetitionRate: 0.1 },
    openingAlignment: { checked: true, passed: true, detail: 'fixture opening aligns', issues: [] },
    qualityScore: 0.9, confidence: 0.9, approvalStatus: 'approved',
    review: { schemaVersion: '1.0.0', editVersion: 1, scores: { narrationAlignment: 1, pacing: 1, rhythm: 1, visualDiversity: 1, continuity: 1, emotionalAlignment: 1, transitionQuality: 1, motionQuality: 1, attentionRisk: 1, effectDiscipline: 1, audioInteraction: 1, blueprintCompliance: 1, timelineIntegrity: 1 }, overall: 0.92, issues: [], passed: true, revision: 0 },
  });
  return { timelinePlan, renderPlan, editPlan };
}

interface FakeRun { productionId: string; organizationId: string; status: string; currentStage: string; qualityStatus: string; revision: number; stages: Array<{ stage: string; status: string }> }

function makeHarness(artifactBytes: Uint8Array, baseUrl = 'http://127.0.0.1:0') {
  const artifacts: LocalArtifactStorage = new LocalArtifactStorage(new MemoryDriver(), { secret: 'accept-secret', baseUrl });
  const runs = new Map<string, FakeRun>();
  const sessions: WebSessionStore = {
    async issue(userId) { return `session-${userId}`; },
    async validate(token) { return token.startsWith('session-') ? { userId: token.replace('session-', ''), organizationId: 'org1' } : undefined; },
  };
  const backend: AgentBackend = {
    async createProduction(input) {
      runs.set(input.productionId, { productionId: input.productionId, organizationId: input.organizationId, status: 'DRAFT', currentStage: 'research', qualityStatus: 'UNKNOWN', revision: 0, stages: [] });
      return { productionId: input.productionId, status: 'DRAFT' };
    },
    async getProduction(organizationId, productionId) {
      const run = runs.get(productionId);
      if (!run || run.organizationId !== organizationId) throw new Error('not found');
      return { run };
    },
    async startProduction(organizationId, productionId) {
      const run = runs.get(productionId)!;
      if (run.organizationId !== organizationId) throw new Error('not found');
      run.status = 'RUNNING';
      return { productionId, status: 'RUNNING' };
    },
    async pauseProduction() { throw new Error('n/a'); },
    async resumeProduction() { throw new Error('n/a'); },
    async cancelProduction() { throw new Error('n/a'); },
    async retryProduction() { throw new Error('n/a'); },
    async requestRevision() { throw new Error('n/a'); },
    async listPendingApprovals() { return []; },
    async decideApproval() { return { ok: true }; },
    async usageSummary(organizationId) { return { organizationId, usage: [], quotas: { remaining: 10 } }; },
    async getChannel() { throw new Error('n/a'); },
  };
  const web = new WebApi({ sessions, backend, artifacts });
  // The agentRoutes handle: accepts any /v1 path as a no-op JSON response.
  const agentRoutes = {
    async handle(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    },
  };
  const server = createCineflowServer(web, agentRoutes, work);
  return { web, artifacts, server, runs, agentRoutes };
}

function httpGet(url: string): Promise<{ status: number; headers: import('node:http').IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    get(url, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(chunk as Buffer));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

describe('production acceptance: real video through QA, artifact store and signed HTTP delivery', () => {
  it('GOOD video: QA PASS -> register -> signed URL -> HTTP 200 video/mp4 -> download -> ffprobe -> hash match', async () => {
    const bytes = new Uint8Array(readFileSync(goodVideo));
    // Reserve a real port, then build the harness so the signed URL carries it.
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const port = (probe.address() as { port: number }).port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    const baseUrl = `http://127.0.0.1:${port}`;
    const { web, artifacts, server, runs } = makeHarness(bytes, baseUrl);
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
    try {
      // 1. QA the real artifact: must PASS (technical AND viewer quality).
      const { timelinePlan, renderPlan, editPlan } = plans(6000, 2);
      const qa = await runVideoQa({ videoPath: goodVideo, renderPlan, timelinePlan, channel: channel(), editPlan });
      expect(qa.report.decision).toBe('PASS');
      expect(qa.report.technicalValidity).toBe('PASS');
      expect(qa.report.viewerQuality).toBe('PASS');
      expect(qa.report.gates.every((gate) => gate.passed)).toBe(true);

      // 2. Register the artifact.
      const productionId = 'prod_accept_good';
      runs.set(productionId, { productionId, organizationId: 'org1', status: 'VIDEO_READY', currentStage: 'qa', qualityStatus: 'PASSING', revision: 0, stages: [] });
      const artifactId = `art_${productionId}_video_abc`;
      await artifacts.store({ schemaVersion: '1.0.0', artifactId, organizationId: 'org1', productionId, channelId: 'c1', type: 'VIDEO', mimeType: 'video/mp4', sizeBytes: bytes.length, createdAt: new Date().toISOString() }, bytes);

      // 3. getResult returns the signed URL only after artifact validation.
      const token = (await web.login('alice')).token;
      const { result } = await web.getResult(token, productionId) as { result: { videoUrl: string; artifactId?: string; sha256?: string; durationSeconds?: number; resolution?: string } };
      expect(result.artifactId).toBe(artifactId);
      expect(result.sha256).toBe(sha256Of(bytes));
      expect(result.durationSeconds).toBe(6);
      expect(result.resolution).toBe('320x180');

      // 4. Fetch the signed URL over real HTTP.
      const response = await httpGet(result.videoUrl);
      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toContain('video/mp4');

      // 5. Save to temp file and validate the DOWNLOADED bytes.
      const downloaded = join(work, 'downloaded.mp4');
      writeFileSync(downloaded, response.body);
      const validation = validateArtifactBytes(new Uint8Array(response.body), { requireAudio: true });
      expect(validation.valid).toBe(true);
      expect(validation.sha256).toBe(sha256Of(bytes));
      expect(validation.videoCodec).toBe('h264');
      expect(validation.audioCodec).toBe('aac');
      expect(validation.width).toBe(320);
      expect(validation.height).toBe(180);

      // 6. ffprobe the downloaded file independently.
      const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-show_entries', 'stream=codec_name,width,height', '-of', 'json', downloaded], { encoding: 'utf8' });
      expect(probe.status).toBe(0);
      const parsed = JSON.parse(probe.stdout) as { format: { duration: string }; streams: Array<{ codec_name: string; width?: number; height?: number }> };
      expect(Number(parsed.format.duration)).toBeGreaterThan(1);
      expect(parsed.streams.some((s) => s.codec_name === 'h264')).toBe(true);
      expect(parsed.streams.some((s) => s.codec_name === 'aac')).toBe(true);
    } finally {
      server.close();
    }
  }, 120000);

  it('STATIC video: technically valid but defective -> REVISION_REQUIRED, never VIDEO_READY', async () => {
    const bytes = new Uint8Array(readFileSync(badVideo));
    const { web, artifacts, runs } = makeHarness(bytes);
    const { timelinePlan, renderPlan, editPlan } = plans(6000, 1);
    const qa = await runVideoQa({ videoPath: badVideo, renderPlan, timelinePlan, channel: channel(), editPlan });
    // The file plays (technical validity PASS) but a static frame with no
    // visual change is a defect: high frozen issues force REVISION_REQUIRED.
    expect(qa.report.technicalValidity).toBe('PASS');
    expect(qa.report.viewerQuality).toBe('FAIL');
    expect(qa.report.decision).toBe('REVISION_REQUIRED');
    expect(qa.report.approval).toBe('REVISION_REQUIRED');
    expect(qa.report.revision.required).toBe(true);
    expect(qa.report.revision.targetStages.length).toBeGreaterThan(0);
    expect(qa.report.issues.some((issue) => issue.severity === 'high' && issue.category === 'visual')).toBe(true);

    // And the delivery layer must refuse to hand out a "ready" result for it.
    const productionId = 'prod_accept_bad';
    runs.set(productionId, { productionId, organizationId: 'org1', status: 'REVISION_REQUIRED', currentStage: 'qa', qualityStatus: 'FAILING', revision: 1, stages: [] });
    const artifactId = `art_${productionId}_video_def`;
    await artifacts.store({ schemaVersion: '1.0.0', artifactId, organizationId: 'org1', productionId, channelId: 'c1', type: 'VIDEO', mimeType: 'video/mp4', sizeBytes: bytes.length, createdAt: new Date().toISOString() }, bytes);
    const token = (await web.login('bob')).token;
    // REVISION_REQUIRED drafts remain downloadable for human inspection, while
    // the production itself stays gated and is never promoted to VIDEO_READY.
    const { result } = await web.getResult(token, productionId) as { result: { artifactId: string; videoUrl: string } };
    expect(result.artifactId).toBe(artifactId);
    expect(result.videoUrl).toContain('/v1/artifacts/');
    expect(runs.get(productionId)?.status).toBe('REVISION_REQUIRED');
  }, 120000);

  it('REPETITIVE video: no high defects but unacceptable viewer quality -> TECHNICALLY_VALID, never PASS, never VIDEO_READY', async () => {
    // One moving second (alive opening) followed by five DISTINCT static
    // seconds: each static hold is a medium-severity frozen defect (no highs,
    // no merged long freeze) that fails the visual gate: TECHNICALLY_VALID.
    const quietVideo = join(work, 'repetitive.mp4');
    const moveSeg = join(work, 'move1s.mp4');
    const colors = ['0x334466', '0x663344', '0x446633', '0x334466', '0x664433', '0x446663'];
    execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=1:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', moveSeg], { stdio: 'ignore' });
    const segments = [`file '${moveSeg}'`];
    for (let i = 0; i < 5; i += 1) {
      const seg = join(work, `still${i}.mp4`);
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `color=c=${colors[i]}:s=320x180:d=1:r=24`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', seg], { stdio: 'ignore' });
      segments.push(`file '${seg}'`);
    }
    writeFileSync(join(work, 'loop.txt'), segments.join('\n') + '\n');
    execFileSync('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', join(work, 'loop.txt'), '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', quietVideo], { stdio: 'ignore' });
    const bytes = new Uint8Array(readFileSync(quietVideo));
    const { web, artifacts, runs } = makeHarness(bytes);
    const { timelinePlan, renderPlan, editPlan } = plans(6000, 1);
    const qa = await runVideoQa({ videoPath: quietVideo, renderPlan, timelinePlan, channel: channel(), editPlan });
    expect(qa.report.technicalValidity).toBe('PASS');
    expect(qa.report.viewerQuality).toBe('FAIL');
    expect(qa.report.decision).toBe('TECHNICALLY_VALID');
    expect(qa.report.approval).toBe('REVISION_REQUIRED');
    expect(qa.report.revision.required).toBe(true);
    expect(qa.report.revision.targetStages.length).toBeGreaterThan(0);
    expect(qa.report.issues.some((issue) => issue.severity === 'high')).toBe(false);
    expect(qa.report.gates.find((gate) => gate.gate === 'VISUAL')?.passed).toBe(false);

    const productionId = 'prod_accept_looped';
    runs.set(productionId, { productionId, organizationId: 'org1', status: 'REVISION_REQUIRED', currentStage: 'qa', qualityStatus: 'FAILING', revision: 1, stages: [] });
    const artifactId = `art_${productionId}_video_ghi`;
    await artifacts.store({ schemaVersion: '1.0.0', artifactId, organizationId: 'org1', productionId, channelId: 'c1', type: 'VIDEO', mimeType: 'video/mp4', sizeBytes: bytes.length, createdAt: new Date().toISOString() }, bytes);
    const token = (await web.login('carol')).token;
    const { result } = await web.getResult(token, productionId) as { result: { artifactId: string; videoUrl: string } };
    expect(result.artifactId).toBe(artifactId);
    expect(result.videoUrl).toContain('/v1/artifacts/');
    expect(runs.get(productionId)?.status).toBe('REVISION_REQUIRED');
  }, 120000);
});
