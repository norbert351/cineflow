import type { AudioLevels, DecodeErrorReport, FrameSample, RegionStats, RepeatedRange, SceneChangeStats, TimeSegment, VideoProbe } from './analysis.js';

/**
 * Everything the deterministic analysis pass measured about the rendered
 * video. The orchestrator runs the measurement pass once and hands this
 * bundle to every QA package, so no filter runs twice and every package
 * evaluates the same evidence.
 */
export interface AnalysisContext {
  probe: VideoProbe;
  blackSegments: TimeSegment[];
  frozenSegments: TimeSegment[];
  sceneChangesSec: number[];
  /** Editorial vs technical scene-change accounting (planned boundaries are the source of truth). */
  sceneChangeStats?: SceneChangeStats;
  frameHashes: FrameSample[];
  repeatedRanges: RepeatedRange[];
  silenceSegments: TimeSegment[];
  levels: AudioLevels;
  decodeErrors: DecodeErrorReport;
  captionBand?: RegionStats[];
}
