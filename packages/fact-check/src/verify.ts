import type { Citation, Claim, ClaimVerdict } from '@cineflow/shared';

/**
 * Fact checker. Every important claim receives evidence, supporting
 * sources, and a confidence score. When sources disagree, the conflict is
 * recorded and BOTH sides are kept; the platform never silently picks one.
 */

const AGREE_WORDS = ['confirms', 'states', 'found', 'shows', 'demonstrates', 'reports', 'according to'];
const DISAGREE_WORDS = ['disputes', 'contradicts', 'challenges', 'questions', 'debunked', 'unlikely', 'disagrees'];

/** True when a citation's evidence text signals support or opposition. */
function stance(citation: Citation, claim: Claim): 'support' | 'contradict' | 'neutral' {
  const text = citation.evidence.toLowerCase();
  const mentionsClaim = significantOverlap(text, claim.statement.toLowerCase()) >= 2;
  if (!mentionsClaim) return 'neutral';
  if (DISAGREE_WORDS.some((w) => text.includes(w))) return 'contradict';
  if (AGREE_WORDS.some((w) => text.includes(w))) return 'support';
  return 'neutral';
}

const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'was', 'were', 'could', 'that', 'this']);

/** Count significant words shared between evidence and claim. */
function significantOverlap(text: string, claim: string): number {
  const claimWords = new Set(claim.split(/\s+/).map((w) => w.replace(/[^a-z0-9]/g, '')).filter((w) => w.length > 3 && !STOP.has(w)));
  let overlap = 0;
  for (const word of text.split(/\s+/)) {
    const clean = word.replace(/[^a-z0-9]/g, '');
    if (claimWords.has(clean)) overlap += 1;
  }
  return overlap;
}

/**
 * Verify a single claim against every citation. Returns a verdict with
 * supporting and contradicting evidence. Confidence grows with support
 * count and shrinks when conflicts exist.
 */
export function verifyClaim(claim: Claim, citations: readonly Citation[]): ClaimVerdict {
  const supporting = citations.filter((c) => stance(c, claim) === 'support');
  const contradicting = citations.filter((c) => stance(c, claim) === 'contradict');

  if (supporting.length === 0 && contradicting.length === 0) {
    return {
      claimId: claim.id,
      status: 'unverified',
      confidence: 0.1,
      supporting: [],
      contradicting: [],
      note: 'no source found that mentions this claim',
    };
  }

  const confidence = confidenceFor(supporting.length, contradicting.length);
  if (contradicting.length > 0 && contradicting.length >= supporting.length) {
    return {
      claimId: claim.id,
      status: 'contradicted',
      confidence,
      supporting,
      contradicting,
      note: 'sources disagree; both sides recorded',
    };
  }
  return {
    claimId: claim.id,
    status: 'supported',
    confidence,
    supporting,
    contradicting,
  };
}

/**
 * Confidence heuristic: support raises it, conflicts lower it. Calibrated
 * to stay honest at low source counts.
 */
export function confidenceFor(support: number, conflict: number): number {
  if (support === 0) return 0.1;
  const base = 0.4 + Math.min(support, 5) * 0.1;
  const penalty = Math.min(conflict, 4) * 0.15;
  return clamp01(base - penalty);
}

/** Verify a batch of claims; conflicts are surfaced, never resolved. */
export function verifyClaims(claims: readonly Claim[], citations: readonly Citation[]): ClaimVerdict[] {
  return claims.map((claim) => verifyClaim(claim, citations));
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
