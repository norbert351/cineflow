import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { approvalAllowsPublish, canPublish, qualityGatePassed } from './publishing-qa.js';
import type { ChannelConfig, PublishingPackage, VideoQualityReport } from '@cineflow/shared';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function channel(approval: 'AUTO_PUBLISH' | 'REQUIRES_APPROVAL'): ChannelConfig {
  return {
    schemaVersion: '1.0.0', name: 'Deep Currents', niche: 'documentary',
    brand: { name: 'Deep Currents', colors: ['#000000'], fonts: { heading: 'H', body: 'B' }, watermark: { enabled: false, position: 'bottom-right' } },
    voice: { provider: 'google-tts', voice: 'v', speed: 1, pitch: 0 }, tone: { style: 'd', pacing: 'p', language: 'en' },
    pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 8 },
    visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 2, maxUsesPerAsset: 3 } },
    music: { provider: 'pixabay-music', defaultMood: 'm', duckingDb: 6 },
    captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
    thumbnail: { palette: 'channel', textStyle: 'bold' },
    qualityGate: { passThreshold: 8, maxRevisions: 3 },
    platform: { targets: ['youtube'] },
    publishing: { approval, defaultVisibility: 'unlisted', madeForKids: false, license: 'standard', allowScheduling: true, maxRetries: 2 },
  };
}

function report(decision: VideoQualityReport['decision']): VideoQualityReport {
  const passed = decision === 'PASS';
  return {
    schemaVersion: '1.0.0', reportId: 'r1', videoRef: '/v.mp4', renderPlanId: 'rp', editPlanId: 'ep', timelineId: 'tl',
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

function pkg(approvalState: PublishingPackage['approvalState'] = 'AUTO_PUBLISH'): PublishingPackage {
  return {
    schemaVersion: '1.0.0', packageId: 'pkg-1', productionId: 'prod-1', platform: 'youtube',
    channelName: 'Deep Currents', channelId: 'UC1', videoRef: '/v.mp4', qualityReportRef: '/q.json',
    title: 'Bioluminescence in the Dark Ocean', description: 'A real description about marine biology.',
    tags: ['ocean'], category: '22', language: 'en', visibility: 'unlisted',
    playlistIds: [], chapters: [{ title: 'Intro', startMs: 0 }], hashtags: [], madeForKids: false, license: 'standard',
    metadataVersion: '1.0.0', approvalState, state: 'DRAFT',
  };
}

describe('publishing-qa', () => {
  it('passes an approved package with a real readable video', async () => {
    const video = join(tmpdir(), `qa-video-${Date.now()}.mp4`);
    execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'color=c=0x2233cc:s=160x90:d=2:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', video], { stdio: 'ignore' });
    const result = await canPublish({ pkg: pkg(), channel: channel('AUTO_PUBLISH'), qualityReport: report('PASS'), videoPath: video, expectedDurationMs: 2000 });
    expect(result.allowed).toBe(true);
    expect(result.blockingIssues).toEqual([]);
  });

  it('blocks a package whose video is unreadable', async () => {
    const video = join(tmpdir(), `qa-bad-${Date.now()}.mp4`);
    execFileSync('cp', ['/dev/null', video]);
    const result = await canPublish({ pkg: pkg(), channel: channel('AUTO_PUBLISH'), qualityReport: report('PASS'), videoPath: video, expectedDurationMs: 100 });
    expect(result.allowed).toBe(false);
    expect(result.blockingIssues.some((issue) => issue.includes('video'))).toBe(true);
  });

  it('blocks a video that failed the quality gate', async () => {
    const result = await canPublish({ pkg: pkg(), channel: channel('AUTO_PUBLISH'), qualityReport: report('REVISION_REQUIRED'), videoPath: '/dev/null' });
    expect(result.allowed).toBe(false);
    expect(result.blockingIssues.some((issue) => issue.includes('quality gate'))).toBe(true);
  });

  it('blocks an unapproved package when the channel requires approval', async () => {
    const approval = approvalAllowsPublish(channel('REQUIRES_APPROVAL'), pkg('REQUIRES_APPROVAL'));
    expect(approval.allowed).toBe(false);
    const approved = approvalAllowsPublish(channel('REQUIRES_APPROVAL'), pkg('APPROVED'));
    expect(approved.allowed).toBe(true);
    const rejected = approvalAllowsPublish(channel('AUTO_PUBLISH'), pkg('REJECTED'));
    expect(rejected.allowed).toBe(false);
  });

  it('blocks on missing credentials', async () => {
    const result = await canPublish({ pkg: pkg(), channel: channel('AUTO_PUBLISH'), qualityReport: report('PASS'), videoPath: '/dev/null', platformStatus: { configured: false, reason: 'credential YOUTUBE_ACCESS_TOKEN is not set' } });
    expect(result.blockingIssues.some((issue) => issue.includes('credentials'))).toBe(true);
  });

  it('qualityGatePassed reads the decision', () => {
    expect(qualityGatePassed(report('PASS'))).toBe(true);
    expect(qualityGatePassed(report('REJECTED'))).toBe(false);
  });
});
