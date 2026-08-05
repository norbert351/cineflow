import { describe, expect, it } from 'vitest';
import { sha256, StreamingSha256 } from './hash.js';
import { DownloadManager } from './download.js';
import { normalizeFfprobeOutput } from './metadata.js';
import { scoreQuality } from './quality.js';
import { allValid, validateMedia } from './validate.js';
import { Cache, CacheManager, MemoryCacheStore } from '@cineflow/cache';
import { LocalStorageDriver } from '@cineflow/storage';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('hash', () => {
  it('computes stable sha256 and matches streaming', () => {
    const data = new TextEncoder().encode('cineflow asset');
    const streaming = new StreamingSha256();
    streaming.update(data.slice(0, 5));
    streaming.update(data.slice(5));
    expect(streaming.digest()).toBe(sha256(data));
    expect(sha256(data)).toHaveLength(64);
  });
});

describe('DownloadManager', () => {
  it('downloads, hashes, stores, and dedupes by hash', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cineflow-media-'));
    try {
      const storage = new LocalStorageDriver(dir);
      const manager = new CacheManager(new MemoryCacheStore());
      const cache = manager.for('media');
      const body = new TextEncoder().encode('hello asset');
      let calls = 0;
      const downloader = new DownloadManager(storage, cache, async () => {
        calls += 1;
        return new Response(body, { headers: { 'content-type': 'text/plain' } });
      });

      const first = await downloader.download({ url: 'https://cdn.example.com/a.mp4', provider: 'pexels', providerItemId: '1', kind: 'video' });
      const second = await downloader.download({ url: 'https://cdn.example.com/a.mp4', provider: 'pexels', providerItemId: '1', kind: 'video' });

      expect(first.deduplicated).toBe(false);
      expect(second.deduplicated).toBe(true);
      expect(first.hash).toBe(second.hash);
      expect(first.key).toBe(second.key);
      expect(calls).toBe(2); // dedup avoids storage, not the fetch
      const stored = await storage.get(first.key);
      expect(new TextDecoder().decode(stored)).toBe('hello asset');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('fails cleanly on non-ok responses', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cineflow-media-'));
    try {
      const storage = new LocalStorageDriver(dir);
      const cache = new Cache('media', new MemoryCacheStore());
      const downloader = new DownloadManager(storage, cache, async () => new Response('nope', { status: 404 }));
      await expect(downloader.download({ url: 'https://cdn.example.com/missing', provider: 'pexels', providerItemId: '2', kind: 'image' })).rejects.toThrow(/404/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('ffprobe normalization', () => {
  it('parses video streams into metadata', () => {
    const metadata = normalizeFfprobeOutput({
      streams: [
        { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, avg_frame_rate: '30000/1001', bit_rate: '5000000' },
      ],
      format: { duration: '10.5', format_name: 'mov,mp4' },
    });
    expect(metadata.kind).toBe('video');
    expect(metadata.width).toBe(1920);
    expect(metadata.height).toBe(1080);
    expect(metadata.durationMs).toBe(10500);
    expect(metadata.frameRate).toBeCloseTo(29.97, 1);
    expect(metadata.bitrateKbps).toBe(5000);
  });

  it('handles audio-only files', () => {
    const metadata = normalizeFfprobeOutput({
      streams: [{ codec_type: 'audio', codec_name: 'aac' }],
      format: { duration: '3', format_name: 'mp3' },
    });
    expect(metadata.kind).toBe('audio');
    expect(metadata.durationMs).toBe(3000);
    expect(metadata.codec).toBe('aac');
  });
});

describe('quality scoring', () => {
  it('scores 1080p video with popularity', () => {
    const profile = scoreQuality(
      { provider: 'pexels', providerItemId: '1', kind: 'video', url: 'https://x', license: 'free', tags: [], score: 8 },
      { kind: 'video', width: 1920, height: 1080, durationMs: 5000 },
      { popularity: 0.9, relevance: 0.8 },
    );
    expect(profile.orientation).toBe('landscape');
    expect(profile.aspectRatio).toBeCloseTo(16 / 9, 1);
    expect(profile.resolution).toBe(1920 * 1080);
    expect(profile.popularity).toBe(0.9);
    expect(profile.overallScore).toBeGreaterThan(7);
    expect(profile.hash).toBe('');
  });
});

describe('validation', () => {
  it('rejects oversized assets and unknown dimensions', () => {
    const rules = validateMedia(
      { kind: 'image' },
      { kind: 'image', width: 800, height: 600 },
      { maxBytes: 1000, bytes: 5000, minWidth: 1080 },
    );
    expect(allValid(rules)).toBe(false);
    expect(rules.find((r) => r.name === 'size')?.ok).toBe(false);
    expect(rules.find((r) => r.name === 'dimensions')?.ok).toBe(false);
  });

  it('passes valid assets', () => {
    const rules = validateMedia({ kind: 'video' }, { kind: 'video', width: 1920, height: 1080, durationMs: 10000 }, { maxBytes: 1e9, bytes: 1e6, maxDurationMs: 60000 });
    expect(allValid(rules)).toBe(true);
  });
});
