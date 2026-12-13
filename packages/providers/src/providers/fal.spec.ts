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

  it('submits MiniMax image-to-video through fal queue and polls the result', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ request_id: 'req-1', status_url: 'https://queue.fal.run/status/req-1', response_url: 'https://queue.fal.run/result/req-1' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'COMPLETED' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ video: { url: 'https://fal.media/out.mp4', content_type: 'video/mp4' } }), { status: 200 }));
    const provider = new FalProvider({ apiKey: 'k' }, { fetchImpl });
    const submitted = await provider.submit({
      mode: 'image-to-video',
      prompt: 'A slow cinematic camera push',
      durationSeconds: 5,
      referenceImageUrls: ['https://example.com/scene.png'],
    });
    expect(submitted.providerJobId).toBe('req-1');
    expect(submitted.status).toBe('queued');
    const completed = await provider.getJob(submitted);
    expect(completed.status).toBe('succeeded');
    expect(completed.outputUrl).toBe('https://fal.media/out.mp4');
    const [, init] = fetchImpl.mock.calls[0] ?? [];
    const body = JSON.parse((init?.body as string) ?? '{}');
    expect(body.image_url).toBe('https://example.com/scene.png');
    expect(body.prompt).toBe('A slow cinematic camera push');
    expect(body.prompt_expansion_mode).toBe('disabled');
    expect(body.resolution).toBe('768P');
    expect(body.aspect_ratio).toBeUndefined();
  });

  it('supports H3 Max Turbo text-to-video with documented prompt expansion settings', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ request_id: 'text-req' }), { status: 200 }));
    const provider = new FalProvider({ apiKey: 'k' }, { fetchImpl });
    const job = await provider.submit({ mode: 'text-to-video', prompt: 'A cinematic skyline', durationSeconds: 5, aspectRatio: 'landscape' });
    expect(job.model).toBe('minimax/h3-max-turbo/text-to-video');
    const [, init] = fetchImpl.mock.calls[0] ?? [];
    const body = JSON.parse((init?.body as string) ?? '{}');
    expect(body.prompt_expansion_mode).toBe('disabled');
    expect(body.resolution).toBe('768P');
    expect(body.aspect_ratio).toBeUndefined();
  });

  it('rejects video generation without an image reference', async () => {
    const provider = new FalProvider({ apiKey: 'k' }, { fetchImpl: makeFetch({}) });
    await expect(provider.submit({
      mode: 'image-to-video', prompt: 'animate', durationSeconds: 5,
    })).rejects.toThrow('requires image-to-video mode and one reference image URL');
  });

});
