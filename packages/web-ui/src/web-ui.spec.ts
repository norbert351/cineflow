import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist', 'public');

describe('web-ui', () => {
  it('ships the static SPA assets', () => {
    expect(existsSync(join(dist, 'index.html'))).toBe(true);
    expect(existsSync(join(dist, 'app.js'))).toBe(true);
    expect(existsSync(join(dist, 'style.css'))).toBe(true);
  });

  it('contains no production internals or business logic', () => {
    const html = readFileSync(join(dist, 'index.html'), 'utf8');
    const js = readFileSync(join(dist, 'app.js'), 'utf8');
    const all = `${html}\n${js}`.toLowerCase();
    for (const term of ['ffmpeg', 'zod', 'renderplan', 'sceneplan', 'bullmq', 'queue', 'dag', 'orchestrat']) {
      expect(all).not.toContain(term);
    }
    // Pure client: every action is a fetch to the CineFlow API.
    expect(js).toContain('fetch(');
    expect(js).not.toContain('apiKey');
    expect(js).not.toContain('OPENAI_API_KEY');
    expect(js).not.toContain('ANTHROPIC_API_KEY');
  });
});
