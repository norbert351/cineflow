import type { EditIssue, EditPlan, EditReview, EditReviewMetric } from '@cineflow/shared';
import { clamp01 } from '@cineflow/edit-decisions';

/**
 * Edit quality review. Evaluates narration alignment, pacing, rhythm, visual
 * diversity, continuity, emotional alignment, transition quality, motion
 * quality, attention risk, effect discipline, audio interaction, creative
 * blueprint compliance, timeline integrity, and the boredom metrics and
 * opening alignment check carried in the plan. HIGH and CRITICAL issues
 * always prevent approval, regardless of the overall score.
 */

export const SEVERITY_WEIGHT: Record<EditIssue['severity'], number> = {
  low: 0.2,
  medium: 0.45,
  high: 0.7,
  critical: 1,
};

const METRIC_WEIGHTS: Record<EditReviewMetric, number> = {
  narrationAlignment: 0.12,
  pacing: 0.08,
  rhythm: 0.08,
  visualDiversity: 0.08,
  continuity: 0.08,
  emotionalAlignment: 0.06,
  transitionQuality: 0.08,
  motionQuality: 0.08,
  attentionRisk: 0.12,
  effectDiscipline: 0.08,
  audioInteraction: 0.05,
  blueprintCompliance: 0.05,
  timelineIntegrity: 0.04,
};

export interface ReviewOptions {
  passThreshold?: number;
  revision?: number;
}

export function reviewEdit(plan: EditPlan, options: ReviewOptions = {}): EditReview {
  const passThreshold = options.passThreshold ?? 0.8;
  const revision = options.revision ?? plan.review?.revision ?? 0;
  const editVersion = plan.editVersion;

  const scenes = scenesOf(plan);
  const sceneCount = Math.max(1, scenes.length);
  const rhythmIssues = plan.rhythmMap.issues;
  const attentionRisks = plan.attentionMap.risks;
  const issues: EditIssue[] = [];
  let issueCounter = 0;
  const addIssue = (severity: EditIssue['severity'], metric: EditReviewMetric, detail: string, regionId?: string): void => {
    issueCounter += 1;
    issues.push({ id: `edit-issue-${issueCounter}`, severity, metric, regionId, detail });
  };

  // --- narration alignment ---
  const narrationSyncRisks = attentionRisks.filter((risk) =>
    ['visual-narration-mismatch', 'delayed-visual-response', 'premature-reveal', 'narration-without-visual-support'].includes(risk.kind),
  );
  const narrationAlignment = clamp01(1 - narrationSyncRisks.length / Math.max(1, attentionRisks.length));
  for (const risk of narrationSyncRisks) {
    addIssue(risk.level === 'high' || risk.level === 'critical' ? 'high' : 'medium', 'narrationAlignment', risk.detail, risk.regionId);
  }

  // --- boredom metrics (professional editor phase) ---
  const boredom = plan.boredomMetrics;
  if (boredom && boredom.assetNovelty < 0.5) {
    addIssue('high', 'visualDiversity', `asset novelty ${boredom.assetNovelty.toFixed(2)}: repeated assets without editorial justification`);
  }
  if (boredom && boredom.visualVariety < 0.4) {
    addIssue('medium', 'visualDiversity', `visual variety ${boredom.visualVariety.toFixed(2)}: the edit repeats shot types`);
  }
  if (boredom && boredom.openingStrength < 0.5) {
    addIssue('high', 'attentionRisk', `opening strength ${boredom.openingStrength.toFixed(2)}: the hook does not visibly change early`);
  }
  if (boredom && boredom.chapterProgression < 0.5) {
    addIssue('medium', 'pacing', `chapter progression ${boredom.chapterProgression.toFixed(2)}: chapters open with the same visual as the previous one ended`);
  }
  if (boredom && boredom.shotDurationVariance < 0.3) {
    addIssue('medium', 'rhythm', `shot duration variance ${boredom.shotDurationVariance.toFixed(2)}: every shot is the same length`);
  }
  if (boredom && boredom.audioVariety < 0.4) {
    addIssue('medium', 'audioInteraction', `audio variety ${boredom.audioVariety.toFixed(2)}: the same sfx or music pattern repeats across beats`);
  }

  // --- opening alignment (professional editor phase) ---
  if (plan.openingAlignment?.checked && !plan.openingAlignment.passed) {
    for (const detail of plan.openingAlignment.issues.slice(0, 2)) {
      addIssue('high', 'narrationAlignment', `opening alignment: ${detail}`);
    }
  }

  // --- editorial checklist (Phase 16: human-like editorial decision making) ---
  const checklist = plan.editorialChecklist;
  if (checklist?.checked) {
    const failedAnswers = [
      ['visualCommunicatesNarration', 'narrationAlignment', 'a beat visual does not communicate its narration'],
      ['visualAddsInformation', 'visualDiversity', 'a beat visual adds no new information (semantic repeat)'],
      ['overRepresented', 'visualDiversity', 'a visual is represented too many times'],
      ['betterModalityAvailable', 'visualDiversity', 'a different visual modality would communicate better'],
      ['storyDrivenCuts', 'pacing', 'cuts are not story-driven'],
      ['musicMatchesEmotion', 'emotionalAlignment', 'music does not match the emotional state'],
      ['sfxHasReason', 'audioInteraction', 'an SFX lacks a reason'],
      ['enoughVisualVariety', 'visualDiversity', 'the viewer is not seeing enough visual variety'],
      ['openingCompelling', 'attentionRisk', 'the opening is not immediately compelling'],
      ['endingEarned', 'pacing', 'the ending does not feel earned'],
    ] as const;
    for (const [key, metric, label] of failedAnswers) {
      if (checklist[key] === false) {
        addIssue('high', metric, `editorial checklist: ${label}`);
      }
    }
    for (const detail of checklist.issues ?? []) {
      addIssue('medium', 'pacing', `editorial checklist note: ${detail}`);
    }
  }

  // --- pacing ---
  const pacingRisks = rhythmIssues.filter((issue) => ['slow-section', 'rapid-cuts', 'abrupt-pacing-change'].includes(issue.type));
  const pacing = clamp01(1 - pacingRisks.length / sceneCount);
  for (const issue of pacingRisks) {
    addIssue(issue.severity === 'high' ? 'high' : 'medium', 'pacing', issue.detail, issue.regionId);
  }

  // --- rhythm ---
  const { averageShotDurationMs, shotDurationVarianceMs, cutFrequencyPerMin } = plan.rhythmMap.metrics;
  const cv = averageShotDurationMs > 0 ? shotDurationVarianceMs / averageShotDurationMs : 0;
  const rhythm = clamp01(1 - Math.min(1, Math.abs(cv - 0.4) * 1.2) - Math.min(0.3, Math.max(0, cutFrequencyPerMin - 40) / 100));
  const overEdited = rhythmIssues.find((issue) => issue.type === 'over-edited');
  if (overEdited) addIssue('high', 'rhythm', overEdited.detail, overEdited.regionId);

  // --- visual diversity ---
  const repetitionRisks = attentionRisks.filter((risk) => ['repeated-footage', 'repeated-visual', 'weak-visual-change'].includes(risk.kind));
  const visualDiversity = clamp01(1 - repetitionRisks.length / sceneCount);
  for (const risk of repetitionRisks) {
    addIssue(risk.level === 'high' || risk.level === 'critical' ? 'high' : 'medium', 'visualDiversity', risk.detail, risk.regionId);
  }

  // --- continuity ---
  const continuityViolations = attentionRisks.filter((risk) => risk.kind === 'weak-visual-change').length;
  const continuity = clamp01(1 - continuityViolations / sceneCount);

  // --- emotional alignment ---
  const duckingScenes = new Set(plan.audioInteractionMap.entries.filter((entry) => entry.kind === 'voiceover-ducking').map((entry) => entry.sceneId)).size;
  const musicCoverage = duckingScenes / sceneCount;
  const emotionalAlignment = clamp01(0.6 * musicCoverage + 0.4 * Math.min(1, plan.audioInteractionMap.entries.length / sceneCount));
  if (emotionalAlignment < 0.5) {
    addIssue('medium', 'emotionalAlignment', 'audio interactions are sparse; music under narration is thin');
  }

  // --- transition quality ---
  const transitions = plan.transitionMap.entries;
  const nonCut = transitions.filter((entry) => entry.type !== 'hard-cut').length;
  const repetitivePattern = transitions.filter((entry) => entry.type !== 'hard-cut' && entry.patternVariant > 0).length;
  const transitionQuality = clamp01(0.7 + (nonCut / Math.max(1, transitions.length)) * 0.3 - repetitivePattern * 0.1);
  if (repetitivePattern >= 2) {
    addIssue('medium', 'transitionQuality', `${repetitivePattern} repeated non-cut transition patterns`);
  }

  // --- motion quality ---
  const motionEntries = plan.motionMap.entries;
  const unexplained = motionEntries.filter((entry) => entry.reason.length < 8 || entry.intensity > 0.9).length;
  const motionQuality = clamp01(1 - unexplained / Math.max(1, motionEntries.length));
  for (const entry of motionEntries.filter((motion) => motion.intensity > 0.9)) {
    addIssue('medium', 'motionQuality', `motion ${entry.kind} on ${entry.sceneId} is over-intense`, entry.regionId);
  }

  // --- attention risk ---
  const weightedRisk = attentionRisks.reduce((sum, risk) => sum + SEVERITY_WEIGHT[risk.level], 0);
  const attentionRisk = clamp01(1 - weightedRisk / sceneCount);
  for (const risk of attentionRisks) {
    if (risk.level === 'critical') {
      addIssue('critical', 'attentionRisk', risk.detail, risk.regionId);
    } else if (risk.level === 'high') {
      addIssue('high', 'attentionRisk', risk.detail, risk.regionId);
    }
  }

  // --- effect discipline ---
  const effectsPerScene = new Map<string, number>();
  for (const effect of plan.motionMap.entries) {
    effectsPerScene.set(effect.sceneId, (effectsPerScene.get(effect.sceneId) ?? 0) + 1);
  }
  const crowdedScenes = [...effectsPerScene.values()].filter((count) => count > 2).length;
  const effectDiscipline = clamp01(1 - crowdedScenes / sceneCount);
  if (crowdedScenes > 0) {
    addIssue('medium', 'effectDiscipline', `${crowdedScenes} scenes carry more than two scheduled effects`);
  }

  // --- audio interaction ---
  const audioCount = plan.audioInteractionMap.entries.length;
  const audioInteraction = clamp01(Math.min(1, audioCount / (sceneCount * 0.6)));
  if (audioCount === 0) {
    addIssue('medium', 'audioInteraction', 'no audio interactions planned; music and sfx may collide');
  }

  // --- blueprint compliance ---
  const decisions = plan.decisions;
  const traced = decisions.filter((decision) => decision.source.length > 0 && decision.reason.length > 0).length;
  const blueprintCompliance = clamp01(traced / Math.max(1, decisions.length));

  // --- timeline integrity ---
  const regionIds = new Set(scenes.map((scene) => scene.regionId));
  const validRegions = decisions.filter((decision) => regionIds.has(decision.regionId)).length;
  const transitionCoverage = transitions.length >= Math.max(0, scenes.length - 1);
  const timelineIntegrity = clamp01((validRegions / Math.max(1, decisions.length)) * 0.7 + (transitionCoverage ? 0.3 : 0));
  if (!transitionCoverage) {
    addIssue('high', 'timelineIntegrity', 'not every scene boundary has a transition decision');
  }

  const scores = {
    narrationAlignment,
    pacing,
    rhythm,
    visualDiversity,
    continuity,
    emotionalAlignment,
    transitionQuality,
    motionQuality,
    attentionRisk,
    effectDiscipline,
    audioInteraction,
    blueprintCompliance,
    timelineIntegrity,
  };

  const overall = (Object.keys(METRIC_WEIGHTS) as EditReviewMetric[]).reduce(
    (sum, metric) => sum + scores[metric] * METRIC_WEIGHTS[metric],
    0,
  );

  const blocking = issues.some((issue) => issue.severity === 'high' || issue.severity === 'critical');
  const passed = overall >= passThreshold && !blocking;

  return {
    schemaVersion: '1.0.0',
    editVersion,
    scores,
    overall,
    issues,
    passed,
    revision,
  };
}

/** Scene identity derived from the edit maps, decoupled from the timeline. */
function scenesOf(plan: EditPlan): Array<{ regionId: string; sceneId: string }> {
  const seen = new Set<string>();
  const result: Array<{ regionId: string; sceneId: string }> = [];
  const consider = (sceneId: string | undefined, regionId: string): void => {
    if (!sceneId || seen.has(sceneId)) return;
    seen.add(sceneId);
    result.push({ regionId, sceneId });
  };
  for (const entry of plan.motionMap.entries) consider(entry.sceneId, entry.regionId);
  for (const decision of plan.decisions) consider(decision.sceneId, decision.regionId);
  for (const risk of plan.attentionMap.risks) consider(risk.sceneId, risk.regionId);
  for (const entry of plan.audioInteractionMap.entries) consider(entry.sceneId, entry.regionId);
  return result;
}
