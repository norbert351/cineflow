import { writeFileSync } from 'node:fs';
import type { RenderCaptionEntry, RenderCaptionStyle } from '@cineflow/shared';

/**
 * Caption renderer. Converts the approved caption plan into an ASS subtitle
 * file with exact timing, line breaks, position, font, size, weight,
 * highlighting, and safe zones. No new captions are generated here: the text
 * comes straight from the plan.
 */

export interface CaptionRendering {
  /** Path to the generated ASS file. */
  assPath: string;
  /** ffmpeg subtitles filter expression for burning the file in. */
  filter: string;
  entries: number;
}

function assTime(ms: number): string {
  const totalCs = Math.round(ms / 10);
  const cs = totalCs % 100;
  const totalS = Math.floor(totalCs / 100);
  const s = totalS % 60;
  const m = Math.floor(totalS / 60) % 60;
  const h = Math.floor(totalS / 3600);
  return `${String(h).padStart(1, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAss(text: string): string {
  return text
    .replace(/\{/g, '｛')
    .replace(/\}/g, '｝')
    .replace(/\\n/g, ' ')
    // Real newlines (wrapped caption lines) become ASS line breaks. A bare
    // newline inside a Dialogue line would corrupt the events format.
    .replace(/\n/g, '\\N');
}

function positionFor(style: RenderCaptionStyle): { align: number; marginV: number } {
  switch (style.position) {
    case 'bottom-left':
      return { align: 1, marginV: style.safeZone === 'phone' ? 60 : 80 };
    case 'bottom-right':
      return { align: 3, marginV: style.safeZone === 'phone' ? 60 : 80 };
    case 'top-center':
      return { align: 8, marginV: style.safeZone === 'phone' ? 60 : 80 };
    default:
      return { align: 2, marginV: style.safeZone === 'phone' ? 60 : 80 };
  }
}

function colorAss(hex: string): string {
  // ASS uses &HAABBGGRR.
  const value = hex.replace('#', '');
  if (value.length !== 6) return '&H00FFFFFF';
  const r = value.slice(0, 2).toUpperCase();
  const g = value.slice(2, 4).toUpperCase();
  const b = value.slice(4, 6).toUpperCase();
  return `&H00${b}${g}${r}`;
}

function highlighted(text: string, highlightColor: string, highlightWordIndex?: number): string {
  if (highlightWordIndex === undefined) return text;
  const words = text.split(' ');
  if (highlightWordIndex < 0 || highlightWordIndex >= words.length) return text;
  words[highlightWordIndex] = `{\\c${colorAss(highlightColor)}}${words[highlightWordIndex]}{\\c&H00FFFFFF}`;
  return words.join(' ');
}

export function buildAss(entries: RenderCaptionEntry[], style: RenderCaptionStyle, width: number, height: number): string {
  const { align, marginV } = positionFor(style);
  const marginL = style.safeZone === 'phone' ? Math.round(width * 0.06) : Math.round(width * 0.1);
  const marginR = marginL;
  const lines: string[] = [
    '[Script Info]',
    'ScriptType: v4.00+',
    'PlayResX: ' + String(width),
    'PlayResY: ' + String(height),
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    `Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding`,
    `Style: Default,${style.fontFamily},${Math.round(style.fontSize * 0.045 * 100) / 100},${colorAss(style.color)},${colorAss(style.color)},&H00000000,&H80000000,${style.fontWeight >= 700 ? '-1' : '0'},0,0,0,100,100,0,0,1,${Math.round(style.backgroundOpacity * 4)},0,${align},${marginL},${marginR},${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  for (const entry of entries) {
    const text = highlighted(escapeAss(entry.text), style.highlightColor, entry.highlightWordIndex);
    lines.push(`Dialogue: 0,${assTime(entry.startMs)},${assTime(entry.endMs)},Default,,0,0,0,,${text}`);
  }
  return lines.join('\n');
}

export function renderCaptions(entries: RenderCaptionEntry[], style: RenderCaptionStyle, width: number, height: number, assPath: string): CaptionRendering {
  const content = buildAss(entries, style, width, height);
  writeFileSync(assPath, content, 'utf8');
  // Path escaping for the ffmpeg subtitles filter.
  const escaped = assPath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  return {
    assPath,
    filter: `subtitles='${escaped}'`,
    entries: entries.length,
  };
}

export const CAPTION_ENTRY_MAX = 12;
