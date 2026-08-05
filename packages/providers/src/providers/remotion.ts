import { ProviderBase } from '../base.js';
import { failure } from '../errors.js';
import type { RenderProvider, RenderRequest, RenderResult } from '../families.js';
import type { ProviderOptions } from '../types.js';
/**
 * Remotion render provider. Deterministic executor: bundles a composition
 * and renders frames via the Remotion renderer. Thin wrapper; the actual
 * render pipeline (packages/rendering) owns presets.
 */
export class RemotionProvider extends ProviderBase implements RenderProvider {
  readonly id = 'remotion' as const;
  readonly capabilities = ['render'] as const;

  constructor(
    private readonly entryPoint: string,
    options: ProviderOptions = {},
  ) {
    super({ ...options, maxAttempts: 1 });
  }

  async render(_request: RenderRequest): Promise<RenderResult> {
    return this.run(async () => {
      // Deferred to packages/rendering in Phase 7. The provider contract is
      // stable now so the executor can be swapped without touching callers.
      throw failure(
        this.id,
        'not_implemented',
        'remotion rendering lands with packages/rendering in Phase 7',
        false,
        'use the ffmpeg provider or wait for Phase 7',
      );
    });
  }
}
