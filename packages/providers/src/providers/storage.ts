import type { StorageDriver } from '@cineflow/storage';
import { ProviderBase } from '../base.js';
import type { ProviderOptions } from '../types.js';

/**
 * Storage providers adapt a StorageDriver to the Provider interface so the
 * registry can expose r2, s3, and local uniformly. Health delegates to the
 * driver: a driver exists and responds, so the provider is healthy.
 */
export class StorageProvider extends ProviderBase {
  readonly id: 'r2' | 's3' | 'local';
  readonly capabilities = ['storage'] as const;

  constructor(
    id: 'r2' | 's3' | 'local',
    private readonly driver: StorageDriver,
    options: ProviderOptions = {},
  ) {
    super({ ...options, maxAttempts: 1 });
    this.id = id;
  }

  getDriver(): StorageDriver {
    return this.driver;
  }

  override async health() {
    const base = await super.health();
    // Probe the driver by listing the root prefix. A healthy backend returns
    // an array even when empty.
    try {
      await this.driver.list('');
      return { ...base, healthy: true, detail: 'storage reachable' };
    } catch (error) {
      return {
        ...base,
        healthy: false,
        detail: `storage unreachable: ${(error as Error).message}`,
      };
    }
  }
}
