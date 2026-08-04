/**
 * Shared error taxonomy for CINEFLOW.
 *
 * Every failure in the platform carries one of these stable codes so the
 * orchestrator, the API, and the UI can react uniformly. See
 * docs/05-agent-specifications.md section 1.3.
 */

export const ErrorCode = {
  // schema and validation
  SCHEMA_OUTPUT_INVALID: 'SCHEMA_OUTPUT_INVALID',
  CONFIG_INVALID: 'CONFIG_INVALID',
  PRECONDITION_MISSING: 'PRECONDITION_MISSING',

  // providers
  PROVIDER_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
  PROVIDER_TIMEOUT: 'PROVIDER_TIMEOUT',
  PROVIDER_QUOTA: 'PROVIDER_QUOTA',
  CONTENT_POLICY: 'CONTENT_POLICY',

  // budget
  BUDGET_EXCEEDED: 'BUDGET_EXCEEDED',

  // revision control
  REVISION_EXCEEDED: 'REVISION_EXCEEDED',

  // agent-specific
  TONE_VIOLATION: 'TONE_VIOLATION',
  MISSING_CONSTRAINTS: 'MISSING_CONSTRAINTS',
  MISSING_SCENES: 'MISSING_SCENES',
  DURATION_OUT_OF_BOUNDS: 'DURATION_OUT_OF_BOUNDS',
  SCENE_COVERAGE_INCOMPLETE: 'SCENE_COVERAGE_INCOMPLETE',
  LOW_QUALITY_QUERIES: 'LOW_QUALITY_QUERIES',
  ASSET_NOT_FOUND: 'ASSET_NOT_FOUND',
  LICENSE_INVALID: 'LICENSE_INVALID',
  TIMELINE_GAP: 'TIMELINE_GAP',
  UNRESOLVED_ASSET_REF: 'UNRESOLVED_ASSET_REF',
  PACING_OUT_OF_BOUNDS: 'PACING_OUT_OF_BOUNDS',
  VOICE_GAP: 'VOICE_GAP',
  MUSIC_GAP: 'MUSIC_GAP',
  TEXT_MISMATCH: 'TEXT_MISMATCH',
  TIMING_OUT_OF_BOUNDS: 'TIMING_OUT_OF_BOUNDS',
  BRIEF_INCOMPLETE: 'BRIEF_INCOMPLETE',
  METADATA_OUT_OF_BOUNDS: 'METADATA_OUT_OF_BOUNDS',
  INCOMPLETE_VERDICT: 'INCOMPLETE_VERDICT',

  // platform
  PLATFORM_AUTH_EXPIRED: 'PLATFORM_AUTH_EXPIRED',
  UPLOAD_FAILED: 'UPLOAD_FAILED',
  PLATFORM_REJECTED: 'PLATFORM_REJECTED',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export function isErrorCode(value: string): value is ErrorCode {
  return Object.values(ErrorCode).includes(value as ErrorCode);
}

/** Error codes that are safe to retry with backoff. */
export const RETRYABLE_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  ErrorCode.PROVIDER_TIMEOUT,
  ErrorCode.PROVIDER_QUOTA,
  ErrorCode.PROVIDER_UNAVAILABLE,
]);

/** Error codes that are permanent and must dead-letter. */
export const PERMANENT_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  ErrorCode.SCHEMA_OUTPUT_INVALID,
  ErrorCode.CONFIG_INVALID,
  ErrorCode.CONTENT_POLICY,
  ErrorCode.BUDGET_EXCEEDED,
  ErrorCode.REVISION_EXCEEDED,
]);

export class CineflowError extends Error {
  readonly code: ErrorCode;
  readonly details?: unknown;
  readonly retryable: boolean;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'CineflowError';
    this.code = code;
    this.details = details;
    this.retryable = RETRYABLE_CODES.has(code);
  }

  toJSON(): { code: ErrorCode; message: string; retryable: boolean; details?: unknown } {
    return { code: this.code, message: this.message, retryable: this.retryable, details: this.details };
  }
}
