import type { CaptionPlan, ChannelConfig, ScenePlan, SynchronizationMap } from '@cineflow/shared';

/**
 * Caption planner. Generates caption instructions only — timing, grouping,
 * line breaks, highlight opportunities, animation hints, and safe zones.
 * Captions are never rendered here.
 */

export interface CaptionPlanInput {
  channel: ChannelConfig;
  sync: SynchronizationMap;
  scenePlan: ScenePlan;
}

/** Merge consecutive sentences in the same group when combined text fits. */
export const GROUP_CHAR_BUDGET_FACTOR = 2;
/** Sentences closer than this are considered contiguous for grouping. */
export const GROUP_MAX_GAP_MS = 500;

export function buildCaptionPlan(input: CaptionPlanInput): CaptionPlan {
  const { channel, sync, scenePlan } = input;
  const maxCharsPerLine = channel.captions.maxCharsPerLine;
  const style = channel.captions.style;
  const energyByScene = new Map(scenePlan.scenes.map((scene) => [scene.id, scene.energy]));

  if (!channel.captions.enabled) {
    return { enabled: false, style, maxCharsPerLine, entries: [] };
  }

  const entries: CaptionPlan['entries'] = [];
  let groupCounter = 0;
  let groupBudgetRemaining = 0;
  let previousEndMs = -1;
  let previousSceneId = '';

  for (const sentence of sync.narration) {
    const text = sentence.text;
    const lines = wrapText(text, maxCharsPerLine);
    const highlightWords = highlightFor(text);
    const animationHint = animationFor(energyByScene.get(sentence.sceneId) ?? 0.5);

    // Start a new group when the sentence is not contiguous or over budget.
    const contiguous = sentence.sceneId === previousSceneId && sentence.startMs - previousEndMs <= GROUP_MAX_GAP_MS;
    if (!contiguous || groupBudgetRemaining <= 0) {
      groupCounter += 1;
      groupBudgetRemaining = maxCharsPerLine * GROUP_CHAR_BUDGET_FACTOR;
    }
    groupBudgetRemaining -= text.length;
    previousEndMs = sentence.endMs;
    previousSceneId = sentence.sceneId;

    entries.push({
      id: `caption-${sentence.sentenceId}`,
      sentenceId: sentence.sentenceId,
      sceneId: sentence.sceneId,
      groupId: `${sentence.sceneId}:g${groupCounter}`,
      startMs: sentence.startMs,
      endMs: sentence.endMs,
      text,
      lines,
      highlightWords,
      animationHint,
      safeZone: style,
    });
  }

  return { enabled: true, style, maxCharsPerLine, entries };
}

/** Greedy word wrap to a maximum character width. */
export function wrapText(text: string, maxCharsPerLine: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [text];
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current.length === 0 ? word : `${current} ${word}`;
    if (candidate.length > maxCharsPerLine && current.length > 0) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

/** Picks up to three meaningful words to highlight (six+ characters). */
export function highlightFor(text: string): string[] {
  const candidates = text
    .replace(/[^\w\s'-]/g, '')
    .split(/\s+/)
    .filter((word) => word.length >= 6);
  return [...new Set(candidates)].slice(0, 3);
}

export function animationFor(energy: number): string {
  if (energy >= 0.75) return 'pop';
  if (energy >= 0.5) return 'slide';
  return 'fade';
}
