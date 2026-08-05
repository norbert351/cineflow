import type { ProviderCapability, ProviderId } from '@cineflow/shared';
import type { Provider } from './types.js';

/**
 * Registry of every registered provider. Tools resolve providers by
 * capability and never import concrete classes. Adding a provider means
 * registering it here once; agents and tools stay unchanged.
 */
export class ProviderRegistry {
  private readonly providers = new Map<ProviderId, Provider>();

  register(provider: Provider): void {
    if (this.providers.has(provider.id)) {
      throw new Error(`provider ${provider.id} is already registered`);
    }
    this.providers.set(provider.id, provider);
  }

  get(id: ProviderId): Provider {
    const provider = this.providers.get(id);
    if (!provider) {
      throw new Error(`provider ${id} is not registered`);
    }
    return provider;
  }

  tryGet(id: ProviderId): Provider | undefined {
    return this.providers.get(id);
  }

  /** All providers that expose at least one of the requested capabilities. */
  byCapability(...capabilities: ProviderCapability[]): Provider[] {
    const wanted = new Set(capabilities);
    return [...this.providers.values()].filter((provider) =>
      provider.capabilities.some((capability) => wanted.has(capability)),
    );
  }

  has(id: ProviderId): boolean {
    return this.providers.has(id);
  }

  ids(): ProviderId[] {
    return [...this.providers.keys()];
  }
}
