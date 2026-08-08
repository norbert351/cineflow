import type { QualityIssue, QualityScores } from '@cineflow/shared';

/**
 * The Film Critic evaluates the complete production like a director, editor
 * and viewer would. It never rewrites the video, it produces structured
 * criticism from the measured facts: the issues, the scores and the analysis
 * evidence. No AI provider is required for this layer.
 */

export interface CriticPerspective {
  name: string;
  assessment: string;
  strengths: string[];
  weaknesses: string[];
}

export interface FilmCritique {
  overallAssessment: string;
  perspectives: CriticPerspective[];
  keyStrengths: string[];
  keyWeaknesses: string[];
  viewerNote: string;
}

export interface CriticInput {
  issues: QualityIssue[];
  scores: QualityScores;
  expectedDurationMs: number;
  sceneCount: number;
  detectedSceneCount: number;
  repeatedFootageCount: number;
  silenceRatio: number;
}

function categoryIssues(issues: QualityIssue[], category: QualityIssue['category']): QualityIssue[] {
  return issues.filter((issue) => issue.category === category);
}

function scoreWord(score: number): string {
  if (score >= 8.5) return 'strong';
  if (score >= 7) return 'solid';
  if (score >= 5.5) return 'passable';
  if (score >= 4) return 'weak';
  return 'failing';
}

function strengthLines(issues: QualityIssue[], category: QualityIssue['category']): string[] {
  const count = issues.filter((issue) => issue.category === category && (issue.severity === 'high' || issue.severity === 'critical')).length;
  return count === 0 ? ['no high or critical issues in this dimension'] : [];
}

export function writeCritique(input: CriticInput): FilmCritique {
  const { issues, scores, expectedDurationMs, sceneCount, detectedSceneCount, repeatedFootageCount, silenceRatio } = input;
  const criticals = issues.filter((issue) => issue.severity === 'critical');
  const highs = issues.filter((issue) => issue.severity === 'high');
  const seconds = Math.round(expectedDurationMs / 1000);
  const minutes = (seconds / 60).toFixed(1);

  const perspectives: CriticPerspective[] = [];
  perspectives.push({
    name: 'director',
    assessment: `The piece is a ${scoreWord(scores.creative)} ${minutes} minute production. ${scores.creative >= 7 ? 'The approved creative intent carries through.' : 'The finished video diverges from the approved creative intent.'}`,
    strengths: strengthLines(issues, 'creative'),
    weaknesses: categoryIssues(issues, 'creative').slice(0, 3).map((issue) => issue.description),
  });
  perspectives.push({
    name: 'film-editor',
    assessment: `Pacing scores ${scores.pacing.toFixed(1)} with ${detectedSceneCount} detected scene changes across ${sceneCount} planned scenes. ${detectedSceneCount < sceneCount ? 'The edit under-delivers on the planned rhythm.' : 'The edit follows the planned rhythm.'}`,
    strengths: strengthLines(issues, 'pacing'),
    weaknesses: categoryIssues(issues, 'pacing').concat(categoryIssues(issues, 'visual').slice(0, 2)).slice(0, 3).map((issue) => issue.description),
  });
  perspectives.push({
    name: 'documentary-editor',
    assessment: `Narration alignment scores ${scores.narrationAlignment.toFixed(1)}. ${scores.narrationAlignment >= 7 ? 'The narration is supported by the visuals.' : 'Some narration lacks visual support.'}`,
    strengths: strengthLines(issues, 'narration'),
    weaknesses: categoryIssues(issues, 'narration').slice(0, 3).map((issue) => issue.description),
  });
  perspectives.push({
    name: 'retention-editor',
    assessment: `Retention potential scores ${scores.retentionPotential.toFixed(1)}. ${repeatedFootageCount > 0 ? repeatedFootageCount + ' repeated footage segments are the main drop-off risk.' : 'No repeated footage drags the pacing.'}`,
    strengths: strengthLines(issues, 'retention'),
    weaknesses: categoryIssues(issues, 'retention').slice(0, 3).map((issue) => issue.description),
  });
  perspectives.push({
    name: 'sound-designer',
    assessment: `Audio scores ${scores.audio.toFixed(1)} with ${(silenceRatio * 100).toFixed(0)}% silence. ${scores.audio >= 7 ? 'The mix is healthy.' : 'The mix needs attention.'}`,
    strengths: strengthLines(issues, 'audio'),
    weaknesses: categoryIssues(issues, 'audio').slice(0, 3).map((issue) => issue.description),
  });
  perspectives.push({
    name: 'viewer',
    assessment: `Overall the video scores ${scores.overall.toFixed(1)}. ${criticals.length > 0 ? 'A critical problem makes this unwatchable as-is.' : highs.length > 0 ? 'Noticeable problems would push viewers away.' : 'This is a watchable, finished piece.'}`,
    strengths: keyStrengths(issues, scores),
    weaknesses: keyWeaknesses(issues),
  });

  return {
    overallAssessment:
      criticals.length > 0
        ? `REJECTED: ${criticals.length} critical issue${criticals.length > 1 ? 's' : ''} (${criticals.map((issue) => issue.category).join(', ')}) must be fixed before this can publish.`
        : highs.length > 0
          ? `REVISION_REQUIRED: ${highs.length} high issue${highs.length > 1 ? 's' : ''} need attention before publication.`
          : `PASS: a ${scoreWord(scores.overall)} production ready for the export stage.`,
    perspectives,
    keyStrengths: keyStrengths(issues, scores),
    keyWeaknesses: keyWeaknesses(issues),
    viewerNote: `${seconds}s, ${detectedSceneCount} cuts, ${(silenceRatio * 100).toFixed(0)}% silence. ${repeatedFootageCount > 0 ? 'Expect repetition to cost retention.' : 'Variety holds attention.'}`,
  };
}

function keyStrengths(issues: QualityIssue[], scores: QualityScores): string[] {
  const strengths: string[] = [];
  if (scores.technical >= 8) strengths.push('technically clean render');
  if (scores.audio >= 8) strengths.push('healthy audio mix');
  if (scores.narrationAlignment >= 8) strengths.push('narration is well supported');
  if (scores.caption >= 8) strengths.push('captions are consistent');
  if (issues.filter((issue) => issue.severity === 'high' || issue.severity === 'critical').length === 0) strengths.push('no high or critical issues');
  return strengths.length > 0 ? strengths : ['no standout strengths recorded'];
}

function keyWeaknesses(issues: QualityIssue[]): string[] {
  const top = issues
    .filter((issue) => issue.severity === 'high' || issue.severity === 'critical')
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1))
    .slice(0, 5)
    .map((issue) => `[${issue.severity}] ${issue.description} (${issue.startMs}-${issue.endMs}ms)`);
  return top.length > 0 ? top : ['no critical weaknesses found'];
}
