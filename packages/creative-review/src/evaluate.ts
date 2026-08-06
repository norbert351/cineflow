import type { CreativeBlueprint, CreativeReview, EmotionPoint, PacingPoint, RetentionRiskPoint, ScriptReport } from '@cineflow/shared';

/**
 * Creative review. Scores the blueprint on curiosity, emotional
 * consistency, retention, pacing, narrative progression, reveal timing,
 * and ending satisfaction. Predicts weak chapters from retention risks
 * and energy dips.
 */

export interface CreativeReviewContext {
  blueprint: CreativeBlueprint;
  emotions: readonly EmotionPoint[];
  pacing: readonly PacingPoint[];
  retention: readonly RetentionRiskPoint[];
}

export function evaluateCreative(script: ScriptReport, context: CreativeReviewContext): CreativeReview {
  const { blueprint, emotions, pacing, retention } = context;

  const curiosity = scoreCuriosity(blueprint);
  const emotionalConsistency = scoreEmotionalConsistency(emotions);
  const retentionScore = scoreRetention(retention);
  const pacingScore = scorePacing(pacing);
  const narrativeProgression = scoreProgression(blueprint);
  const revealTiming = scoreRevealTiming(blueprint, pacing);
  const endingSatisfaction = scoreEnding(blueprint, emotions);
  const overall = clamp01(
    curiosity * 0.2 +
      emotionalConsistency * 0.15 +
      retentionScore * 0.2 +
      pacingScore * 0.15 +
      narrativeProgression * 0.1 +
      revealTiming * 0.1 +
      endingSatisfaction * 0.1,
  );

  const issues: CreativeReview['issues'] = [];
  const weakChapters: string[] = [];

  if (curiosity < 0.6) issues.push({ type: 'weak-hook', severity: 'medium', detail: 'the opening curiosity score is low' });
  // every high retention risk flags its chapter, regardless of the overall score
  for (const risk of retention.filter((r) => r.risk === 'high')) {
    issues.push({ type: 'retention-drop', severity: 'high', detail: risk.reason, chapterId: risk.chapterId });
    weakChapters.push(risk.chapterId);
  }
  if (retentionScore < 0.6) {
    for (const risk of retention.filter((r) => r.risk === 'medium')) {
      issues.push({ type: 'retention-drop', severity: 'medium', detail: risk.reason, chapterId: risk.chapterId });
      weakChapters.push(risk.chapterId);
    }
  }
  for (const point of pacing) {
    if (point.mode === 'slow' && point.energy < 0.4) {
      issues.push({ type: 'pacing-drag', severity: 'medium', detail: 'slow and low-energy section', chapterId: point.chapterId });
      weakChapters.push(point.chapterId);
    }
  }
  if (endingSatisfaction < 0.6) issues.push({ type: 'weak-ending', severity: 'medium', detail: 'the ending satisfaction score is low' });
  if (emotionalConsistency < 0.6) issues.push({ type: 'inconsistent-emotion', severity: 'medium', detail: 'emotion energy swings are too large between chapters' });

  return {
    schemaVersion: '1.0.0',
    blueprintId: blueprint.scriptId,
    scores: {
      curiosity,
      emotionalConsistency,
      retention: retentionScore,
      pacing: pacingScore,
      narrativeProgression,
      revealTiming,
      endingSatisfaction,
      overall,
    },
    issues,
    weakChapters: [...new Set(weakChapters)],
    passed: overall >= 0.7,
    revision: 0,
  };
}

function scoreCuriosity(blueprint: CreativeBlueprint): number {
  const hasQuestions = blueprint.revealPlan.questions.length > 0;
  const hasDelayedReveals = blueprint.revealPlan.delayedReveals.length > 0;
  let score = 0.5;
  if (hasQuestions) score += 0.2;
  if (hasDelayedReveals) score += 0.2;
  if (blueprint.openingEmotion === 'curiosity') score += 0.1;
  return clamp01(score);
}

function scoreEmotionalConsistency(emotions: readonly EmotionPoint[]): number {
  if (emotions.length < 2) return 0.7;
  let swings = 0;
  for (let i = 1; i < emotions.length; i += 1) {
    const delta = Math.abs(emotions[i]!.energy - emotions[i - 1]!.energy);
    if (delta > 0.45) swings += 1;
  }
  return clamp01(0.9 - swings * 0.2);
}

function scoreRetention(retention: readonly RetentionRiskPoint[]): number {
  if (retention.length === 0) return 0.9;
  let penalty = 0;
  for (const risk of retention) {
    penalty += risk.risk === 'high' ? 0.25 : risk.risk === 'medium' ? 0.15 : 0.05;
  }
  return clamp01(1 - penalty);
}

function scorePacing(pacing: readonly PacingPoint[]): number {
  if (pacing.length < 2) return 0.7;
  // good pacing varies modes but never stays flat
  const modes = new Set(pacing.map((p) => p.mode));
  if (modes.size >= 3) return 0.85;
  if (modes.size === 2) return 0.7;
  return 0.5;
}

function scoreProgression(blueprint: CreativeBlueprint): number {
  const arc = blueprint.narrativeArc;
  const expected = ['curiosity', 'discovery', 'escalation', 'reveal', 'reflection', 'resolution'];
  let matches = 0;
  for (let i = 0; i < Math.min(arc.length, expected.length); i += 1) {
    if (arc[i] === expected[i]) matches += 1;
  }
  return clamp01(0.4 + (matches / expected.length) * 0.6);
}

function scoreRevealTiming(blueprint: CreativeBlueprint, pacing: readonly PacingPoint[]): number {
  // the reveal should land in the back half and at the pacing peak
  const revealChapter = blueprint.revealPlan.delayedReveals[0]?.payoffChapterId;
  if (!revealChapter) return 0.6;
  const index = pacing.findIndex((p) => p.chapterId === revealChapter);
  const total = pacing.length;
  if (index < 0 || total < 2) return 0.6;
  const position = index / (total - 1);
  if (position >= 0.55 && position <= 0.85) return 0.9;
  return 0.6;
}

function scoreEnding(blueprint: CreativeBlueprint, emotions: readonly EmotionPoint[]): number {
  let score = 0.5;
  if (blueprint.endingEmotion === 'satisfaction' || blueprint.endingEmotion === 'resolution') score += 0.25;
  const last = emotions[emotions.length - 1];
  if (last && (last.primary === 'reflection' || last.primary === 'satisfaction')) score += 0.15;
  return clamp01(score);
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
