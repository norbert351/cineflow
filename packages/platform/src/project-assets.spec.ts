import { describe, expect, it } from 'vitest';
import { validateAssetSourceUrl } from './project-assets.js';

describe('project asset source validation', () => {
  const allowed = ['fal.media', 'volces.com'];

  it('accepts HTTPS provider hosts and their subdomains', () => {
    expect(validateAssetSourceUrl('https://v3.fal.media/generated/image.png?token=secret', allowed).hostname)
      .toBe('v3.fal.media');
    expect(validateAssetSourceUrl('https://cdn.volces.com/output.png', allowed).hostname)
      .toBe('cdn.volces.com');
  });

  it('rejects plain HTTP, credentials, custom ports and unapproved hosts', () => {
    expect(() => validateAssetSourceUrl('http://fal.media/image.png', allowed)).toThrow(/HTTPS/);
    expect(() => validateAssetSourceUrl('https://user:pass@fal.media/image.png', allowed)).toThrow(/credentials/);
    expect(() => validateAssetSourceUrl('https://fal.media:8443/image.png', allowed)).toThrow(/custom port/);
    expect(() => validateAssetSourceUrl('https://fal.media.attacker.test/image.png', allowed)).toThrow(/allowlist/);
    expect(() => validateAssetSourceUrl('https://127.0.0.1/private', allowed)).toThrow(/allowlist/);
  });
});
