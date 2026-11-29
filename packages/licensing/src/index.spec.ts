import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { channelConfigSchema, type MediaItem } from '@cineflow/shared';
import { assertCommercialUse, isCommercial, licenseScore, validateLicense } from './index.js';

function item(license: 'free' | 'standard' | 'enhanced'): MediaItem {
  return {
    provider: 'pexels',
    providerItemId: 'a1',
    kind: 'video',
    url: 'https://example.com/a1.mp4',
    license,
    tags: [],
    score: 8,
  };
}

function channel() {
  const raw = readFileSync(new URL('../../../configs/channels/documentary-deep-currents.json', import.meta.url), 'utf8');
  return channelConfigSchema.parse(JSON.parse(raw));
}

describe('validateLicense', () => {
  it('maps free licenses to no-attribution commercial use', () => {
    const parsed = validateLicense(item('free'));
    expect(parsed).toEqual({
      license: 'free',
      commercialUse: true,
      attributionRequired: false,
      aiGenerationAllowed: true,
      verified: true,
    });
  });

  it('maps standard licenses to attributed commercial use', () => {
    const parsed = validateLicense(item('standard'));
    expect(parsed.attributionRequired).toBe(true);
    expect(parsed.commercialUse).toBe(true);
    expect(parsed.aiGenerationAllowed).toBe(false);
  });

  it('maps enhanced licenses to full rights', () => {
    const parsed = validateLicense(item('enhanced'));
    expect(parsed.attributionRequired).toBe(false);
    expect(parsed.commercialUse).toBe(true);
  });

  it('is deterministic across calls', () => {
    expect(validateLicense(item('free'))).toEqual(validateLicense(item('free')));
  });
});

describe('licenseScore', () => {
  it('ranks enhanced highest, free next, standard lowest', () => {
    expect(licenseScore(validateLicense(item('enhanced')))).toBe(10);
    expect(licenseScore(validateLicense(item('free')))).toBe(9);
    expect(licenseScore(validateLicense(item('standard')))).toBe(7);
  });
});

describe('isCommercial and assertCommercialUse', () => {
  it('accepts verified commercial licenses', () => {
    expect(isCommercial(validateLicense(item('free')))).toBe(true);
    expect(() => assertCommercialUse(validateLicense(item('free')), channel())).not.toThrow();
  });

  it('rejects unverified licenses', () => {
    const unverified = { ...validateLicense(item('free')), verified: false };
    expect(isCommercial(unverified)).toBe(false);
    expect(() => assertCommercialUse(unverified, channel())).toThrow('unverified');
  });
});
