import type { ChannelConfig, EditPlan, QaConfig, QualityIssue, RenderPlan, TimelinePlan, VideoQualityReport } from '@cineflow/shared';
import { qaConfigSchema, videoQualityReportSchema } from '@cineflow/shared';
import { checkTechnical } from '@cineflow/video-analysis';
import {
  audioLevels,
  detectBlackSegments,
  detectDecodeErrors,
  detectEditorialSceneChanges,
  detectFrozenSegments,
  detectSceneChanges,
  detectSilenceSegments,
  groupRepeatedFrames,
  probeVideo,
  sampleFrameHashes,
  type AnalysisContext,
  type TechnicalCheck,
} from '@cineflow/video-analysis';
import { analyzeAudio } from '@cineflow/audio-qa';
import { analyzeVisual, analyzeReuse } from '@cineflow/visual-qa';
import { analyzeCaptions } from '@cineflow/caption-qa';
import { analyzeNarration } from '@cineflow/narration-qa';
import { analyzeCreative } from '@cineflow/creative-qa';
import { analyzeRetention } from '@cineflow/retention-qa';
import { analyzeEditorial } from './editorial-qa.js';
import { writeCritique } from '@cineflow/film-critic';
import { approvalFor, buildRevisionDecision, computeScores, decideGate, shouldContinueRevision } from '@cineflow/quality-aggregation';
import { QaProviderUnavailableError, noopQaProviders, type AudioAnalysisProvider, type VisionProvider } from './providers.js';

/**
 * Video QA orchestrator: renders nothing, edits nothing. It analyzes the
 * actual rendered artifact and produces the VideoQualityReport. Deterministic
 * local analysis runs first and free; AI providers are optional extensions
 * that never replace the measured evidence.
 *
 * The report is two-dimensional since the production validation fix:
 * technicalValidity ("does the MP4 work") and viewerQuality ("is this
 * actually a good video"). PASS requires both; a clean render with failing
 * quality gates is TECHNICALLY_VALID and carries a targeted revision.
 */

export interface QaInput {
  videoPath: string;
  renderPlan: RenderPlan;
  timelinePlan: TimelinePlan;
  channel: ChannelConfig;
  editPlan?: EditPlan;
  config?: Partial<QaConfig>;
  revisionNumber?: number;
  previousOverall?: number;
  revisionHistory?: VideoQualityReport['revisionHistory'];
  visionProvider?: VisionProvider;
  audioProvider?: AudioAnalysisProvider;
  /**
   * Optional approved VisualPlan used to score narration-to-visual relevance
   * in the alignment table. When absent the relevance score stays null: the
   * QA never invents a semantic measurement it did not perform.
   */
  visualPlan?: {
    scenes: Array<{
      sceneId: string;
      selectedAssets: Array<{ assetRef: string; score?: { narrationMatch?: number } }>;
    }>;
  };
}

export interface QaResult {
  report: VideoQualityReport;
  critique: ReturnType<typeof writeCritique>;
  technicalChecks: TechnicalCheck[];
}

export function analyzeRenderPlan(input: QaInput): { scenes: Array<{ sceneId: string; startMs: number; endMs: number; assetRefs: string[] }>; boundariesMs: number[]; narration: Array<{ sentenceId: string; text: string; startMs: number; endMs: number; sceneId?: string }>; renderStartOffsetMs: number } {
  const scenes = input.renderPlan.videoTracks.map((track) => ({
    sceneId: track.id,
    startMs: track.startMs,
    endMs: track.endMs,
    assetRefs: track.assetRef ? [track.assetRef] : [],
  }));
  const boundariesMs = scenes.slice(1).map((scene) => scene.startMs);
  // The render plan is normalized to render time (time zero = first emitted
  // frame, pre-roll lead-in stripped); the timeline plan carries absolute
  // times including the pre-roll. Rebase narration to render time so QA
  // compares like for like: offset = timeline pre-roll minus the render
  // plan's first track start (the renderer emits its first frame at 0).
  const timelineNarration = input.timelinePlan.synchronization?.narration ?? [];
  const firstTimelineStartMs = timelineNarration.length > 0 ? Math.min(...timelineNarration.map((entry) => entry.startMs)) : 0;
  const firstRenderStartMs = scenes.length > 0 ? Math.min(...scenes.map((scene) => scene.startMs)) : 0;
  const renderStartOffsetMs = Math.max(0, firstTimelineStartMs - firstRenderStartMs);
  const narration = timelineNarration.map((entry) => ({
    sentenceId: entry.sentenceId,
    text: entry.text,
    startMs: Math.max(0, entry.startMs - renderStartOffsetMs),
    endMs: Math.max(0, entry.endMs - renderStartOffsetMs),
    sceneId: entry.sceneId,
  }));
  return { scenes, boundariesMs, narration, renderStartOffsetMs };
}

/** Best approved narration-match score for a scene from the VisualPlan (null when absent). */
function relevanceFor(visualPlan: QaInput['visualPlan'] | undefined, sceneId: string): number | null {
  const scene = visualPlan?.scenes.find((entry) => entry.sceneId === sceneId);
  if (!scene || scene.selectedAssets.length === 0) return null;
  const scores = scene.selectedAssets
    .map((asset) => asset.score?.narrationMatch)
    .filter((score): score is number => typeof score === 'number' && Number.isFinite(score));
  if (scores.length === 0) return null;
  return Math.max(...scores);
}

export async function runVideoQa(input: QaInput): Promise<QaResult> {
  const config = qaConfigSchema.parse(input.config ?? {});
  const startedAt = Date.now();
  const { scenes, boundariesMs, narration, renderStartOffsetMs } = analyzeRenderPlan(input);
  const fallback = noopQaProviders();
  const visionProvider = input.visionProvider ?? fallback.vision;
  const audioProvider = input.audioProvider ?? fallback.audio;

  const issues: QualityIssue[] = [];
  let analysis: AnalysisContext;
  let technicalChecks: TechnicalCheck[] = [];
  let probeFailed = false;

  try {
    const probe = await probeVideo(input.videoPath);
    const [blackSegments, frozenSegments, sceneChangesSec, silenceSegments, levels, decodeErrors] = await Promise.all([
      detectBlackSegments(input.videoPath, { pixThreshold: config.blackPixThreshold, minDurationMs: 300 }),
      detectFrozenSegments(input.videoPath, { minDurationMs: 500, durationMs: probe.durationMs }),
      detectSceneChanges(input.videoPath, config.sceneChangeThreshold),
      detectSilenceSegments(input.videoPath, { thresholdDb: config.silenceThresholdDb, minDurationMs: 300 }),
      audioLevels(input.videoPath),
      detectDecodeErrors(input.videoPath),
    ]);
    const frameHashes = await sampleFrameHashes(input.videoPath, config.sampleFrameRate);
    // Editorial vs technical scene changes: the planned boundaries are the
    // source of truth; raw scdet events elsewhere are technical changes.
    // Story-beat (chapter) boundaries are measured separately.
    const chapterBoundariesMs = Array.from(new Set((input.timelinePlan.synchronization?.narration ?? []).map((entry) => entry.chapterId)))
      .map((chapterId) => {
        const first = (input.timelinePlan.synchronization?.narration ?? []).find((entry) => entry.chapterId === chapterId);
        return first?.startMs === undefined ? null : Math.max(0, first.startMs - renderStartOffsetMs);
      })
      .filter((ms): ms is number => ms !== null && ms > 0);
    const sceneChangeStats = await detectEditorialSceneChanges(
      input.videoPath,
      boundariesMs.map((ms) => ms / 1000),
      {
        threshold: config.sceneChangeThreshold,
        boundaryToleranceSec: config.boundaryToleranceSec,
        storyBeatBoundariesSec: chapterBoundariesMs.map((ms) => ms / 1000),
      },
    );
    analysis = {
      probe,
      blackSegments,
      frozenSegments,
      sceneChangesSec,
      sceneChangeStats,
      frameHashes,
      repeatedRanges: groupRepeatedFrames(frameHashes),
      silenceSegments,
      levels,
      decodeErrors,
    };
    technicalChecks = checkTechnical(probe, {
      width: input.renderPlan.project.resolution.width,
      height: input.renderPlan.project.resolution.height,
      fps: input.renderPlan.project.fps,
      durationMs: input.renderPlan.project.durationMs,
      expectedCodec: input.renderPlan.output.videoCodec,
      hasAudio: input.renderPlan.audioTracks.length > 0,
    });
  } catch (error) {
    probeFailed = true;
    issues.push({
      issueId: 'technical-1',
      category: 'technical',
      severity: 'critical',
      startMs: 0,
      endMs: input.renderPlan.project.durationMs,
      description: 'Corrupt or unreadable render',
      evidence: { method: 'ffprobe', detail: error instanceof Error ? error.message : String(error) },
      expectedBehavior: 'the artifact must be readable by ffprobe',
      actualBehavior: 'the file cannot be probed',
      source: 'video-qa',
      confidence: 0.99,
      recommendedAction: 're-render the video',
      rootCause: 'the artifact is not a valid media file',
      expectedImprovement: 'the artifact is readable and reports duration, streams and codecs',
    });
    analysis = {
      probe: { container: 'unknown', durationMs: input.renderPlan.project.durationMs, sizeBytes: 0, bitrateBps: 0 },
      blackSegments: [],
      frozenSegments: [],
      sceneChangesSec: [],
      frameHashes: [],
      repeatedRanges: [],
      silenceSegments: [],
      levels: { meanVolumeDb: null, maxVolumeDb: null, rmsDb: null, peakDb: null, clipping: false, channels: 0 },
      decodeErrors: { errorCount: 1, sampleErrors: [] },
    };
  }

  if (!probeFailed) {
    issues.push(...technicalIssues(technicalChecks, input));
    issues.push(...analyzeAudio({
      analysis,
      audioTracks: input.renderPlan.audioTracks,
      expectedDurationMs: input.renderPlan.project.durationMs,
      narrationWindows: narration,
      plannedSilence: (input.timelinePlan.synchronization?.silence ?? []).map((entry) => ({ startMs: Math.max(0, entry.startMs - renderStartOffsetMs), endMs: Math.max(0, entry.endMs - renderStartOffsetMs) })),
    }));
    issues.push(...analyzeVisual({ analysis, scenes, plannedSceneBoundariesMs: boundariesMs, expectedDurationMs: input.renderPlan.project.durationMs }));
    issues.push(...analyzeNarration({ analysis, narration, plannedSceneBoundariesMs: boundariesMs, expectedDurationMs: input.renderPlan.project.durationMs }));
    issues.push(...analyzeCreative({ analysis, scenes, expectedDurationMs: input.renderPlan.project.durationMs }));
    issues.push(...analyzeRetention({ analysis, expectedDurationMs: input.renderPlan.project.durationMs }));
    issues.push(...analyzeEditorial({
      analysis,
      scenes,
      narration,
      editPlan: input.editPlan,
      visualPlan: input.visualPlan,
      channel: input.channel,
      expectedDurationMs: input.renderPlan.project.durationMs,
    }));
    issues.push(...analyzeCaptions({
      captionsEnabled: input.renderPlan.captions?.enabled ?? false,
      captions: (input.renderPlan.captions?.entries ?? []).map((entry, index) => ({ id: `cap-${index}`, text: entry.text, startMs: entry.startMs, endMs: entry.endMs })),
      narration,
      maxCharsPerLine: input.channel.captions?.maxCharsPerLine ?? 42,
      resolution: input.renderPlan.project.resolution,
    }));

    // Optional AI-assisted analysis never replaces measured evidence.
    if (visionProvider) {
      issues.push(...(await visionIssues(visionProvider, input, narration)));
    }
    if (audioProvider) {
      const extra = await audioProvider.analyze(input.videoPath);
      issues.push(...extra.issues);
    }
  }

  // Enrich every issue with the scene ids it touches (when resolvable).
  const sceneAt = (ms: number) => scenes.find((scene) => ms >= scene.startMs && ms <= scene.endMs)?.sceneId;
  const enriched = issues.map((issue) => {
    const ids = new Set<string>();
    for (const ms of [issue.startMs, issue.endMs, (issue.startMs + issue.endMs) / 2]) {
      const sceneId = sceneAt(ms);
      if (sceneId) ids.add(sceneId);
    }
    return ids.size > 0 && !issue.affectedSceneIds ? { ...issue, affectedSceneIds: [...ids] } : issue;
  });

  const scores = computeScores(enriched);
  const gate = decideGate(enriched, scores, config);
  const revision = buildRevisionDecision(enriched, gate.decision, config, {
    revisionNumber: input.revisionNumber ?? 0,
    previousOverall: input.previousOverall,
    scores,
    gates: gate.gates,
    sceneAt,
  });
  const approval = approvalFor(gate.decision, config);
  const framesAnalyzed = analysis.frameHashes.length;
  const audioAnalyzedMs = analysis.probe.durationMs;
  const silenceRatio = analysis.probe.durationMs > 0 ? analysis.silenceSegments.reduce((sum, s) => sum + s.durationMs, 0) / analysis.probe.durationMs : 0;

  const critique = writeCritique({
    issues: enriched,
    scores,
    expectedDurationMs: input.renderPlan.project.durationMs,
    sceneCount: scenes.length,
    detectedSceneCount: analysis.sceneChangeStats?.editorialBoundaries ?? analysis.sceneChangesSec.length,
    confirmedEditorialCuts: analysis.sceneChangeStats?.editorialBoundaries,
    technicalFrameChanges: analysis.sceneChangeStats?.technicalFrameChanges ?? analysis.sceneChangesSec.length,
    storyBeatChanges: analysis.sceneChangeStats?.storyBeatChanges,
    firstVisualChangeMs: analysis.sceneChangeStats?.confirmedBoundarySec.length
      ? Math.round((analysis.sceneChangeStats.confirmedBoundarySec[0] ?? 0) * 1000)
      : analysis.sceneChangesSec.length > 0
        ? Math.round((analysis.sceneChangesSec[0] ?? 0) * 1000)
        : undefined,
    repeatedFootageCount: analysis.repeatedRanges.filter((range) => range.occurrences > 1).length,
    silenceRatio,
  });

  const reuse = analyzeReuse(analysis, scenes);
  const alignment = narration.map((entry) => ({
    sentenceId: entry.sentenceId,
    text: entry.text,
    startMs: entry.startMs,
    endMs: entry.endMs,
    sceneId: entry.sceneId ?? 'unknown',
    assetRefs: scenes.find((scene) => scene.sceneId === entry.sceneId)?.assetRefs ?? [],
    visualType: 'unknown',
    relevanceScore: entry.sceneId ? relevanceFor(input.visualPlan, entry.sceneId) : null,
  }));

  const report = videoQualityReportSchema.parse({
    schemaVersion: '1.0.0',
    reportId: `vqa-${input.renderPlan.renderPlanId}`,
    videoRef: input.videoPath,
    renderPlanId: input.renderPlan.renderPlanId,
    editPlanId: input.renderPlan.editPlanId,
    timelineId: input.renderPlan.timelineId,
    analyzedAt: new Date().toISOString(),
    decision: gate.decision,
    approval,
    technicalValidity: gate.technicalValidity,
    viewerQuality: gate.viewerQuality,
    gates: gate.gates,
    scores,
    issues: enriched,
    revision,
    revisionHistory: input.revisionHistory ?? [],
    sceneChangeStats: analysis.sceneChangeStats
      ? {
          plannedScenes: analysis.sceneChangeStats.plannedScenes,
          editorialBoundaries: analysis.sceneChangeStats.editorialBoundaries,
          technicalFrameChanges: analysis.sceneChangeStats.technicalFrameChanges,
          missingBoundaries: analysis.sceneChangeStats.missingBoundaries,
          storyBeatChanges: analysis.sceneChangeStats.storyBeatChanges,
          missingStoryBeatBoundaries: analysis.sceneChangeStats.missingStoryBeatBoundaries,
        }
      : {
          plannedScenes: scenes.length,
          editorialBoundaries: 0,
          technicalFrameChanges: analysis.sceneChangesSec.length,
          missingBoundaries: boundariesMs.length,
          storyBeatChanges: 0,
          missingStoryBeatBoundaries: 0,
        },
    reuse: { repeatedAssets: reuse },
    alignment,
    observability: {
      analysisDurationMs: Date.now() - startedAt,
      providers: ['ffmpeg', ...(visionProvider ? [visionProvider.id] : []), ...(audioProvider ? [audioProvider.id] : [])],
      models: [],
      framesAnalyzed,
      audioAnalyzedMs,
      issuesFound: issues.length,
      revisionCount: input.revisionHistory?.length ?? 0,
      finalDecision: gate.decision,
    },
  });

  return { report, critique, technicalChecks };
}

export function canContinueRevision(completedRevisions: number, config: Partial<QaConfig> = {}): boolean {
  return shouldContinueRevision(completedRevisions, qaConfigSchema.parse(config));
}

function technicalIssues(checks: TechnicalCheck[], input: QaInput): QualityIssue[] {
  const issues: QualityIssue[] = [];
  let index = 0;
  for (const check of checks) {
    if (check.passed) continue;
    index += 1;
    const severity: QualityIssue['severity'] = check.name === 'video-stream' || check.name === 'audio-stream' ? 'critical' : check.name === 'resolution' || check.name === 'duration' ? 'high' : 'medium';
    issues.push({
      issueId: `technical-${index}`,
      category: 'technical',
      severity,
      startMs: 0,
      endMs: input.renderPlan.project.durationMs,
      description: `Technical check failed: ${check.name}`,
      evidence: { method: 'ffprobe', detail: check.detail },
      expectedBehavior: `${check.name} must match the approved render expectations`,
      actualBehavior: check.detail,
      source: 'video-qa',
      confidence: 0.97,
      recommendedAction: check.name === 'audio-stream' ? 're-render with the audio track muxed' : 're-render with the correct output settings',
      rootCause: `the render output does not satisfy the ${check.name} expectation`,
      expectedImprovement: `the ${check.name} check passes on re-render`,
    });
  }
  return issues;
}

async function visionIssues(provider: VisionProvider, input: QaInput, narration: Array<{ startMs: number; endMs: number }>): Promise<QualityIssue[]> {
  try {
    const sampleTimes = narration.slice(0, 8).map((entry) => Math.round((entry.startMs + entry.endMs) / 2));
    const vision = await provider.analyzeFrames(input.videoPath, sampleTimes);
    return vision.observations.map((observation, index) => ({
      issueId: `vision-${index}`,
      category: 'narration' as const,
      severity: 'low' as const,
      startMs: observation.startMs,
      endMs: observation.endMs,
      description: observation.description,
      evidence: { method: 'vision-provider', detail: provider.id },
      expectedBehavior: 'the frame content should match the narration',
      actualBehavior: observation.description,
      source: 'vision-llm',
      confidence: observation.confidence,
      recommendedAction: 'review the affected scene in the visual plan',
    }));
  } catch {
    throw new QaProviderUnavailableError(provider.id);
  }
}
