import type { MediaItem } from '@cineflow/shared';
import type { MediaMetadata, MediaProbe } from '@cineflow/media';
import type { Tool, ToolContext } from '../types.js';

export interface ExtractMetadataInput {
  /** Storage key of the asset to probe. */
  key: string;
}

export interface ExtractMetadataOutput {
  key: string;
  metadata: MediaMetadata;
}

/**
 * ExtractMetadata: probe a stored asset for resolution, duration, codec,
 * frame rate. Uses the platform prober; callers never shell out themselves.
 */
export class ExtractMetadataTool implements Tool<ExtractMetadataInput, ExtractMetadataOutput> {
  readonly id = 'extract-metadata' as const;
  readonly description = 'extract technical metadata from a stored asset';

  constructor(
    private readonly probe: MediaProbe,
    private readonly resolve: (key: string) => string,
  ) {}

  async execute(input: ExtractMetadataInput, _context: ToolContext): Promise<ExtractMetadataOutput> {
    const metadata = await this.probe.probe(this.resolve(input.key));
    return { key: input.key, metadata };
  }
}

export type { MediaItem };
