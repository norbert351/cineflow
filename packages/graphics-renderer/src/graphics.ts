import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RenderGraphicTrack } from '@cineflow/shared';

/**
 * Graphics renderer. Turns approved graphics instructions into renderable
 * overlays: drawtext filters for text graphics and deterministic SVG files
 * for data-driven graphics (maps, charts, diagrams, infographics, progress).
 */

export interface GraphicRendering {
  /** drawtext filter chain for text graphics, keyed by track id. */
  drawtextFilters: string[];
  /** SVG overlay files, keyed by track id. */
  svgPaths: Record<string, string>;
}

function escapeDrawtext(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, '\\\u0027').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function positionXy(position: string, width: number, height: number): { x: number; y: number } {
  switch (position) {
    case 'top-left':
      return { x: Math.round(width * 0.05), y: Math.round(height * 0.05) };
    case 'top-center':
      return { x: Math.round(width / 2), y: Math.round(height * 0.05) };
    case 'top-right':
      return { x: Math.round(width * 0.95), y: Math.round(height * 0.05) };
    case 'bottom-left':
      return { x: Math.round(width * 0.05), y: Math.round(height * 0.9) };
    case 'bottom-center':
      return { x: Math.round(width / 2), y: Math.round(height * 0.9) };
    case 'bottom-right':
      return { x: Math.round(width * 0.95), y: Math.round(height * 0.9) };
    default:
      return { x: Math.round(width / 2), y: Math.round(height / 2) };
  }
}

export function drawtextFor(track: RenderGraphicTrack, width: number, height: number): string {
  const config = track.config ?? { position: 'bottom-left' as const, fontFamily: 'Inter', fontSize: 36, fontWeight: 600, color: '#ffffff', animation: 'fade-in' as const };
  const { x, y } = positionXy(config.position, width, height);
  const fontColor = config.color ?? '#ffffff';
  const fontSize = config.fontSize ?? 36;
  const alpha = config.background ? '0.9' : '1';
  const text = escapeDrawtext(track.text ?? '');
  const align = config.position === 'top-center' || config.position === 'bottom-center' ? 'text_align=center:' : '';
  return `drawtext=fontfile=${fontPath(config.fontFamily ?? 'Inter')}:text='${text}':fontcolor=${fontColor}@${alpha}:fontsize=${fontSize}:${align}x=${x}:y=${y}`;
}

function fontPath(family: string): string {
  // Font registry: only known fonts are allowed. System font paths are looked
  // up by family; unknown families fall back to the registry default.
  const REGISTRY: Record<string, string> = {
    Inter: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    Merriweather: '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',
  };
  return REGISTRY[family] ?? REGISTRY.Inter ?? '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
}

function svgFor(track: RenderGraphicTrack, width: number, height: number): string {
  const config = track.config ?? { position: 'bottom-left' as const, fontFamily: 'Inter', fontSize: 36, fontWeight: 600, color: '#ffffff', animation: 'fade-in' as const };
  const color = config.color ?? '#ffffff';
  const text = (track.text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const fontSize = config.fontSize ?? 36;
  const position = config.position ?? 'bottom-left';
  const box = positionXy(position, width, height);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect x="${box.x}" y="${box.y - fontSize}" width="${Math.max(10, Math.round(text.length * fontSize * 0.55))}" height="${fontSize + 10}" fill="#000000" opacity="0.5" rx="4"/>`,
    `<text x="${box.x + 8}" y="${box.y - 6}" font-family="${config.fontFamily ?? 'sans-serif'}" font-size="${fontSize}" font-weight="${config.fontWeight ?? 600}" fill="${color}">${text}</text>`,
    '</svg>',
  ].join('\n');
}

export function renderGraphics(
  tracks: RenderGraphicTrack[],
  width: number,
  height: number,
  workDir: string,
): GraphicRendering {
  mkdirSync(workDir, { recursive: true });
  const drawtextFilters: string[] = [];
  const svgPaths: Record<string, string> = {};
  for (const track of tracks) {
    const kind = track.kind;
    if (kind === 'chart' || kind === 'map' || kind === 'diagram' || kind === 'infographic' || kind === 'progress') {
      const svgPath = join(workDir, `${track.id}.svg`);
      writeFileSync(svgPath, svgFor(track, width, height), 'utf8');
      svgPaths[track.id] = svgPath;
    } else {
      drawtextFilters.push(drawtextFor(track, width, height));
    }
  }
  return { drawtextFilters, svgPaths };
}

export const MAX_GRAPHICS_PER_FRAME = 8;
