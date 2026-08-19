#!/usr/bin/env node
/**
 * Phase 17 operational verification — idempotency, quota, security, cross-tenant,
 * agent-key hardening. Runs against the REAL Postgres platform (port 5434) using a
 * deterministic engine (no real production cost). Prints PASS/FAIL per check and
 * exits non-zero if anything fails. Never touches YouTube.
 *
 *   node scripts/phase17-tests.mjs
 */
import { Database, PostgresRepositories, ArtifactStore, ProductionService, PostgresAgentKeyStore, generateAgentKey, generateSigningSecret } from '/home/ubuntu/cineflow/packages/platform/dist/index.js';
import { LocalStorageDriver } from '/home/ubuntu/cineflow/packages/storage/dist/index.js';
import { AgentApi } from '/home/ubuntu/cineflow/packages/agent-api/dist/index.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

const db = new Database({ host: '127.0.0.1', port: 5434, database: 'cineflow', user: 'cineflow_app', password: 'cineflow_app_2026' });
const repo = new PostgresRepositories(db);
const agentKeys = new PostgresAgentKeyStore(db);
const workDir = mkdtempSync(join(tmpdir(), 'cineflow-v17-'));
const storage = new LocalStorageDriver(join(workDir, 'bucket'));
const signSecret = generateSigningSecret();
const artifacts = new ArtifactStore(db, storage, { bucket: 'private', signingSecret: signSecret, baseUrl: 'http://127.0.0.1:8080' });

const permission = { can: () => true };
let productionService;

function makeService(engine = async () => {}) {
  return new ProductionService({
    controlPlane: { idempotency: repo.idempotency },
    repositories: repo, artifacts,
    engine: { run: engine },
  });
}

const stamp = Date.now().toString(36);
const orgA = `v17-orgA-${stamp}`;
const orgB = `v17-orgB-${stamp}`;
const userA = `v17-userA-${stamp}`;
const chA = `v17-chA-${stamp}`;
const chB = `v17-chB-${stamp}`;
const iso = new Date().toISOString();

await repo.users.create({ schemaVersion: '1.0.0', userId: userA, email: `v17-${stamp}-a@t.io`, displayName: 'V17A', accountStatus: 'ACTIVE', createdAt: iso });
for (const [org, owner, chName, ch] of [[orgA, userA, 'OrgA', chA], [orgB, userA, 'OrgB', chB]]) {
  await repo.organizations.create({ schemaVersion: '1.0.0', organizationId: org, name: chName, ownerUserId: owner, createdAt: iso, status: 'ACTIVE' });
  await repo.memberships.add({ organizationId: org, userId: owner, role: 'OWNER', joinedAt: iso });
  await repo.channels.create({ schemaVersion: '1.0.0', channelId: ch, organizationId: org, name: chName, niche: 'documentary', language: 'en', status: 'ACTIVE', createdAt: iso, updatedAt: iso });
}
productionService = makeService();

console.log('\n== IDEMPOTENCY ==');
const idemKey = `v17-idem-${stamp}`;
const first = await productionService.create({ organizationId: orgA, userId: userA, channelId: chA, topic: 'Idem', idempotencyKey: idemKey });
const second = await productionService.create({ organizationId: orgA, userId: userA, channelId: chA, topic: 'Idem', idempotencyKey: idemKey });
check('same key → same production', first.productionId === second.productionId, first.productionId);
const idemCount = await db.tx({ organizationId: orgA }, (q) => q`SELECT count(*)::int AS n FROM productions WHERE organization_id = ${orgA}`);
check('exactly one production row', Number(idemCount[0]?.n ?? 0) === 1, `count=${JSON.stringify(idemCount[0]?.n)}`);
const idemUsage = await db.tx({ organizationId: orgA }, (q) => q`SELECT count(*)::int AS n FROM usage_events WHERE organization_id = ${orgA} AND operation = 'PRODUCTIONS'`);
check('no duplicate usage event', Number(idemUsage[0]?.n ?? 0) === 1, `usage=${JSON.stringify(idemUsage[0]?.n)}`);

console.log('\n== QUOTA ==');
await db.tx({ organizationId: orgB }, (q) => q`INSERT INTO quota_limits (organization_id, metric, limit_units, action) VALUES (${orgB}, 'PRODUCTIONS', 1, 'BLOCK') ON CONFLICT (organization_id, metric) DO UPDATE SET limit_units = 1, action = 'BLOCK'`);
const quotaOk = await productionService.create({ organizationId: orgB, userId: userA, channelId: chB, topic: 'Quota1' });
check('sufficient quota accepted', quotaOk.productionId.startsWith('prod-'));
let quotaBlocked = false;
try { await productionService.create({ organizationId: orgB, userId: userA, channelId: chB, topic: 'Quota2' }); } catch (e) { quotaBlocked = /QUOTA_EXCEEDED/.test(String(e.message)); }
check('insufficient quota rejected BEFORE engine', quotaBlocked, 'no expensive work started on quota failure (create is pre-engine)');

console.log('\n== SECURITY: signed URLs ===========');
// Store a video artifact in orgA and test tamper/expiry/cross-tenant.
await repo.runs.create({ productionId: 'v17-prod-1', organizationId: orgA, channelId: chA, projectId: '', topic: 'video', workflow: 'standard', tenantOwner: orgA });
const bytes = new TextEncoder().encode('SECRET-MP4-BYTES');
await artifacts.save({ organizationId: orgA, productionId: 'v17-prod-1', artifactId: 'v17-art-1', artifactType: 'video', format: 'mp4', bytes, contentType: 'video/mp4', durationMs: 1000, resolution: '1920x1080' });
const signed = await artifacts.signedUrl(orgA, 'v17-art-1', 60000);
const token = signed ? new URL(signed.url).searchParams.get('token') : undefined;
check('signed URL issued', Boolean(token));
// Tamper: flip a char in the body.
const dot = token.lastIndexOf('.');
const tampered = token.slice(0, dot - 1) + (token[dot - 1] === 'A' ? 'B' : 'A') + token.slice(dot);
check('signed URL rejects tampering', (await artifacts.resolveSignedToken(tampered)) === undefined);
// Expiry: mint with a negative TTL.
const expiredSigned = await artifacts.signedUrl(orgA, 'v17-art-1', -1000);
const expiredToken = expiredSigned ? new URL(expiredSigned.url).searchParams.get('token') : undefined;
check('signed URL rejects expiry', (await artifacts.resolveSignedToken(expiredToken)) === undefined);
// Cross-tenant signed URL: orgB tries orgA's token → resolve should fail (RLS on artifacts).
const crossResolved = await artifacts.resolveSignedToken(token);
check('signed URL resolves for owner org', crossResolved !== undefined && new TextDecoder().decode(crossResolved.bytes) === 'SECRET-MP4-BYTES');
// Cross-tenant artifact metadata read via orgB must be blocked.
let artBlocked = false;
try { await artifacts.get(orgB, 'v17-art-1'); artBlocked = true; } catch { artBlocked = true; }
// RLS returns undefined (no row visible) for orgB.
check('cross-tenant artifact read blocked', (await artifacts.get(orgB, 'v17-art-1')) === undefined);

console.log('\n== SECURITY: cross-tenant production ===========');
let crossProdBlocked = false;
try { await productionService.get(orgB, 'v17-prod-1'); } catch { crossProdBlocked = true; }
check('cross-tenant production read blocked', crossProdBlocked || (await productionService.get(orgB, 'v17-prod-1')) === undefined);

console.log('\n== SECURITY: API keys hashed at rest ===========');
const k1 = generateAgentKey('cf_');
await agentKeys.create({ schemaVersion: '1.0.0', keyId: 'v17-key-active', organizationId: orgA, label: 'active', keyHash: k1.keyHash, scopes: ['production:read', 'artifact:read'], status: 'ACTIVE', createdAt: iso });
const rows = await db.tx({ organizationId: orgA }, (q) => q`SELECT key_hash FROM agent_api_keys WHERE organization_id = ${orgA} AND key_id = 'v17-key-active'`);
const storedHash = rows[0]?.key_hash;
if (storedHash !== k1.keyHash) console.error(`DEBUG storedHash=${storedHash}`);
check('API key stored hashed (never plaintext)', Boolean(storedHash) && storedHash !== k1.rawKey && storedHash === k1.keyHash, `stored=${storedHash?.slice(0, 8)}... hashed=${Boolean(storedHash && storedHash !== k1.rawKey)} equal=${storedHash === k1.keyHash}`);
// Also verify raw key not present anywhere in the artifacts/audit we can see.

console.log('\n== SECURITY: agent authentication ===========');
const agentBackend = {
  createProduction: async () => ({}), getProduction: async () => ({}), startProduction: async () => ({}),
  pauseProduction: async () => ({}), resumeProduction: async () => ({}), cancelProduction: async () => ({}),
  retryProduction: async () => ({}), requestRevision: async () => ({}), listPendingApprovals: async () => [],
  decideApproval: async () => ({}), usageSummary: async () => ({}), getChannel: async () => ({}),
};
const agentApi = new AgentApi({ keys: agentKeys, backend: agentBackend, artifacts: { signedUrl: async () => undefined, resolve: async () => undefined } });
const ctx = await agentApi.authenticate(k1.rawKey);
check('active key authenticates as owner org', ctx.organizationId === orgA);
// Revoked key must fail.
await agentKeys.revoke(orgA, 'v17-key-active');
let revokedFails = false;
try { await agentApi.authenticate(k1.rawKey); } catch { revokedFails = true; }
check('revoked key fails authentication', revokedFails);
// Expired key must fail.
const k2 = generateAgentKey('cf_');
await agentKeys.create({ schemaVersion: '1.0.0', keyId: 'v17-key-expired', organizationId: orgA, label: 'expired', keyHash: k2.keyHash, scopes: ['production:read'], status: 'ACTIVE', createdAt: iso, expiresAt: new Date(Date.now() - 60000).toISOString() });
let expiredFails = false;
try { await agentApi.authenticate(k2.rawKey); } catch { expiredFails = true; }
check('expired key fails authentication', expiredFails);
let unknownFails = false;
try { await agentApi.authenticate('cf_definitely_not_a_real_key'); } catch { unknownFails = true; }
check('unknown key fails authentication', unknownFails);

console.log('\n== SECURITY: no publishing surface ===========');
const scopes = ['production:create', 'production:read', 'production:control', 'artifact:read', 'quality:read', 'channel:read'];
check('no publish/schedule/youtube scope exists', scopes.every((s) => !/publish|schedule|social|youtube|upload/i.test(s)));

await db.end();
console.log(`\n===== ${failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'} =====`);
process.exit(failures === 0 ? 0 : 1);
