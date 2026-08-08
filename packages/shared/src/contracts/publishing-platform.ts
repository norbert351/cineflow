import { z } from 'zod';

/**
 * Publishing platform contracts (Phase 13). The platform turns an APPROVED
 * video into a validated PublishingPackage, uploads it through a platform
 * adapter, verifies the publication and records a PublishedArtifact plus the
 * analytics identity. Publishing is strictly downstream of the quality gate:
 * the gate is re-checked inside publishing-qa before anything leaves the
 * system. No credentials ever live in these contracts; providers reference
 * credentials by environment variable name via credentialRef.
 */

export const publicationStateSchema = z.enum([
  'DRAFT',
  'READY',
  'QUEUED',
  'UPLOADING',
  'PROCESSING',
  'SCHEDULED',
  'PUBLISHED',
  'FAILED',
  'CANCELLED',
  'UNKNOWN',
]);

export const publishApprovalStateSchema = z.enum([
  'AUTO_PUBLISH',
  'REQUIRES_APPROVAL',
  'APPROVED',
  'REJECTED',
  'SCHEDULED',
]);

export const publishVisibilitySchema = z.enum(['public', 'unlisted', 'private']);

export const platformIdSchema = z.enum(['youtube', 'tiktok', 'instagram', 'x', 'facebook', 'podcast']);

/** Channel-config publishing policy. Additive: defaults keep old configs valid. */
export const publishingPolicySchema = z
  .object({
    approval: z.enum(['AUTO_PUBLISH', 'REQUIRES_APPROVAL']).default('AUTO_PUBLISH'),
    defaultVisibility: publishVisibilitySchema.default('public'),
    madeForKids: z.boolean().default(false),
    license: z.enum(['standard', 'creative-commons']).default('standard'),
    allowScheduling: z.boolean().default(true),
    defaultCategory: z.string().min(1).optional(),
    maxRetries: z.number().int().nonnegative().default(2),
  })
  .strict();

export const publishChapterSchema = z
  .object({
    title: z.string().min(1).max(120),
    startMs: z.number().int().nonnegative(),
  })
  .strict();

export const captionFileSchema = z
  .object({
    language: z.string().min(2).max(8),
    format: z.enum(['srt', 'vtt', 'ass']),
    /** Approved captions are consumed, never regenerated here. */
    sourceRef: z.string().min(1),
    entries: z
      .array(
        z
          .object({
            startMs: z.number().int().nonnegative(),
            endMs: z.number().int().positive(),
            text: z.string().min(1),
          })
          .strict()
          .refine((entry) => entry.endMs > entry.startMs, 'caption end must be after start'),
      )
      .min(1),
  })
  .strict();

export const thumbnailArtifactSchema = z
  .object({
    artifactRef: z.string().min(1),
    /** Approved thumbnail direction from the thumbnail stage, when available. */
    metadataRef: z.string().optional(),
    score: z.number().min(0).max(10).optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    sizeBytes: z.number().int().positive().optional(),
  })
  .strict();

export const publishingPackageSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    packageId: z.string().min(1),
    productionId: z.string().min(1),
    platform: platformIdSchema,
    channelName: z.string().min(1),
    channelId: z.string().min(1).optional(),
    videoRef: z.string().min(1),
    renderManifestRef: z.string().optional(),
    qualityReportRef: z.string().min(1),
    title: z.string().min(1).max(100),
    description: z.string().min(1).max(5000),
    tags: z.array(z.string().min(1).max(100)).max(60).default([]),
    category: z.string().min(1),
    language: z.string().min(2).max(8),
    visibility: publishVisibilitySchema,
    playlistIds: z.array(z.string()).default([]),
    chapters: z.array(publishChapterSchema).default([]),
    captions: captionFileSchema.optional(),
    hashtags: z.array(z.string().min(1)).default([]),
    thumbnail: thumbnailArtifactSchema.optional(),
    /** Explicit timezone-aware publish time (ISO-8601 with offset). */
    publishTime: z.string().datetime({ offset: true }).optional(),
    madeForKids: z.boolean().default(false),
    license: z.enum(['standard', 'creative-commons']).default('standard'),
    metadataVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    approvalState: publishApprovalStateSchema.default('AUTO_PUBLISH'),
    state: publicationStateSchema.default('DRAFT'),
  })
  .strict();

export const publishErrorSchema = z
  .object({
    provider: z.string().min(1),
    operation: z.string().min(1),
    errorCode: z.string().min(1),
    message: z.string().min(1),
    retryable: z.boolean(),
    recoverable: z.boolean(),
    publicationId: z.string().optional(),
    uploadId: z.string().optional(),
    attempt: z.number().int().nonnegative(),
    timestamp: z.string().datetime({ offset: true }),
  })
  .strict();

export const analyticsIdentitySchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    platform: platformIdSchema,
    videoId: z.string().min(1),
    url: z.string().url(),
    publishedAt: z.string().datetime({ offset: true }).optional(),
    channel: z.string().min(1),
    title: z.string().min(1),
    thumbnailRef: z.string().optional(),
    durationMs: z.number().int().positive(),
    state: publicationStateSchema,
  })
  .strict();

export const verificationCheckSchema = z
  .object({
    name: z.string().min(1),
    passed: z.boolean(),
    detail: z.string(),
  })
  .strict();

export const publishedArtifactSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    artifactId: z.string().min(1),
    packageId: z.string().min(1),
    publicationId: z.string().min(1),
    platform: platformIdSchema,
    videoId: z.string().min(1),
    url: z.string().url(),
    state: publicationStateSchema,
    visibility: publishVisibilitySchema,
    title: z.string().min(1).max(100),
    description: z.string().min(1).max(5000),
    tags: z.array(z.string()).default([]),
    thumbnailRef: z.string().optional(),
    captionsRef: z.string().optional(),
    scheduledFor: z.string().datetime({ offset: true }).optional(),
    publishedAt: z.string().datetime({ offset: true }).optional(),
    playlistIds: z.array(z.string()).default([]),
    channelId: z.string().min(1),
    uploadId: z.string().optional(),
    uploadStatus: z.string().optional(),
    providerResponse: z.record(z.string(), z.unknown()),
    verification: z
      .object({
        verified: z.boolean(),
        checkedAt: z.string().datetime({ offset: true }),
        checks: z.array(verificationCheckSchema),
      })
      .strict(),
    analytics: analyticsIdentitySchema,
  })
  .strict();

export type PublicationState = z.infer<typeof publicationStateSchema>;
export type PublishApprovalState = z.infer<typeof publishApprovalStateSchema>;
export type PublishVisibility = z.infer<typeof publishVisibilitySchema>;
export type PlatformId = z.infer<typeof platformIdSchema>;
export type PublishingPolicy = z.infer<typeof publishingPolicySchema>;
export type PublishChapter = z.infer<typeof publishChapterSchema>;
export type CaptionFile = z.infer<typeof captionFileSchema>;
export type ThumbnailArtifact = z.infer<typeof thumbnailArtifactSchema>;
export type PublishingPackage = z.infer<typeof publishingPackageSchema>;
export type PublishError = z.infer<typeof publishErrorSchema>;
export type AnalyticsIdentity = z.infer<typeof analyticsIdentitySchema>;
export type PublishedArtifact = z.infer<typeof publishedArtifactSchema>;

/** States that allow the upload flow to proceed. */
export const PUBLICATION_ACTIVE_STATES: readonly PublicationState[] = ['READY', 'QUEUED', 'UPLOADING', 'PROCESSING', 'SCHEDULED'];

/** States that terminate the publication and are never re-entered. */
export const PUBLICATION_TERMINAL_STATES: readonly PublicationState[] = ['PUBLISHED', 'FAILED', 'CANCELLED'];

/** Upload states that mean "the platform may have accepted the video". */
export const AMBIGUOUS_UPLOAD_STATES: readonly string[] = ['unknown', 'expired', 'timeout'];
