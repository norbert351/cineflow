import { CineflowError } from '@cineflow/shared';
import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

const baseEnv = {
  DATABASE_URL: 'postgres://cineflow:cineflow@localhost:5432/cineflow',
  JWT_SECRET: 'x'.repeat(40),
};

describe('parseEnv', () => {
  it('parses a valid environment with defaults', () => {
    const env = parseEnv(baseEnv);
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(3000);
    expect(env.REDIS_URL).toBe('redis://localhost:6379');
    expect(env.CINEFLOW_CONFIG_DIR).toBe('configs');
  });

  it('coerces numeric env values', () => {
    const env = parseEnv({ ...baseEnv, PORT: '8080' });
    expect(env.PORT).toBe(8080);
  });

  it('fails fast when DATABASE_URL is missing', () => {
    try {
      parseEnv({ NODE_ENV: 'production' });
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CineflowError);
      expect((err as CineflowError).code).toBe('CONFIG_INVALID');
    }
  });

  it('rejects the default JWT secret in production', () => {
    try {
      parseEnv({ ...baseEnv, NODE_ENV: 'production', JWT_SECRET: 'dev-only-secret-change-me-please-32chars-minimum' });
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CineflowError);
      const details = (err as CineflowError).details as { issues: { path: string }[] };
      expect(details.issues.map((i) => i.path)).toContain('JWT_SECRET');
    }
  });

  it('accepts a strong secret in production', () => {
    const env = parseEnv({ ...baseEnv, NODE_ENV: 'production', JWT_SECRET: 's'.repeat(48) });
    expect(env.NODE_ENV).toBe('production');
  });
});
