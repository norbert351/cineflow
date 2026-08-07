import type {
  ChannelConfig,
  NarrationChapter,
  ScenePlan,
  ScriptReport,
  SynchronizationMap,
} from '@cineflow/shared';
import type { SequencePlan } from '@cineflow/sequencing';

/**
 * Synchronization engine. Pins every narration sentence to an exact timeline
 * range inside its scene and synchronizes voiceover, music, sound effects,
 * silence, and scene transitions to the same frame-accurate grid.
 */

export interface SynchronizationInput {
  channel: ChannelConfig;
  script: ScriptReport;
  scenePlan: ScenePlan;
  sequence: SequencePlan;
}

/** Default reading rate used when estimating sentence durations. */
export const BASE_WORDS_PER_MINUTE = 150;
/** Lead-in silence placed before scenes that request a beat of silence. */
export const SILENCE_LEAD_MS = 600;
/** Minimum sentence span so short utterances stay readable on screen. */
export const MIN_SENTENCE_MS = 500;

export function buildSynchronizationMap(input: SynchronizationInput): SynchronizationMap {
  const { script, scenePlan, sequence } = input;
  const chapterById = new Map(script.narration.map((chapter) => [chapter.chapterId, chapter]));
  const clipBySceneId = new Map(sequence.clips.map((clip) => [clip.sceneId, clip]));

  const narration = syncNarration(scenePlan, chapterById, clipBySceneId);
  const silence = syncSilence(scenePlan, sequence);
  const music = syncMusic(scenePlan, sequence);
  const sfx = syncSfx(scenePlan, sequence);
  const transitions = sequence.transitions.map((transition) => ({
    id: `sync-transition-${transition.id}`,
    kind: 'transition' as const,
    startMs: transition.boundaryMs,
    endMs: Math.max(transition.boundaryMs + 1, transition.boundaryMs + transition.durationMs),
    ref: transition.id,
    label: transition.type,
  }));

  return { narration, music, sfx, silence, transitions };
}

function syncNarration(
  scenePlan: ScenePlan,
  chapterById: Map<string, NarrationChapter>,
  clipBySceneId: Map<string, { startMs: number; endMs: number; durationMs: number }>,
): SynchronizationMap['narration'] {
  const entries: SynchronizationMap['narration'] = [];
  let sentenceCounter = 0;

  for (const scene of scenePlan.scenes) {
    const clip = clipBySceneId.get(scene.id);
    const chapter = chapterById.get(scene.narrationRef);
    if (!clip || !chapter) continue;

    const sentences = chapter.paragraphs.flatMap((paragraph) => splitSentences(paragraph.text));
    if (sentences.length === 0) continue;

    const words = sentences.map((text) => wordCount(text));
    const totalWords = words.reduce((sum, count) => sum + count, 0) || 1;
    const sceneSpanMs = clip.durationMs;

    let cursor = clip.startMs;
    sentences.forEach((text, index) => {
      const share = words[index]! / totalWords;
      const spanMs = Math.max(MIN_SENTENCE_MS, Math.round(sceneSpanMs * share));
      const startMs = cursor;
      const endMs = Math.min(clip.endMs, startMs + spanMs);
      const wpm = Math.min(400, Math.max(100, Math.round((words[index]! / (spanMs / 1000)) * 60)));
      entries.push({
        sentenceId: `${scene.narrationRef}:s${sentenceCounter++}`,
        chapterId: chapter.chapterId,
        sceneId: scene.id,
        text,
        startMs,
        endMs,
        wpm,
      });
      cursor = endMs;
    });
  }

  return entries;
}

function syncSilence(scenePlan: ScenePlan, sequence: SequencePlan): SynchronizationMap['silence'] {
  const silence: SynchronizationMap['silence'] = [];
  const sceneById = new Map(scenePlan.scenes.map((scene) => [scene.id, scene]));
  for (const clip of sequence.clips) {
    const scene = sceneById.get(clip.sceneId);
    if (scene?.silenceOpportunity) {
      silence.push({
        id: `sync-silence-${clip.sceneId}`,
        kind: 'silence',
        sceneId: clip.sceneId,
        startMs: clip.startMs,
        endMs: Math.min(clip.endMs, clip.startMs + SILENCE_LEAD_MS),
        label: 'silence opportunity',
      });
    }
  }
  for (const region of sequence.regions) {
    if (region.kind === 'gap') {
      silence.push({
        id: `sync-silence-gap-${region.id}`,
        kind: 'silence',
        sceneId: region.sceneId,
        startMs: region.startMs,
        endMs: region.endMs,
        label: 'silence gap',
      });
    }
  }
  return silence;
}

function syncMusic(scenePlan: ScenePlan, sequence: SequencePlan): SynchronizationMap['music'] {
  const music: SynchronizationMap['music'] = [];
  const sceneById = new Map(scenePlan.scenes.map((scene) => [scene.id, scene]));
  for (const clip of sequence.clips) {
    const scene = sceneById.get(clip.sceneId);
    if (scene && scene.musicIntensity >= 0.3) {
      music.push({
        id: `sync-music-${clip.sceneId}`,
        kind: 'music',
        sceneId: clip.sceneId,
        startMs: clip.startMs,
        endMs: clip.endMs,
        ref: 'music-1',
        label: `intensity ${scene.musicIntensity.toFixed(2)}`,
      });
    }
  }
  return music;
}

function syncSfx(scenePlan: ScenePlan, sequence: SequencePlan): SynchronizationMap['sfx'] {
  const sfx: SynchronizationMap['sfx'] = [];
  const sceneById = new Map(scenePlan.scenes.map((scene) => [scene.id, scene]));
  for (const clip of sequence.clips) {
    const scene = sceneById.get(clip.sceneId);
    if (scene && (scene.soundPriority === 'high' || scene.soundPriority === 'medium')) {
      sfx.push({
        id: `sync-sfx-${clip.sceneId}`,
        kind: 'sfx',
        sceneId: clip.sceneId,
        startMs: clip.startMs,
        endMs: Math.min(clip.endMs, clip.startMs + 800),
        ref: `sfx:${clip.sceneId}`,
        label: scene.soundPriority,
      });
    }
  }
  return sfx;
}

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function wordCount(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return Math.max(1, words.length);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
