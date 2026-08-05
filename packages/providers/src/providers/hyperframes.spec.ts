import { describe, expect, it } from 'vitest';
import { HyperframesProvider } from './hyperframes.js';

describe('HyperframesProvider', () => {
  it('declares render capability and stable identity', () => {
    const provider = new HyperframesProvider();
    expect(provider.id).toBe('hyperframes');
    expect(provider.capabilities).toEqual(['render']);
  });

  it('fails cleanly when the hyperframes CLI is absent', async () => {
    const provider = new HyperframesProvider('/nonexistent/hyperframes-binary', { maxAttempts: 1 });
    await expect(
      provider.render({ manifestPath: '/tmp/composition', outputPath: '/tmp/out.mp4' }),
    ).rejects.toThrow();
  });
});
