/**
 * Media metadata contract and extraction. Every downloaded asset gets probed
 * for resolution, duration, codec, frame rate, and dimensions. ffprobe is
 * the production backend; tests inject a fake probe.
 */

export interface MediaMetadata {
  kind: 'video' | 'image' | 'audio';
  width?: number;
  height?: number;
  durationMs?: number;
  codec?: string;
  frameRate?: number;
  bitrateKbps?: number;
  mimeType?: string;
  /** Free-form extra fields the prober returns (tags, container, etc). */
  extra?: Record<string, unknown>;
}

export interface MediaProbe {
  probe(path: string): Promise<MediaMetadata>;
}

/**
 * ffprobe-backed prober. Runs `ffprobe -print_format json -show_format
 * -show_streams`. The binary is assumed present in the deployment image.
 */
export class FfprobeProbe implements MediaProbe {
  constructor(private readonly binaryPath = 'ffprobe') {}

  async probe(path: string): Promise<MediaMetadata> {
    const { execFile } = await import('node:child_process');
    const output = await new Promise<string>((resolve, reject) => {
      execFile(
        this.binaryPath,
        ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path],
        { maxBuffer: 16 * 1024 * 1024 },
        (error, stdout) => {
          if (error) {
            reject(new Error(`ffprobe failed: ${error.message}`));
            return;
          }
          resolve(stdout);
        },
      );
    });
    return normalizeFfprobeOutput(JSON.parse(output) as unknown);
  }
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  bit_rate?: string;
}

interface FfprobeFormat {
  duration?: string;
  bit_rate?: string;
  format_name?: string;
  tags?: Record<string, string>;
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: FfprobeFormat;
}

export function normalizeFfprobeOutput(raw: unknown): MediaMetadata {
  const output = raw as FfprobeOutput;
  const video = output.streams?.find((s) => s.codec_type === 'video');
  const audio = output.streams?.find((s) => s.codec_type === 'audio');
  const durationSec = Number(output.format?.duration ?? '0') || 0;
  const bitrate = Number(video?.bit_rate ?? output.format?.bit_rate ?? '0') || 0;

  let frameRate: number | undefined;
  if (video?.avg_frame_rate) {
    const [num, den] = video.avg_frame_rate.split('/').map(Number);
    if (num && den) frameRate = num / den;
  }

  const metadata: MediaMetadata = {
    kind: video ? 'video' : audio ? 'audio' : 'image',
    width: video?.width,
    height: video?.height,
    durationMs: durationSec > 0 ? Math.round(durationSec * 1000) : undefined,
    codec: video?.codec_name ?? audio?.codec_name,
    frameRate,
    bitrateKbps: bitrate > 0 ? Math.round(bitrate / 1000) : undefined,
    mimeType: guessMime(video?.codec_type, output.format?.format_name),
    extra: output.format?.tags ? { tags: output.format.tags } : undefined,
  };
  return metadata;
}

function guessMime(codecType: string | undefined, formatName: string | undefined): string | undefined {
  if (codecType === 'video') return 'video/mp4';
  if (codecType === 'audio') return formatName === 'mp3' ? 'audio/mpeg' : 'audio/mp4';
  return 'image/jpeg';
}
