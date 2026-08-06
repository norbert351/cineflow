import { describe, expect, it } from 'vitest';
import { buildCitation, extractImages, extractLinks, extractSource, locateClaim, splitSections } from './extract.js';

const WEB = {
  provider: 'firecrawl' as const,
  url: 'https://example.com/roman-engineering',
  title: 'Roman Engineering',
  markdown: [
    '# Aqueducts',
    '',
    'The Romans built aqueducts that carried water across valleys.',
    '',
    '## Concrete',
    '',
    'Roman concrete used volcanic ash.',
    '',
    'See [Wikipedia](https://en.wikipedia.org/wiki/Roman_concrete) and ![diagram](https://example.com/aqueduct.png).',
  ].join('\n'),
};

describe('extractSource', () => {
  it('normalizes a WebSource into ExtractedSource', () => {
    const source = extractSource(WEB);
    expect(source.id).toContain('example-com-roman-engineering');
    expect(source.title).toBe('Roman Engineering');
    expect(source.content).toContain('aqueducts');
    expect(source.sections.length).toBeGreaterThanOrEqual(1);
    expect(source.sections[0]?.heading).toBe('Aqueducts');
    expect(source.provider).toBe('firecrawl');
    expect(source.sourceType).toBe('web');
  });

  it('extracts images and references', () => {
    const source = extractSource(WEB);
    expect(source.images).toContain('https://example.com/aqueduct.png');
    expect(source.references).toContain('https://en.wikipedia.org/wiki/Roman_concrete');
  });
});

describe('splitSections', () => {
  it('splits markdown on headings', () => {
    const sections = splitSections(WEB.markdown);
    expect(sections.map((s) => s.heading)).toEqual(['Aqueducts', 'Concrete']);
    expect(sections[0]?.paragraphs[0]).toContain('carried water');
  });

  it('falls back to a single overview section', () => {
    const sections = splitSections('plain text without headings');
    expect(sections).toHaveLength(1);
    expect(sections[0]?.heading).toBe('Overview');
  });
});

describe('buildCitation and locateClaim', () => {
  it('builds a traceable citation', () => {
    const source = extractSource(WEB);
    const citation = buildCitation(source, 'The Romans built aqueducts', { section: 'Aqueducts', paragraphIndex: 0 });
    expect(citation.sourceId).toBe(source.id);
    expect(citation.section).toBe('Aqueducts');
    expect(citation.paragraphIndex).toBe(0);
    expect(citation.confidence).toBe(source.confidence);
  });

  it('locates the paragraph containing a claim', () => {
    const source = extractSource(WEB);
    const hit = locateClaim(source, 'Roman concrete used volcanic ash');
    expect(hit?.section).toBe('Concrete');
    expect(hit?.paragraphIndex).toBe(0);
  });

  it('returns undefined when a claim is absent', () => {
    const source = extractSource(WEB);
    expect(locateClaim(source, 'pyramids of giza')).toBeUndefined();
  });
});

describe('extractImages and extractLinks', () => {
  it('filters to http urls only', () => {
    expect(extractImages('[![x](/local.png)](https://a.com) ![y](https://b.com/p.png)')).toEqual(['https://b.com/p.png']);
    expect(extractLinks('[a](relative) [b](https://c.com)')).toEqual(['https://c.com']);
  });
});
