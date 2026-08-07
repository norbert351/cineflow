import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/**
 * Deterministic canonical JSON: keys sorted recursively, numbers and strings
 * serialized the same way every time. The output hash is stable across runs
 * and platforms for identical inputs.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function hashObject(value: unknown): string {
  return sha256(canonicalJson(value));
}

export function hashFile(path: string): string {
  return sha256(readFileSync(path, 'utf8'));
}

/** Stable clamp helper shared by the compiler and engines. */
export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
