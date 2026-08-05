import { stat } from 'node:fs/promises';
import { ProviderBase } from '../base.js';
import type { RenderProvider, RenderRequest, RenderResult } from '../families.js';
import type { ProviderOptions } from '../types.js';
import { runProcess } from './ffmpeg.js';

/**
 * HyperFrames render provider. Renders deterministic HTML/CSS compositions
 * to MP4 via the hyperframes CLI. Requirements: Node.js 22+, FFmpeg.
 * manifestPath is the composition directory (where index.html lives).
 */
export class HyperframesProvider extends ProviderBase implements RenderProvider {
  readonly id = 'hyperframes' as const;
  readonly capabilities = ['render'] as const;

  constructor(
    private readonly binaryPath = 'hyperframes',
    options: ProviderOptions = {},
  ) {
    super({ ...options, maxAttempts: 1 });
  }

  async render(request: RenderRequest): Promise<RenderResult> {
    return this.run(async (signal) => {
      const args = ['render', request.manifestPath, '-o', request.outputPath];
      if (request.fps !== undefined) {
        args.push('--fps', String(request.fps));
      }
      await runProcess(this.binaryPath, args, signal);
      const info = await stat(request.outputPath);
      return { outputPath: request.outputPath, sizeBytes: info.size };
    });
  }
}
