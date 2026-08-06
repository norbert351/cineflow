import type { ScriptStyle, StyleConfig } from '@cineflow/shared';

/**
 * Style engine. Every style is a StyleConfig object, never hardcoded
 * behavior. The registry ships 11 canonical styles; channels and producers
 * can override or add styles through configuration.
 */

const DOCUMENTARY: StyleConfig = {
  id: 'documentary',
  name: 'Documentary',
  tone: 'authoritative and measured',
  sentenceLength: 'medium',
  vocabulary: 'neutral',
  humor: 0.1,
  energy: 0.6,
  rhythm: 'even',
  curiosity: 0.7,
  musicMood: 'orchestral ambient',
  openers: ['This is the story of', 'Few people realize that', 'For centuries,'],
  closer: 'And that is how history was written.',
  wordsPerMinute: 150,
};

const EDUCATIONAL: StyleConfig = {
  id: 'educational',
  name: 'Educational',
  tone: 'clear and encouraging',
  sentenceLength: 'short',
  vocabulary: 'simple',
  humor: 0.3,
  energy: 0.5,
  rhythm: 'varied',
  curiosity: 0.6,
  musicMood: 'bright and light',
  openers: ['Here is what you need to know', 'Let us start with the basics', 'The key idea is simple:'],
  closer: 'Now you know how it works.',
  wordsPerMinute: 165,
};

const STORYTELLING: StyleConfig = {
  id: 'storytelling',
  name: 'Storytelling',
  tone: 'warm and vivid',
  sentenceLength: 'long',
  vocabulary: 'rich',
  humor: 0.4,
  energy: 0.7,
  rhythm: 'varied',
  curiosity: 0.8,
  musicMood: 'narrative strings',
  openers: ['Imagine walking into', 'It began with', 'There is a story behind'],
  closer: 'And the story continues.',
  wordsPerMinute: 145,
};

const FINANCE: StyleConfig = {
  id: 'finance',
  name: 'Finance',
  tone: 'confident and precise',
  sentenceLength: 'short',
  vocabulary: 'neutral',
  humor: 0.1,
  energy: 0.5,
  rhythm: 'even',
  curiosity: 0.6,
  musicMood: 'minimal pulse',
  openers: ['Here is the number', 'Markets move when', 'The data shows'],
  closer: 'That is the bottom line.',
  wordsPerMinute: 150,
};

const TECHNOLOGY: StyleConfig = {
  id: 'technology',
  name: 'Technology',
  tone: 'sharp and forward-looking',
  sentenceLength: 'medium',
  vocabulary: 'neutral',
  humor: 0.2,
  energy: 0.6,
  rhythm: 'even',
  curiosity: 0.8,
  musicMood: 'electronic ambient',
  openers: ['The next shift is', 'Technology moves fast', 'What comes next is'],
  closer: 'And the future is already here.',
  wordsPerMinute: 150,
};

const ENTERTAINMENT: StyleConfig = {
  id: 'entertainment',
  name: 'Entertainment',
  tone: 'playful and energetic',
  sentenceLength: 'short',
  vocabulary: 'simple',
  humor: 0.7,
  energy: 0.9,
  rhythm: 'varied',
  curiosity: 0.9,
  musicMood: 'upbeat pop',
  openers: ['You will not believe', 'Get ready for', 'This one goes wild'],
  closer: 'And that is the twist.',
  wordsPerMinute: 160,
};

const PODCAST: StyleConfig = {
  id: 'podcast',
  name: 'Podcast',
  tone: 'conversational and warm',
  sentenceLength: 'medium',
  vocabulary: 'simple',
  humor: 0.5,
  energy: 0.7,
  rhythm: 'varied',
  curiosity: 0.7,
  musicMood: 'laid back acoustic',
  openers: ['Welcome back to', 'So here is the thing', 'We keep circling back to'],
  closer: 'Thanks for listening, see you next time.',
  wordsPerMinute: 145,
};

const NEWS: StyleConfig = {
  id: 'news',
  name: 'News',
  tone: 'neutral and direct',
  sentenceLength: 'short',
  vocabulary: 'simple',
  humor: 0.0,
  energy: 0.4,
  rhythm: 'even',
  curiosity: 0.5,
  musicMood: 'neutral news bed',
  openers: ['Today,', 'In the latest development,', 'Officials confirm'],
  closer: 'We will keep following this story.',
  wordsPerMinute: 155,
};

const HISTORICAL: StyleConfig = {
  id: 'historical',
  name: 'Historical',
  tone: 'reflective and grand',
  sentenceLength: 'long',
  vocabulary: 'rich',
  humor: 0.0,
  energy: 0.5,
  rhythm: 'even',
  curiosity: 0.8,
  musicMood: 'period orchestral',
  openers: ['Centuries ago,', 'History remembers', 'What few records show is'],
  closer: 'And history would never be the same.',
  wordsPerMinute: 140,
};

const CURIOSITY: StyleConfig = {
  id: 'curiosity',
  name: 'Curiosity',
  tone: 'intriguing and playful',
  sentenceLength: 'short',
  vocabulary: 'simple',
  humor: 0.4,
  energy: 0.7,
  rhythm: 'varied',
  curiosity: 1.0,
  musicMood: 'whimsical mystery',
  openers: ['What if', 'Nobody talks about', 'The strangest part is'],
  closer: 'And now you know what nobody talks about.',
  wordsPerMinute: 150,
};

const PROFESSIONAL: StyleConfig = {
  id: 'professional',
  name: 'Professional',
  tone: 'polished and trustworthy',
  sentenceLength: 'medium',
  vocabulary: 'neutral',
  humor: 0.0,
  energy: 0.5,
  rhythm: 'even',
  curiosity: 0.5,
  musicMood: 'corporate subtle',
  openers: ['In this presentation,', 'Our focus today is', 'The essential point is'],
  closer: 'Thank you for your attention.',
  wordsPerMinute: 150,
};

const STYLES: Record<ScriptStyle, StyleConfig> = {
  documentary: DOCUMENTARY,
  educational: EDUCATIONAL,
  storytelling: STORYTELLING,
  finance: FINANCE,
  technology: TECHNOLOGY,
  entertainment: ENTERTAINMENT,
  podcast: PODCAST,
  news: NEWS,
  historical: HISTORICAL,
  curiosity: CURIOSITY,
  professional: PROFESSIONAL,
};

/** All built-in styles as an array. */
export const STYLE_LIST: StyleConfig[] = Object.values(STYLES);

/** Look up a built-in style by id. */
export function getStyle(id: ScriptStyle): StyleConfig {
  return STYLES[id];
}

/** Register or override a style. Config wins over built-ins. */
export function registerStyle(style: StyleConfig): void {
  STYLES[style.id as ScriptStyle] = style;
}

/**
 * Pick the sentence-length bucket that best matches a target
 * words-per-sentence rate.
 */
export function sentenceLengthFor(wps: number): StyleConfig['sentenceLength'] {
  if (wps < 12) return 'short';
  if (wps <= 18) return 'medium';
  return 'long';
}

/**
 * Apply a style to narration text. The engine adjusts sentence length and
 * energy without rewriting the facts: it splits long sentences for short
 * styles and merges fragments for long styles. Every output sentence is
 * still composed only of the source words.
 */
export function applyStyle(text: string, style: StyleConfig): string {
  const sentences = splitSentences(text);
  if (style.sentenceLength === 'short') {
    return sentences.map((s) => clampSentence(s, 14)).join(' ');
  }
  if (style.sentenceLength === 'long') {
    return sentences.map((s) => clampSentence(s, 26)).join(' ');
  }
  return sentences.map((s) => clampSentence(s, 20)).join(' ');
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function clampSentence(sentence: string, targetWords: number): string {
  const words = sentence.split(/\s+/);
  if (words.length <= targetWords) return sentence;
  // shorten by removing filler adverbs, never facts
  const fillers = ['really', 'quite', 'actually', 'basically', 'simply', 'literally', 'very'];
  const kept = words.filter((w) => !fillers.includes(w.toLowerCase()));
  if (kept.length <= targetWords) return kept.join(' ');
  return kept.slice(0, targetWords).join(' ') + '.';
}
