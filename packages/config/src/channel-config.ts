import { CineflowError, ErrorCode, validateContract, type ChannelConfig } from '@cineflow/shared';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv } from './env.js';

/**
 * ChannelConfig loader. Channel configuration is the only variable between
 * niches, so loading it is strict: a malformed config fails loudly at boot.
 */
export function resolveConfigDir(override?: string): string {
  if (override) return override;
  const env = loadEnv();
  return env.CINEFLOW_CONFIG_DIR;
}

export function loadChannelConfig(name: string, dir?: string): ChannelConfig {
  const base = resolveConfigDir(dir);
  const file = join(base, 'channels', `${name}.json`);
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    throw new CineflowError(ErrorCode.CONFIG_INVALID, `channel config not found: ${name}`, { file });
  }
  try {
    return validateContract('channel-config.v1', JSON.parse(raw));
  } catch (err) {
    if (err instanceof CineflowError) throw err;
    throw new CineflowError(ErrorCode.CONFIG_INVALID, `channel config is not valid JSON: ${name}`, { file });
  }
}

export function listChannelConfigs(dir?: string): string[] {
  const base = resolveConfigDir(dir);
  const full = join(base, 'channels');
  return readdirSync(full)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.replace(/\.json$/, ''));
}
