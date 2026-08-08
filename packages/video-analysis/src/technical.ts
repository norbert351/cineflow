import type { VideoProbe } from './analysis.js';

export interface TechnicalCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface TechnicalExpectation {
  width?: number;
  height?: number;
  fps?: number;
  durationMs?: number;
  expectedCodec?: string;
  hasAudio?: boolean;
}

/** Compare the probed file against the approved render expectations. */
export function checkTechnical(probe: VideoProbe, expected: TechnicalExpectation): TechnicalCheck[] {
  const checks: TechnicalCheck[] = [];
  checks.push({ name: 'container', passed: probe.container.length > 0, detail: `container ${probe.container}` });
  checks.push({ name: 'video-stream', passed: probe.videoStream !== undefined, detail: probe.videoStream ? `h264-like ${probe.videoStream.width}x${probe.videoStream.height}` : 'no video stream' });
  if (probe.videoStream) {
    if (expected.width && expected.height) {
      const resolutionOk = probe.videoStream.width === expected.width && probe.videoStream.height === expected.height;
      checks.push({ name: 'resolution', passed: resolutionOk, detail: `${probe.videoStream.width}x${probe.videoStream.height} expected ${expected.width}x${expected.height}` });
    }
    if (expected.fps) {
      const fpsOk = Math.abs(probe.videoStream.fps - expected.fps) < 0.1;
      checks.push({ name: 'fps', passed: fpsOk, detail: `${probe.videoStream.fps} expected ${expected.fps}` });
    }
    if (expected.expectedCodec) {
      const codecOk = probe.videoStream.codec === expected.expectedCodec;
      checks.push({ name: 'codec', passed: codecOk, detail: `${probe.videoStream.codec} expected ${expected.expectedCodec}` });
    }
  }
  if (expected.durationMs) {
    const tolerance = Math.max(500, expected.durationMs * 0.05);
    const durationOk = Math.abs(probe.durationMs - expected.durationMs) <= tolerance;
    checks.push({ name: 'duration', passed: durationOk, detail: `${probe.durationMs}ms expected ${expected.durationMs}ms` });
  }
  if (expected.hasAudio !== undefined) {
    const audioOk = expected.hasAudio ? probe.audioStream !== undefined : true;
    checks.push({
      name: 'audio-stream',
      passed: audioOk,
      detail: expected.hasAudio ? (probe.audioStream ? `present (${probe.audioStream.codec})` : 'missing') : 'not required',
    });
  }
  checks.push({ name: 'non-empty', passed: probe.sizeBytes > 0, detail: `${probe.sizeBytes} bytes` });
  return checks;
}
