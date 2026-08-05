import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import type { Tool, ToolContext } from '../types.js';

export interface CompressVideoInput {
  inputPath: string;
  outputPath: string;
  /** Target CRF 0..51, lower is better quality. Default 23. */
  crf?: number;
  /** Target width; height derived to keep aspect. */
  width?: number;
}

export interface CompressVideoOutput {
  outputPath: string;
  sizeBytes: number;
}

/**
 * CompressVideo: deterministic transcode via ffmpeg. No creative choices,
 * just a quality-preserving re-encode for delivery.
 */
export class CompressVideoTool implements Tool<CompressVideoInput, CompressVideoOutput> {
  readonly id = 'compress-video' as const;
  readonly description = 'compress a video file for delivery';

  constructor(private readonly ffmpegBinary = 'ffmpeg') {}

  async execute(input: CompressVideoInput, _context: ToolContext): Promise<CompressVideoOutput> {
    const args = [
      '-y',
      '-i',
      input.inputPath,
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-crf',
      String(input.crf ?? 23),
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      ...(input.width ? ['-vf', `scale=${input.width}:-2`] : []),
      input.outputPath,
    ];
    await new Promise<void>((resolve, reject) => {
      const child = spawn(this.ffmpegBinary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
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
    const info = await stat(input.outputPath);
    return { outputPath: input.outputPath, sizeBytes: info.size };
  }
}
