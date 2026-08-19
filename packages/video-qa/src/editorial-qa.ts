import type { ChannelConfig, EditPlan, QualityIssue } from '@cineflow/shared';
import type { AnalysisContext } from '@cineflow/video-analysis';

/**
 * Editorial QA: the professional-editor quality layer measured on the plan
 * and the artifact. A technically valid MP4 is NOT a professionally edited
 * video. These checks make the editorial contract measurable:
 *
 * - semantic alignment: narration beats resolve to a visual modality that
 *   communicates the sentence (not just "topic keyword exists")
 * - visual repetition: different files that look the same (semantic reuse)
 * - visual modality diversity: the edit alternates modalities instead of
 *   shark → shark → shark
 * - opening alignment: the first visual directly supports the hook
 * - voice-profile compliance: the narration honors the channel voice profile
 * - story arc: beats progress through the arc (HOOK → ... → PAYOFF)
 */

export interface EditorialQaInput {
  analysis: AnalysisContext;
  scenes: Array<{ sceneId: string; startMs: number; endMs: number; assetRefs: string[] }>;
  narration: Array<{ sentenceId: string; text: string; startMs: number; endMs: number; sceneId?: string }>;
  editPlan?: EditPlan;
  visualPlan?: {
    scenes: Array<{
      sceneId: string;
      selectedAssets: Array<{ assetRef: string; score?: { narrationMatch?: number; semanticRelevance?: number } }>;
    }>;
  };
  channel: ChannelConfig;
  expectedDurationMs: number;
}

interface EditorialFinding {
  severity: 'low' | 'medium' | 'high';
  description: string;
  detail: string;
  startMs: number;
  endMs: number;
  expectedBehavior: string;
  actualBehavior: string;
  confidence: number;
}

/** Narration-to-visual semantic alignment from the VisualPlan scores. */
function semanticAlignment(input: EditorialQaInput): { score: number; rows: Array<{ sceneId: string; score: number | null }> } {
  const rows = input.scenes.map((scene) => {
    const visualScene = input.visualPlan?.scenes.find((entry) => entry.sceneId === scene.sceneId);
    if (!visualScene || visualScene.selectedAssets.length === 0) return { sceneId: scene.sceneId, score: null };
    const scores = visualScene.selectedAssets
      .map((asset) => asset.score?.narrationMatch ?? asset.score?.semanticRelevance)
      .filter((score): score is number => typeof score === 'number' && Number.isFinite(score))
      // Scores may arrive on the 0-10 contract scale or the 0-1 convenience
      // scale; normalize to 0-1 so the /10 comparison below is scale-safe.
      .map((score) => (score > 1 ? score / 10 : score));
    return { sceneId: scene.sceneId, score: scores.length > 0 ? Math.max(...scores) : null };
  });
  const measured = rows.filter((row) => row.score !== null);
  const score = measured.length > 0 ? measured.reduce((sum, row) => sum + (row.score ?? 0), 0) / measured.length : 0;
  return { score, rows };
}

/**
 * Run the editorial QA checks. Returns editorial-category QualityIssues.
 * The checks are plan-side where the plan carries the decision (semantic
 * signature, modality, arc stage) and artifact-side where the render can
 * prove or refute it (scene changes, static holds).
 */
export function analyzeEditorial(input: EditorialQaInput): QualityIssue[] {
  const { editPlan, channel, expectedDurationMs } = input;
  const issues: QualityIssue[] = [];
  let counter = 0;
  const add = (finding: EditorialFinding, category: 'visual' | 'narration' | 'creative' | 'pacing' | 'retention' = 'visual') => {
    counter += 1;
    issues.push({
      issueId: `editorial-${counter}`,
      category,
      severity: finding.severity,
      startMs: finding.startMs,
      endMs: finding.endMs,
      description: finding.description,
      evidence: { method: 'editorial-qa', detail: finding.detail },
      expectedBehavior: finding.expectedBehavior,
      actualBehavior: finding.actualBehavior,
      source: 'editorial-qa',
      confidence: finding.confidence,
      recommendedAction: 'revise the editing logic (beat design / asset selection), not the thresholds',
      rootCause: finding.detail,
      expectedImprovement: 'the measured editorial metric improves on revision',
    });
  };

  // ---- semantic alignment (the most important correction) ----
  const { score: alignmentScore, rows } = semanticAlignment(input);
  const lowAlignment = rows.filter((row) => row.score !== null && row.score < 0.5);
  if (lowAlignment.length > 0) {
    const first = rows.find((row) => row.score !== null && row.score < 0.5);
    const scene = input.scenes.find((entry) => entry.sceneId === first?.sceneId);
    add({
      severity: 'high',
      description: `Narration-visual mismatch in ${lowAlignment.length} scene(s): the visual does not communicate the exact narration`,
      detail: `semantic alignment ${(alignmentScore * 10).toFixed(1)}/10; scenes below 5/10: ${lowAlignment.map((row) => row.sceneId).join(', ')}. The visual must answer 'what is the viewer hearing right now'`,
      startMs: scene?.startMs ?? 0,
      endMs: scene?.endMs ?? expectedDurationMs,
      expectedBehavior: 'every narration beat resolves to a visual that communicates that exact sentence',
      actualBehavior: `${lowAlignment.length} scene(s) score below the 5/10 alignment floor`,
      confidence: 0.85,
    }, 'narration');
  } else if (alignmentScore >= 0.5) {
    add({
      severity: 'low',
      description: `Semantic alignment ${(alignmentScore * 10).toFixed(1)}/10`,
      detail: `average narration-to-visual alignment ${(alignmentScore * 10).toFixed(1)}/10 across ${rows.length} scenes`,
      startMs: 0,
      endMs: expectedDurationMs,
      expectedBehavior: 'visuals communicate their narration',
      actualBehavior: `alignment ${(alignmentScore * 10).toFixed(1)}/10`,
      confidence: 0.8,
    }, 'creative');
  }

  // ---- visual repetition: beats must add information, not re-show it ----
  // Multiple sentences inside ONE scene legitimately share that scene's
  // visual (narration flows while the shot holds). Repetition only counts
  // when the SAME semantic experience recurs across DIFFERENT scenes —
  // dedupe by sceneId before counting, mirroring the director's rule.
  const beats = editPlan?.beats ?? [];
  const signatureByScene = new Map<string, string>();
  for (const beat of beats) {
    if (beat.semanticSignature && beat.sceneId) {
      const key = [
        beat.semanticSignature.subject,
        beat.semanticSignature.cameraAngle,
        beat.semanticSignature.visualAction,
        beat.semanticSignature.environment,
        beat.semanticSignature.framing,
      ].join('|');
      if (!signatureByScene.has(beat.sceneId)) {
        signatureByScene.set(beat.sceneId, key);
      }
    }
  }
  const signatureCounts = new Map<string, number>();
  for (const key of signatureByScene.values()) {
    signatureCounts.set(key, (signatureCounts.get(key) ?? 0) + 1);
  }
  const repeatedSignatures = [...signatureCounts.entries()].filter(([, count]) => count > 1);
  if (repeatedSignatures.length > 0) {
    const first = beats.find((beat) => {
      if (!beat.semanticSignature) return false;
      const key = [
        beat.semanticSignature.subject,
        beat.semanticSignature.cameraAngle,
        beat.semanticSignature.visualAction,
        beat.semanticSignature.environment,
        beat.semanticSignature.framing,
      ].join('|');
      return signatureCounts.get(key) !== undefined && (signatureCounts.get(key) ?? 0) > 1;
    });
    add({
      severity: 'high',
      description: `${repeatedSignatures.length} semantic signature(s) repeat: different files still look like the same visual`,
      detail: repeatedSignatures.map(([key, count]) => `'${key.slice(0, 60)}' ×${count}`).join('; '),
      startMs: first?.narrationStartMs ?? 0,
      endMs: first?.narrationEndMs ?? expectedDurationMs,
      expectedBehavior: 'each beat adds a visually new experience (subject, angle, action, or environment changes)',
      actualBehavior: 'the same semantic experience is shown more than once',
      confidence: 0.9,
    });
  }

  // ---- visual modality diversity (contrast) ----
  const visualTypes = beats.map((beat) => beat.visualType ?? 'unknown');
  const typeCounts = new Map<string, number>();
  for (const type of visualTypes) typeCounts.set(type, (typeCounts.get(type) ?? 0) + 1);
  const dominant = [...typeCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (dominant && beats.length >= 5 && dominant[1] / beats.length > 0.6) {
    add({
      severity: 'medium',
      description: `Visual modality dominance: '${dominant[0]}' carries ${dominant[1]}/${beats.length} beats`,
      detail: `the edit leans on one modality (${dominant[0]}); a documentary alternates wide → close-up → diagram → comparison → environment`,
      startMs: 0,
      endMs: expectedDurationMs,
      expectedBehavior: 'visual modalities alternate with the narration',
      actualBehavior: `one modality covers ${(dominant[1] / beats.length * 100).toFixed(0)}% of beats`,
      confidence: 0.75,
    });
  }

  // ---- opening: first visual must directly support the hook ----
  const opening = editPlan?.openingAlignment;
  if (opening?.checked && !opening.passed) {
    add({
      severity: 'high',
      description: 'The opening does not immediately support the hook',
      detail: opening.issues.slice(0, 2).join('; '),
      startMs: 0,
      endMs: Math.min(8000, expectedDurationMs),
      expectedBehavior: 'the first 5-10s establishes what is happening, why it matters, and the question investigated',
      actualBehavior: opening.issues[0] ?? 'opening alignment failed',
      confidence: 0.9,
    }, 'retention');
  }

  // ---- voice-profile compliance ----
  if (channel.voiceProfile && beats.length > 0) {
    const offProfile = beats.filter((beat) => {
      const delivery = beat.narrationDirection?.delivery ?? '';
      return delivery.length > 0 && !delivery.toLowerCase().includes(channel.voiceProfile!.delivery!.toLowerCase().split(' ')[0] ?? '');
    });
    if (offProfile.length > 0) {
      add({
        severity: 'medium',
        description: `${offProfile.length} beat(s) deviate from the channel voice profile`,
        detail: `channel delivery '${channel.voiceProfile.delivery}' vs beat deliveries: ${offProfile.slice(0, 3).map((beat) => beat.narrationDirection?.delivery).join(', ')}`,
        startMs: offProfile[0]?.narrationStartMs ?? 0,
        endMs: offProfile[offProfile.length - 1]?.narrationEndMs ?? expectedDurationMs,
        expectedBehavior: `narration delivery honors the channel voice profile (${channel.voiceProfile.delivery})`,
        actualBehavior: 'some beats carry a delivery that contradicts the profile',
        confidence: 0.6,
      }, 'narration');
    }
  }

  // ---- story arc coverage ----
  const arcStages = new Set(beats.map((beat) => beat.arcStage ?? '').filter(Boolean));
  const hookPresent = [...arcStages].some((stage) => stage === 'HOOK');
  const payoffPresent = [...arcStages].some((stage) => stage === 'PAYOFF');
  if (beats.length >= 4 && (!hookPresent || !payoffPresent)) {
    add({
      severity: 'medium',
      description: 'The story arc is incomplete',
      detail: `arc stages present: ${[...arcStages].join(', ') || 'none'}; a documentary edit needs at least a HOOK and a PAYOFF`,
      startMs: 0,
      endMs: expectedDurationMs,
      expectedBehavior: 'the visual sequence progresses with the narrative (HOOK → ... → PAYOFF)',
      actualBehavior: hookPresent ? 'missing PAYOFF' : 'missing HOOK',
      confidence: 0.7,
    }, 'creative');
  }

  // ---- editing rhythm: no fixed 3-6s rule; duration must follow narration ----
  if (beats.length >= 3) {
    const durations = beats.map((beat) => beat.narrationEndMs - beat.narrationStartMs);
    const mean = durations.reduce((sum, d) => sum + d, 0) / durations.length;
    const variance = durations.reduce((sum, d) => sum + (d - mean) ** 2, 0) / durations.length;
    const cv = mean > 0 ? Math.sqrt(variance) / mean : 0;
    if (cv < 0.15) {
      add({
        severity: 'medium',
        description: 'Every shot is nearly the same length; the edit follows a clock, not the narration',
        detail: `shot duration coefficient of variation ${cv.toFixed(2)}; a documentary varies shot length with information density and emotional intensity`,
        startMs: 0,
        endMs: expectedDurationMs,
        expectedBehavior: 'shot durations vary with narration importance, visual complexity, and emotional intensity',
        actualBehavior: `durations are uniform (CV ${cv.toFixed(2)})`,
        confidence: 0.8,
      }, 'pacing');
    }
  }

  // ---- ending: the final beat should feel earned, not drag ----
  const last = beats[beats.length - 1];
  if (last && last.narrationEndMs - last.narrationStartMs > 12000) {
    add({
      severity: 'medium',
      description: `The ending beat holds for ${Math.round((last.narrationEndMs - last.narrationStartMs) / 1000)}s; the payoff drags`,
      detail: `final beat ${last.beatId} spans ${last.narrationStartMs}ms-${last.narrationEndMs}ms`,
      startMs: last.narrationStartMs,
      endMs: last.narrationEndMs,
      expectedBehavior: 'the ending lands and resolves without overstaying',
      actualBehavior: 'the final shot holds past the payoff',
      confidence: 0.7,
    }, 'pacing');
  }

  // ---- artifact-side: static long holds (the render proves or refutes) ----
  const longStatic = input.analysis.repeatedRanges?.filter((range) => range.durationMs >= 6000) ?? [];
  if (longStatic.length > 0) {
    add({
      severity: 'high',
      description: `${longStatic.length} long static section(s) in the rendered artifact`,
      detail: longStatic.map((range) => `${Math.round(range.timeMs)}ms (+${Math.round(range.durationMs / 1000)}s)`).join('; '),
      startMs: longStatic[0]?.timeMs ?? 0,
      endMs: (longStatic[longStatic.length - 1]?.timeMs ?? 0) + (longStatic[longStatic.length - 1]?.durationMs ?? 0),
      expectedBehavior: 'the rendered video never holds one static frame for 6+s',
      actualBehavior: 'the artifact contains long static holds',
      confidence: 0.95,
    }, 'retention');
  }

  return issues;
}
