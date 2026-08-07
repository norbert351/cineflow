import { describe, expect, it } from 'vitest';
import {
  KNOWN_CONTRACTS,
  STAGE_AGENTS,
  STAGE_INPUT_CONTRACTS,
  STAGE_OUTPUT_CONTRACTS,
  assertStageContractLockstep,
  declareContract,
  hasContractSchema,
  isKnownContract,
} from './contracts.js';

describe('contract lockstep', () => {
  it('every stage maps to a known input and output contract', () => {
    expect(() => assertStageContractLockstep()).not.toThrow();
  });

  it('output contracts follow the phase 1 registry where schemas exist', () => {
    expect(hasContractSchema('research-output.v1')).toBe(true);
    expect(hasContractSchema('quality-verdict.v1')).toBe(true);
    expect(hasContractSchema('render-manifest.v1')).toBe(true);
  });

  it('render output carries the RenderManifest schema; export output is still schema-less', () => {
    expect(isKnownContract('render-output.v1')).toBe(true);
    expect(isKnownContract('export-output.v1')).toBe(true);
    expect(hasContractSchema('render-output.v1')).toBe(true);
    expect(hasContractSchema('export-output.v1')).toBe(false);
  });

  it('input contracts mirror output contracts minus the -output suffix', () => {
    const stages = Object.keys(STAGE_OUTPUT_CONTRACTS) as Array<keyof typeof STAGE_OUTPUT_CONTRACTS>;
    for (const stage of stages) {
      if (stage === 'render' || stage === 'export') continue; // declared executor outputs, covered below
      const output = STAGE_OUTPUT_CONTRACTS[stage];
      const input = STAGE_INPUT_CONTRACTS[stage];
      if (output.endsWith('-output.v1')) {
        expect(input).toBe(output.replace(/-output\.v1$/, '.v1'));
      }
    }
  });

  it('keeps stage-based input names for contracts without the -output suffix', () => {
    expect(STAGE_INPUT_CONTRACTS['editing']).toBe('edit-planning.v1');
    expect(STAGE_INPUT_CONTRACTS['quality-review']).toBe('quality-review.v1');
    expect(STAGE_INPUT_CONTRACTS['render']).toBe('edit-planning-output.v1');
    expect(STAGE_INPUT_CONTRACTS['export']).toBe('export.v1');
    expect(STAGE_INPUT_CONTRACTS['publish']).toBe('publish.v1');
  });

  it('every stage has an agent in lockstep with the agent specs', () => {
    expect(STAGE_AGENTS['visual-planning']).toBe('visual-director');
    expect(STAGE_AGENTS['asset-collection']).toBe('asset-selector');
    expect(STAGE_AGENTS['timeline-planning']).toBe('editing-director');
    expect(STAGE_AGENTS['quality-review']).toBe('quality-review');
  });

  it('declareContract adds names and rejects malformed ones', () => {
    declareContract('custom-output.v2');
    expect(isKnownContract('custom-output.v2')).toBe(true);
    expect(() => declareContract('not a contract')).toThrow();
  });

  it('KNOWN_CONTRACTS is a superset of the shared registry', () => {
    expect(KNOWN_CONTRACTS.has('channel-config.v1')).toBe(true);
    expect(KNOWN_CONTRACTS.has('publish-output.v1')).toBe(true);
  });
});
