import { describe, expect, it } from 'vitest';
import { buildPersona } from './persona.js';

describe('buildPersona', () => {
  it('derives a persona from style defaults', () => {
    const persona = buildPersona('documentary', { channelId: 'deep-currents' });
    expect(persona.channelId).toBe('deep-currents');
    expect(persona.tone).toContain('authoritative');
    expect(persona.sentenceLength).toBe('medium');
    expect(persona.curiosityLevel).toBeGreaterThan(0);
  });

  it('channel overrides win over style', () => {
    const persona = buildPersona('news', {
      channelId: 'fun-channel',
      tone: 'playful',
      humor: 0.9,
      energy: 1,
    });
    expect(persona.tone).toBe('playful');
    expect(persona.humor).toBe(0.9);
    expect(persona.energy).toBe(1);
  });

  it('clamps numeric values to 0..1', () => {
    const persona = buildPersona('documentary', { channelId: 'x', humor: 5, energy: -1 });
    expect(persona.humor).toBe(1);
    expect(persona.energy).toBe(0);
  });

  it('each style yields a distinct persona voice', () => {
    const documentary = buildPersona('documentary', { channelId: 'a' });
    const entertainment = buildPersona('entertainment', { channelId: 'b' });
    expect(documentary.voice).not.toBe(entertainment.voice);
    expect(entertainment.energy).toBeGreaterThan(documentary.energy);
  });
});
