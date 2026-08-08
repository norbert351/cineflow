import type { PlatformConfig, PublishingProvider, VerificationResult } from '@cineflow/platforms';
import { artifactStateFrom } from '@cineflow/platforms';
import type { PublishError, PublishedArtifact, PublishingPackage } from '@cineflow/shared';
import { publishedArtifactSchema, publishErrorSchema } from '@cineflow/shared';

/**
 * Publication state machine and verification (Phase 13). The state machine
 * guards every transition; verification re-fetches from the provider and
 * compares against what we uploaded. A video is NEVER marked PUBLISHED based
 * on an upload request succeeding: only provider verification flips the bit.
 */

export const TRANSITIONS: Record<string, ReadonlyArray<PublishingPackage['state']>> = {
  DRAFT: ['READY', 'CANCELLED'],
  READY: ['QUEUED', 'CANCELLED'],
  QUEUED: ['UPLOADING', 'CANCELLED', 'FAILED'],
  UPLOADING: ['PROCESSING', 'SCHEDULED', 'PUBLISHED', 'FAILED', 'CANCELLED', 'UNKNOWN'],
  PROCESSING: ['SCHEDULED', 'PUBLISHED', 'FAILED', 'UNKNOWN'],
  SCHEDULED: ['PUBLISHED', 'CANCELLED', 'FAILED'],
  FAILED: [],
  CANCELLED: [],
  PUBLISHED: [],
  UNKNOWN: ['PROCESSING', 'SCHEDULED', 'PUBLISHED', 'FAILED', 'CANCELLED'],
};

export class InvalidTransitionError extends Error {
  constructor(from: PublishingPackage['state'], to: PublishingPackage['state']) {
    super(`invalid publication transition ${from} -> ${to}`);
    this.name = 'InvalidTransitionError';
  }
}

export function canTransition(from: PublishingPackage['state'], to: PublishingPackage['state']): boolean {
  if (from === to) return true;
  const allowed = TRANSITIONS[from] ?? [];
  return allowed.includes(to);
}

export function transition(from: PublishingPackage['state'], to: PublishingPackage['state']): PublishingPackage['state'] {
  if (!canTransition(from, to)) {
    throw new InvalidTransitionError(from, to);
  }
  return to;
}

export interface VerificationOutcome {
  artifact: PublishedArtifact;
  checks: VerificationResult['checks'];
  verified: boolean;
}

export interface VerifyDependencies {
  provider: PublishingProvider;
  config: PlatformConfig;
}

/** Build the published artifact from a package + provider verification. */
export async function verifyPublication(deps: VerifyDependencies, pkg: PublishingPackage, videoId: string, videoDurationMs = 1): Promise<VerificationOutcome> {
  const result = await deps.provider.verify({ pkg, config: deps.config, videoId });
  const verified = result.checks.every((check) => check.passed) && result.videoId.length > 0;
  const providerMapped = artifactStateFrom(result.status, verified);
  const state = pkg.publishTime && providerMapped !== 'FAILED' && providerMapped !== 'UNKNOWN' ? 'SCHEDULED' : providerMapped;
  const publishedAt = state === 'PUBLISHED' ? new Date().toISOString() : undefined;
  const scheduledFor = pkg.publishTime;

  const artifact = publishedArtifactSchema.parse({
    schemaVersion: '1.0.0',
    artifactId: `art-${pkg.packageId}-${videoId}`,
    packageId: pkg.packageId,
    publicationId: `pub-${pkg.packageId}-${videoId}`,
    platform: pkg.platform,
    videoId: result.videoId,
    url: result.url,
    state,
    visibility: pkg.visibility,
    title: pkg.title,
    description: pkg.description,
    tags: pkg.tags,
    thumbnailRef: pkg.thumbnail?.artifactRef,
    captionsRef: pkg.captions?.sourceRef,
    scheduledFor,
    publishedAt,
    playlistIds: pkg.playlistIds,
    channelId: pkg.channelId ?? pkg.channelName,
    providerResponse: result.providerResponse,
    verification: {
      verified,
      checkedAt: new Date().toISOString(),
      checks: result.checks,
    },
    analytics: {
      schemaVersion: '1.0.0',
      platform: pkg.platform,
      videoId: result.videoId,
      url: result.url,
      publishedAt,
      channel: pkg.channelName,
      title: pkg.title,
      thumbnailRef: pkg.thumbnail?.artifactRef,
      durationMs: videoDurationMs,
      state,
    },
  });
  return { artifact, checks: result.checks, verified };
}

/** Structured failure helper: never exposes secrets, never logs tokens. */
export function publicationFailure(input: {
  provider: string;
  operation: string;
  error: unknown;
  attempt: number;
  publicationId?: string;
  uploadId?: string;
}): PublishError {
  const status = typeof input.error === 'object' && input.error !== null && 'status' in input.error ? (input.error as { status: number }).status : 0;
  const retryable = status === 408 || status === 429 || status >= 500 || /timeout|econnreset|connection reset|interrupted/i.test(String(input.error));
  return publishErrorSchema.parse({
    provider: input.provider,
    operation: input.operation,
    errorCode: retryable ? 'PUBLICATION_RETRYABLE' : 'PUBLICATION_FAILED',
    message: input.error instanceof Error ? input.error.message : String(input.error),
    retryable,
    recoverable: retryable,
    publicationId: input.publicationId,
    uploadId: input.uploadId,
    attempt: input.attempt,
    timestamp: new Date().toISOString(),
  });
}
