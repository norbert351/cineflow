import { describe, expect, it, vi } from 'vitest';
import { BytePlusProvider } from './byteplus.js';

describe('BytePlusProvider', () => {
  it('uses the ModelArk endpoint ID, bearer auth and Seedream request schema', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-key');
      return new Response(JSON.stringify({ data: [{ url: 'https://cdn.example.test/seedream.png', size: '2048x2048', output_format: 'png' }], usage: { generated_images: 1 } }), { status: 200 });
    });
    const provider = new BytePlusProvider({ apiKey: 'test-key', model: 'ep-seedream-test' }, { fetchImpl });
    const image = await provider.generate({ prompt: 'A cinematic mountain landscape', resolution: '2k', referenceImageUrls: ['https://cdn.example.test/reference.png'] });
    expect(image.provider).toBe('byteplus');
    expect(image.width).toBe(2048);
    expect(image.height).toBe(2048);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe('https://ark.ap-southeast.bytepluses.com/api/v3/images/generations');
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.model).toBe('ep-seedream-test');
    expect(body.size).toBe('2K');
    expect(body.image).toEqual(['https://cdn.example.test/reference.png']);
    expect(body.response_format).toBe('url');
  });

  it('rejects more than ten reference images', async () => {
    const provider = new BytePlusProvider({ apiKey: 'k', model: 'ep-test' }, { fetchImpl: vi.fn() });
    await expect(provider.generate({ prompt: 'edit', referenceImageUrls: Array.from({ length: 11 }, (_, i) => `https://example.test/${i}.png`) })).rejects.toThrow('at most 10');
  });
});
