/**
 * Postgres-backed AgentKeyStore: keys hashed at rest (SHA-256), shown raw
 * exactly once at creation, revocable, expiring, scoped, RLS-tenant-scoped.
 * Implements the @cineflow/agent-api AgentKeyStore interface.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { AgentKey } from '@cineflow/shared';
import { Database } from './db.js';

export class PostgresAgentKeyStore {
  constructor(private readonly db: Database) {}

  async create(key: AgentKey): Promise<AgentKey> {
    await this.db.tx({ organizationId: key.organizationId }, (q) =>
      q`
        INSERT INTO agent_api_keys (organization_id, key_id, key_hash, label, scopes, status, expires_at, created_at, created_by)
        VALUES (${key.organizationId}, ${key.keyId}, ${key.keyHash}, ${key.label},
                ${key.scopes}, ${key.status}, ${key.expiresAt ?? null}, ${key.createdAt}, ${null})
      `);
    return key;
  }

  async getByHash(keyHash: string): Promise<AgentKey | undefined> {
    // Security-definer lookup: runs as the table owner (RLS bypassed) but only
    // ever returns the row matching the exact 256-bit secret hash. A caller
    // can only reach this by already possessing the raw key.
    return await this.db.tx({}, async (q) => {
      const rows = await q<Array<Record<string, unknown>>>`SELECT * FROM agent_key_by_hash(${keyHash})`;
      if (!rows[0]) return undefined;
      const r = rows[0];
      const key: AgentKey = {
        schemaVersion: '1.0.0',
        keyId: r.key_id as string,
        organizationId: r.organization_id as string,
        label: r.label as string,
        keyHash: r.key_hash as string,
        scopes: (r.scopes as string[]) as AgentKey['scopes'],
        status: (r.status as AgentKey['status']) ?? 'ACTIVE',
        createdAt: (r.created_at as Date).toISOString(),
        expiresAt: r.expires_at ? (r.expires_at as Date).toISOString() : undefined,
      };
      // Expired keys never authenticate.
      if (key.expiresAt && new Date(key.expiresAt).getTime() < Date.now()) return undefined;
      // Revoked keys never authenticate.
      if (key.status === 'REVOKED') return undefined;
      return key;
    });
  }

  async list(organizationId: string): Promise<AgentKey[]> {
    return await this.db.tx({ organizationId }, async (q) => {
      const rows = await q<Array<Record<string, unknown>>>`
        SELECT organization_id, key_id, key_hash, label, scopes, status, expires_at, created_at
        FROM agent_api_keys WHERE organization_id = ${organizationId} ORDER BY created_at DESC`;
      return rows.map((r) => ({
        schemaVersion: '1.0.0',
        keyId: r.key_id as string,
        organizationId: r.organization_id as string,
        label: r.label as string,
        keyHash: r.key_hash as string,
        scopes: (r.scopes as string[]) as AgentKey['scopes'],
        status: (r.status as AgentKey['status']) ?? 'ACTIVE',
        createdAt: (r.created_at as Date).toISOString(),
        expiresAt: r.expires_at ? (r.expires_at as Date).toISOString() : undefined,
      } as AgentKey));
    });
  }

  async revoke(organizationId: string, keyId: string): Promise<void> {
    await this.db.tx({ organizationId }, (q) =>
      q`UPDATE agent_api_keys SET status = 'REVOKED' WHERE organization_id = ${organizationId} AND key_id = ${keyId}`);
  }
}

/** Generate a raw agent key; returns { rawKey, hash }. The raw key is shown once. */
export function generateAgentKey(prefix = 'cf_'): { rawKey: string; keyHash: string } {
  const rawKey = prefix + randomBytes(24).toString('base64url');
  return { rawKey, keyHash: createHash('sha256').update(rawKey).digest('hex') };
}
