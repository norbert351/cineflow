import { describe, expect, it, vi } from 'vitest';
import { FalProvider } from './fal.js';

function makeFetch(body: unknown, status = 200) {
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
}

describe('FalProvider', () => {
  it('generates an image and normalizes to MediaItem', async () => {
    const fetchImpl = makeFetch({
      images: [{ url: 'https://fal.media/out.png', width: 1024, height: 1024, content_type: 'image/png' }],
    });
    const provider = new FalProvider({ apiKey: 'k' }, { fetchImpl });
    const item = await provider.generate({ prompt: 'bioluminescent jellyfish, deep sea' });
    expect(item.provider).toBe('fal');
    expect(item.kind).toBe('image');
    expect(item.downloadUrl).toBe('https://fal.media/out.png');
    expect(item.license).toBe('enhanced');
    expect(item.width).toBe(1024);
    expect(item.tags.length).toBeGreaterThan(0);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toContain('queue.fal.run');
    const body = JSON.parse((init?.body as string) ?? '{}');
    expect(body.image_size).toEqual({ width: 1024, height: 1024 });
  });

  it('maps aspect ratio to sizes', async () => {
    const fetchImpl = makeFetch({ images: [{ url: 'https://fal.media/o.png' }] });
    const provider = new FalProvider({ apiKey: 'k' }, { fetchImpl });
    await provider.generate({ prompt: 'wide shot', aspectRatio: 'landscape' });
    const [, init] = fetchImpl.mock.calls[0] ?? [];
    const body = JSON.parse((init?.body as string) ?? '{}');
    expect(body.image_size).toEqual({ width: 1344, height: 768 });
  });

  it('normalizes 429 to retryable rate_limited', async () => {
    const fetchImpl = makeFetch({ error: 'limit' }, 429);
    const provider = new FalProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.generate({ prompt: 'x' })).rejects.toMatchObject({
      code: 'rate_limited',
      retryable: true,
    });
  });

  it('throws invalid_response when images are missing', async () => {
    const fetchImpl = makeFetch({ images: [] });
    const provider = new FalProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.generate({ prompt: 'x' })).rejects.toMatchObject({
      code: 'server',
      retryable: true,
    });
  });
});
