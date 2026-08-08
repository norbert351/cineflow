import { createHash } from 'node:crypto';
import type { PlatformConfig, PlatformVideoStatus, PublishingProvider, UploadHandle } from '@cineflow/platforms';
import { AMBIGUOUS_UPLOAD_STATES, publishErrorSchema, type PublishError, type PublishingPackage } from '@cineflow/shared';

/**
 * Upload lifecycle (Phase 13). Tracks upload state, supports safe retries and
 * idempotency. The golden rule: when the upload state is ambiguous, VERIFY
 * with the provider BEFORE retrying, so an upload that actually succeeded is
 * never started twice (no duplicate publications).
 */

export type UploadPhase = 'NEW' | 'STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED' | 'VERIFIED';

export interface UploadSession {
  uploadId: string;
  publicationId: string;
  provider: string;
  phase: UploadPhase;
  bytesUploaded: number;
  totalBytes: number;
  progress: number;
  retries: number;
  attempts: number;
  status?: string;
  videoId?: string;
  resumeUrl?: string;
  error?: PublishError;
  createdAt: string;
  updatedAt: string;
}

export interface UploadStore {
  save(session: UploadSession): Promise<void>;
  get(uploadId: string): Promise<UploadSession | undefined>;
}

export class InMemoryUploadStore implements UploadStore {
  private readonly sessions = new Map<string, UploadSession>();
  async save(session: UploadSession): Promise<void> {
    this.sessions.set(session.uploadId, { ...session });
  }
  async get(uploadId: string): Promise<UploadSession | undefined> {
    const session = this.sessions.get(uploadId);
    return session ? { ...session } : undefined;
  }
}

/** Deterministic idempotency key: same video + package + platform always map to one upload. */
export function idempotencyKeyFor(pkg: PublishingPackage, videoPath: string): string {
  const hash = createHash('sha256').update(`${pkg.packageId}|${pkg.platform}|${videoPath}`).digest('hex').slice(0, 24);
  return `up-${pkg.productionId}-${hash}`;
}

export interface RetryPolicy {
  maxRetries: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = { maxRetries: 2 };

export function shouldRetry(error: PublishError, policy: RetryPolicy = DEFAULT_RETRY_POLICY): boolean {
  return error.retryable && error.attempt <= policy.maxRetries;
}

export interface UploadDependencies {
  provider: PublishingProvider;
  config: PlatformConfig;
  store: UploadStore;
  policy?: RetryPolicy;
  /** Deterministic upload id (defaults to the idempotency key). */
  uploadIdFor?: (pkg: PublishingPackage, videoPath: string) => string;
}

export class UploadManager {
  private readonly deps: UploadDependencies;

  constructor(deps: UploadDependencies) {
    this.deps = deps;
  }

  async start(pkg: PublishingPackage, videoPath: string, totalBytes: number): Promise<UploadSession> {
    const uploadId = (this.deps.uploadIdFor ?? idempotencyKeyFor)(pkg, videoPath);
    const existing = await this.deps.store.get(uploadId);
    if (existing && (existing.phase === 'COMPLETED' || existing.phase === 'VERIFIED')) {
      // Idempotent replay: the upload already finished.
      return existing;
    }
    if (existing && (existing.phase === 'STARTED' || existing.phase === 'IN_PROGRESS')) {
      // Ambiguous or interrupted: verify with the provider before touching anything.
      return this.recover(pkg, existing, videoPath);
    }
    const session: UploadSession = {
      uploadId,
      publicationId: pkg.packageId,
      provider: this.deps.config.platform,
      phase: 'NEW',
      bytesUploaded: 0,
      totalBytes,
      progress: 0,
      retries: 0,
      attempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await this.deps.store.save(session);
    return session;
  }

  private async recover(pkg: PublishingPackage, session: UploadSession, _videoPath: string): Promise<UploadSession> {
    const status = await this.deps.provider.getStatus({ config: this.deps.config, uploadId: session.uploadId, videoId: session.videoId });
    if (status.status !== 'unknown' && status.videoId) {
      // The platform already accepted the video. Do NOT upload again.
      const verified: UploadSession = {
        ...session,
        phase: 'VERIFIED',
        videoId: status.videoId,
        status: status.uploadStatus ?? status.status,
        progress: 1,
        bytesUploaded: session.totalBytes,
        updatedAt: new Date().toISOString(),
      };
      await this.deps.store.save(verified);
      return verified;
    }
    return session;
  }

  /** Run the upload with retry + verify-before-retry semantics. */
  async run(pkg: PublishingPackage, videoPath: string, onProgress?: (progress: number) => void): Promise<UploadSession> {
    const totalBytes = 0;
    const session = await this.start(pkg, videoPath, totalBytes);
    if (session.phase === 'VERIFIED' || session.phase === 'COMPLETED') return session;

    const maxRetries = this.deps.policy ? this.deps.policy.maxRetries : DEFAULT_RETRY_POLICY.maxRetries;
    let current = { ...session, phase: 'STARTED' as UploadPhase };
    let lastError: PublishError | undefined;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      current = { ...current, attempts: attempt + 1, updatedAt: new Date().toISOString() };
      try {
        const started = await this.deps.provider.startUpload({ pkg, config: this.deps.config, videoPath, totalBytes: current.totalBytes });
        current = {
          ...current,
          resumeUrl: started.resumeUrl,
          status: started.status,
          // The provider may assign its own id (e.g. YouTube video id) that
          // differs from the client-side idempotency key.
          videoId: started.uploadId !== current.uploadId ? started.uploadId : current.videoId,
        };
        const handle: UploadHandle = await this.deps.provider.upload({
          pkg,
          config: this.deps.config,
          videoPath,
          uploadId: current.uploadId,
          resumeUrl: current.resumeUrl,
          onProgress,
        });
        current = {
          ...current,
          phase: handle.status === 'failed' ? 'FAILED' : 'COMPLETED',
          progress: handle.progress,
          bytesUploaded: handle.bytesUploaded,
          error: handle.error
            ? publishErrorSchema.parse({
                provider: this.deps.config.platform,
                operation: 'upload',
                errorCode: handle.error.code,
                message: handle.error.message,
                retryable: handle.error.retryable,
                recoverable: handle.error.retryable,
                publicationId: current.publicationId,
                uploadId: current.uploadId,
                attempt,
                timestamp: new Date().toISOString(),
              })
            : undefined,
        };
        if (current.phase === 'COMPLETED') break;
        if (handle.error && !shouldRetry(current.error as PublishError, this.deps.policy)) break;
        current.retries += 1;
        lastError = current.error;
      } catch (error) {
        lastError = publishErrorSchema.parse({ ...toUploadError(this.deps.config.platform, error, attempt, current.publicationId, current.uploadId), timestamp: new Date().toISOString() });
        current = { ...current, phase: 'FAILED', error: lastError, retries: current.retries + 1 };
        if (!shouldRetry(lastError, this.deps.policy)) break;
        // Safe retry: when the failure is ambiguous, verify before retrying.
        if (AMBIGUOUS_UPLOAD_STATES.some((state) => String(error).toLowerCase().includes(state))) {
          const status = await this.deps.provider.getStatus({ config: this.deps.config, uploadId: current.uploadId });
          if (status.videoId) {
            current = { ...current, phase: 'VERIFIED', videoId: status.videoId, progress: 1 };
            break;
          }
        }
      }
    }
    await this.deps.store.save(current);
    return current;
  }

  async confirmVideoId(uploadId: string, videoId: string): Promise<UploadSession> {
    const session = await this.deps.store.get(uploadId);
    if (!session) throw new Error(`unknown upload id ${uploadId}`);
    const updated: UploadSession = { ...session, videoId, phase: 'VERIFIED', progress: 1, updatedAt: new Date().toISOString() };
    await this.deps.store.save(updated);
    return updated;
  }
}

function toUploadError(provider: string, error: unknown, attempt: number, publicationId?: string, uploadId?: string): Omit<PublishError, 'timestamp'> {
  const status = typeof error === 'object' && error !== null && 'status' in error ? (error as { status: number }).status : 0;
  const retryable = status === 408 || status === 429 || status >= 500 || String(error).includes('ECONNRESET') || String(error).includes('timeout');
  return {
    provider,
    operation: 'upload',
    errorCode: retryable ? 'UPLOAD_RETRYABLE' : 'UPLOAD_FAILED',
    message: error instanceof Error ? error.message : String(error),
    retryable,
    recoverable: retryable,
    publicationId,
    uploadId,
    attempt,
  };
}

/** The provider's status is the source of truth for ambiguous uploads. */
export function uploadFinished(session: UploadSession): boolean {
  return session.phase === 'COMPLETED' || session.phase === 'VERIFIED';
}

export function uploadFailed(session: UploadSession): boolean {
  return session.phase === 'FAILED' && !session.error?.retryable;
}

export function providerUploadState(status: PlatformVideoStatus): string {
  return status.uploadStatus ?? status.status;
}
