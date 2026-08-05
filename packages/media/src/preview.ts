import { spawn } from 'node:child_process';
import { mkdir, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface PreviewOptions {
  /** Output path for the preview file. */
  outputPath: string;
  /** For video: timestamp in ms to grab. Default 0. */
  atMs?: number;
  /** Width for the preview. Height derived to keep aspect. */
  width?: number;
  /** JPEG quality 1..31, lower is better. Default 2. */
  quality?: number;
}

/**
 * Thumbnail/preview extraction via ffmpeg. Videos get a frame grab, images
 * get a scaled JPEG. Deterministic, no creative choices.
 */
export async function extractPreview(inputPath: string, options: PreviewOptions, ffmpegBinary = 'ffmpeg'): Promise<{ outputPath: string; sizeBytes: number }> {
  await mkdir(dirname(options.outputPath), { recursive: true });
  const scale = options.width ? `scale=${options.width}:-2` : 'scale=-2:-2';
  const args = [
    '-y',
    '-i',
    inputPath,
    '-frames:v',
    '1',
    '-vf',
    `${scale},format=yuvj420p`,
    '-q:v',
    String(options.quality ?? 2),
    ...(options.atMs ? ['-ss', String(options.atMs / 1000)] : []),
    options.outputPath,
  ];
  await runFfmpeg(ffmpegBinary, args);
  const info = await stat(options.outputPath);
  return { outputPath: options.outputPath, sizeBytes: info.size };
}

export function runFfmpeg(binary: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(0, 500)}`));
    });
  });
}
