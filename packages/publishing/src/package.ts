import { z } from 'zod';
import type { ChannelConfig, CreativeBlueprint, EditPlan, PublishOutput, PublishingPackage, RenderManifest, ResearchOutput, ScriptReport, TimelinePlan, VideoQualityReport } from '@cineflow/shared';
import { DEFAULT_PUBLISHING_POLICY, publishOutputSchema, publishingPackageSchema } from '@cineflow/shared';
import { chaptersFromTimeline, generateDescription, generateTitleCandidates, rankTitleCandidates } from '@cineflow/metadata';

/**
 * PublishingPackage builder (Phase 13). Assembles a validated package from
 * the approved upstream artifacts. The package is the single carrier for the
 * whole publish flow: video, thumbnail, title, description, tags, chapters,
 * captions, hashtags, publish time, platform, channel, metadata version.
 */

export interface BuildPackageInput {
  packageId: string;
  productionId: string;
  channel: ChannelConfig;
  platform: PublishingPackage['platform'];
  videoPath: string;
  videoDurationMs: number;
  qualityReport: VideoQualityReport;
  qualityReportRef: string;
  renderManifest?: RenderManifest;
  renderManifestRef?: string;
  editPlan?: EditPlan;
  timeline?: TimelinePlan;
  creative?: CreativeBlueprint;
  script?: ScriptReport;
  research?: ResearchOutput;
  title?: string;
  description?: string;
  tags?: string[];
  category?: string;
  language?: string;
  visibility?: PublishingPackage['visibility'];
  playlistIds?: string[];
  thumbnailRef?: string;
  thumbnailScore?: number;
  captions?: PublishingPackage['captions'];
  publishTime?: string;
  madeForKids?: boolean;
  license?: PublishingPackage['license'];
  hashtags?: string[];
  channelId?: string;
}

export function buildPublishingPackage(input: BuildPackageInput): PublishingPackage {
  const policy = input.channel.publishing ?? DEFAULT_PUBLISHING_POLICY;
  const visibility = input.visibility ?? policy.defaultVisibility;

  // Title: explicit wins, otherwise the top-ranked approved candidate.
  let title = input.title;
  if (!title && input.script && input.research) {
    const candidates = rankTitleCandidates(generateTitleCandidates({ script: input.script, research: input.research, creative: input.creative }));
    title = candidates[0]?.title;
  }
  if (!title) {
    throw new Error('a title is required: provide one explicitly or supply script + research for generation');
  }

  // Description: explicit wins, otherwise generated from approved artifacts.
  let description = input.description;
  if (!description && input.script && input.research && input.timeline) {
    description = generateDescription({
      script: input.script,
      research: input.research,
      timeline: input.timeline,
      channelName: input.channel.name,
      channelNiche: input.channel.niche,
    }).text;
  }
  if (!description) {
    throw new Error('a description is required: provide one explicitly or supply script + research + timeline for generation');
  }

  const chapters = input.timeline ? chaptersFromTimeline(input.timeline) : [];
  const tags = input.tags ?? input.channel.niche.split(/\s+/).filter(Boolean).slice(0, 5);
  const category = input.category ?? policy.defaultCategory ?? '22';
  const language = input.language ?? input.channel.tone.language;

  return publishingPackageSchema.parse({
    schemaVersion: '1.0.0',
    packageId: input.packageId,
    productionId: input.productionId,
    platform: input.platform,
    channelName: input.channel.name,
    channelId: input.channelId,
    videoRef: input.videoPath,
    renderManifestRef: input.renderManifestRef,
    qualityReportRef: input.qualityReportRef,
    title,
    description,
    tags,
    category,
    language,
    visibility,
    playlistIds: input.playlistIds ?? [],
    chapters,
    captions: input.captions,
    hashtags: input.hashtags ?? [],
    thumbnail: input.thumbnailRef
      ? { artifactRef: input.thumbnailRef, score: input.thumbnailScore }
      : undefined,
    publishTime: input.publishTime,
    madeForKids: input.madeForKids ?? policy.madeForKids,
    license: input.license ?? policy.license,
    metadataVersion: '1.0.0',
    approvalState: policy.approval === 'REQUIRES_APPROVAL' ? 'REQUIRES_APPROVAL' : 'AUTO_PUBLISH',
    state: 'DRAFT',
  });
}

/** Map the validated package onto the phase 1 publish-output.v1 stage shape. */
export function toPublishOutput(pkg: PublishingPackage, videoId: string, url: string, status: 'published' | 'scheduled' | 'uploaded'): PublishOutput {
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

/** Typed publish job payloads, riding the queue package's envelope conventions. */
export const publishJobPayloadSchema = z
  .object({
    jobType: z.enum(['metadata-prep', 'upload', 'processing-monitor', 'verify', 'schedule', 'retry', 'cancel']),
    packageId: z.string().min(1),
    publicationId: z.string().min(1),
    uploadId: z.string().optional(),
    videoId: z.string().optional(),
    attempt: z.number().int().nonnegative().default(0),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();

export type PublishJobPayload = z.infer<typeof publishJobPayloadSchema>;

export function publishJobId(productionId: string, jobType: string, packageId: string): string {
  return `pub:${productionId}:${jobType}:${packageId}`;
}
