/** Shared text helpers for the visual director. Deterministic. */

const STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'and', 'or', 'for', 'with', 'from', 'by', 'as', 'is', 'are', 'was',
  'were', 'be', 'its', 'it', 'this', 'that', 'show', 'shows', 'showing', 'see', 'make', 'use', 'using',
]);

export function significantWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 3 && !STOPWORDS.has(word));
}
