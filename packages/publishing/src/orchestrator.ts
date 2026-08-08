import type { PlatformConfig, PublishingProvider } from '@cineflow/platforms';
import type { AnalyticsProvider } from '@cineflow/analytics';
import { analyticsIdentityFrom } from '@cineflow/analytics';
import { DEFAULT_PUBLISHING_POLICY, type ChannelConfig, type PublishingPackage, type VideoQualityReport } from '@cineflow/shared';
import { canPublish, type PublishingQaInput } from '@cineflow/publishing-qa';
import { publicationFailure, transition, verifyPublication } from '@cineflow/publication';
import { resolveSchedule } from '@cineflow/scheduling';
import { UploadManager, type UploadSession, type UploadStore } from '@cineflow/upload';
import { publishJobPayloadSchema, type PublishJobPayload } from './package.js';

/**
 * Publish orchestrator (Phase 13). Drives the state machine through
 * metadata -> gate -> approval -> upload -> processing -> verification ->
 * published artifact. The quality gate is re-checked here and CANNOT be
 * bypassed: an unapproved video never reaches the provider.
 */

export interface PublishOrchestratorOptions {
  provider: PublishingProvider;
  config: PlatformConfig;
  channel: ChannelConfig;
  uploads: UploadStore;
  analytics: AnalyticsProvider;
  maxUploadRetries?: number;
}

export interface PublishRequest {
  pkg: PublishingPackage;
  videoPath: string;
  expectedDurationMs?: number;
  qualityReport: VideoQualityReport;
  scheduleMode?: 'immediate' | 'scheduled';
}

export interface PublishResult {
  pkg: PublishingPackage;
  upload: UploadSession | undefined;
  artifact: Awaited<ReturnType<typeof verifyPublication>>['artifact'] | undefined;
  verified: boolean;
  state: PublishingPackage['state'];
  blocking: string[];
  stageOutput?: ReturnType<typeof toStageOutput>;
}

import type { PublishOutput } from '@cineflow/shared';
import { publishOutputSchema } from '@cineflow/shared';

export function toStageOutput(pkg: PublishingPackage, videoId: string, url: string, status: 'published' | 'scheduled' | 'uploaded'): PublishOutput {
  return publishOutputSchema.parse({
    schemaVersion: '1.0.0',
    platform: pkg.platform,
    videoRef: pkg.videoRef,
    title: pkg.title,
    description: pkg.description,
    tags: pkg.tags,
    thumbnailRef: pkg.thumbnail?.artifactRef,
    visibility: pkg.visibility,
    scheduleFor: pkg.publishTime,
    playlistIds: pkg.playlistIds,
    publishResult: { externalId: videoId, externalUrl: url, status },
  });
}

export class PublishOrchestrator {
  private readonly options: PublishOrchestratorOptions;
  private readonly uploads: UploadManager;

  constructor(options: PublishOrchestratorOptions) {
    this.options = options;
    this.uploads = new UploadManager({
      provider: options.provider,
      config: options.config,
      store: options.uploads,
      policy: { maxRetries: options.maxUploadRetries ?? (options.channel.publishing ?? DEFAULT_PUBLISHING_POLICY).maxRetries },
    });
  }

  /** Pre-flight: the gate. Throws when the video cannot be published. */
  async assertPublishable(request: PublishRequest): Promise<void> {
    const qaInput: PublishingQaInput = {
      pkg: request.pkg,
      channel: this.options.channel,
      qualityReport: request.qualityReport,
      videoPath: request.videoPath,
      expectedDurationMs: request.expectedDurationMs,
      platformStatus: await this.options.provider.status(this.options.config),
    };
    const gate = await canPublish(qaInput);
    if (!gate.allowed) {
      throw new Error(`publishing gate blocked: ${gate.blockingIssues.join('; ')}`);
    }
  }

  async publish(request: PublishRequest): Promise<PublishResult> {
    const blocking: string[] = [];
    let pkg = request.pkg;

    try {
      // 1. Human approval: hold as DRAFT until approved, never bypassed.
      if ((this.options.channel.publishing ?? DEFAULT_PUBLISHING_POLICY).approval === 'REQUIRES_APPROVAL' && pkg.approvalState !== 'APPROVED') {
        blocking.push('channel requires human approval and the package is not APPROVED');
        return { pkg, upload: undefined, artifact: undefined, verified: false, state: 'DRAFT', blocking };
      }
    } catch {
      return { pkg, upload: undefined, artifact: undefined, verified: false, state: 'DRAFT', blocking: ['approval check failed'] };
    }

    try {
      // 2. Quality gate: never bypassed.
      await this.assertPublishable(request);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      blocking.push(message);
      return { pkg, upload: undefined, artifact: undefined, verified: false, state: 'FAILED', blocking };
    }

    try {
      // 3. Scheduling decision (timezone-aware). Only SCHEDULED carries a time.
      const schedule = resolveSchedule({
        mode: request.scheduleMode ?? 'immediate',
        requestedTime: pkg.publishTime,
        allowScheduling: (this.options.channel.publishing ?? DEFAULT_PUBLISHING_POLICY).allowScheduling,
        visibility: pkg.visibility,
      });
      pkg = { ...pkg, publishTime: schedule.publishTime, state: 'DRAFT' };

      // 4. Upload with idempotent, verify-before-retry semantics.
      pkg = { ...pkg, state: transition(pkg.state, 'READY') };
      pkg = { ...pkg, state: transition(pkg.state, 'QUEUED') };
      const upload = await this.uploads.run(pkg, request.videoPath, () => undefined);
      if (upload.phase === 'FAILED') {
        return { pkg: { ...pkg, state: transition(pkg.state, 'FAILED') }, upload, artifact: undefined, verified: false, state: 'FAILED', blocking };
      }
      pkg = { ...pkg, state: transition(pkg.state, 'UPLOADING') };
      pkg = { ...pkg, state: transition(pkg.state, 'PROCESSING') };

      // 5. Confirm the video id from the upload, then verify with the provider.
      const status = await this.options.provider.getStatus({ config: this.options.config, videoId: upload.videoId, uploadId: upload.uploadId });
      if (!status.videoId) {
        return { pkg, upload, artifact: undefined, verified: false, state: 'UNKNOWN', blocking: ['provider did not return a video id after upload'] };
      }
      const confirmed = await this.uploads.confirmVideoId(upload.uploadId, status.videoId);

      // 6. Metadata update + publish/schedule on the provider.
      await this.options.provider.updateMetadata({ pkg, config: this.options.config, videoId: status.videoId });
      await this.options.provider.publish({ pkg, config: this.options.config, videoId: status.videoId });

      // 7. Publication verification. NEVER published on upload success alone.
      const outcome = await verifyPublication({ provider: this.options.provider, config: this.options.config }, pkg, status.videoId, request.expectedDurationMs ?? 1);
      const finalState = outcome.artifact.state;
      pkg = { ...pkg, state: finalState };

      await this.options.analytics.recordPublication(
        analyticsIdentityFrom({
          platform: pkg.platform,
          videoId: outcome.artifact.videoId,
          url: outcome.artifact.url,
          publishedAt: outcome.artifact.publishedAt,
          channel: pkg.channelName,
          title: pkg.title,
          thumbnailRef: pkg.thumbnail?.artifactRef,
          durationMs: request.expectedDurationMs ?? 0,
          state: finalState,
        }),
      );

      const stageOutput = toStageOutput(pkg, outcome.artifact.videoId, outcome.artifact.url, finalState === 'SCHEDULED' ? 'scheduled' : 'published');
      return { pkg, upload: confirmed, artifact: outcome.artifact, verified: outcome.verified, state: finalState, blocking, stageOutput };
    } catch (error) {
      const failure = publicationFailure({
        provider: this.options.config.platform,
        operation: 'publish',
        error,
        attempt: 1,
        publicationId: pkg.packageId,
      });
      return { pkg: { ...pkg, state: 'FAILED' }, upload: undefined, artifact: undefined, verified: false, state: 'FAILED', blocking: [failure.message] };
    }
  }

  /** Cancel a scheduled or queued publication (best effort). */
  async cancel(pkg: PublishingPackage, videoId: string | undefined): Promise<PublishingPackage> {
    if (videoId) {
      await this.options.provider.cancel({ config: this.options.config, videoId });
    }
    return { ...pkg, state: transition(pkg.state, 'CANCELLED') };
  }
}

/** Validate a publish job payload (queue integration shape). */
export function assertPublishJobPayload(payload: unknown): PublishJobPayload {
  return publishJobPayloadSchema.parse(payload);
}
