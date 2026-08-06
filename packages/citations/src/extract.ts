import type { Citation, ExtractedSource, WebSource } from '@cineflow/shared';
import { extractedSourceSchema } from '@cineflow/shared';

/**
 * Content extraction. Normalizes any WebSource into the platform's
 * ExtractedSource shape: title, author, publication, date, content,
 * sections, images, references, language, confidence.
 */
export function extractSource(web: WebSource, options: { provider?: string; sourceType?: ExtractedSource['sourceType'] } = {}): ExtractedSource {
  return extractedSourceSchema.parse({
    id: slugify(web.url),
    url: web.url,
    title: web.title,
    author: web.author,
    publication: web.siteName,
    publishedAt: web.publishedAt,
    content: web.markdown,
    sections: splitSections(web.markdown),
    images: extractImages(web.markdown),
    references: extractLinks(web.markdown),
    provider: options.provider ?? web.provider,
    sourceType: options.sourceType ?? 'web',
    extractedAt: new Date().toISOString(),
  });
}

/** Stable id from a url. */
export function slugify(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'source';
}

/** Split markdown into sections by heading, first paragraph becomes lead. */
export function splitSections(markdown: string): ExtractedSource['sections'] {
  const heading = /^#{1,3}\s+(.+)$/gm;
  const matches = [...markdown.matchAll(heading)];
  if (matches.length === 0) {
    return [{ heading: 'Overview', paragraphs: [markdown.slice(0, 2000)] }];
  }
  const sections: ExtractedSource['sections'] = [];
  for (let i = 0; i < matches.length; i += 1) {
    const start = matches[i]!.index;
    const end = i + 1 < matches.length ? matches[i + 1]!.index : markdown.length;
    const body = markdown.slice(start, end).replace(heading, '').trim();
    const paragraphs = body.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p.length > 0);
    if (paragraphs.length > 0) {
      sections.push({ heading: matches[i]![1]!, paragraphs });
    }
  }
  return sections;
}

/** Collect image urls from markdown. */
export function extractImages(markdown: string): string[] {
  const image = /!\[[^\]]*\]\(([^)]+)\)/g;
  return [...markdown.matchAll(image)].map((m) => m[1]!).filter(isHttpUrl).slice(0, 20);
}

/** Collect link urls from markdown. */
export function extractLinks(markdown: string): string[] {
  const link = /\[[^\]]*\]\(([^)]+)\)/g;
  return [...markdown.matchAll(link)].map((m) => m[1]!).filter(isHttpUrl).slice(0, 50);
}

function isHttpUrl(value: string): boolean {
  return value.startsWith('http://') || value.startsWith('https://');
}

/**
 * CitationBuilder: every fact stays traceable to source, section, and
 * paragraph. The platform never stores an unattributed fact.
 */
export function buildCitation(source: ExtractedSource, evidence: string, options: { section?: string; paragraphIndex?: number } = {}): Citation {
  return {
    sourceId: source.id,
    url: source.url,
    section: options.section,
    paragraphIndex: options.paragraphIndex,
    evidence: evidence.slice(0, 500),
    confidence: source.confidence,
    extractedAt: source.extractedAt,
  };
}

/** Find the paragraph containing a claim, for precise citation. */
export function locateClaim(source: ExtractedSource, claim: string): { section?: string; paragraphIndex?: number; evidence: string } | undefined {
  const needle = claim.toLowerCase();
  for (const section of source.sections) {
    for (let i = 0; i < section.paragraphs.length; i += 1) {
      const paragraph = section.paragraphs[i]!;
      if (paragraph.toLowerCase().includes(needle.slice(0, 40))) {
        return { section: section.heading, paragraphIndex: i, evidence: paragraph };
      }
    }
  }
  if (source.content.toLowerCase().includes(needle.slice(0, 40))) {
    return { evidence: source.content.slice(0, 500) };
  }
  return undefined;
}
