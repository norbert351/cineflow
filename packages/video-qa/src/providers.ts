import type { QualityIssue } from '@cineflow/shared';

/**
 * Provider abstraction for AI-assisted QA. Deterministic local analysis
 * (ffprobe/ffmpeg) always runs first and free. These interfaces exist so a
 * vision LLM, speech-to-text or audio-analysis provider can be added later
 * WITHOUT touching the core QA pipeline. No provider is configured by
 * default: `noopQaProviders` is the honest fallback that reports what it
 * cannot answer instead of silently substituting fake AI analysis.
 */

export interface VisionAnalysis {
  provider: string;
  model: string;
  /** Frame-level observations with time ranges. */
  observations: Array<{ startMs: number; endMs: number; description: string; confidence: number }>;
}

export interface SpeechTranscript {
  provider: string;
  model: string;
  segments: Array<{ startMs: number; endMs: number; text: string; confidence: number }>;
}

export interface SceneDescription {
  provider: string;
  model: string;
  scenes: Array<{ startMs: number; endMs: number; description: string }>;
}

export interface VisionProvider {
  readonly id: string;
  analyzeFrames(videoPath: string, timesMs: number[]): Promise<VisionAnalysis>;
  transcribe(videoPath: string): Promise<SpeechTranscript>;
  describeScenes(videoPath: string, boundariesMs: number[]): Promise<SceneDescription>;
}

export interface AudioAnalysisProvider {
  readonly id: string;
  analyze(videoPath: string): Promise<{ notes: string[]; issues: QualityIssue[] }>;
}

/** Honest no-op provider: deterministic QA works, AI analysis is unavailable. */
export function noopQaProviders(): { vision: VisionProvider | undefined; audio: AudioAnalysisProvider | undefined } {
  return { vision: undefined, audio: undefined };
}

export class QaProviderUnavailableError extends Error {
  constructor(provider: string) {
    super(`qa provider '${provider}' is not configured: credentials or setup are required before AI-assisted QA can run`);
    this.name = 'QaProviderUnavailableError';
  }
}
