import { describe, expect, it, vi } from 'vitest';
import { HiggsfieldProvider } from './higgsfield.js';

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('HiggsfieldProvider', () => {
  it('submits Seedream image generation with server-side authentication', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(new Headers(init?.headers).get('authorization')).toBe('Key test-key');
      return json({
        request_id: 'image-job-1',
        images: [{ url: 'https://cdn.example.test/image.png', width: 1024, height: 576 }],
      });
    });
    const provider = new HiggsfieldProvider(
      { apiKey: 'test-key' },
      { fetchImpl, maxAttempts: 1 },
    );

    const result = await provider.generate({
      prompt: 'A cinematic establishing shot at sunrise',
      aspectRatio: 'landscape',
      resolution: '1k',
    });

    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe(
      'https://api.higgsfield.ai/bytedance/seedream/v5.0/pro/text-to-image',
    );
    expect(result.provider).toBe('higgsfield');
    expect(result.kind).toBe('image');
    expect(result.url).toBe('https://cdn.example.test/image.png');
  });

  it('submits an asynchronous MiniMax image-to-video job', async () => {
    const fetchImpl = vi.fn(async () => json({
      request_id: 'video-job-1',
      status: 'queued',
      status_url: 'https://api.higgsfield.ai/requests/video-job-1/status',
      cancel_url: 'https://api.higgsfield.ai/requests/video-job-1/cancel',
    }));
    const provider = new HiggsfieldProvider(
      { apiKey: 'test-key' },
      { fetchImpl, maxAttempts: 1 },
    );

    const job = await provider.submit({
      mode: 'image-to-video',
      prompt: 'Slow dolly-in, natural movement',
      durationSeconds: 5,
      referenceImageUrls: ['https://cdn.example.test/character.png'],
      resolution: '480P',
    });

    expect(job.providerJobId).toBe('video-job-1');
    expect(job.status).toBe('queued');
    expect(job.estimatedCostUsd).toBe(0.125);
    const request = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(request.image_url).toBe('https://cdn.example.test/character.png');
    expect(request.duration).toBe(5);
  });

  it('retrieves the terminal video result for a queued job', async () => {
    const fetchImpl = vi.fn(async () => json({
      request_id: 'video-job-1',
      status: 'completed',
      video: { url: 'https://cdn.example.test/clip.mp4', duration: 5, content_type: 'video/mp4' },
    }));
    const provider = new HiggsfieldProvider(
      { apiKey: 'test-key' },
      { fetchImpl, maxAttempts: 1 },
    );

    const result = await provider.getJob({
      providerJobId: 'video-job-1',
      statusUrl: 'https://api.higgsfield.ai/requests/video-job-1/status',
    });

    expect(result.status).toBe('succeeded');
    expect(result.outputUrl).toBe('https://cdn.example.test/clip.mp4');
    expect(result.durationMs).toBe(5000);
  });

  it('rejects image-to-video requests without a reference image', async () => {
    const provider = new HiggsfieldProvider(
      { apiKey: 'test-key' },
      { fetchImpl: vi.fn(), maxAttempts: 1 },
    );

    await expect(provider.submit({
      mode: 'image-to-video',
      prompt: 'Animate the scene',
      durationSeconds: 5,
    })).rejects.toThrow('image-to-video requires at least one referenceImageUrl');
  });
});
