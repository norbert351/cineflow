import { describe, expect, it } from 'vitest';
import { createEnvelope, envelopeSchema } from './envelope.js';

describe('envelope', () => {
  it('creates a valid envelope with defaults', () => {
    const env = createEnvelope({
      contract: 'research-output.v1',
      runId: 'run_1',
      productionId: 'prod_1',
      stage: 'research',
      agent: 'research',
    });
    expect(env.schemaVersion).toBe('1.0.0');
    expect(env.revision).toBe(0);
    expect(new Date(env.createdAt).getTime()).not.toBeNaN();
  });

  it('rejects an unknown stage', () => {
    expect(() =>
      envelopeSchema.parse({
        schemaVersion: '1.0.0',
        contract: 'x',
        runId: 'r',
        productionId: 'p',
        stage: 'not-a-stage',
        agent: 'research',
        createdAt: new Date().toISOString(),
      }),
    ).toThrow();
  });

  it('rejects an unknown agent', () => {
    expect(() =>
      envelopeSchema.parse({
        schemaVersion: '1.0.0',
        contract: 'x',
        runId: 'r',
        productionId: 'p',
        stage: 'research',
        agent: 'hallucinator',
        createdAt: new Date().toISOString(),
      }),
    ).toThrow();
  });

  it('rejects extra fields in strict mode', () => {
    const env = createEnvelope({
      contract: 'x',
      runId: 'r',
      productionId: 'p',
      stage: 'render',
      agent: 'render-engine',
    });
    expect(() => envelopeSchema.parse({ ...env, surprise: true })).toThrow();
  });
});
