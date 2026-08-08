import type { PlatformStatus } from '@cineflow/platforms';
import { DEFAULT_PUBLISHING_POLICY, type ChannelConfig, type PublishingPackage, type VideoQualityReport } from '@cineflow/shared';
import { validateChapters, validatePublishingPackage, validateVideoFile } from '@cineflow/metadata';

/**
 * Publishing QA gate (Phase 13). Publishing is downstream of quality
 * approval: this gate is the LAST line of defense and re-checks everything
 * before anything leaves the system. An unapproved video can never pass.
 */

export interface PublishingQaInput {
  pkg: PublishingPackage;
  channel: ChannelConfig;
  qualityReport: VideoQualityReport;
  videoPath: string;
  expectedDurationMs?: number;
  platformStatus?: PlatformStatus;
}

export interface PublishingQaResult {
  allowed: boolean;
  blockingIssues: string[];
}

export function approvalAllowsPublish(channel: ChannelConfig, pkg: PublishingPackage): { allowed: boolean; reason?: string } {
  const policy = channel.publishing ?? DEFAULT_PUBLISHING_POLICY;
  if (policy.approval === 'REQUIRES_APPROVAL') {
    if (pkg.approvalState === 'APPROVED' || pkg.approvalState === 'AUTO_PUBLISH') {
      return { allowed: true };
    }
    if (pkg.approvalState === 'REJECTED') {
      return { allowed: false, reason: 'publication was rejected by human review' };
    }
    return { allowed: false, reason: `channel requires approval, current approval state is ${pkg.approvalState}` };
  }
  if (pkg.approvalState === 'REJECTED') {
    return { allowed: false, reason: 'publication was rejected by human review' };
  }
  return { allowed: true };
}

export async function canPublish(input: PublishingQaInput): Promise<PublishingQaResult> {
  const blocking: string[] = [];

  if (input.qualityReport.decision !== 'PASS') {
    blocking.push(`quality gate is ${input.qualityReport.decision}, only PASS videos can be published`);
  }
  if (input.qualityReport.approval === 'REJECTED') {
    blocking.push('the quality report was rejected');
  }

  const approval = approvalAllowsPublish(input.channel, input.pkg);
  if (!approval.allowed) {
    blocking.push(approval.reason ?? 'approval policy does not allow publishing');
  }

  if (!input.videoPath) {
    blocking.push('no render artifact path was provided');
  } else {
    const videoErrors = await validateVideoFile(input.videoPath, input.expectedDurationMs);
    blocking.push(...videoErrors.map((issue) => `${issue.field}: ${issue.message}`));
  }

  const metadata = validatePublishingPackage(input.pkg, {
    expectedDurationMs: input.expectedDurationMs,
    maxCharsPerLine: input.channel.captions?.maxCharsPerLine ?? 42,
  });
  blocking.push(...metadata.errors.map((issue) => `${issue.field}: ${issue.message}`));

  if (input.pkg.captions) {
    const captionErrors = validateChapters(input.pkg.chapters, input.expectedDurationMs);
    blocking.push(...captionErrors.map((issue) => `${issue.field}: ${issue.message}`));
  }

  if (input.platformStatus && !input.platformStatus.configured) {
    blocking.push(`publishing credentials are not configured: ${input.platformStatus.reason ?? 'unknown reason'}`);
  }

  return { allowed: blocking.length === 0, blockingIssues: blocking };
}

/** True when the report carries a usable PASS from the Phase 12 pipeline. */
export function qualityGatePassed(report: VideoQualityReport): boolean {
  return report.decision === 'PASS';
}
