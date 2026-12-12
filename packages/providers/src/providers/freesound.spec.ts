import { describe, expect, it, vi } from 'vitest';
import { FreesoundProvider } from './freesound.js';

function response(results: unknown[], status = 200): Response {
  return new Response(JSON.stringify({ results }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('FreesoundProvider', () => {
  it('searches CC0 effects and preserves source and licence metadata', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response([{
      id: 42,
      name: 'Cinematic whoosh',
      tags: ['whoosh', 'transition'],
      username: 'sound-maker',
      license: 'Creative Commons 0',
      duration: 2.5,
      url: 'https://freesound.org/s/42/',
      previews: { 'preview-hq-mp3': 'https://cdn.freesound.org/preview/42.mp3' },
      score: 8.2,
    }]));
    const provider = new FreesoundProvider({ apiKey: 'test-key' }, { fetchImpl, maxAttempts: 1 });

    const items = await provider.search({ query: 'cinematic whoosh', kind: 'sfx' });

    expect(provider.id).toBe('freesound');
    expect(provider.capabilities).toEqual(['sfx']);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      provider: 'freesound',
      providerItemId: '42',
      kind: 'sfx',
      url: 'https://cdn.freesound.org/preview/42.mp3',
      license: 'free',
      licenseName: 'Creative Commons 0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
      attributionRequired: false,
      sourceUrl: 'https://freesound.org/s/42/',
      author: 'sound-maker',
      durationMs: 2500,
      tags: ['whoosh', 'transition'],
      score: 8.2,
    });

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toContain('https://freesound.org/apiv2/search/');
    expect(String(url)).toContain('filter=license%3A%22Creative+Commons+0%22');
    expect(new Headers(init.headers).get('authorization')).toBe('Token test-key');
  });

  it('rejects non-CC0 results even if the API returns them', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response([
      { id: 1, license: 'Attribution', previews: { 'preview-hq-mp3': 'https://cdn.example/1.mp3' } },
      { id: 2, license: 'Attribution NonCommercial', previews: { 'preview-hq-mp3': 'https://cdn.example/2.mp3' } },
    ]));
    const provider = new FreesoundProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.search({ query: 'rain', kind: 'sfx' })).resolves.toEqual([]);
  });

  it('filters by duration and skips results without a preview', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response([
      { id: 1, license: 'Creative Commons 0', duration: 2, previews: { 'preview-hq-mp3': 'https://cdn.example/1.mp3' } },
      { id: 2, license: 'Creative Commons 0', duration: 9, previews: { 'preview-hq-mp3': 'https://cdn.example/2.mp3' } },
      { id: 3, license: 'Creative Commons 0', duration: 1 },
    ]));
    const provider = new FreesoundProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    const items = await provider.search({ query: 'impact', kind: 'sfx', durationMaxMs: 3000 });
    expect(items.map((item) => item.providerItemId)).toEqual(['1']);
  });

  it('returns no sounds for music requests', async () => {
    const fetchImpl = vi.fn();
    const provider = new FreesoundProvider({ apiKey: 'k' }, { fetchImpl });
    await expect(provider.search({ query: 'ambient', kind: 'music' })).resolves.toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('downloads only verified CC0 MP3 previews', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: 99, license: 'Creative Commons 0', duration: 3.2, username: 'creator',
        previews: { 'preview-hq-mp3': 'https://cdn.freesound.org/previews/99.mp3' },
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), {
        status: 200, headers: { 'content-type': 'audio/mpeg', 'content-length': '3' },
      }));
    const provider = new FreesoundProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    const result = await provider.downloadCc0Preview('99');
    expect([...result.bytes]).toEqual([1, 2, 3]);
    expect(result.durationMs).toBe(3200);
    expect(result.sourceUrl).toBe('https://freesound.org/s/99/');
    expect(result.author).toBe('creator');
    expect(new Headers(fetchImpl.mock.calls[0]?.[1]?.headers).get('authorization')).toBe('Token k');
  });

  it('refuses to import a non-CC0 sound', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: 100, license: 'Attribution NonCommercial', previews: { 'preview-hq-mp3': 'https://cdn.freesound.org/previews/100.mp3' },
    }), { status: 200 }));
    const provider = new FreesoundProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.downloadCc0Preview('100')).rejects.toThrow('Only Creative Commons 0');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('normalizes authentication errors', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('invalid token', { status: 401 }));
    const provider = new FreesoundProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.search({ query: 'rain', kind: 'sfx' })).rejects.toMatchObject({
      provider: 'freesound',
      code: 'auth',
      retryable: false,
    });
  });
});
