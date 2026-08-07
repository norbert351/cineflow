import type { ChannelConfig, CuePoint, GraphicsPlan, ScenePlan, ScriptReport, VisualPlan } from '@cineflow/shared';
import type { SequencePlan } from '@cineflow/sequencing';

/**
 * Cue engine. Schedules graphic cue points — maps, charts, lower thirds,
 * callouts, labels, diagrams, infographics, progress indicators, and timeline
 * markers — and produces the graphics plan carrying their configuration.
 * Cues announce intent; nothing is rendered here.
 */

export interface CuePlan {
  cuePoints: CuePoint[];
  graphics: GraphicsPlan;
}

export interface CuePlanInput {
  channel: ChannelConfig;
  scenePlan: ScenePlan;
  visualPlan: VisualPlan;
  script: ScriptReport;
  sequence: SequencePlan;
}

export const CUE_DURATION_MS: Record<CuePoint['kind'], number> = {
  map: 5000,
  chart: 6000,
  'lower-third': 4000,
  callout: 3000,
  label: 2500,
  diagram: 6000,
  infographic: 5000,
  'progress-indicator': 3000,
  'timeline-marker': 500,
};

export function buildCuePlan(input: CuePlanInput): CuePlan {
  const { channel, scenePlan, visualPlan, script, sequence } = input;
  const sceneById = new Map(scenePlan.scenes.map((scene) => [scene.id, scene]));
  const visualById = new Map(visualPlan.scenes.map((scene) => [scene.sceneId, scene]));
  const clipBySceneId = new Map(sequence.clips.map((clip) => [clip.sceneId, clip]));
  const chapterTitleByChapterId = new Map(script.narration.map((chapter) => [chapter.chapterId, chapter.title]));
  const firstSceneOfChapter = new Set<string>();

  for (const scene of scenePlan.scenes) {
    if (!firstSceneOfChapter.has(scene.narrationRef)) {
      firstSceneOfChapter.add(scene.narrationRef);
    }
  }

  const cuePoints: CuePoint[] = [];
  const graphics: GraphicsPlan['entries'] = [];

  for (const scene of scenePlan.scenes) {
    const clip = clipBySceneId.get(scene.id);
    if (!clip) continue;
    const visual = visualById.get(scene.id);
    const opportunities = (visual?.graphicOpportunities ?? []).map((entry) => entry.toLowerCase());
    const joined = opportunities.join(' ');
    const subject = scene.primarySubject;

    const kinds = cueKindsFor(scene, visual, opportunities, joined);
    const isFirstSceneOfChapter = [...firstSceneOfChapter].includes(scene.narrationRef) && isFirstSceneForChapter(scenePlan, scene.id);

    if (isFirstSceneOfChapter) {
      kinds.add('lower-third');
    }

    let counter = 0;
    for (const kind of kinds) {
      const atMs = cueAtMs(kind, clip.startMs, clip.endMs);
      const durationMs = Math.min(CUE_DURATION_MS[kind], Math.max(0, clip.endMs - atMs)) || 1;
      const id = `${scene.id}-${kind}-${counter++}`;
      cuePoints.push({ id, kind, sceneId: scene.id, atMs, durationMs, priority: cuePriority(kind), label: cueLabel(kind, subject) });

      if (kind !== 'timeline-marker') {
        graphics.push({
          id: `gfx-${id}`,
          kind: graphicKindFor(kind),
          sceneId: scene.id,
          cueRef: id,
          startMs: atMs,
          endMs: atMs + durationMs,
          config: {
            text: graphicText(kind, subject, chapterTitleByChapterId.get(scene.narrationRef)),
            font: kind === 'label' ? channel.brand.fonts.body : channel.brand.fonts.heading,
            color: channel.brand.colors[0] ?? '#ffffff',
            position: graphicPosition(kind),
            animation: kind === 'lower-third' ? 'slide' : 'fade',
          },
        });
      }
    }
  }

  // Timeline markers at retention anchors and progress indicators at chapter starts.
  for (const anchor of sequence.anchors) {
    if (anchor.kind === 'retention-event' && anchor.sceneId) {
      const scene = sceneById.get(anchor.sceneId);
      if (scene) {
        cuePoints.push({
          id: `anchor-${anchor.id}-timeline-marker`,
          kind: 'timeline-marker',
          sceneId: anchor.sceneId,
          atMs: anchor.atMs,
          durationMs: CUE_DURATION_MS['timeline-marker'],
          priority: 0,
          label: 'retention marker',
        });
      }
    }
    if (anchor.kind === 'chapter-start' && anchor.sceneId) {
      const scene = sceneById.get(anchor.sceneId);
      if (scene) {
        cuePoints.push({
          id: `anchor-${anchor.id}-progress`,
          kind: 'progress-indicator',
          sceneId: anchor.sceneId,
          atMs: anchor.atMs,
          durationMs: CUE_DURATION_MS['progress-indicator'],
          priority: 1,
          label: `chapter ${scene.narrationRef} progress`,
        });
      }
    }
  }

  // De-duplicate cues that share scene, kind, and time.
  const seen = new Set<string>();
  const uniqueCuePoints = cuePoints.filter((cue) => {
    const key = `${cue.sceneId}:${cue.kind}:${cue.atMs}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return { cuePoints: uniqueCuePoints, graphics: { entries: graphics } };
}

function cueKindsFor(
  scene: ScenePlan['scenes'][number],
  visual: VisualPlan['scenes'][number] | undefined,
  opportunities: string[],
  joined: string,
): Set<CuePoint['kind']> {
  const kinds = new Set<CuePoint['kind']>();
  if (scene.requiredVisualType === 'map' || joined.includes('map')) kinds.add('map');
  if (joined.includes('chart')) kinds.add('chart');
  if (scene.requiredVisualType === 'diagram' || joined.includes('diagram')) kinds.add('diagram');
  if (joined.includes('infographic')) kinds.add('infographic');
  if (joined.includes('callout')) kinds.add('callout');
  if (joined.includes('label')) kinds.add('label');
  if (joined.includes('progress')) kinds.add('progress-indicator');
  if (scene.requiredVisualType === 'motion-graphics' && !joined.includes('infographic') && !joined.includes('diagram')) {
    kinds.add('diagram');
  }
  if (scene.graphicOpportunity && kinds.size === 0) kinds.add('label');
  if (visual === undefined && kinds.size === 0 && !scene.graphicOpportunity) {
    // No visual direction and no explicit opportunity: a subject label is the safe default.
    kinds.add('label');
  }
  return kinds;
}

function isFirstSceneForChapter(scenePlan: ScenePlan, sceneId: string): boolean {
  const firstById = new Map<string, string>();
  for (const scene of scenePlan.scenes) {
    if (!firstById.has(scene.narrationRef)) firstById.set(scene.narrationRef, scene.id);
  }
  return firstById.get(scenePlan.scenes.find((scene) => scene.id === sceneId)?.narrationRef ?? '') === sceneId;
}

function cueAtMs(kind: CuePoint['kind'], startMs: number, endMs: number): number {
  const offset = kind === 'lower-third' ? 600 : kind === 'label' || kind === 'callout' ? 400 : 0;
  return Math.min(endMs - 1, startMs + offset);
}

function cuePriority(kind: CuePoint['kind']): number {
  switch (kind) {
    case 'map':
    case 'chart':
    case 'diagram':
    case 'infographic':
      return 2;
    case 'lower-third':
    case 'callout':
      return 1;
    default:
      return 0;
  }
}

function cueLabel(kind: CuePoint['kind'], subject: string): string {
  switch (kind) {
    case 'map':
      return `map: ${subject}`;
    case 'lower-third':
      return `lower third: ${subject}`;
    case 'label':
      return subject;
    case 'callout':
      return `callout: ${subject}`;
    default:
      return kind;
  }
}

function graphicKindFor(kind: CuePoint['kind']): GraphicsPlan['entries'][number]['kind'] {
  switch (kind) {
    case 'map':
      return 'map-overlay';
    case 'chart':
      return 'chart';
    case 'lower-third':
      return 'lower-third';
    case 'callout':
      return 'callout';
    case 'label':
      return 'label';
    case 'diagram':
      return 'diagram';
    case 'infographic':
      return 'infographic';
    case 'progress-indicator':
      return 'progress';
    default:
      return 'label';
  }
}

function graphicText(kind: CuePoint['kind'], subject: string, chapterTitle: string | undefined): string {
  switch (kind) {
    case 'lower-third':
      return chapterTitle ?? subject;
    case 'map':
      return `Map: ${subject}`;
    case 'label':
      return subject;
    default:
      return kind.replace('-', ' ');
  }
}

function graphicPosition(kind: CuePoint['kind']): GraphicsPlan['entries'][number]['config']['position'] {
  switch (kind) {
    case 'lower-third':
      return 'bottom-left';
    case 'label':
      return 'bottom-left';
    case 'callout':
      return 'top-right';
    case 'map':
    case 'chart':
    case 'diagram':
    case 'infographic':
      return 'center';
    case 'progress-indicator':
      return 'bottom-center';
    default:
      return 'bottom-center';
  }
}
