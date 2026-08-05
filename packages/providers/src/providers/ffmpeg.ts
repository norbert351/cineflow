import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { ProviderBase } from '../base.js';
import type { RenderProvider, RenderRequest, RenderResult } from '../families.js';
import type { ProviderOptions } from '../types.js';

/**
 * FFmpeg render provider. Deterministic executor: transcode, concat, encode.
 * This provider wraps the ffmpeg binary; no creative decisions here.
 */
export class FfmpegProvider extends ProviderBase implements RenderProvider {
  readonly id = 'ffmpeg' as const;
  readonly capabilities = ['render'] as const;

  constructor(
    private readonly binaryPath = 'ffmpeg',
    options: ProviderOptions = {},
  ) {
    super({ ...options, maxAttempts: 1 });
  }

  /** Transcode an input file to an output container/codec preset. */
  async render(request: RenderRequest): Promise<RenderResult> {
    return this.run(async (signal) => {
      const args = [
        '-y',
        '-i',
        request.manifestPath,
        '-c:v',
        'libx264',
        '-preset',
        'fast',
        '-crf',
        '20',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-pix_fmt',
        'yuv420p',
        ...(request.width ? ['-vf', `scale=${request.width}:${request.height ?? -2}`] : []),
        request.outputPath,
      ];
      await runProcess(this.binaryPath, args, signal);
      const info = await stat(request.outputPath);
      return { outputPath: request.outputPath, sizeBytes: info.size };
    });
  }
}

/** Spawn a process, reject on non-zero exit, abort on signal. */
export function runProcess(binary: string, args: string[], signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      reject(error);
    });
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`${binary} exited ${code}: ${stderr.slice(0, 500)}`));
      }
    });
    signal?.addEventListener('abort', () => {
      child.kill('SIGTERM');
      reject(new DOMException('aborted', 'AbortError'));
    });
  });
}
