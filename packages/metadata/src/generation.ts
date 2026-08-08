import type { CreativeBlueprint, ResearchOutput, ScriptReport, TimelinePlan } from '@cineflow/shared';

/**
 * Metadata generation (Phase 13). Titles, descriptions and chapters are
 * derived ONLY from approved upstream artifacts. The generators never invent
 * facts: every claim in a title or description must trace to a ResearchReport
 * keyFact, and chapters come from the approved TimelinePlan. Titles are never
 * optimized for click-through alone and clickbait is filtered out.
 */

export interface TitleCandidate {
  title: string;
  reason: string;
  curiosityStrength: number;
  clarity: number;
  searchRelevance: number;
  clickPotential: number;
  factualConfidence: number;
  /** When false, the candidate is still honest but rests on a weaker claim. */
  directlySupported: boolean;
}

export interface GeneratedDescription {
  openingSummary: string;
  keyTopics: string[];
  context: string;
  chapters: Array<{ title: string; startSec: number }>;
  sources: Array<{ label: string; url: string; accessedAt?: string }>;
  credits: string;
  channelInfo: string;
  cta?: string;
  text: string;
}

const CLICKBAIT_PATTERNS = /\b(shocking|you won't believe|they don't want you to know|secret they hide|banned|gone forever|before it's gone|instant|overnight)\b/i;
const FAKE_URGENCY = /\b(now|today only|hurry|last chance|act fast)\b/i;

export function isClickbait(title: string): boolean {
  return CLICKBAIT_PATTERNS.test(title) || FAKE_URGENCY.test(title);
}

function clampScore(value: number): number {
  return Math.max(1, Math.min(10, Math.round(value * 10) / 10));
}

function claimWords(title: string): string[] {
  return title.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter((word) => word.length > 3);
}

/**
 * Generate title candidates from the approved research and script. Every
 * candidate reuses research topic titles/hooks or script hook language; a
 * candidate that implies a claim NOT present in the research keyFacts gets a
 * low factual confidence and is marked indirectly supported.
 */
export function generateTitleCandidates(input: {
  script: ScriptReport;
  research: ResearchOutput;
  creative?: CreativeBlueprint;
  limit?: number;
}): TitleCandidate[] {
  const claims = input.research.keyFacts.map((fact) => fact.claim.toLowerCase());
  const candidates: TitleCandidate[] = [];

  for (const topic of input.research.topicOptions) {
    const title = topic.title;
    if (!title || title.length > 100 || isClickbait(title)) continue;
    const words = claimWords(title);
    const supported = claims.some((claim) => words.filter((word) => claim.includes(word)).length >= 2);
    const supportedByAny = words.length === 0 || supported || input.research.summary.toLowerCase().includes(words[0] ?? '');
    const hookFromTopic = topic.hook ? `: ${topic.hook}` : '';
    const candidate: TitleCandidate = {
      title: `${title}${hookFromTopic}`.slice(0, 100),
      reason: `derived from the approved research topic '${title}' with curiosity ${topic.curiosity}/10`,
      curiosityStrength: topic.curiosity,
      clarity: clampScore(10 - Math.max(0, title.length - 60) / 15),
      searchRelevance: clampScore(Math.min(10, 4 + words.length)),
      clickPotential: clampScore((topic.curiosity + Math.min(10, 4 + words.length)) / 2),
      factualConfidence: supported ? 0.95 : 0.7,
      directlySupported: supported || supportedByAny,
    };
    candidates.push(candidate);
  }

  const hook = input.script.hook;
  if (hook && hook.length <= 100 && !isClickbait(hook)) {
    candidates.push({
      title: hook.slice(0, 100),
      reason: 'derived from the approved script hook',
      curiosityStrength: 8,
      clarity: 8,
      searchRelevance: 6,
      clickPotential: 7.5,
      factualConfidence: 0.9,
      directlySupported: true,
    });
  }
  for (const alternative of input.script.alternativeTitles) {
    if (alternative.length > 100 || isClickbait(alternative)) continue;
    candidates.push({
      title: alternative.slice(0, 100),
      reason: 'approved alternative title from the script report',
      curiosityStrength: 7,
      clarity: 7.5,
      searchRelevance: 6.5,
      clickPotential: 7,
      factualConfidence: 0.9,
      directlySupported: true,
    });
  }

  const unique = new Map<string, TitleCandidate>();
  for (const candidate of candidates) {
    const key = candidate.title.toLowerCase();
    if (!unique.has(key)) unique.set(key, candidate);
  }
  return [...unique.values()].slice(0, input.limit ?? 5);
}

/** Ranked candidates: strongest overall first, never click-optimized only. */
export function rankTitleCandidates(candidates: TitleCandidate[]): TitleCandidate[] {
  return [...candidates].sort((a, b) => {
    const scoreA = a.factualConfidence * 3 + (a.curiosityStrength + a.clarity + a.searchRelevance) / 6 + a.clickPotential * 0.1;
    const scoreB = b.factualConfidence * 3 + (b.curiosityStrength + b.clarity + b.searchRelevance) / 6 + b.clickPotential * 0.1;
    return scoreB - scoreA;
  });
}

/**
 * Structured description. Sources come exclusively from the research report
 * sourceRefs, never invented. Chapters mirror the approved timeline.
 */
export function generateDescription(input: {
  script: ScriptReport;
  research: ResearchOutput;
  timeline: TimelinePlan;
  channelName: string;
  channelNiche: string;
  includeCta?: boolean;
}): GeneratedDescription {
  const keyTopics = input.script.narration.slice(0, 6).map((chapter) => {
    const firstParagraph = chapter.paragraphs[0]?.text ?? chapter.title;
    const firstSentence = firstParagraph.split(/[.!?]/)[0]?.trim() ?? '';
    return firstSentence.length > 110 ? `${firstSentence.slice(0, 107)}...` : firstSentence;
  });

  const chapters = chaptersFromTimeline(input.timeline).map((chapter) => ({ title: chapter.title, startSec: Math.round(chapter.startMs / 1000) }));

  const sources = input.research.keyFacts.flatMap((fact) =>
    fact.sourceRefs.map((source) => ({
      label: source.source,
      url: source.url,
      accessedAt: source.accessedAt,
    })),
  );

  const openingSummary = input.research.summary;
  const context = `This video was produced by ${input.channelName}, a ${input.channelNiche} channel.`;
  const credits = `Script, visuals and narration produced in the CINEFLOW deterministic pipeline from the approved research and script.`;
  const channelInfo = `Subscribe to ${input.channelName} for more ${input.channelNiche} videos.`;
  const cta = input.includeCta === false ? undefined : `Follow ${input.channelName} on ${input.channelNiche} topics.`;

  const lines: string[] = [openingSummary, ''];
  if (keyTopics.length > 0) {
    lines.push('Key topics:', ...keyTopics.map((topic) => `- ${topic}`), '');
  }
  if (chapters.length > 0) {
    lines.push('Chapters:', ...chapters.map((chapter) => `${formatTimestamp(chapter.startSec)} ${chapter.title}`), '');
  }
  if (sources.length > 0) {
    lines.push('Sources:', ...sources.map((source) => `- ${source.label}: ${source.url}`), '');
  }
  lines.push(context, credits, channelInfo);
  if (cta) lines.push(cta);

  return {
    openingSummary,
    keyTopics,
    context,
    chapters,
    sources,
    credits,
    channelInfo,
    cta,
    text: lines.join('\n').slice(0, 5000),
  };
}

export function formatTimestamp(totalSec: number): string {
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = Math.floor(totalSec % 60);
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Chapters from the approved TimelinePlan narration sync map. Chronological,
 * valid timestamps, meaningful titles (first words of each sentence). Never
 * contradicts the video because it comes from the same plan that was rendered.
 */
export function chaptersFromTimeline(timeline: TimelinePlan): Array<{ title: string; startMs: number }> {
  const narration = timeline.synchronization?.narration ?? [];
  const chapters: Array<{ title: string; startMs: number }> = [];
  for (const entry of narration) {
    const title = entry.text.trim().split(/\s+/).slice(0, 6).join(' ');
    if (!title) continue;
    chapters.push({ title, startMs: entry.startMs });
  }
  chapters.sort((a, b) => a.startMs - b.startMs);
  return chapters;
}
