import type {
  ChapterPlan,
  HookCandidate,
  NarrationChapter,
  NarrationParagraph,
  Persona,
  ResearchReport,
  ScriptInput,
  ScriptReport,
  ScriptStyle,
  StyleConfig,
} from '@cineflow/shared';
import { SCRIPT_STYLES, scriptReportSchema } from '@cineflow/shared';
import { planChapters } from '@cineflow/chapters';
import { generateHooks } from '@cineflow/hooks';
import { planNarrative } from '@cineflow/narrative';
import { buildPersona, type PersonaSource } from '@cineflow/personas';
import { evaluateScript, revise } from '@cineflow/review';
import { planStory } from '@cineflow/story';
import { getStyle } from '@cineflow/style';

/**
 * Script writer. Runs the full script pipeline from a ResearchReport:
 *
 *   style resolution -> persona -> story beats -> narrative plan ->
 *   hook generation -> chapter plan -> narration -> review loop ->
 *   approved ScriptReport
 *
 * The writer never researches. Every paragraph anchors to claims or
 * citations that exist in the report, so the reviewer's fact consistency
 * check always has ground truth.
 */

export interface WriteOptions {
  /** Override the style id; defaults to the channel tone match. */
  styleId?: ScriptStyle;
  /** Persona overrides on top of the channel-derived persona. */
  persona?: PersonaSource;
  /** Target duration in seconds; defaults to reading-time based. */
  targetDurationSec?: number;
  /** Max revision passes; defaults to the channel quality gate. */
  maxRevisions?: number;
}

export interface WriteResult {
  report: ScriptReport;
  review: ReturnType<typeof evaluateScript>;
  revisions: number;
}

const STYLE_ALIASES: Record<string, ScriptStyle> = {
  documentary: 'documentary',
  'calm documentary': 'documentary',
  educational: 'educational',
  explainer: 'educational',
  storytelling: 'storytelling',
  story: 'storytelling',
  finance: 'finance',
  money: 'finance',
  technology: 'technology',
  tech: 'technology',
  entertainment: 'entertainment',
  podcast: 'podcast',
  news: 'news',
  historical: 'historical',
  history: 'historical',
  curiosity: 'curiosity',
  professional: 'professional',
};

/** Resolve a free-form channel tone style to a canonical style id. */
export function resolveStyle(toneStyle: string): ScriptStyle {
  const key = toneStyle.trim().toLowerCase();
  if (key in STYLE_ALIASES) return STYLE_ALIASES[key]!;
  if (key.includes('tech')) return 'technology';
  // alias substring match, e.g. 'story time' -> storytelling
  for (const [alias, id] of Object.entries(STYLE_ALIASES)) {
    if (alias.length >= 4 && key.includes(alias)) return id;
  }
  // longest canonical id match wins, so 'historical' beats 'storytelling'
  let best: ScriptStyle | null = null;
  for (const id of SCRIPT_STYLES) {
    if (key.includes(id) && (best === null || id.length > best.length)) {
      best = id;
    }
  }
  return best ?? 'documentary';
}

/** Derive a persona from the channel config plus overrides. */
export function personaFor(channel: ScriptInput['channel'], overrides: Partial<PersonaSource> = {}): Persona {
  const styleId = resolveStyle(channel.tone.style);
  return buildPersona(styleId, {
    ...overrides,
    channelId: overrides.channelId ?? channel.name,
    voice: overrides.voice ?? channel.voice.voice,
    tone: overrides.tone ?? channel.tone.style,
  });
}

/** Run the full script pipeline. */
export function writeScript(input: ScriptInput, options: WriteOptions = {}): WriteResult {
  const styleId = options.styleId ?? resolveStyle(input.channel.tone.style);
  const style = getStyle(styleId);
  const persona = personaFor(input.channel, options.persona);

  const beats = planStory(input.research);
  const narrative = planNarrative(beats, style);
  const hooks = generateHooks(input.research, {
    audience: input.brief,
    curiosityLevel: persona.curiosityLevel,
  });
  const hook = selectHook(hooks);
  const chapters = planChapters(input.research, beats, {
    targetDurationSec: options.targetDurationSec ?? estimateDuration(input.research, style),
  });
  const narration = writeNarration(input.research, chapters, style);
  const wordCount = countWords(narration);
  const readingTimeSec = Math.round((wordCount / style.wordsPerMinute) * 60);

  const draft: ScriptReport = scriptReportSchema.parse({
    schemaVersion: '1.0.0',
    topic: input.research.topic,
    title: buildTitle(input.research, hook),
    alternativeTitles: buildAlternativeTitles(input.research),
    selectedHook: hook,
    hook: hook.text,
    estimatedDurationSec: Math.round(readingTimeSec * 1.1),
    wordCount,
    readingTimeSec,
    narration,
    chapterBreakdown: chapters,
    storyBeats: beats,
    visualCues: collectVisualCues(input.research, chapters),
    citationReferences: collectCitations(input.research),
    transitionNotes: chapters.map((c) => c.transition).filter(Boolean),
    musicSuggestions: [style.musicMood, input.channel.music.defaultMood].filter(Boolean),
    emotionalCurve: narrative.emotionalCurve,
    seoKeywords: collectKeywords(input.research),
    thumbnailIdeas: input.research.visualOpportunities.map((v) => v.subject),
    confidence: input.research.confidence,
  });

  const knownClaims = [
    ...input.research.importantFacts.map((f) => f.id),
    ...input.research.interestingFacts.map((f) => f.id),
  ];
  const knownSources = input.research.citations.map((c) => c.sourceId);

  const threshold = input.channel.qualityGate.passThreshold / 10;
  const maxRevisions = options.maxRevisions ?? input.channel.qualityGate.maxRevisions;

  const result = revise(draft, {
    maxRevisions,
    evaluate: (report) =>
      evaluateScript(report, {
        persona,
        threshold,
        knownClaims,
        knownSources,
      }),
  });

  const report = scriptReportSchema.parse(result.report);
  return { report, review: result.evaluation, revisions: result.revisions };
}

/** Pick the highest scoring hook; fall back to a generic question hook. */
export function selectHook(hooks: readonly HookCandidate[]): HookCandidate {
  if (hooks.length === 0) {
    return {
      id: 'hook-fallback',
      type: 'question',
      text: 'What if everything you know about this topic is only part of the story?',
      curiosity: 0.5,
      novelty: 0.4,
      retention: 0.5,
      audienceFit: 0.5,
      overall: 0.47,
      sourceIds: [],
    };
  }
  return hooks.reduce((best, candidate) => (candidate.overall > best.overall ? candidate : best), hooks[0]!);
}

/** Compose narration paragraphs per chapter from report facts only. */
function writeNarration(
  report: ResearchReport,
  chapters: readonly ChapterPlan[],
  style: StyleConfig,
): NarrationChapter[] {
  const facts = report.importantFacts.length > 0 ? report.importantFacts : report.interestingFacts;
  const factById = new Map(facts.map((f) => [f.id, f]));

  return chapters.map((chapter) => {
    const paragraphs: NarrationParagraph[] = [];

    // Opening line: style opener + hook text, anchored to report hooks.
    const hookAnchor = report.viewerHooks[0];
    if (hookAnchor && paragraphs.length === 0) {
      paragraphs.push({
        text: `${style.openers[0] ?? 'Here is the story of'} ${report.topic.toLowerCase()}. ${hookAnchor}`,
        sourceIds: report.citations.slice(0, 1).map((c) => c.sourceId),
        visualCues: chapter.visualOpportunities.slice(0, 1),
      });
    }

    // One paragraph per key fact, straight from the report.
    for (const factId of chapter.keyFacts) {
      const fact = factById.get(factId);
      if (!fact) continue;
      paragraphs.push({
        text: fact.statement,
        sourceIds: [fact.id],
        visualCues: chapter.visualOpportunities.slice(0, 2),
      });
    }

    // Timeline anchor if the chapter has none yet.
    if (paragraphs.length <= 1 && report.timeline.length > 0) {
      const event = report.timeline[Math.min(chapter.keyFacts.length, report.timeline.length - 1)];
      if (event) {
        paragraphs.push({
          text: `${event.date}: ${event.label}`,
          sourceIds: event.citationIds.length > 0 ? event.citationIds : [],
          visualCues: [],
        });
      }
    }

    // Close with the style closer when this is the final chapter.
    if (chapter === chapters[chapters.length - 1] && style.closer) {
      paragraphs.push({
        text: style.closer,
        sourceIds: report.importantFacts.slice(0, 1).map((f) => f.id),
        visualCues: [],
      });
    }

    return {
      chapterId: chapter.id,
      title: chapter.title,
      paragraphs: paragraphs.length > 0 ? paragraphs : [{ text: report.executiveSummary, sourceIds: [], visualCues: [] }],
    };
  });
}

function countWords(narration: readonly NarrationChapter[]): number {
  return narration.reduce(
    (a, c) => a + c.paragraphs.reduce((b, p) => b + p.text.split(/\s+/).length, 0),
    0,
  );
}

/** Reading-time based target when no explicit duration is given. */
function estimateDuration(report: ResearchReport, style: StyleConfig): number {
  const words = [
    report.executiveSummary,
    ...report.importantFacts.map((f) => f.statement),
    ...report.interestingFacts.map((f) => f.statement),
    ...report.timeline.map((t) => t.label),
  ].reduce((a, text) => a + text.split(/\s+/).length, 0);
  return Math.round((words / style.wordsPerMinute) * 60 * 1.1);
}

function buildTitle(report: ResearchReport, hook: HookCandidate): string {
  const base = report.topic;
  const tag = hook.text.replace(/[?.!]+$/, '').slice(0, 40);
  return `${base}: ${tag}`;
}

function buildAlternativeTitles(report: ResearchReport): string[] {
  return [
    report.executiveSummary.slice(0, 60),
    ...report.viewerHooks.slice(0, 2).map((h) => h.slice(0, 60)),
  ].filter(Boolean);
}

function collectVisualCues(report: ResearchReport, chapters: readonly ChapterPlan[]): string[] {
  const cues = new Set<string>(chapters.flatMap((c) => c.visualOpportunities));
  for (const v of report.visualOpportunities) cues.add(v.subject);
  return [...cues];
}

function collectCitations(report: ResearchReport): string[] {
  return [...new Set(report.citations.map((c) => c.sourceId))];
}

function collectKeywords(report: ResearchReport): string[] {
  const keywords = new Set<string>([report.topic]);
  for (const entity of report.knowledgeGraph.entities) keywords.add(entity.name);
  for (const fact of report.importantFacts.slice(0, 5)) {
    for (const word of fact.statement.split(/\s+/).slice(0, 8)) {
      if (word.length > 3 && !STOPWORDS.has(word.toLowerCase())) keywords.add(word.toLowerCase());
    }
  }
  return [...keywords].slice(0, 12);
}

const STOPWORDS = new Set([
  'the', 'and', 'that', 'this', 'with', 'from', 'have', 'was', 'were', 'been',
  'were', 'their', 'they', 'what', 'when', 'where', 'which', 'who', 'how',
  'because', 'into', 'over', 'under', 'after', 'before', 'about', 'than',
]);
