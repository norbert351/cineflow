/**
 * Contract resolution for queues. Every queue exposes an input contract and an
 * output contract. Stage contracts follow the naming lockstep from the
 * architecture baseline: output contracts are registered Zod schemas in
 * @cineflow/shared, input contracts mirror the output name minus the -output
 * suffix. Contracts that are declared but have no schema yet (render and
 * export outputs land with the renderer phase) are tracked in the known set so
 * validation never accepts a typo, and never requires a schema that does not
 * exist yet.
 */

import { CONTRACT_SCHEMAS, PIPELINE_STAGES, isPipelineStage, type PipelineStage } from '@cineflow/shared';

/** Output contract for each pipeline stage, in lockstep with docs/07. */
export const STAGE_OUTPUT_CONTRACTS: Record<PipelineStage, string> = {
  research: 'research-output.v1',
  script: 'script-output.v1',
  seo: 'seo-output.v1',
  'creative-direction': 'creative-direction-output.v1',
  'scene-planning': 'scene-planning-output.v1',
  'visual-planning': 'visual-direction-output.v1',
  thumbnail: 'thumbnail-output.v1',
  'asset-collection': 'asset-selection-output.v1',
  'timeline-planning': 'timeline-planning-output.v1',
  'audio-planning': 'audio-planning-output.v1',
  'motion-graphics': 'motion-graphics-output.v1',
  editing: 'edit-planning-output.v1',
  'quality-review': 'quality-verdict.v1',
  render: 'render-output.v1',
  export: 'export-output.v1',
  publish: 'publish-output.v1',
};

/** Input contract for each pipeline stage, mirrors the output minus -output. */
export const STAGE_INPUT_CONTRACTS: Record<PipelineStage, string> = {
  research: 'research.v1',
  script: 'script.v1',
  seo: 'seo.v1',
  'creative-direction': 'creative-direction.v1',
  'scene-planning': 'scene-planning.v1',
  'visual-planning': 'visual-direction.v1',
  thumbnail: 'thumbnail.v1',
  'asset-collection': 'asset-selection.v1',
  'timeline-planning': 'timeline-planning.v1',
  'audio-planning': 'audio-planning.v1',
  'motion-graphics': 'motion-graphics.v1',
  editing: 'edit-planning.v1',
  'quality-review': 'quality-review.v1',
  render: 'edit-planning-output.v1',
  export: 'export.v1',
  publish: 'publish.v1',
};

/** Agent that runs each stage, in lockstep with docs/05 agent specifications. */
export const STAGE_AGENTS: Record<PipelineStage, string> = {
  research: 'research',
  script: 'script',
  seo: 'seo',
  'creative-direction': 'creative-director',
  'scene-planning': 'scene-planner',
  'visual-planning': 'visual-director',
  thumbnail: 'thumbnail',
  'asset-collection': 'asset-selector',
  'timeline-planning': 'editing-director',
  'audio-planning': 'audio-director',
  'motion-graphics': 'motion-graphics',
  editing: 'editing-executor',
  'quality-review': 'quality-review',
  render: 'render-engine',
  export: 'export-engine',
  publish: 'publisher',
};

/**
 * Output contracts that are declared for the pipeline but whose Zod schema
 * ships in a later phase (the renderer). They are valid contract names, they
 * just have no schema to validate against yet.
 */
export const DECLARED_OUTPUT_CONTRACTS: readonly string[] = ['render-output.v1', 'export-output.v1'];

/** Contracts for infrastructure queues, declared until their phases ship schemas. */
export const DECLARED_INFRA_CONTRACTS: readonly string[] = [
  'asset-prep.v1',
  'asset-prep-output.v1',
  'media-cache.v1',
  'media-cache-output.v1',
  'dlq-entry.v1',
  'dlq-resolved.v1',
  'webhook-delivery.v1',
  'webhook-delivery-result.v1',
];

const registeredContractNames = Object.keys(CONTRACT_SCHEMAS) as readonly string[];

/** Every contract name the platform knows, registered or declared. */
const knownContracts: Set<string> = new Set<string>([
  ...registeredContractNames,
  ...Object.values(STAGE_OUTPUT_CONTRACTS),
  ...Object.values(STAGE_INPUT_CONTRACTS),
  ...DECLARED_OUTPUT_CONTRACTS,
  ...DECLARED_INFRA_CONTRACTS,
]);

/** Read-only view of the known contract set. */
export const KNOWN_CONTRACTS: ReadonlySet<string> = knownContracts;

/** Add a contract name to the known set (used by hosts with custom workflows). */
export function declareContract(name: string): void {
  if (knownContracts.has(name)) return;
  if (!/^[a-z0-9][a-z0-9-]*\.v\d+$/.test(name)) {
    throw new Error(`contract name must match <name>.v<major>, got: ${name}`);
  }
  knownContracts.add(name);
}

export function isKnownContract(name: string): boolean {
  return KNOWN_CONTRACTS.has(name);
}

/** True when a schema exists for this contract in the shared registry. */
export function hasContractSchema(name: string): boolean {
  return registeredContractNames.includes(name);
}

export function contractForStage(stage: string, kind: 'input' | 'output'): string {
  if (!isPipelineStage(stage)) {
    throw new Error(`cannot resolve ${kind} contract for unknown stage: ${stage}`);
  }
  return kind === 'input' ? STAGE_INPUT_CONTRACTS[stage] : STAGE_OUTPUT_CONTRACTS[stage];
}

/** Guard used by registry validation: every pipeline stage maps to a contract. */
export function assertStageContractLockstep(): void {
  for (const stage of PIPELINE_STAGES) {
    const output = STAGE_OUTPUT_CONTRACTS[stage];
    if (!isKnownContract(output)) {
      throw new Error(`stage ${stage} maps to unknown output contract ${output}`);
    }
  }
}
