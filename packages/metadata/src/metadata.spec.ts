import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import type { PublishingPackage } from '@cineflow/shared';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateChapters, validateCaptions, validatePublishingPackage, validateThumbnailRef, validateVideoFile, YOUTUBE_CONSTRAINTS } from './validation.js';
import type { CaptionFile } from '@cineflow/shared';

const base = {
  schemaVersion: '1.0.0', packageId: 'pkg-1', productionId: 'prod-1', platform: 'youtube',
  channelName: 'C', channelId: 'UC1', videoRef: '/v.mp4', qualityReportRef: '/q.json',
  title: 'Bioluminescence: Light in the Dark Ocean', description: 'How deep sea creatures make their own light.',
  tags: ['ocean', 'biology'], category: '22', language: 'en', visibility: 'unlisted',
  playlistIds: [], chapters: [{ title: 'Intro', startMs: 0 }], hashtags: [], madeForKids: false,
  license: 'standard', metadataVersion: '1.0.0', approvalState: 'AUTO_PUBLISH', state: 'DRAFT',
} as PublishingPackage;

describe('metadata validation', () => {
  it('accepts a valid package', () => {
    const result = validatePublishingPackage(base);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('rejects an overlong title and description', () => {
    const result = validatePublishingPackage({ ...base, title: 'x'.repeat(YOUTUBE_CONSTRAINTS.maxTitleLength + 1) });
    expect(result.errors.some((e) => e.code === 'TOO_LONG' && e.field === 'title')).toBe(true);
    const long = validatePublishingPackage({ ...base, description: 'y'.repeat(YOUTUBE_CONSTRAINTS.maxDescriptionLength + 1) });
    expect(long.errors.some((e) => e.code === 'TOO_LONG' && e.field === 'description')).toBe(true);
  });

  it('rejects duplicate tags and too many tags', () => {
    const dup = validatePublishingPackage({ ...base, tags: ['ocean', 'OCEAN'] });
    expect(dup.errors.some((e) => e.code === 'DUPLICATE')).toBe(true);
    const many = validatePublishingPackage({ ...base, tags: Array.from({ length: 61 }, (_, i) => `tag-${i}`) });
    expect(many.errors.some((e) => e.code === 'TOO_MANY')).toBe(true);
  });

  it('rejects control characters in the title', () => {
    const result = validatePublishingPackage({ ...base, title: 'bad\u0000title' });
    expect(result.errors.some((e) => e.code === 'INVALID_CHARS')).toBe(true);
  });

  it('rejects a naive publish time', () => {
    const result = validatePublishingPackage({ ...base, publishTime: '2026-08-10T09:00:00' });
    expect(result.errors.some((e) => e.code === 'NAIVE_TIME')).toBe(true);
  });

  it('rejects an empty category', () => {
    const result = validatePublishingPackage({ ...base, category: '' });
    expect(result.errors.some((e) => e.code === 'EMPTY' && e.field === 'category')).toBe(true);
  });

  it('validates chapter chronology and duration bounds', () => {
    const outOfOrder = validateChapters([{ title: 'B', startMs: 5000 }, { title: 'A', startMs: 1000 }], 60000);
    expect(outOfOrder.some((e) => e.code === 'NOT_CHRONOLOGICAL')).toBe(true);
    const pastEnd = validateChapters([{ title: 'Late', startMs: 70000 }], 60000);
    expect(pastEnd.some((e) => e.code === 'BEYOND_DURATION')).toBe(true);
    const empty = validateChapters([{ title: '', startMs: 0 }]);
    expect(empty.some((e) => e.code === 'EMPTY_TITLE')).toBe(true);
    expect(validateChapters([{ title: 'A', startMs: 0 }, { title: 'B', startMs: 10000 }], 60000)).toEqual([]);
  });

  it('validates captions for sync, order and overflow', () => {
    const captions: CaptionFile = { language: 'en', format: 'vtt', sourceRef: '/c.vtt', entries: [{ startMs: 0, endMs: 4000, text: 'hello world' }] };
    expect(validateCaptions(captions, 60000, 42)).toEqual([]);
    const inverted = validateCaptions({ ...captions, entries: [{ startMs: 4000, endMs: 1000, text: 'x' }] }, 60000);
    expect(inverted.some((e) => e.code === 'INVERTED_TIME')).toBe(true);
    const outOfOrder = validateCaptions({ ...captions, entries: [{ startMs: 5000, endMs: 6000, text: 'a' }, { startMs: 1000, endMs: 2000, text: 'b' }] }, 60000);
    expect(outOfOrder.some((e) => e.code === 'NOT_CHRONOLOGICAL')).toBe(true);
    const pastEnd = validateCaptions({ ...captions, entries: [{ startMs: 0, endMs: 70000, text: 'x' }] }, 60000);
    expect(pastEnd.some((e) => e.code === 'BEYOND_DURATION')).toBe(true);
    const overflow = validateCaptions({ ...captions, entries: [{ startMs: 0, endMs: 1000, text: 'x'.repeat(200) }] }, 60000, 42);
    expect(overflow.some((e) => e.code === 'LINE_OVERFLOW')).toBe(true);
  });

  it('validates thumbnail refs', () => {
    expect(validateThumbnailRef('/tmp/definitely-missing-xyz.jpg').some((e) => e.code === 'MISSING_FILE')).toBe(true);
    expect(validateThumbnailRef('/tmp/x.gif').some((e) => e.code === 'BAD_FORMAT')).toBe(true);
    expect(validateThumbnailRef('').some((e) => e.code === 'EMPTY')).toBe(true);
  });

  it('probes a real video and rejects garbage', async () => {
    const good = join(tmpdir(), `meta-video-${Date.now()}.mp4`);
    execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'color=c=0x2233cc:s=160x90:d=2:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', good], { stdio: 'ignore' });
    expect(await validateVideoFile(good, 2000)).toEqual([]);
    expect((await validateVideoFile(good, 60000)).some((e) => e.code === 'DURATION_MISMATCH')).toBe(true);
    expect((await validateVideoFile('/tmp/definitely-missing-xyz.mp4')).some((e) => e.code === 'UNREADABLE')).toBe(true);
  });
});
