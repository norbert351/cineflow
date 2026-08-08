import type { PlatformId, PublishVisibility, PublishingPackage, PublishedArtifact } from '@cineflow/shared';

/**
 * Platform-independent publishing provider interface (Phase 13). The core
 * publishing package depends ONLY on this interface, never on a concrete
 * platform. YouTube, TikTok, Instagram, Facebook and X implement it later.
 *
 * Credentials rule: implementations receive a PlatformCredential that holds
 * the ENV VAR NAME, never the secret. The secret is read from the process
 * environment at call time and is never logged, stored in a job payload,
 * passed to an LLM, or embedded in source code.
 */

export interface PlatformCredential {
  /** Environment variable name that holds the secret (e.g. YOUTUBE_ACCESS_TOKEN). */
  envVar: string;
  /** Human-readable account label, safe to log (e.g. "deep-currents-main"). */
  label: string;
  /** Optional additional env var names for the same platform. */
  extraEnvVars?: string[];
}

export interface PlatformConfig {
  platform: PlatformId;
  credential: PlatformCredential;
  /** Platform-specific settings: channel id, category mapping, endpoints. */
  settings: Record<string, unknown>;
}

export interface PlatformStatus {
  configured: boolean;
  reason?: string;
}

export interface UploadHandle {
  uploadId: string;
  publicationId: string;
  /** Bytes the platform confirmed as received. */
  bytesUploaded: number;
  totalBytes: number;
  progress: number;
  status: 'started' | 'in-progress' | 'completed' | 'failed' | 'unknown';
  /** Resumable session URL returned by the platform, when provided. */
  resumeUrl?: string;
  error?: { code: string; message: string; retryable: boolean };
}

export interface PlatformVideoStatus {
  videoId: string;
  url: string;
  status: 'uploaded' | 'processing' | 'processed' | 'scheduled' | 'published' | 'rejected' | 'failed' | 'unknown';
  uploadStatus?: string;
  processingDetails?: Record<string, unknown>;
  privacyStatus?: PublishVisibility;
  title?: string;
  description?: string;
  tags?: string[];
  thumbnailUrl?: string;
  captionsStatus?: string;
  playlistIds?: string[];
  /** Raw provider payload, recorded verbatim for audit. */
  providerResponse: Record<string, unknown>;
}

export interface UploadStartResult {
  uploadId: string;
  resumeUrl?: string;
  status: PlatformVideoStatus['status'];
  providerResponse: Record<string, unknown>;
}

export interface VerificationResult {
  videoId: string;
  url: string;
  status: PlatformVideoStatus['status'];
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  providerResponse: Record<string, unknown>;
}

export interface PublishingProvider {
  readonly id: PlatformId;
  status(config: PlatformConfig): Promise<PlatformStatus>;
  /** Resolve secrets from the environment. Throws when missing. */
  resolveCredentials(credential: PlatformCredential): Promise<Record<string, string>>;
  /** Prepare a resumable upload session. */
  startUpload(input: { pkg: PublishingPackage; config: PlatformConfig; videoPath: string; totalBytes: number }): Promise<UploadStartResult>;
  /** Upload (or resume) bytes. Implementations chunk the file themselves. */
  upload(input: { pkg: PublishingPackage; config: PlatformConfig; videoPath: string; uploadId: string; resumeUrl?: string; onProgress?: (progress: number) => void }): Promise<UploadHandle>;
  /** Query the current state of an upload or publication. VERIFY BEFORE RETRY. */
  getStatus(input: { config: PlatformConfig; uploadId?: string; videoId?: string }): Promise<PlatformVideoStatus>;
  /** Set or update metadata (title, description, tags, category, visibility, schedule, playlist, thumbnail, captions). */
  updateMetadata(input: { pkg: PublishingPackage; config: PlatformConfig; videoId: string }): Promise<{ providerResponse: Record<string, unknown> }>;
  /** Publish immediately or schedule. */
  publish(input: { pkg: PublishingPackage; config: PlatformConfig; videoId: string }): Promise<{ providerResponse: Record<string, unknown> }>;
  /** Verify the publication matches what we uploaded. Never trust upload success. */
  verify(input: { pkg: PublishingPackage; config: PlatformConfig; videoId: string }): Promise<VerificationResult>;
  /** Build the canonical public URL for a video id. */
  publicUrl(videoId: string): string;
  /** Cancel or delete a publication (best effort, provider-dependent). */
  cancel(input: { config: PlatformConfig; videoId: string }): Promise<{ providerResponse: Record<string, unknown> }>;
}

/** Reads a secret from the environment. Never logs, never returns undefined. */
export function resolveSecret(envVar: string): string {
  const value = process.env[envVar];
  if (!value) {
    throw new Error(`credential '${envVar}' is not set: publishing cannot proceed until the developer provides it`);
  }
  return value;
}

/** Map a provider status onto the platform state machine. */
export function mapProviderStatus(status: PlatformVideoStatus['status']): PublishingPackage['state'] {
  switch (status) {
    case 'uploaded':
      return 'UPLOADING';
    case 'processing':
      return 'PROCESSING';
    case 'scheduled':
      return 'SCHEDULED';
    case 'published':
      return 'PUBLISHED';
    case 'failed':
    case 'rejected':
      return 'FAILED';
    default:
      return 'UNKNOWN';
  }
}

/** An artifact whose verification failed is never PUBLISHED. */
export function artifactStateFrom(status: PlatformVideoStatus['status'], verified: boolean): PublishedArtifact['state'] {
  const mapped = mapProviderStatus(status);
  if (mapped === 'PUBLISHED' && !verified) return 'PROCESSING';
  return mapped;
}
