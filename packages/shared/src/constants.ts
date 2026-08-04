/**
 * Canonical pipeline stages and agents for CINEFLOW.
 *
 * These tuples are the single source of truth for stage and agent names.
 * Queue names, database rows, workflow definitions, and the envelope schema
 * all derive from these constants so nothing can drift.
 */

export const PIPELINE_STAGES = [
  'research',
  'script',
  'seo',
  'creative-direction',
  'scene-planning',
  'visual-planning',
  'thumbnail',
  'asset-collection',
  'timeline-planning',
  'audio-planning',
  'motion-graphics',
  'editing',
  'quality-review',
  'render',
  'export',
  'publish',
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];

/** LLM agents plus the three deterministic executors. */
export const AGENTS = [
  'research',
  'script',
  'creative-director',
  'scene-planner',
  'visual-director',
  'asset-selector',
  'editing-director',
  'audio-director',
  'motion-graphics',
  'thumbnail',
  'seo',
  'quality-review',
  'publisher',
  'editing-executor',
  'render-engine',
  'export-engine',
] as const;

export type AgentName = (typeof AGENTS)[number];

/** Stages that run an LLM agent versus deterministic executors. */
export const LLM_AGENT_STAGES: readonly PipelineStage[] = [
  'research',
  'script',
  'seo',
  'creative-direction',
  'scene-planning',
  'visual-planning',
  'thumbnail',
  'asset-collection',
  'timeline-planning',
  'audio-planning',
  'motion-graphics',
  'quality-review',
  'publish',
];

export const EXECUTOR_STAGES: readonly PipelineStage[] = ['editing', 'render', 'export'];

export function isPipelineStage(value: string): value is PipelineStage {
  return (PIPELINE_STAGES as readonly string[]).includes(value);
}

export function isAgentName(value: string): value is AgentName {
  return (AGENTS as readonly string[]).includes(value);
}
