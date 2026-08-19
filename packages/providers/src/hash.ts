import { createHash } from 'node:crypto';

/**
 * Deterministic artifact id for generated narration. The id is a content
 * hash of everything that affects the output audio: text, voice, engine,
 * model, and generation parameters. Identical configuration produces the
 * identical id, which is what makes narration caching safe.
 */
export function hashArtifact(...parts: Array<string | number | boolean | undefined>): string {
  const hash = createHash('sha256');
  for (const part of parts) {
    hash.update(String(part ?? ''));
    hash.update('\u0000');
  }
  return hash.digest('hex').slice(0, 24);
}
