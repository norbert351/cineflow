import { CineflowError, ErrorCode } from '@cineflow/shared';
import { describe, expect, it } from 'vitest';
import {
  AGENT_RETRY_POLICY,
  EXECUTOR_RETRY_POLICY,
  WEBHOOK_RETRY_POLICY,
  backoffDelayMs,
  isPermanentErrorCode,
  isRetryableErrorCode,
} from './retry.js';

describe('retry policies', () => {
  it('matches the documented attempt counts', () => {
    expect(AGENT_RETRY_POLICY.maxAttempts).toBe(3);
    expect(EXECUTOR_RETRY_POLICY.maxAttempts).toBe(5);
    expect(WEBHOOK_RETRY_POLICY.maxAttempts).toBe(8);
  });

  it('agents get a repair retry, executors do not', () => {
    expect(AGENT_RETRY_POLICY.repairRetry).toBe(true);
    expect(EXECUTOR_RETRY_POLICY.repairRetry).toBe(false);
  });

  it('backoff grows exponentially for exponential policies', () => {
    const p = { ...AGENT_RETRY_POLICY, jitter: false, baseDelayMs: 2000 };
    expect(backoffDelayMs(p, 1)).toBe(2000);
    expect(backoffDelayMs(p, 2)).toBe(4000);
    expect(backoffDelayMs(p, 3)).toBe(8000);
  });

  it('jitter keeps the delay within the half-open band', () => {
    const p = { ...AGENT_RETRY_POLICY, jitter: true, baseDelayMs: 2000 };
    for (let i = 0; i < 50; i += 1) {
      const d = backoffDelayMs(p, 1);
      expect(d).toBeGreaterThanOrEqual(1000);
      expect(d).toBeLessThanOrEqual(2000);
    }
  });

  it('classifies provider errors as retryable and schema errors as permanent', () => {
    expect(isRetryableErrorCode(ErrorCode.PROVIDER_TIMEOUT)).toBe(true);
    expect(isRetryableErrorCode(ErrorCode.PROVIDER_QUOTA)).toBe(true);
    expect(isRetryableErrorCode(ErrorCode.SCHEMA_OUTPUT_INVALID)).toBe(false);
    expect(isPermanentErrorCode(ErrorCode.SCHEMA_OUTPUT_INVALID)).toBe(true);
    expect(isPermanentErrorCode(ErrorCode.REVISION_EXCEEDED)).toBe(true);
    expect(isPermanentErrorCode(ErrorCode.PROVIDER_TIMEOUT)).toBe(false);
  });

  it('CineflowError retryable flag follows the taxonomy', () => {
    expect(new CineflowError(ErrorCode.PROVIDER_UNAVAILABLE, 'x').retryable).toBe(true);
    expect(new CineflowError(ErrorCode.CONFIG_INVALID, 'x').retryable).toBe(false);
  });
});
