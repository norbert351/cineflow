import type { EditDecision, EditPlan } from '@cineflow/shared';
import { createDecision } from '@cineflow/edit-decisions';

/**
 * Edit revision loop. When the review fails, only the affected timeline
 * regions are revised — the edit is never regenerated wholesale. Every
 * revision records the issue, its cause, the affected region, the new
 * decision, the reason, and the expected improvement. Replacement decisions
 * always draw from the approved VisualPlan alternatives, never from a new
 * search.
 */

export interface RevisionContext {
  visualPlan?: { scenes: Array<{ sceneId: string; alternativeAssets: Array<{ asset: { provider: string; providerItemId: string } }> }> };
}

export interface RevisionResult {
  plan: EditPlan;
  applied: number;
}

export function reviseEdit(plan: EditPlan, context: RevisionContext = {}): RevisionResult {
  const clone = JSON.parse(JSON.stringify(plan)) as EditPlan;
  const decisions = [...clone.decisions];
  const existing = new Set(decisions.map((decision) => decision.decisionId));
  const applied: EditDecision[] = [];

  const push = (decision: EditDecision): void => {
    if (existing.has(decision.decisionId)) return;
    existing.add(decision.decisionId);
    decisions.push(decision);
    applied.push(decision);
  };

  for (const issue of clone.review.issues) {
    const regionId = issue.regionId ?? regionOf(clone, issue);
    if (!regionId) continue;
    switch (issue.metric) {
      case 'narrationAlignment': {
        if (issue.detail.includes('without visual support') || issue.detail.includes('information density')) {
          push(
            createDecision({
              type: 'graphic',
              regionId,
              sceneId: sceneOf(clone, regionId),
              reason: issue.detail,
              source: `edit-revision:${issue.metric}`,
              priority: 0.7,
              confidence: 0.75,
              expectedEffect: 'visual reinforcement mid-narration reduces drop-off',
              params: { action: 'add', kind: 'lower-third' },
            }),
          );
        } else if (issue.detail.includes('premature')) {
          push(
            createDecision({
              type: 'graphic',
              regionId,
              sceneId: sceneOf(clone, regionId),
              reason: issue.detail,
              source: `edit-revision:${issue.metric}`,
              priority: 0.6,
              expectedEffect: 'reveal lands on the narration beat',
              params: { action: 'delay', ms: 600 },
            }),
          );
        } else if (issue.detail.includes('mismatch') || issue.detail.includes('chapter')) {
          const replacement = replacementAsset(context, sceneOf(clone, regionId));
          if (replacement) {
            push(
              createDecision({
                type: 'replace',
                regionId,
                sceneId: sceneOf(clone, regionId),
                reason: issue.detail,
                source: `edit-revision:${issue.metric}`,
                priority: 0.8,
                confidence: 0.7,
                expectedEffect: 'visual matches the new chapter',
                params: { asset: replacement, from: 'approved-visual-plan' },
              }),
            );
          }
        }
        break;
      }

      case 'visualDiversity':
      case 'continuity': {
        const replacement = replacementAsset(context, sceneOf(clone, regionId));
        if (replacement) {
          push(
            createDecision({
              type: 'replace',
              regionId,
              sceneId: sceneOf(clone, regionId),
              reason: issue.detail,
              source: `edit-revision:${issue.metric}`,
              priority: 0.8,
              confidence: 0.7,
              expectedEffect: 'breaks the repetition from approved alternatives',
              params: { asset: replacement, from: 'approved-visual-plan' },
            }),
          );
        }
        break;
      }

      case 'transitionQuality': {
        push(
          createDecision({
            type: 'transition',
            regionId,
            sceneId: sceneOf(clone, regionId),
            reason: issue.detail,
            source: `edit-revision:${issue.metric}`,
            priority: 0.6,
            expectedEffect: 'varied transition pattern',
            params: { transition: 'cross-dissolve', durationMs: 600 },
          }),
        );
        break;
      }

      case 'motionQuality': {
        push(
          createDecision({
            type: 'motion',
            regionId,
            sceneId: sceneOf(clone, regionId),
            reason: issue.detail,
            source: `edit-revision:${issue.metric}`,
            priority: 0.5,
            expectedEffect: 'motion intensity brought into range',
            params: { action: 'reduce-intensity', maxIntensity: 0.8 },
          }),
        );
        break;
      }

      case 'audioInteraction': {
        push(
          createDecision({
            type: 'audio-ducking',
            regionId,
            sceneId: sceneOf(clone, regionId),
            reason: issue.detail,
            source: `edit-revision:${issue.metric}`,
            priority: 0.6,
            expectedEffect: 'music ducks cleanly under narration',
            params: { reductionDb: 6, trigger: 'voiceover' },
          }),
        );
        break;
      }

      case 'pacing': {
        if (issue.detail.includes('rapid') || issue.detail.includes('over-edited')) {
          push(
            createDecision({
              type: 'hold',
              regionId,
              sceneId: sceneOf(clone, regionId),
              reason: issue.detail,
              source: `edit-revision:${issue.metric}`,
              priority: 0.6,
              expectedEffect: 'breathing room after rapid cuts',
              params: { holdMs: 600 },
            }),
          );
        } else if (issue.detail.includes('slow') || issue.detail.includes('static')) {
          push(
            createDecision({
              type: 'trim',
              regionId,
              sceneId: sceneOf(clone, regionId),
              reason: issue.detail,
              source: `edit-revision:${issue.metric}`,
              priority: 0.7,
              expectedEffect: 'tighter pacing on the slow section',
              params: { trimMs: 1000 },
            }),
          );
        }
        break;
      }

      case 'effectDiscipline': {
        push(
          createDecision({
            type: 'crop',
            regionId,
            sceneId: sceneOf(clone, regionId),
            reason: issue.detail,
            source: `edit-revision:${issue.metric}`,
            priority: 0.4,
            expectedEffect: 'fewer simultaneous effects per scene',
            params: { action: 'drop-lowest-priority-effect' },
          }),
        );
        break;
      }

      default:
        break;
    }
  }

  clone.decisions = decisions;
  clone.revisionHistory = {
    entries: [
      ...clone.revisionHistory.entries,
      ...applied.map((decision, i) => ({
        revisionId: `revision-${clone.editVersion}-${i}`,
        issueId: clone.review.issues[Math.min(i, clone.review.issues.length - 1)]?.id ?? 'unknown',
        cause: clone.review.issues[Math.min(i, clone.review.issues.length - 1)]?.detail ?? decision.reason,
        affectedRegionId: decision.regionId,
        newDecision: decision,
        reason: decision.reason,
        expectedImprovement: decision.expectedEffect,
        appliedAt: clone.editVersion,
      })),
    ],
  };

  return { plan: clone, applied: applied.length };
}

function regionOf(plan: EditPlan, issue: { metric: string; detail: string }): string | undefined {
  void plan;
  void issue;
  // Issues without a specific region target the first scene region — the
  // revision stays targeted while still addressing global problems like
  // missing audio interactions.
  return plan.motionMap.entries[0]?.regionId ?? plan.decisions[0]?.regionId;
}

function sceneOf(plan: EditPlan, regionId: string): string | undefined {
  const motion = plan.motionMap.entries.find((entry) => entry.regionId === regionId);
  if (motion) return motion.sceneId;
  const decision = plan.decisions.find((entry) => entry.regionId === regionId && entry.sceneId);
  return decision?.sceneId;
}

function replacementAsset(context: RevisionContext, sceneId: string | undefined): string | undefined {
  if (!sceneId || !context.visualPlan) return undefined;
  const scene = context.visualPlan.scenes.find((entry) => entry.sceneId === sceneId);
  const alternative = scene?.alternativeAssets[0];
  if (!alternative) return undefined;
  return `${alternative.asset.provider}:${alternative.asset.providerItemId}`;
}
