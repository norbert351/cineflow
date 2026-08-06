import { describe, expect, it } from 'vitest';
import { applyStyle, getStyle, registerStyle, sentenceLengthFor, STYLE_LIST } from './engine.js';
import type { StyleConfig } from '@cineflow/shared';

describe('style engine', () => {
  it('ships all 11 canonical styles', () => {
    expect(STYLE_LIST).toHaveLength(11);
    expect(getStyle('documentary').tone).toContain('authoritative');
    expect(getStyle('entertainment').energy).toBeGreaterThan(getStyle('news').energy);
  });

  it('supports custom style registration', () => {
    const custom: StyleConfig = {
      id: 'custom-tech',
      name: 'Custom Tech',
      tone: 'hacker',
      sentenceLength: 'short',
      vocabulary: 'simple',
      humor: 0.2,
      energy: 0.8,
      rhythm: 'varied',
      curiosity: 0.9,
      musicMood: 'synthwave',
      openers: ['Welcome to the terminal'],
      closer: 'Keep hacking.',
      wordsPerMinute: 150,
    };
    registerStyle(custom);
    expect(getStyle('custom-tech' as 'documentary').id).toBe('custom-tech');
  });
});

describe('sentenceLengthFor', () => {
  it('maps words-per-sentence to buckets', () => {
    expect(sentenceLengthFor(8)).toBe('short');
    expect(sentenceLengthFor(15)).toBe('medium');
    expect(sentenceLengthFor(25)).toBe('long');
  });
});

describe('applyStyle', () => {
  it('shortens sentences for short styles without dropping facts', () => {
    const text = 'Rome really built the aqueducts quite early, actually, and they literally changed the city forever.';
    const styled = applyStyle(text, getStyle('news'));
    expect(styled.split(' ').length).toBeLessThan(text.split(' ').length);
    expect(styled).toContain('Rome');
    expect(styled).toContain('aqueducts');
  });

  it('keeps short text intact for long styles', () => {
    const text = 'Rome built the aqueducts.';
    expect(applyStyle(text, getStyle('historical'))).toBe('Rome built the aqueducts.');
  });
});
