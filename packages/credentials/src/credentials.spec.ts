import { describe, expect, it } from 'vitest';
import { CredentialService, EnvironmentCredentialProvider, InMemoryCredentialStore } from './credentials.js';

const stub: import('./credentials.js').CredentialProvider = {
  kind: 'encrypted',
  async resolve() { throw new Error('not implemented in tests'); },
  async configured() { return false; },
};

function providers(env: Record<string, string> = {}): Record<import('./credentials.js').CredentialProviderKind, import('./credentials.js').CredentialProvider> {
  return { environment: new EnvironmentCredentialProvider(env as NodeJS.ProcessEnv), encrypted: stub, 'secret-manager': stub, byok: stub };
}

describe('credentials', () => {
  it('stores refs, never values', async () => {
    const store = new InMemoryCredentialStore();
    await store.create({
      schemaVersion: '1.0.0', credentialRef: 'cred:org1:youtube', organizationId: 'org1',
      provider: 'youtube', label: 'Main', source: 'environment', createdAt: '2026-08-01T10:00:00Z', createdBy: 'u1', status: 'CONFIGURED',
    });
    const listed = await store.list('org1');
    expect(listed[0]?.credentialRef).toBe('cred:org1:youtube');
    expect(JSON.stringify(listed)).not.toMatch(/apiKey|secret|Bearer/i);
  });

  it('resolves values only through the provider', async () => {
    const store = new InMemoryCredentialStore();
    const env = { CINEFLOW_CRED_ORG1_MAIN: 'the-secret-value' };
    const service = new CredentialService(store, providers(env));
    await service.create({ organizationId: 'org1', credentialRef: 'cred:org1:youtube', provider: 'youtube', label: 'Main', source: 'environment', createdBy: 'u1' });
    expect(await service.resolveValue('org1', 'cred:org1:youtube')).toBe('the-secret-value');
    expect(JSON.stringify(await service.status('org1', 'cred:org1:youtube'))).not.toContain('the-secret-value');
  });

  it('reports missing credentials without leaking the env var name requirement', async () => {
    const store = new InMemoryCredentialStore();
    const service = new CredentialService(store, providers());
    await service.create({ organizationId: 'org1', credentialRef: 'cred:org1:ai', provider: 'ai', label: 'LLM', source: 'environment', createdBy: 'u1' });
    const status = await service.status('org1', 'cred:org1:ai');
    expect(status?.status).toBe('MISSING');
    await expect(service.resolveValue('org1', 'cred:org1:ai')).rejects.toThrow(/not configured/);
  });

  it('is tenant-scoped', async () => {
    const store = new InMemoryCredentialStore();
    await store.create({
      schemaVersion: '1.0.0', credentialRef: 'cred:org1:youtube', organizationId: 'org1',
      provider: 'youtube', label: 'Main', source: 'environment', createdAt: '2026-08-01T10:00:00Z', createdBy: 'u1', status: 'CONFIGURED',
    });
    expect(await store.get('org2', 'cred:org1:youtube')).toBeUndefined();
  });
});
