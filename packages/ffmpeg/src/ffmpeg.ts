import { spawn } from 'node:child_process';
import type { RenderError } from '@cineflow/shared';

/**
 * FFmpeg adapter. Builds argv arrays (never shell strings), validates every
 * argument, captures stdout/stderr, tracks encode progress, and returns
 * structured errors. No user or LLM supplied text ever reaches the command
 * line unvalidated.
 */

export interface FfmpegProgress {
  /** 0..1 when a duration is known. */
  ratio: number;
  /** Current output time in seconds. */
  timeSeconds: number;
}

export interface RunFfmpegOptions {
  binary?: string;
  signal?: AbortSignal;
  onProgress?: (progress: FfmpegProgress) => void;
  /** Expected duration in seconds, used to compute the progress ratio. */
  durationSeconds?: number;
}

export interface FfmpegResult {
  exitCode: number;
  stderr: string;
  stdout: string;
}

/** Validate an argv element: no NUL or line breaks (spawn is argv-based, no
 *  shell is involved, so shell metacharacters are inert as argv elements).
 *  The injection surface is the shell; we never create one. */
export function validateArg(value: string, role: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`ffmpeg argument validation failed: ${role} must be a non-empty string`);
  }
  if (/[\x00\r\n]/.test(value)) {
    throw new Error(`ffmpeg argument validation failed: ${role} contains control characters`);
  }
  return value;
}

/** Build a validated argv for ffmpeg. Every element is checked. Both bare
 *  strings and arrays of strings are accepted so callers can spread dynamic
 *  input lists into the command. */
export function buildArgs(parts: ReadonlyArray<string | string[]>): string[] {
  const args: string[] = [];
  for (const part of parts) {
    if (typeof part === 'string') {
      args.push(validateArg(part, `argument ${args.length}`));
    } else {
      for (const value of part) {
        args.push(validateArg(value, `argument ${args.length}`));
      }
    }
  }
  return args;
}

const PROGRESS_RE = /out_time_ms=(\d+)|out_time=(\d+):(\d+):(\d+\.\d+)|time=(\d+):(\d+):(\d+\.\d+)/;

export function runFfmpeg(input: string[], options: RunFfmpegOptions = {}): Promise<FfmpegResult> {
  const binary = options.binary ?? 'ffmpeg';
  return new Promise((resolve, reject) => {
    const child = spawn(binary, input, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    let stdout = '';

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
      if (options.onProgress) {
        const match = chunk.toString().match(PROGRESS_RE);
        if (match) {
          let timeSeconds: number | undefined;
          if (match[1]) {
            timeSeconds = Number(match[1]) / 1_000_000;
          } else {
            const hours = match[2] ?? match[5];
            const minutes = match[3] ?? match[6];
            const seconds = match[4] ?? match[7];
            if (hours !== undefined && minutes !== undefined && seconds !== undefined) {
              timeSeconds = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
            }
          }
          if (timeSeconds !== undefined && Number.isFinite(timeSeconds)) {
            const ratio = options.durationSeconds && options.durationSeconds > 0 ? Math.min(1, timeSeconds / options.durationSeconds) : 0;
            options.onProgress({ timeSeconds, ratio });
          }
        }
      }
    });

    child.on('error', (error) => {
      reject(error);
    });
    child.on('close', (code) => {
      resolve({ exitCode: code ?? -1, stderr, stdout });
    });

    options.signal?.addEventListener(
      'abort',
      () => {
        child.kill('SIGTERM');
        reject(new Error('ffmpeg aborted'));
      },
      { once: true },
    );
  });
}

/** Structured render error factory. */
export function renderError(
  code: string,
  stage: RenderError['stage'],
  message: string,
  options: { provider?: string; asset?: string; command?: string; recoverable?: boolean; retryable?: boolean } = {},
): RenderError {
  return {
    code,
    stage,
    provider: options.provider ?? 'ffmpeg',
    asset: options.asset,
    command: options.command,
    recoverable: options.recoverable ?? true,
    retryable: options.retryable ?? false,
    message,
  };
}

/** Run ffmpeg and normalize failures into a structured RenderError. */
export async function runFfmpegOrThrow(
  input: string[],
  options: RunFfmpegOptions & { stage: RenderError['stage']; code: string; context?: string },
): Promise<FfmpegResult> {
  const result = await runFfmpeg(input, options);
  if (result.exitCode !== 0) {
    const tail = result.stderr.trim().split('\n').slice(-4).join(' ');
    throw renderError(options.code, options.stage, `${options.context ?? 'ffmpeg command failed'}: ${tail}`, {
      command: input.join(' '),
      retryable: false,
    });
  }
  return result;
}

/** Probe media file metadata with ffprobe (JSON output). */
export async function probeMedia(path: string, binary = 'ffprobe'): Promise<Record<string, unknown>> {
  const args = ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', validateArg(path, 'probe path')];
  const result = await new Promise<FfmpegResult>((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    let stdout = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ exitCode: code ?? -1, stderr, stdout }));
  });
  if (result.exitCode !== 0) {
    throw renderError('PROBE_FAILED', 'media-preparation', `ffprobe failed for ${path}: ${result.stderr.slice(0, 300)}`, {
      asset: path,
      retryable: false,
    });
  }
  return JSON.parse(result.stdout) as Record<string, unknown>;
}
