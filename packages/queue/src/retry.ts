/**
 * Retry policies. The numbers match docs/08-queue-architecture.md section 5:
 * 3 attempts for agents, 5 for deterministic executors, 8 for webhooks.
 * Backoff is exponential with jitter over a 2s base. Policies are immutable
 * constants so every queue and every worker reads the same numbers.
 */

import { PERMANENT_CODES, RETRYABLE_CODES, type ErrorCode } from '@cineflow/shared';
import { z } from 'zod';

export const retryPolicySchema = z
  .object({
    maxAttempts: z.number().int().min(1).max(20),
    backoff: z.enum(['exponential', 'fixed', 'none']),
    baseDelayMs: z.number().int().nonnegative().default(2000),
    jitter: z.boolean().default(true),
    /**
     * One in-place repair retry with the validation error fed back to the
     * model. Agents use it, deterministic executors do not.
     */
    repairRetry: z.boolean().default(false),
  })
  .strict();

export type RetryPolicy = z.infer<typeof retryPolicySchema>;

export const AGENT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  backoff: 'exponential',
  baseDelayMs: 2000,
  jitter: true,
  repairRetry: true,
};

export const EXECUTOR_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 5,
  backoff: 'exponential',
  baseDelayMs: 2000,
  jitter: true,
  repairRetry: false,
};

export const WEBHOOK_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 8,
  backoff: 'exponential',
  baseDelayMs: 2000,
  jitter: true,
  repairRetry: false,
};

export const INFRA_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 4,
  backoff: 'exponential',
  baseDelayMs: 2000,
  jitter: true,
  repairRetry: false,
};

/** Backoff delay in ms for a given attempt, without jitter. */
export function backoffDelayMs(policy: RetryPolicy, attempt: number): number {
  if (policy.backoff === 'none') return 0;
  const exponent = Math.max(0, attempt - 1);
  const base = policy.backoff === 'fixed' ? policy.baseDelayMs : policy.baseDelayMs * 2 ** exponent;
  if (!policy.jitter) return base;
  return Math.round(base * (0.5 + Math.random() * 0.5));
}

/**
 * Error codes that are safe to retry. Everything else is permanent and must
 * dead-letter instead of burning attempts.
 */
export function isRetryableErrorCode(code: ErrorCode): boolean {
  return RETRYABLE_CODES.has(code);
}

/** Error codes that must never retry and route straight to the DLQ. */
export function isPermanentErrorCode(code: ErrorCode): boolean {
  return PERMANENT_CODES.has(code);
}
