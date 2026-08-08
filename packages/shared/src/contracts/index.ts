import { z } from 'zod';
import { CineflowError, ErrorCode } from '../errors.js';
import { assetSelectionOutputSchema } from './asset-selection.js';
import { audioPlanningOutputSchema } from './audio-planning.js';
import { channelConfigSchema } from './channel-config.js';
import { creativeDirectionOutputSchema } from './creative-direction.js';
import { editPlanSchema } from './edit-planning.js';
import { renderManifestSchema as renderOutputSchema } from './render-planning.js';
import { motionGraphicsOutputSchema } from './motion-graphics.js';
import { publishOutputSchema } from './publish.js';
import { publishingPackageSchema, publishedArtifactSchema } from './publishing-platform.js';
import { channelLearningProfileSchema, learningSignalSchema, performanceSnapshotSchema, recommendationSchema, retentionAnalysisSchema } from './analytics-platform.js';
import { agentKeySchema, agentProductionStatusSchema, artifactRecordSchema, createVideoRequestSchema, llmProviderConfigSchema, videoResultSchema } from './access-platform.js';
import { apiErrorSchema, auditEventSchema, productionRunSchema, quotaLimitSchema, saasApprovalSchema, saasChannelSchema, saasCredentialSchema, saasNotificationSchema, saasOrganizationSchema, saasProjectSchema, saasUserSchema, usageEventSchema } from './saas-platform.js';
import { qualityVerdictSchema } from './quality-verdict.js';
import { renderManifestSchema } from './render-manifest.js';
import { researchOutputSchema } from './research.js';
import { scenePlanningOutputSchema } from './scene-planning.js';
import { scriptOutputSchema } from './script.js';
import { seoOutputSchema } from './seo.js';
import { thumbnailOutputSchema } from './thumbnail.js';
import { timelinePlanningOutputSchema } from './timeline-planning.js';
import { visualDirectionOutputSchema } from './visual-direction.js';

/**
 * Registry of every output contract. Names match docs/07-json-contracts.md.
 * The registry is the single point of validation for stage outputs.
 */
export const CONTRACT_SCHEMAS = {
  'channel-config.v1': channelConfigSchema,
  'research-output.v1': researchOutputSchema,
  'script-output.v1': scriptOutputSchema,
  'creative-direction-output.v1': creativeDirectionOutputSchema,
  'scene-planning-output.v1': scenePlanningOutputSchema,
  'visual-direction-output.v1': visualDirectionOutputSchema,
  'asset-selection-output.v1': assetSelectionOutputSchema,
  'timeline-planning-output.v1': timelinePlanningOutputSchema,
  'edit-planning-output.v1': editPlanSchema,
  'audio-planning-output.v1': audioPlanningOutputSchema,
  'motion-graphics-output.v1': motionGraphicsOutputSchema,
  'thumbnail-output.v1': thumbnailOutputSchema,
  'seo-output.v1': seoOutputSchema,
  'quality-verdict.v1': qualityVerdictSchema,
  'publish-output.v1': publishOutputSchema,
  'publishing-package.v1': publishingPackageSchema,
  'published-artifact.v1': publishedArtifactSchema,
  'performance-snapshot.v1': performanceSnapshotSchema,
  'retention-analysis.v1': retentionAnalysisSchema,
  'learning-signal.v1': learningSignalSchema,
  'channel-learning-profile.v1': channelLearningProfileSchema,
  'recommendation.v1': recommendationSchema,
  'saas-user.v1': saasUserSchema,
  'saas-organization.v1': saasOrganizationSchema,
  'saas-channel.v1': saasChannelSchema,
  'saas-project.v1': saasProjectSchema,
  'saas-production-run.v1': productionRunSchema,
  'saas-approval.v1': saasApprovalSchema,
  'saas-credential-ref.v1': saasCredentialSchema,
  'saas-usage-event.v1': usageEventSchema,
  'saas-quota.v1': quotaLimitSchema,
  'saas-audit-event.v1': auditEventSchema,
  'saas-notification.v1': saasNotificationSchema,
  'saas-api-error.v1': apiErrorSchema,
  'llm-provider-config.v1': llmProviderConfigSchema,
  'artifact-record.v1': artifactRecordSchema,
  'video-result.v1': videoResultSchema,
  'agent-key.v1': agentKeySchema,
  'agent-production-status.v1': agentProductionStatusSchema,
  'create-video-request.v1': createVideoRequestSchema,
  'render-manifest.v1': renderManifestSchema,
  'render-output.v1': renderOutputSchema,
} as const;

export type ContractName = keyof typeof CONTRACT_SCHEMAS;

export type ContractPayload<N extends ContractName = ContractName> = N extends keyof typeof CONTRACT_SCHEMAS
  ? z.infer<(typeof CONTRACT_SCHEMAS)[N]>
  : never;

export function isContractName(value: string): value is ContractName {
  return value in CONTRACT_SCHEMAS;
}

export function getContractSchema(name: string): z.ZodType | undefined {
  return isContractName(name) ? CONTRACT_SCHEMAS[name] : undefined;
}

/**
 * Validate a payload against a named contract. Throws CineflowError with
 * SCHEMA_OUTPUT_INVALID on failure so the caller can repair-retry or
 * dead-letter according to the shared taxonomy.
 */
export function validateContract<N extends ContractName>(name: N, payload: unknown): ContractPayload<N> {
  const schema = CONTRACT_SCHEMAS[name];
  const result = schema.safeParse(payload);
  if (!result.success) {
    throw new CineflowError(ErrorCode.SCHEMA_OUTPUT_INVALID, `contract ${name} failed validation`, {
      issues: result.error.issues,
    });
  }
  return result.data as ContractPayload<N>;
}
