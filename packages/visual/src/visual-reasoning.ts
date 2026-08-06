import { significantWords } from './words.js';
import type { CoverageMode, CreativeBlueprint, ResearchReport, SceneShot, VisualObjective, VisualReasoning } from '@cineflow/shared';

/**
 * Visual reasoning. One scene at a time, the director decides WHAT should
 * be shown: the primary objective, supporting visuals, motion intent,
 * historical authenticity demand, expected realism, animation, diagram,
 * map, and infographic opportunities, macro versus wide coverage, required
 * b-roll, and the expected emotional impact. All deterministic, all
 * derived from the ScenePlan, the CreativeBlueprint, and the ResearchReport.
 */

const WIDE_CAMERAS = ['wide-shot', 'extreme-wide', 'drone'] as const;
const MACRO_CAMERAS = ['macro', 'close-up'] as const;

const OBJECTIVE_BY_STAGE: Record<string, VisualObjective> = {
  setup: 'establish',
  build: 'explain',
  climax: 'reveal',
  payoff: 'demonstrate',
  reflection: 'evoke',
  resolution: 'contextualize',
};

const PURPOSE_OBJECTIVES: Array<[string, VisualObjective]> = [
  ['compar', 'compare'],
  ['contrast', 'contrast'],
  ['document', 'document'],
  ['visualiz', 'visualize'],
  ['illustrat', 'visualize'],
  ['context', 'contextualize'],
  ['evoke', 'evoke'],
];

const OPPORTUNITY_LABELS: Record<string, string> = {
  animation: 'animation sequence',
  satellite: 'satellite imagery',
  map: 'regional map',
  reconstruction: 'historical reconstruction',
  archive: 'archival footage',
  photography: 'period photography',
  diagram: 'explanatory diagram',
};

function objectiveFor(scene: SceneShot): VisualObjective {
  const purpose = scene.narrativePurpose.toLowerCase();
  for (const [needle, objective] of PURPOSE_OBJECTIVES) {
    if (purpose.includes(needle)) return objective;
  }
  return OBJECTIVE_BY_STAGE[scene.revealStage] ?? 'establish';
}

function matchingOpportunities(scene: SceneShot, research: ResearchReport): string[] {
  const sceneTerms = new Set(significantWords(`${scene.primarySubject} ${scene.secondarySubject} ${scene.location} ${scene.visualGoal}`));
  const labels: string[] = [];
  for (const opportunity of research.visualOpportunities) {
    const terms = significantWords(`${opportunity.subject} ${opportunity.description}`);
    const overlap = [...sceneTerms].filter((term) => terms.includes(term));
    if (overlap.length > 0) {
      for (const visualType of opportunity.visualTypes) {
        const label = OPPORTUNITY_LABELS[visualType];
        if (label && !labels.includes(label)) labels.push(label);
      }
    }
  }
  return labels.slice(0, 3);
}

/** Full visual reasoning block for one scene. */
export function reasonScene(scene: SceneShot, blueprint: CreativeBlueprint, research: ResearchReport): VisualReasoning {
  const opportunities = matchingOpportunities(scene, research);
  const isPeriodScene = scene.historicalPeriod.length > 0;
  const realismByType: Record<string, number> = {
    'stock-video': 1,
    'stock-image': 1,
    archive: 1,
    'ai-image': 0.7,
    animation: 0.3,
    'motion-graphics': 0.3,
    map: 0.5,
    diagram: 0.5,
    satellite: 0.6,
  };

  const requiredBroll: string[] = [];
  if (scene.secondarySubject) requiredBroll.push(scene.secondarySubject);
  for (const label of opportunities) {
    if (!requiredBroll.includes(label)) requiredBroll.push(label);
  }

  const energyBand = scene.energy >= 0.7 ? 'high' : scene.energy >= 0.4 ? 'moderate' : 'low';

  return {
    primaryVisualObjective: objectiveFor(scene),
    supportingVisuals: opportunities,
    motionIntent: scene.expectedMotion,
    historicalAuthenticity: isPeriodScene ? 0.9 : 0.2,
    expectedRealism: realismByType[scene.requiredVisualType] ?? 0.5,
    animationOpportunity: scene.requiredVisualType === 'animation' || opportunities.includes('animation sequence'),
    diagramOpportunity: scene.requiredVisualType === 'diagram' || (scene.graphicOpportunity && scene.visualComplexity >= 0.6),
    mapOpportunity: scene.requiredVisualType === 'map' || opportunities.includes('regional map'),
    infographicOpportunity: scene.graphicOpportunity && scene.visualComplexity >= 0.6,
    coverage: coverageFor(scene),
    requiredBroll: requiredBroll.slice(0, 3),
    expectedEmotionalImpact: `${scene.emotion} with ${energyBand} intensity, ${blueprint.primaryEmotion} undercurrent`,
  };
}

/** Macro versus wide coverage from the camera language. */
export function coverageFor(scene: SceneShot): CoverageMode {
  if ((WIDE_CAMERAS as readonly string[]).includes(scene.cameraLanguage)) return 'wide';
  if ((MACRO_CAMERAS as readonly string[]).includes(scene.cameraLanguage)) return 'macro';
  return 'balanced';
}
