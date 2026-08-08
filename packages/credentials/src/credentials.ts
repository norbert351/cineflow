import type { SaasCredential } from '@cineflow/shared';
import { saasCredentialSchema } from '@cineflow/shared';

/**
 * Credential management (Phase 15). The production system receives
 * credentialRefs, never raw secrets. Values are resolved only through a
 * CredentialProvider; the store keeps descriptors (ref, provider, label,
 * source, status) and nothing else. No secret is ever serialized.
 */

export type CredentialProviderKind = 'environment' | 'encrypted' | 'secret-manager' | 'byok';

export interface CredentialProvider {
  readonly kind: CredentialProviderKind;
  /** Resolve the secret value for a credential ref. Throws when missing. */
  resolve(credential: SaasCredential): Promise<string>;
  /** True when the backing value is available. */
  configured(credential: SaasCredential): Promise<boolean>;
}

/** Environment-variable backed provider: the default implementation. */
export class EnvironmentCredentialProvider implements CredentialProvider {
  readonly kind = 'environment' as const;

  constructor(private readonly env: NodeJS.ProcessEnv = process.env) {}

  private envVarFor(credential: SaasCredential): string {
    // The descriptor stores the ENV VAR NAME, not the value.
    const name = credential.label.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    return `CINEFLOW_CRED_${credential.organizationId.toUpperCase()}_${name}`;
  }

  async resolve(credential: SaasCredential): Promise<string> {
    const value = this.env[this.envVarFor(credential)];
    if (!value) throw new Error(`credential ${credential.credentialRef} is not configured (missing ${this.envVarFor(credential)})`);
    return value;
  }

  async configured(credential: SaasCredential): Promise<boolean> {
    return Boolean(this.env[this.envVarFor(credential)]);
  }
}

export interface CredentialStore {
  create(credential: SaasCredential): Promise<SaasCredential>;
  get(organizationId: string, credentialRef: string): Promise<SaasCredential | undefined>;
  list(organizationId: string): Promise<SaasCredential[]>;
  remove(organizationId: string, credentialRef: string): Promise<void>;
}

export class InMemoryCredentialStore implements CredentialStore {
  private readonly credentials = new Map<string, SaasCredential>();

  private key(organizationId: string, credentialRef: string): string {
    return `${organizationId}:${credentialRef}`;
  }

  async create(credential: SaasCredential): Promise<SaasCredential> {
    const parsed = saasCredentialSchema.parse(credential);
    this.credentials.set(this.key(parsed.organizationId, parsed.credentialRef), structuredClone(parsed));
    return structuredClone(parsed);
  }

  async get(organizationId: string, credentialRef: string): Promise<SaasCredential | undefined> {
    const credential = this.credentials.get(this.key(organizationId, credentialRef));
    return credential ? structuredClone(credential) : undefined;
  }

  async list(organizationId: string): Promise<SaasCredential[]> {
    return [...this.credentials.values()]
      .filter((credential) => credential.organizationId === organizationId)
      .map((credential) => structuredClone(credential));
  }

  async remove(organizationId: string, credentialRef: string): Promise<void> {
    this.credentials.delete(this.key(organizationId, credentialRef));
  }
}

export class CredentialService {
  constructor(
    private readonly store: CredentialStore,
    private readonly providers: Record<CredentialProviderKind, CredentialProvider>,
  ) {}

  async create(input: {
    organizationId: string; credentialRef: string; provider: SaasCredential['provider'];
    label: string; source: CredentialProviderKind; createdBy: string;
  }): Promise<SaasCredential> {
    const credential = saasCredentialSchema.parse({
      schemaVersion: '1.0.0',
      credentialRef: input.credentialRef,
      organizationId: input.organizationId,
      provider: input.provider,
      label: input.label,
      source: input.source,
      createdAt: new Date().toISOString(),
      createdBy: input.createdBy,
      status: await this.providers[input.source].configured(
        saasCredentialSchema.parse({
          schemaVersion: '1.0.0', credentialRef: input.credentialRef, organizationId: input.organizationId,
          provider: input.provider, label: input.label, source: input.source,
          createdAt: new Date().toISOString(), createdBy: input.createdBy, status: 'CONFIGURED',
        }),
      )
        ? 'CONFIGURED'
        : 'MISSING',
    });
    return this.store.create(credential);
  }

  /** Resolve a secret for downstream use. Values never leave this boundary. */
  async resolveValue(organizationId: string, credentialRef: string): Promise<string> {
    const credential = await this.store.get(organizationId, credentialRef);
    if (!credential) throw new Error(`credential ${credentialRef} not found in organization ${organizationId}`);
    return this.providers[credential.source].resolve(credential);
  }

  /** Public status only: never the value. */
  async status(organizationId: string, credentialRef: string): Promise<SaasCredential | undefined> {
    return this.store.get(organizationId, credentialRef);
  }
}
