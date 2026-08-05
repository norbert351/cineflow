/**
 * Job priorities. Plan tier maps to BullMQ priority (lower number = processed
 * first, matching docs/08-queue-architecture.md section 7). Interactive
 * renders for web review always run at the front of the render queue.
 */

export const PriorityTier = {
  FREE: 'free',
  PRO: 'pro',
  SCALE: 'scale',
  ENTERPRISE: 'enterprise',
} as const;

export type PriorityTier = (typeof PriorityTier)[keyof typeof PriorityTier];

/** BullMQ priorities per plan tier. 0 means no explicit priority. */
export const TIER_PRIORITY: Record<PriorityTier, number> = {
  free: 100,
  pro: 50,
  scale: 10,
  enterprise: 0,
};

/** Renders and exports for interactive (web review) productions. */
export const INTERACTIVE_RENDER_PRIORITY = 1;

export function priorityForTier(tier: PriorityTier): number {
  return TIER_PRIORITY[tier];
}

export function isPriorityTier(value: string): value is PriorityTier {
  return Object.values(PriorityTier).includes(value as PriorityTier);
}
