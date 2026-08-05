import type { StorageDriver } from '@cineflow/storage';
import type { Tool, ToolContext } from '../types.js';

export interface UploadAssetInput {
  key: string;
  body: Uint8Array;
  contentType?: string;
}

export interface UploadAssetOutput {
  key: string;
  bytes: number;
}

/**
 * UploadAsset: write bytes to platform storage under a caller-chosen key.
 * The storage backend is interchangeable; callers never know which one.
 */
export class UploadAssetTool implements Tool<UploadAssetInput, UploadAssetOutput> {
  readonly id = 'upload-asset' as const;
  readonly description = 'upload bytes to platform storage';

  constructor(private readonly storage: StorageDriver) {}

  async execute(input: UploadAssetInput, _context: ToolContext): Promise<UploadAssetOutput> {
    await this.storage.put(input.key, input.body, { contentType: input.contentType });
    return { key: input.key, bytes: input.body.length };
  }
}
