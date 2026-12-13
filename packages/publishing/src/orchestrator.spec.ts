import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChannelConfig, ResearchOutput, ScriptReport, TimelinePlan, VideoQualityReport } from '@cineflow/shared';
import type { HttpClient } from '@cineflow/youtube';
import { YouTubeProvider } from '@cineflow/youtube';
import { InMemoryAnalyticsStore } from '@cineflow/analytics';
import { InMemoryUploadStore } from '@cineflow/upload';
import { buildPublishingPackage } from './package.js';
import { PublishOrchestrator } from './orchestrator.js';

/**
 * Phase 13 integration: approved video -> PublishingPackage -> metadata
 * validation -> mock YouTube upload -> processing -> publication verification
 * -> PublishedArtifact. Also proves the quality gate cannot be bypassed.
 */

let work: string;
let videoPath: string;
let thumbnailPath: string;

function channel(approval: 'AUTO_PUBLISH' | 'REQUIRES_APPROVAL'): ChannelConfig {
  return {
    schemaVersion: '1.0.0', name: 'Deep Currents', niche: 'documentary',
    brand: { name: 'Deep Currents', colors: ['#0b1026'], fonts: { heading: 'H', body: 'B' }, watermark: { enabled: false, position: 'bottom-right' } },
    voice: { provider: 'google-tts', voice: 'v', speed: 1, pitch: 0 }, tone: { style: 'documentary', pacing: 'measured', language: 'en' },
    pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 8 },
    visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 2, maxUsesPerAsset: 3 } },
    music: { provider: 'pixabay-music', defaultMood: 'ambient', duckingDb: 6 },
    captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
    thumbnail: { palette: 'channel', textStyle: 'bold headline' },
    qualityGate: { passThreshold: 8, maxRevisions: 3 },
    platform: { targets: ['youtube'] },
    publishing: { approval, defaultVisibility: 'unlisted', madeForKids: false, license: 'standard', allowScheduling: true, maxRetries: 2 },
  };
}

function report(decision: VideoQualityReport['decision']): VideoQualityReport {
  const passed = decision === 'PASS';
  return {
    schemaVersion: '1.0.0', reportId: 'r1', videoRef: videoPath, renderPlanId: 'rp', editPlanId: 'ep', timelineId: 'tl',
    analyzedAt: new Date().toISOString(), decision,
    technicalValidity: passed || decision === 'TECHNICALLY_VALID' ? 'PASS' : 'FAIL',
    viewerQuality: passed ? 'PASS' : 'FAIL',
    gates: [],
    approval: passed ? 'AUTO_APPROVED' : decision === 'TECHNICALLY_VALID' ? 'REVISION_REQUIRED' : 'REJECTED',
    scores: { technical: 9, visual: 9, narrationAlignment: 9, audio: 9, caption: 9, creative: 9, editorial: 9, pacing: 9, retentionPotential: 9, overall: 9 },
    issues: [], revision: { required: false, revisionNumber: 0, targetStages: [], affectedRegions: [], reason: '', recommendedActions: [] },
    revisionHistory: [],
    sceneChangeStats: { plannedScenes: 1, editorialBoundaries: 0, technicalFrameChanges: 0, missingBoundaries: 0, storyBeatChanges: 0, missingStoryBeatBoundaries: 0 },
    reuse: { repeatedAssets: [] },
    alignment: [],
    observability: { analysisDurationMs: 1, providers: ['ffmpeg'], models: [], framesAnalyzed: 1, audioAnalyzedMs: 1, issuesFound: 0, revisionCount: 0, finalDecision: decision },
  };
}

const research: ResearchOutput = {
  schemaVersion: '1.0.0', summary: 'Bioluminescence evolved independently many times in marine lineages.',
  narrativeArc: ['light in darkness'], controversies: [], topicOptions: [
    { title: 'The Arms Race in the Dark Ocean', hook: 'Light is a weapon down here', curiosity: 9, uniqueness: 8, visualPotential: 9, rationale: 'strong visuals' },
  ],
  keyFacts: [{ claim: 'Bioluminescence evolved independently in marine organisms', confidence: 'high', sourceRefs: [{ source: 'Scripps study', url: 'https://example.org/study', accessedAt: '2026-08-03T00:00:00Z', type: 'peer-reviewed' }] }, { claim: 'Deep sea animals use light as a weapon in an arms race', confidence: 'high', sourceRefs: [{ source: 'Deep Sea Biology', url: 'https://example.org/arms-race', accessedAt: '2026-08-03T00:00:00Z', type: 'peer-reviewed' }] }],
};

const script: ScriptReport = {
  schemaVersion: '1.0.0', topic: 'bioluminescence', title: 'Light in the Dark Ocean', alternativeTitles: [],
  selectedHook: { id: 'h1', type: 'question', text: 'What glows in the deep?', curiosity: 8, novelty: 7, retention: 7, audienceFit: 8, overall: 8, sourceIds: [] },
  hook: 'What glows in the deep?', estimatedDurationSec: 120, wordCount: 300, readingTimeSec: 120,
  narration: [{ chapterId: 'c1', title: 'Intro', paragraphs: [{ text: 'Deep water hides strange lights.', sourceIds: [], visualCues: [] }] }],
  chapterBreakdown: [{ id: 'c1', title: 'Intro', goal: 'hook', keyFacts: [], visualOpportunities: [], narrationGoal: 'hook', emotionalObjective: 'curiosity', expectedDurationSec: 20, transition: 'cut' }],
  storyBeats: [{ id: 'b1', type: 'hook', label: 'hook', intent: 'grab attention', sourceIds: [] }],
  visualCues: [], citationReferences: [], transitionNotes: [], musicSuggestions: [], emotionalCurve: [{ label: 'curiosity', intensity: 7 }],
  seoKeywords: [], thumbnailIdeas: [], confidence: 0.9,
};

const timeline: TimelinePlan = {
  schemaVersion: '1.0.0', planId: 'tl', scriptId: 's1', sourceRefs: { scenePlan: '1', visualPlan: '1' },
  metadata: { fps: 24, timecodeMode: 'non-drop-frame', vfrAware: false, timebase: 'milliseconds', resolution: { width: 1920, height: 1080 }, aspectRatio: '16:9', durationMs: 2000 },
  tracks: [{ id: 'v1', kind: 'video', name: 'V', index: 0, visible: true, locked: false, muted: false }],
  layers: [{ id: 'l1', name: 'L', kind: 'video', trackId: 'v1', startMs: 0, endMs: 2000, priority: 0, visible: true, opacity: 1, blendMode: 'normal', dependencies: [] }],
  regions: [], cuePoints: [], transitions: [], effects: [], captions: { enabled: false, style: 'bottom-center', maxCharsPerLine: 42, entries: [] }, graphics: { entries: [] },
  synchronization: {
    narration: [
      { sentenceId: 's1', chapterId: 'c1', sceneId: 'sc1', text: 'Deep water hides strange lights in the dark ocean.', startMs: 0, endMs: 1000, wpm: 120 },
      { sentenceId: 's2', chapterId: 'c2', sceneId: 'sc2', text: 'The arms race plays out in total darkness.', startMs: 1000, endMs: 2000, wpm: 120 },
    ],
    music: [], sfx: [], silence: [], transitions: [],
  },
  validation: { passed: true, issues: [] },
  confidence: { overall: 0.9, scores: { synchronization: 9, continuity: 9, timelineEfficiency: 9, captionTiming: 9, graphicTiming: 9, visualRhythm: 9, audioRhythm: 9, scenePacing: 9, completeness: 9 }, revision: 0 },
};

function fakeYoutubeHttp(): HttpClient {
  const videos = new Map<string, { snippet: Record<string, unknown>; status: Record<string, unknown> }>();
  let nextId = 1;
  return {
    async request(input) {
      if (input.method === 'POST' && input.url.includes('uploadType=resumable')) {
        const id = `vid-${nextId}`;
        nextId += 1;
        videos.set(id, { snippet: (input.body as { snippet: Record<string, unknown> }).snippet, status: { privacyStatus: 'unlisted', uploadStatus: 'processed', selfDeclaredMadeForKids: false, license: 'youtube' } });
        return { status: 200, headers: { location: `https://fake/upload/session/${id}` }, body: { id } };
      }
      if (input.method === 'PUT' && input.url.includes('/upload/session/')) {
        return { status: 200, headers: {} as Record<string, string> as Record<string, string>, body: {} };
      }
      if (input.method === 'GET' && input.url.includes('/videos?')) {
        const id = new URL(input.url).searchParams.get('id') ?? '';
        const video = videos.get(id);
        return { status: 200, headers: {} as Record<string, string>, body: { items: video ? [{ id, snippet: video.snippet, status: video.status, contentDetails: { caption: 'true' } }] : [] } };
      }
      if (input.method === 'PUT' && input.url.includes('/videos?part=')) {
        const body = input.body as { id: string; snippet: Record<string, unknown>; status: Record<string, unknown> };
        const video = videos.get(body.id);
        if (!video) return { status: 404, headers: {} as Record<string, string> as Record<string, string>, body: {} };
        video.snippet = body.snippet;
        video.status = { ...body.status, uploadStatus: 'processed' };
        return { status: 200, headers: {} as Record<string, string>, body: { items: [video] } };
      }
      return { status: 404, headers: {} as Record<string, string> as Record<string, string>, body: {} };
    },
  };
}

beforeAll(() => {
  work = join(tmpdir(), `publish-spec-${Date.now()}`);
  execFileSync('mkdir', ['-p', work]);
  videoPath = join(work, 'approved.mp4');
  execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'color=c=0x2233cc:s=320x180:d=2:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', videoPath], { stdio: 'ignore' });
  thumbnailPath = join(work, 'thumb.jpg');
  execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'color=c=0xff00ff:s=1280x720:d=1:r=1', '-frames:v', '1', '-q:v', '4', '-y', thumbnailPath], { stdio: 'ignore' });
  process.env.YOUTUBE_ACCESS_TOKEN = 'integration-test-token';
});

afterAll(() => {
  delete process.env.YOUTUBE_ACCESS_TOKEN;
  try {
    execFileSync('rm', ['-rf', work]);
  } catch {
    // best effort
  }
});

function makeOrchestrator(ch: ChannelConfig, http?: HttpClient) {
  const provider = new YouTubeProvider({ http: http ?? fakeYoutubeHttp() });
  return new PublishOrchestrator({
    provider,
    config: { platform: 'youtube', credential: { envVar: 'YOUTUBE_ACCESS_TOKEN', label: 'integration' }, settings: {} },
    channel: ch,
    uploads: new InMemoryUploadStore(),
    analytics: new InMemoryAnalyticsStore(),
  });
}

describe('publishing integration', () => {
  it('runs the complete mocked workflow to a verified published artifact', async () => {
    const pkg = buildPublishingPackage({
      packageId: 'pkg-integration', productionId: 'prod-1', channel: channel('AUTO_PUBLISH'), platform: 'youtube',
      videoPath, videoDurationMs: 2000, qualityReport: report('PASS'), qualityReportRef: '/reports/r1.json',
      renderManifestRef: '/manifests/rp.json', timeline, script, research,
      category: '22', thumbnailRef: thumbnailPath, visibility: 'unlisted',
    });
    expect(pkg.title.length).toBeGreaterThan(0);
    expect(pkg.chapters.length).toBe(2);

    const orchestrator = makeOrchestrator(channel('AUTO_PUBLISH'));
    const result = await orchestrator.publish({ pkg, videoPath, expectedDurationMs: 2000, qualityReport: report('PASS') });
    expect(result.blocking).toEqual([]);
    expect(result.artifact?.state).toBe('PUBLISHED');
    expect(result.artifact?.verification.verified).toBe(true);
    expect(result.artifact?.videoId).toMatch(/^vid-/);
    expect(result.stageOutput?.publishResult.status).toBe('published');
    expect(result.stageOutput?.title).toBe(pkg.title);
  }, 60000);

  it('schedules a future publication', async () => {
    const scheduledFor = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const pkg = buildPublishingPackage({
      packageId: 'pkg-scheduled', productionId: 'prod-2', channel: channel('AUTO_PUBLISH'), platform: 'youtube',
      videoPath, videoDurationMs: 2000, qualityReport: report('PASS'), qualityReportRef: '/reports/r1.json',
      title: 'Scheduled Deep Sea', description: 'Scheduled description.', timeline, script, research,
      publishTime: scheduledFor, visibility: 'unlisted',
    });
    const orchestrator = makeOrchestrator(channel('AUTO_PUBLISH'));
    const result = await orchestrator.publish({ pkg, videoPath, expectedDurationMs: 2000, qualityReport: report('PASS'), scheduleMode: 'scheduled' });
    expect(result.artifact?.state).toBe('SCHEDULED');
    expect(result.artifact?.scheduledFor).toBe(scheduledFor);
  }, 60000);

  it('blocks an unapproved video at the gate', async () => {
    const pkg = buildPublishingPackage({
      packageId: 'pkg-unapproved', productionId: 'prod-3', channel: channel('AUTO_PUBLISH'), platform: 'youtube',
      videoPath, videoDurationMs: 2000, qualityReport: report('REVISION_REQUIRED'), qualityReportRef: '/reports/r2.json',
      title: 'Unapproved Deep Sea', description: 'Should never publish.', timeline, script, research,
    });
    const orchestrator = makeOrchestrator(channel('AUTO_PUBLISH'));
    const result = await orchestrator.publish({ pkg, videoPath, expectedDurationMs: 2000, qualityReport: report('REVISION_REQUIRED') });
    expect(result.state).toBe('FAILED');
    expect(result.artifact).toBeUndefined();
    expect(result.blocking.some((issue) => issue.includes('quality gate'))).toBe(true);
  }, 30000);

  it('holds a package for human approval when the channel requires it', async () => {
    const pkg = buildPublishingPackage({
      packageId: 'pkg-approval', productionId: 'prod-4', channel: channel('REQUIRES_APPROVAL'), platform: 'youtube',
      videoPath, videoDurationMs: 2000, qualityReport: report('PASS'), qualityReportRef: '/reports/r1.json',
      title: 'Needs Approval', description: 'Description.', timeline, script, research,
    });
    expect(pkg.approvalState).toBe('REQUIRES_APPROVAL');
    const orchestrator = makeOrchestrator(channel('REQUIRES_APPROVAL'));
    const result = await orchestrator.publish({ pkg, videoPath, expectedDurationMs: 2000, qualityReport: report('PASS') });
    expect(result.state).toBe('DRAFT');
    expect(result.artifact).toBeUndefined();
    expect(result.blocking.some((issue) => issue.includes('approval'))).toBe(true);
  }, 30000);

  it('blocks publishing when credentials are missing', async () => {
    const previous = process.env.YOUTUBE_ACCESS_TOKEN;
    delete process.env.YOUTUBE_ACCESS_TOKEN;
    try {
      const pkg = buildPublishingPackage({
        packageId: 'pkg-nocred', productionId: 'prod-5', channel: channel('AUTO_PUBLISH'), platform: 'youtube',
        videoPath, videoDurationMs: 2000, qualityReport: report('PASS'), qualityReportRef: '/reports/r1.json',
        title: 'No Credentials', description: 'Description.', timeline, script, research,
      });
      const orchestrator = makeOrchestrator(channel('AUTO_PUBLISH'));
      const result = await orchestrator.publish({ pkg, videoPath, expectedDurationMs: 2000, qualityReport: report('PASS') });
      expect(result.state).toBe('FAILED');
      expect(result.blocking.some((issue) => issue.includes('credentials'))).toBe(true);
    } finally {
      if (previous) process.env.YOUTUBE_ACCESS_TOKEN = previous;
    }
  }, 30000);
});
