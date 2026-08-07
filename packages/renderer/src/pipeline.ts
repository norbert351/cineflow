import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChannelConfig, EditPlan, RenderError, RenderManifest, RenderPlan, TimelinePlan } from '@cineflow/shared';
import { renderManifestSchema } from '@cineflow/shared';
import { buildArgs, renderError, runFfmpegOrThrow } from '@cineflow/ffmpeg';
import { compileRenderPlan } from '@cineflow/render-plan';
import { FsProcessingCache, scaleMedia, trimMedia } from '@cineflow/media-processing';
import { mixAudio } from '@cineflow/audio-renderer';
import { renderCaptions } from '@cineflow/caption-renderer';
import { renderGraphics } from '@cineflow/graphics-renderer';
import { detectBlackFrames, validateRender } from '@cineflow/render-validation';
import { renderWithRemotion } from '@cineflow/remotion';
import { RenderJob } from './job.js';

/**
 * The render pipeline. Approved EditPlan → RenderPlan → prepared segments →
 * composition → encode → validate → RenderManifest. The renderer executes
 * only; every creative decision came from the EditPlan upstream.
 */

export interface RenderPipelineInput {
  editPlan: EditPlan;
  timelinePlan: TimelinePlan;
  channel: ChannelConfig;
  /** assetRef → local file path. */
  assets: Record<string, string>;
  /** audio key (vo:<sceneId> | music:<id> | sfx:<id> | ambient:<sceneId>) → path. */
  audioAssets: Record<string, string>;
  config?: Partial<RenderConfig>;
  provider?: 'ffmpeg' | 'remotion';
  workDir: string;
  outputPath: string;
  job?: RenderJob;
}

export interface RenderConfig {
  aspectRatio: '16:9' | '9:16' | '1:1';
  fps: 24 | 25 | 30 | 60;
  format: 'mp4' | 'webm' | 'mov';
  videoCodec: 'h264' | 'h265' | 'vp9';
  audioCodec: 'aac' | 'opus';
  crf: number;
  preset: string;
  renderVersion: string;
  providerVersion: string;
}

const RESOLUTIONS: Record<RenderConfig['aspectRatio'], { width: number; height: number }> = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
};

const DEFAULT_CONFIG: RenderConfig = {
  aspectRatio: '16:9',
  fps: 30,
  format: 'mp4',
  videoCodec: 'h264',
  audioCodec: 'aac',
  crf: 20,
  preset: 'veryfast',
  renderVersion: '11.0.0',
  providerVersion: '6.1.1',
};

/** Resolve every asset reference. Missing assets fail the render. */
function resolveAssets(plan: RenderPlan, assets: Record<string, string>, audioAssets: Record<string, string>): Map<string, string> {
  const resolved = new Map<string, string>();
  for (const track of plan.videoTracks) {
    if (!track.assetRef) continue;
    const path = assets[track.assetRef];
    if (!path) {
      throw renderError('ASSET_MISSING', 'media-preparation', `asset ${track.assetRef} (track ${track.id}) is missing from the asset set`, { asset: track.assetRef, recoverable: false, retryable: false });
    }
    if (!existsSync(path)) {
      throw renderError('ASSET_UNREADABLE', 'media-preparation', `asset ${track.assetRef} does not exist at ${path}`, { asset: track.assetRef, recoverable: false, retryable: false });
    }
    resolved.set(track.id, path);
  }
  for (const track of plan.audioTracks) {
    if (!track.assetRef || track.silenceMs) continue;
    const path = audioAssets[track.assetRef];
    if (!path) {
      throw renderError('ASSET_MISSING', 'media-preparation', `audio asset ${track.assetRef} (track ${track.id}) is missing`, { asset: track.assetRef, recoverable: false, retryable: false });
    }
    resolved.set(track.id, path);
  }
  return resolved;
}

function buildTimelineFilter(plan: RenderPlan, segments: string[], workDir: string, overlays: string[] = []): { filter: string; inputs: string[] } {
  const overlayChain = overlays.length > 0 ? `,${overlays.join(',')}` : '';
  const inputs: string[] = [];
  const labels: string[] = [];
  segments.forEach((segment, index) => {
    inputs.push('-i', segment);
    labels.push(`[${index}:v]`);
  });
  if (labels.length === 1) {
    return { filter: `${labels[0]}format=yuv420p[vout]`, inputs };
  }
  // Chain xfade for non-hard-cut transitions; otherwise concat.
  const hasTransition = plan.transitions.some((t) => t.type !== 'hard-cut');
  if (!hasTransition) {
    const list = join(workDir, 'concat.txt');
    writeFileSync(list, segments.map((s) => `file '${s.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
    return { filter: '', inputs: ['-f', 'concat', '-safe', '0', '-i', list] };
  }
  let offset = 0;
  const parts: string[] = [];
  let prev = 'v0';
  let chain = `${labels[0]}setsar=1[v0]`;
  parts.push(chain);
  segments.slice(1).forEach((_segment, index) => {
    const fromLabel = prev;
    const toIndex = index + 1;
    const transition = plan.transitions[index];
    const durationSec = (transition?.durationMs ?? 0) / 1000;
    offset += probeDuration(segments[index] as string) - durationSec;
    const type = transition && transition.type !== 'hard-cut' ? 'fade' : 'fade';
    chain = `[${fromLabel}][${toIndex}:v]xfade=transition=${type}:duration=${durationSec.toFixed(3)}:offset=${offset.toFixed(3)}[v${toIndex}]`;
    parts.push(chain);
    prev = `v${toIndex}`;
  });
  parts.push(`[${prev}]format=yuv420p${overlayChain}[vout]`);
  return { filter: parts.join(';'), inputs };
}

function probeDuration(path: string): number {
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], { encoding: 'utf8' });
    return Number(out.trim() || 0);
  } catch {
    return 0;
  }
}

async function prepareSegments(
  plan: RenderPlan,
  resolved: Map<string, string>,
  workDir: string,
  cache: FsProcessingCache,
  job: RenderJob,
): Promise<string[]> {
  const segments: string[] = [];
  const { width, height } = plan.project.resolution;
  for (const track of plan.videoTracks) {
    job.assertNotCancelled();
    const source = resolved.get(track.id);
    if (!source) continue;
    const durationMs = track.endMs - track.startMs;
    const trimmed = await trimMedia(source, workDir, { sourceInMs: track.sourceInMs ?? 0, durationMs }, cache);
    const scaled = await scaleMedia(trimmed.output, workDir, { width, height }, cache);
    segments.push(scaled.output);
  }
  return segments;
}

export interface RenderPlanExecutionInput {
  plan: RenderPlan;
  assets: Record<string, string>;
  audioAssets: Record<string, string>;
  config?: Partial<RenderConfig>;
  provider?: 'ffmpeg' | 'remotion';
  workDir: string;
  outputPath: string;
  job?: RenderJob;
}

export async function renderRenderPlan(input: RenderPlanExecutionInput): Promise<RenderManifest> {
  const plan = input.plan;
  const job = input.job ?? new RenderJob();
  job.mark('preparing', 'Preparing assets 10%');
  mkdirSync(input.workDir, { recursive: true });
  try {
  const job = input.job ?? new RenderJob();
  const config: RenderConfig = { ...DEFAULT_CONFIG, ...input.config, aspectRatio: input.config?.aspectRatio ?? DEFAULT_CONFIG.aspectRatio };
  const resolution = RESOLUTIONS[config.aspectRatio];
  job.mark('rendering', 'Rendering 60%');

    // 2. Resolve assets (fail on missing).
    job.assertNotCancelled();
    const resolved = resolveAssets(plan, input.assets, input.audioAssets);

    // 3. Prepare media (cached).
    job.assertNotCancelled();
    const cache = new FsProcessingCache(join(input.workDir, 'cache'));
    const segments = await prepareSegments(plan, resolved, input.workDir, cache, job);

    // 4. Audio mix.
    const audioTracks = plan.audioTracks.map((track) => ({
      ...track,
      sourcePath: track.assetRef ? input.audioAssets[track.assetRef] : track.sourcePath,
    }));
    const mix = await mixAudio({ ...plan, audioTracks }, join(input.workDir, 'audio'), { signal: input.job?.isCancelled() ? new AbortController().signal : undefined });

    // 5. Captions + graphics overlays.
    const assPath = join(input.workDir, 'captions.ass');
    const captions = (plan.captions?.enabled ?? false) && (plan.captions?.entries.length ?? 0) > 0
      ? renderCaptions(plan.captions!.entries, plan.captions!.style ?? { position: 'bottom-center', fontFamily: 'Inter', fontSize: 44, fontWeight: 600, color: '#ffffff', highlightColor: '#ff00ff', backgroundOpacity: 0.5, safeZone: 'tv' }, resolution.width, resolution.height, assPath)
      : null;
    const graphics = renderGraphics(plan.graphics, resolution.width, resolution.height, join(input.workDir, 'graphics'));

    // 6. Render with the chosen provider.
    job.assertNotCancelled();
    let renderedPath = input.outputPath;
    if (input.provider === 'remotion') {
      const result = await renderWithRemotion(plan, {
        entryDir: join(input.workDir, 'remotion-entry'),
        onProgress: (_frame, total) => job.mark('rendering', `Rendering 60% (${_frame}/${total} frames)`),
      });
      renderedPath = result.outputPath;
    } else {
      const vf: string[] = [];
      if (captions) vf.push(captions.filter);
      if (graphics.drawtextFilters.length > 0) vf.push(graphics.drawtextFilters.join(','));
      const timeline = buildTimelineFilter(plan, segments, input.workDir, vf);
      const audioInputIndex = timeline.inputs.filter((value) => value === '-i').length;
      const args = buildArgs([
        ['-y'],
        ...timeline.inputs,
        ...(audioTracks.length > 0 ? ['-i', mix.path] : []),
        ...(timeline.filter ? ['-filter_complex', timeline.filter] : []),
        ...(!timeline.filter && vf.length > 0 ? ['-vf', vf.join(',')] : []),
        [...(timeline.filter ? ['-map', '[vout]'] : ['-map', '0:v']), ...(audioTracks.length > 0 ? ['-map', `${audioInputIndex}:a?`] : [])],
        ['-r', String(config.fps), '-c:v', 'libx264', '-preset', config.preset, '-crf', String(config.crf), '-pix_fmt', 'yuv420p'],
        ...(audioTracks.length > 0 ? ['-c:a', 'aac', '-b:a', '192k'] : ['-an']),
        ['-movflags', '+faststart', renderedPath],
      ]);
      await runFfmpegOrThrow(args, { stage: 'encode', code: 'ENCODE_FAILED', context: 'final render', signal: input.job?.isCancelled() ? new AbortController().signal : undefined });
    }

    // 7. Finalize + validate.
    job.mark('finalizing', 'Finalizing 90%');
    if (!existsSync(renderedPath)) {
      throw renderError('OUTPUT_MISSING', 'finalize', `renderer produced no output at ${renderedPath}`, { recoverable: false, retryable: false });
    }
    job.mark('validating', 'Validating 100%');
    const report = await validateRender(renderedPath, {
      expectedDurationMs: plan.project.durationMs,
      expectedResolution: resolution,
      expectedFps: config.fps,
      requireAudio: audioTracks.length > 0,
      durationToleranceMs: Math.max(500, plan.project.durationMs * 0.05),
    });
    const blackFrames = await detectBlackFrames(renderedPath, { sampleFrames: 4 });

    const manifest: RenderManifest = {
      schemaVersion: '1.0.0',
      renderPlanId: plan.renderPlanId,
      editPlanId: plan.editPlanId,
      timelineId: plan.timelineId,
      artifact: {
        path: renderedPath,
        sizeBytes: statSync(renderedPath).size,
        durationMs: plan.project.durationMs,
        resolution,
        fps: config.fps,
        videoCodec: config.videoCodec,
        audioStreams: audioTracks.length > 0 ? [{ codec: config.audioCodec, channels: 2, sampleRate: 48000 }] : [],
        hasAudio: audioTracks.length > 0,
      },
      provider: { id: input.provider ?? 'ffmpeg', version: config.providerVersion, ffmpegVersion: input.provider === 'ffmpeg' ? '6.1.1' : undefined },
      render: { version: config.renderVersion, durationMs: job.durationMs() ?? 0, startedAt: new Date(job.startedAt ?? Date.now()).toISOString(), finishedAt: new Date(job.finishedAt ?? Date.now()).toISOString() },
      validation: {
        passed: report.passed && blackFrames === 0,
        checks: report.checks,
        checksums: report.checksums,
        blackFrames,
        corruptedFrames: report.corruptedFrames,
        clippedSamples: report.clippedSamples,
      },
      reproducibility: {
        editPlanHash: plan.hashes.editPlanHash,
        renderPlanHash: (plan.hashes as { renderPlanHash?: string }).renderPlanHash ?? hashFile(input.workDir),
        assetHashes: Object.fromEntries([...resolved.entries()].map(([id, path]) => [id, hashFile(path)])),
        configurationHash: plan.hashes.configHash,
        timestamp: new Date().toISOString(),
      },
    };

    const parsed = renderManifestSchema.parse(manifest);
    if (!report.passed) {
      job.fail(renderError('VALIDATION_FAILED', 'validation', `render validation failed: ${report.checks.filter((c) => !c.passed).map((c) => c.name + '=' + c.detail).join(', ')}`, { recoverable: false, retryable: false }));
      throw new Error('render validation failed');
    }
    job.mark('completed', 'Completed');
    return parsed;
  } catch (error) {
    if (error instanceof Error && error.message === 'render cancelled') {
      job.mark('cancelled', 'Cancelled');
      throw error;
    }
    const structured: RenderError = error && typeof error === 'object' && 'code' in error && 'stage' in error
      ? (error as RenderError)
      : renderError('RENDER_FAILED', 'encode', error instanceof Error ? error.message : String(error), { recoverable: false, retryable: false });
    job.fail(structured);
    throw structured;
  }
}

function hashFile(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export async function executeRender(input: RenderPipelineInput): Promise<RenderManifest> {
  const job = input.job ?? new RenderJob();
  job.mark('preparing', 'Preparing assets 10%');
  const config: RenderConfig = { ...DEFAULT_CONFIG, ...input.config, aspectRatio: input.config?.aspectRatio ?? DEFAULT_CONFIG.aspectRatio };
  const resolution = RESOLUTIONS[config.aspectRatio];
  mkdirSync(input.workDir, { recursive: true });
  void resolution;

  // 1. Compile the RenderPlan (deterministic).
  job.assertNotCancelled();
  const plan: RenderPlan = compileRenderPlan({
    editPlan: input.editPlan,
    timelinePlan: input.timelinePlan,
    channel: input.channel,
    assetPaths: input.assets,
    audioPaths: input.audioAssets,
    config: {
      aspectRatio: config.aspectRatio,
      fps: config.fps,
      format: config.format,
      videoCodec: config.videoCodec,
      audioCodec: config.audioCodec,
      quality: { crf: config.crf, preset: config.preset },
      provider: input.provider ?? 'ffmpeg',
      providerVersion: config.providerVersion,
    },
  });

  return renderRenderPlan({
    plan,
    assets: input.assets,
    audioAssets: input.audioAssets,
    config: input.config,
    provider: input.provider,
    workDir: input.workDir,
    outputPath: input.outputPath,
    job,
  });
}
