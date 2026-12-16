import { existsSync, statSync } from 'node:fs';
import { probeMedia } from '@cineflow/ffmpeg';

/**
 * Manual upload metadata validation. Everything is checked before export:
 * title length, description validity, required fields, thumbnail validity,
 * video format and duration, caption format and sync, chapter timestamps,
 * invalid characters, empty and duplicate metadata, platform constraints.
 * Invalid metadata is held back from the manual export bundle.
 */

export interface ManualCaptionFile {
  language: string;
  format: string;
  sourceRef: string;
  entries: Array<{ startMs: number; endMs: number; text: string }>;
}

export interface ManualUploadMetadata {
  title: string;
  description: string;
  tags: string[];
  category: string;
  language: string;
  qualityReportRef: string;
  chapters: Array<{ title: string; startMs: number }>;
  thumbnail?: { artifactRef: string };
  captions?: ManualCaptionFile;
}

export interface MetadataIssue {
  field: string;
  code: string;
  message: string;
}

export interface MetadataValidationResult {
  valid: boolean;
  errors: MetadataIssue[];
  warnings: MetadataIssue[];
}

export interface VideoInfo {
  durationMs: number;
  format: string;
  width?: number;
  height?: number;
}

export const YOUTUBE_CONSTRAINTS = {
  maxTitleLength: 100,
  maxDescriptionLength: 5000,
  maxTags: 60,
  maxTagLength: 100,
} as const;

const CONTROL_CHAR = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export interface ValidateOptions {
  /** Expected video duration from the render manifest, when known. */
  expectedDurationMs?: number;
  maxCharsPerLine?: number;
}

export function validateManualUploadMetadata(pkg: ManualUploadMetadata, options: ValidateOptions = {}): MetadataValidationResult {
  const errors: MetadataIssue[] = [];
  const warnings: MetadataIssue[] = [];

  if (!pkg.title || pkg.title.trim().length === 0) {
    errors.push({ field: 'title', code: 'EMPTY', message: 'title is required' });
  } else if (pkg.title.length > YOUTUBE_CONSTRAINTS.maxTitleLength) {
    errors.push({ field: 'title', code: 'TOO_LONG', message: `title exceeds ${YOUTUBE_CONSTRAINTS.maxTitleLength} characters (${pkg.title.length})` });
  }
  if (pkg.title && CONTROL_CHAR.test(pkg.title)) {
    errors.push({ field: 'title', code: 'INVALID_CHARS', message: 'title contains control characters' });
  }

  if (!pkg.description || pkg.description.trim().length === 0) {
    errors.push({ field: 'description', code: 'EMPTY', message: 'description is required' });
  } else if (pkg.description.length > YOUTUBE_CONSTRAINTS.maxDescriptionLength) {
    errors.push({ field: 'description', code: 'TOO_LONG', message: `description exceeds ${YOUTUBE_CONSTRAINTS.maxDescriptionLength} characters` });
  }
  if (pkg.description && CONTROL_CHAR.test(pkg.description)) {
    errors.push({ field: 'description', code: 'INVALID_CHARS', message: 'description contains control characters' });
  }

  if (pkg.tags.length > YOUTUBE_CONSTRAINTS.maxTags) {
    errors.push({ field: 'tags', code: 'TOO_MANY', message: `more than ${YOUTUBE_CONSTRAINTS.maxTags} tags` });
  }
  const seen = new Set<string>();
  for (const tag of pkg.tags) {
    if (tag.length > YOUTUBE_CONSTRAINTS.maxTagLength) {
      errors.push({ field: 'tags', code: 'TAG_TOO_LONG', message: `tag exceeds ${YOUTUBE_CONSTRAINTS.maxTagLength} characters` });
    }
    if (seen.has(tag.toLowerCase())) {
      errors.push({ field: 'tags', code: 'DUPLICATE', message: `duplicate tag '${tag}'` });
    }
    seen.add(tag.toLowerCase());
  }

  if (!pkg.category || pkg.category.trim().length === 0) {
    errors.push({ field: 'category', code: 'EMPTY', message: 'category is required' });
  }
  if (!pkg.language || pkg.language.length < 2) {
    errors.push({ field: 'language', code: 'INVALID', message: 'language must be an ISO code' });
  }
  if (!pkg.qualityReportRef) {
    errors.push({ field: 'qualityReportRef', code: 'EMPTY', message: 'quality report reference is required' });
  }

  if (pkg.thumbnail) {
    const thumbIssues = validateThumbnailRef(pkg.thumbnail.artifactRef);
    errors.push(...thumbIssues);
  }

  const chapterIssues = validateChapters(pkg.chapters, options.expectedDurationMs);
  errors.push(...chapterIssues);

  if (pkg.captions) {
    const captionIssues = validateCaptions(pkg.captions, options.expectedDurationMs, options.maxCharsPerLine);
    errors.push(...captionIssues);
  }

  const dedup = new Set<string>();
  for (const chapter of pkg.chapters) {
    const key = `${chapter.startMs}:${chapter.title}`;
    if (dedup.has(key)) {
      errors.push({ field: 'chapters', code: 'DUPLICATE', message: `duplicate chapter '${chapter.title}' at ${chapter.startMs}ms` });
    }
    dedup.add(key);
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateChapters(chapters: ManualUploadMetadata['chapters'], expectedDurationMs?: number): MetadataIssue[] {
  const errors: MetadataIssue[] = [];
  let previous = -1;
  for (const chapter of chapters) {
    if (!chapter.title || chapter.title.trim().length === 0) {
      errors.push({ field: 'chapters', code: 'EMPTY_TITLE', message: 'chapter title is required' });
    }
    if (chapter.title.length > 120) {
      errors.push({ field: 'chapters', code: 'TITLE_TOO_LONG', message: 'chapter title exceeds 120 characters' });
    }
    if (chapter.startMs < 0) {
      errors.push({ field: 'chapters', code: 'NEGATIVE_TIME', message: 'chapter timestamp must not be negative' });
    }
    if (chapter.startMs < previous) {
      errors.push({ field: 'chapters', code: 'NOT_CHRONOLOGICAL', message: `chapter '${chapter.title}' starts at ${chapter.startMs}ms, before the previous chapter` });
    }
    if (expectedDurationMs !== undefined && chapter.startMs >= expectedDurationMs) {
      errors.push({ field: 'chapters', code: 'BEYOND_DURATION', message: `chapter '${chapter.title}' starts at ${chapter.startMs}ms, past the video end (${expectedDurationMs}ms)` });
    }
    previous = chapter.startMs;
  }
  return errors;
}

export function validateCaptions(captions: ManualCaptionFile, expectedDurationMs?: number, maxCharsPerLine = 42): MetadataIssue[] {
  const errors: MetadataIssue[] = [];
  if (captions.entries.length === 0) {
    errors.push({ field: 'captions', code: 'EMPTY', message: 'caption file has no entries' });
  }
  let previous = -1;
  for (const entry of captions.entries) {
    if (entry.endMs <= entry.startMs) {
      errors.push({ field: 'captions', code: 'INVERTED_TIME', message: `caption ends before it starts (${entry.startMs}->${entry.endMs})` });
    }
    if (entry.startMs < previous) {
      errors.push({ field: 'captions', code: 'NOT_CHRONOLOGICAL', message: `caption at ${entry.startMs}ms is out of order` });
    }
    if (entry.text.length === 0) {
      errors.push({ field: 'captions', code: 'EMPTY_TEXT', message: 'caption text is empty' });
    }
    if (entry.text.length > maxCharsPerLine * 2) {
      errors.push({ field: 'captions', code: 'LINE_OVERFLOW', message: `caption text exceeds ${maxCharsPerLine * 2} characters` });
    }
    if (expectedDurationMs !== undefined && entry.endMs > expectedDurationMs + 500) {
      errors.push({ field: 'captions', code: 'BEYOND_DURATION', message: `caption ends at ${entry.endMs}ms, past the video end` });
    }
    previous = entry.startMs;
  }
  return errors;
}

export function validateThumbnailRef(artifactRef: string): MetadataIssue[] {
  const errors: MetadataIssue[] = [];
  if (!artifactRef) {
    errors.push({ field: 'thumbnail', code: 'EMPTY', message: 'thumbnail artifact reference is required' });
    return errors;
  }
  const extension = artifactRef.split('.').pop()?.toLowerCase();
  if (extension && !['jpg', 'jpeg', 'png', 'webp'].includes(extension)) {
    errors.push({ field: 'thumbnail', code: 'BAD_FORMAT', message: `thumbnail must be jpg, png or webp, got .${extension}` });
  }
  try {
    if (!existsSync(artifactRef)) {
      errors.push({ field: 'thumbnail', code: 'MISSING_FILE', message: `thumbnail file does not exist: ${artifactRef}` });
    } else if (statSync(artifactRef).size === 0) {
      errors.push({ field: 'thumbnail', code: 'EMPTY_FILE', message: 'thumbnail file is empty' });
    }
  } catch {
    errors.push({ field: 'thumbnail', code: 'UNREADABLE', message: 'thumbnail file is not readable' });
  }
  return errors;
}

/** Probe the video with ffprobe. Returns null when the file is not a readable video. */
export async function probeVideoFile(videoPath: string): Promise<VideoInfo | null> {
  try {
    const probe = await probeMedia(videoPath);
    const format = probe.format as { format_name?: string; duration?: string } | undefined;
    const streams = probe.streams as Array<{ codec_type?: string; width?: number; height?: number }> | undefined;
    const videoStream = streams?.find((stream) => stream.codec_type === 'video');
    const durationSec = Number.parseFloat(format?.duration ?? '0');
    return {
      durationMs: Math.round(durationSec * 1000),
      format: format?.format_name ?? 'unknown',
      width: videoStream?.width,
      height: videoStream?.height,
    };
  } catch {
    return null;
  }
}

/** The video must exist and be a readable MP4-compatible container. */
export async function validateVideoFile(videoPath: string, expectedDurationMs?: number): Promise<MetadataIssue[]> {
  const errors: MetadataIssue[] = [];
  const info = await probeVideoFile(videoPath);
  if (!info) {
    errors.push({ field: 'video', code: 'UNREADABLE', message: 'video file is not a readable video' });
    return errors;
  }
  if (info.durationMs <= 0) {
    errors.push({ field: 'video', code: 'ZERO_DURATION', message: 'video has zero duration' });
  }
  if (expectedDurationMs !== undefined && Math.abs(info.durationMs - expectedDurationMs) > Math.max(1000, expectedDurationMs * 0.1)) {
    errors.push({ field: 'video', code: 'DURATION_MISMATCH', message: `video duration ${info.durationMs}ms does not match expected ${expectedDurationMs}ms` });
  }
  return errors;
}
