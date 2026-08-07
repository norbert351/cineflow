import type { RenderError } from '@cineflow/shared';

/**
 * Render job state machine. States: queued → preparing → rendering →
 * finalizing → validating → completed | failed | cancelled. Progress is
 * exposed as deterministic stage labels with a 0..1 ratio.
 */

export type RenderJobState = 'queued' | 'preparing' | 'rendering' | 'finalizing' | 'validating' | 'completed' | 'failed' | 'cancelled';

export interface RenderProgress {
  state: RenderJobState;
  /** Deterministic stage label, e.g. "Preparing assets 10%". */
  label: string;
  /** 0..1 overall ratio. */
  ratio: number;
}

export interface RenderJobOptions {
  onProgress?: (progress: RenderProgress) => void;
  signal?: AbortSignal;
}

const STATE_RATIO: Record<RenderJobState, number> = {
  queued: 0,
  preparing: 0.1,
  rendering: 0.6,
  finalizing: 0.9,
  validating: 1,
  completed: 1,
  failed: 1,
  cancelled: 1,
};

export class RenderJob {
  state: RenderJobState = 'queued';
  startedAt: number | null = null;
  finishedAt: number | null = null;
  error: RenderError | null = null;
  private readonly onProgress?: (progress: RenderProgress) => void;
  private readonly signal?: AbortSignal;

  constructor(options: RenderJobOptions = {}) {
    this.onProgress = options.onProgress;
    this.signal = options.signal;
  }

  private transition(state: RenderJobState, label?: string): void {
    this.state = state;
    this.onProgress?.({ state, label: label ?? state, ratio: STATE_RATIO[state] });
  }

  mark(state: RenderJobState, label?: string): void {
    if (state === 'queued') this.startedAt = Date.now();
    if (state === 'completed' || state === 'failed' || state === 'cancelled') this.finishedAt = Date.now();
    this.transition(state, label);
  }

  isCancelled(): boolean {
    return this.signal?.aborted ?? false;
  }

  assertNotCancelled(): void {
    if (this.isCancelled()) {
      this.mark('cancelled', 'Cancelled');
      throw new Error('render cancelled');
    }
  }

  fail(error: RenderError): void {
    this.error = error;
    this.finishedAt = Date.now();
    this.transition('failed', `${error.code}: ${error.message.slice(0, 80)}`);
  }

  durationMs(): number | null {
    if (this.startedAt === null) return null;
    return (this.finishedAt ?? Date.now()) - this.startedAt;
  }
}

export const RENDER_PROGRESS_STAGES = [
  { state: 'queued' as const, label: 'Queued', ratio: 0 },
  { state: 'preparing' as const, label: 'Preparing assets 10%', ratio: 0.1 },
  { state: 'rendering' as const, label: 'Rendering 60%', ratio: 0.6 },
  { state: 'finalizing' as const, label: 'Finalizing 90%', ratio: 0.9 },
  { state: 'validating' as const, label: 'Validating 100%', ratio: 1 },
];
