import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { renderManifestSchema } from './render-manifest.js';

export const qualityReviewInputSchema = z
  .object({
    channel: channelConfigSchema,
    renderManifest: renderManifestSchema,
    draftRenderRef: z.string().optional(),
  })
  .strict();

export const reviewDimensionSchema = z.enum([
  'narrationMatch',
  'visualMatch',
  'audioMatch',
  'continuity',
  'pacing',
  'retentionRisk',
  'repetition',
]);

export const reviewIssueSchema = z
  .object({
    severity: z.enum(['low', 'medium', 'high']),
    dimension: reviewDimensionSchema,
    message: z.string().min(1),
    stageRef: z.string().min(1),
  })
  .strict();

export const revisionDirectiveSchema = z
  .object({
    targetStages: z.array(z.string().min(1)).min(1),
    reason: z.string().min(1),
    requiredChanges: z.array(z.string().min(1)).min(1),
  })
  .strict();

export const qualityVerdictSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    verdict: z.enum(['pass', 'revise']),
    scores: z
      .object({
        narrationMatch: z.number().min(1).max(10),
        visualMatch: z.number().min(1).max(10),
        audioMatch: z.number().min(1).max(10),
        continuity: z.number().min(1).max(10),
        pacing: z.number().min(1).max(10),
        retentionRisk: z.number().min(1).max(10),
        repetition: z.number().min(1).max(10),
      })
      .strict(),
    issues: z.array(reviewIssueSchema).default([]),
    revisionDirective: revisionDirectiveSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.verdict === 'revise' && !value.revisionDirective) {
      ctx.addIssue({
        code: 'custom',
        message: 'a revise verdict must carry a revisionDirective',
        path: ['revisionDirective'],
      });
    }
  });

export type QualityReviewInput = z.infer<typeof qualityReviewInputSchema>;
export type QualityVerdict = z.infer<typeof qualityVerdictSchema>;
export type RevisionDirective = z.infer<typeof revisionDirectiveSchema>;
