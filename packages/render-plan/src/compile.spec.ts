import { describe, expect, it } from 'vitest';
import { renderPlanSchema } from '@cineflow/shared';
import { compileRenderPlan, RENDER_VERSION } from './compile.js';
import { canonicalJson, hashObject, sha256 } from './hash.js';
import type { CompileFixtures } from './spec-fixtures.js';

// Shared fixture builders live in spec-fixtures to keep this file readable.
const fixtures = await import('./spec-fixtures.js') as unknown as { makeFixtures(): Promise<CompileFixtures> };
const { editPlan, timelinePlan, channel } = await fixtures.makeFixtures();

describe('canonical hashing', () => {
  it('hashes identical objects identically regardless of key order', () => {
    expect(hashObject({ a: 1, b: [1, 2] })).toBe(hashObject({ b: [1, 2], a: 1 }));
  });

  it('is stable across serialization', () => {
    const value = { nested: { c: 'x', a: 1 }, list: [3, 1] };
    expect(canonicalJson(value)).toBe(canonicalJson(JSON.parse(JSON.stringify(value))));
    expect(sha256('abc')).toHaveLength(64);
  });
});

describe('compileRenderPlan', () => {
  it('compiles an approved edit plan into a valid render plan', () => {
    const plan = compileRenderPlan({ editPlan, timelinePlan, channel, config: { provider: 'ffmpeg', providerVersion: '6.1.1' } });
    expect(renderPlanSchema.safeParse(plan).success).toBe(true);
    expect(plan.renderPlanId).toContain(editPlan.editPlanId);
    expect(plan.project.resolution).toEqual({ width: 1920, height: 1080 });
    expect(plan.videoTracks.length).toBeGreaterThanOrEqual(1);
    expect(plan.hashes.editPlanHash).toBe(hashObject(editPlan));
  });

  it('produces identical output for identical input', () => {
    const a = compileRenderPlan({ editPlan, timelinePlan, channel });
    const b = compileRenderPlan({ editPlan, timelinePlan, channel });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('is deterministic across compilation runs', () => {
    const a = compileRenderPlan({ editPlan, timelinePlan, channel });
    const b = compileRenderPlan({ editPlan, timelinePlan, channel });
    expect(hashObject(a)).toBe(hashObject(b));
  });

  it('maps motion entries into render motion instructions', () => {
    const plan = compileRenderPlan({ editPlan, timelinePlan, channel });
    const motions = plan.videoTracks.flatMap((track) => track.motion);
    expect(motions.some((m) => m.kind === 'ken-burns')).toBe(true);
    for (const motion of motions) {
      expect(['ken-burns', 'pan', 'zoom', 'parallax', 'motion-blur']).toContain(motion.kind);
      expect(motion.startMs).toBeLessThanOrEqual(motion.endMs);
    }
  });

  it('applies the configured aspect ratio and resolution', () => {
    const plan = compileRenderPlan({ editPlan, timelinePlan, channel, config: { aspectRatio: '9:16', provider: 'remotion' } });
    expect(plan.project.aspectRatio).toBe('9:16');
    expect(plan.project.resolution).toEqual({ width: 1080, height: 1920 });
    expect(plan.versions.provider).toBe('remotion');
  });

  it('records the edit plan hash and config hash', () => {
    const plan = compileRenderPlan({ editPlan, timelinePlan, channel });
    expect(plan.hashes.editPlanHash).toMatch(/^[0-9a-f]{64}$/);
    expect(plan.hashes.configHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('sets the render version', () => {
    const plan = compileRenderPlan({ editPlan, timelinePlan, channel });
    expect(plan.versions.renderVersion).toBe(RENDER_VERSION);
  });
});
