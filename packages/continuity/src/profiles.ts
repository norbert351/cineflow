export type ProfileKind = 'character' | 'environment';

export interface ContinuityProfile {
  id: string;
  organizationId: string;
  projectId: string;
  kind: ProfileKind;
  name: string;
  description: string;
  canonicalTraits: Record<string, string | number | boolean | string[]>;
  referenceAssetIds: string[];
  version: number;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
}

export interface CreateProfileInput {
  organizationId: string;
  projectId: string;
  name: string;
  description?: string;
  canonicalTraits?: ContinuityProfile['canonicalTraits'];
  referenceAssetIds?: string[];
}

export interface ProfileStore {
  create(profile: ContinuityProfile): Promise<ContinuityProfile>;
  get(organizationId: string, id: string): Promise<ContinuityProfile | undefined>;
  list(organizationId: string, projectId: string, kind?: ProfileKind): Promise<ContinuityProfile[]>;
  update(organizationId: string, id: string, expectedVersion: number, patch: Partial<Pick<ContinuityProfile, 'name' | 'description' | 'canonicalTraits' | 'referenceAssetIds'>>): Promise<ContinuityProfile>;
  archive(organizationId: string, id: string): Promise<ContinuityProfile>;
}

export class InMemoryProfileStore implements ProfileStore {
  private readonly records = new Map<string, ContinuityProfile>();
  private key(org: string, id: string) { return org + ':' + id; }

  async create(profile: ContinuityProfile) {
    const key = this.key(profile.organizationId, profile.id);
    if (this.records.has(key)) throw new Error('profile already exists');
    const copy = structuredClone(profile);
    this.records.set(key, copy);
    return structuredClone(copy);
  }

  async get(organizationId: string, id: string) {
    const profile = this.records.get(this.key(organizationId, id));
    return profile ? structuredClone(profile) : undefined;
  }

  async list(organizationId: string, projectId: string, kind?: ProfileKind) {
    return [...this.records.values()]
      .filter((p) => p.organizationId === organizationId && p.projectId === projectId)
      .filter((p) => !kind || p.kind === kind)
      .filter((p) => !p.archivedAt)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => structuredClone(p));
  }

  async update(organizationId: string, id: string, expectedVersion: number, patch: Partial<Pick<ContinuityProfile, 'name' | 'description' | 'canonicalTraits' | 'referenceAssetIds'>>) {
    const current = await this.get(organizationId, id);
    if (!current) throw new Error('profile not found');
    if (current.version !== expectedVersion) throw new Error('profile version conflict');
    if (current.archivedAt) throw new Error('archived profile cannot be changed');
    const next = {
      ...current,
      ...structuredClone(patch),
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.records.set(this.key(organizationId, id), next);
    return structuredClone(next);
  }

  async archive(organizationId: string, id: string) {
    const current = await this.get(organizationId, id);
    if (!current) throw new Error('profile not found');
    const next = { ...current, archivedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    this.records.set(this.key(organizationId, id), next);
    return structuredClone(next);
  }
}

/** Shared service for recurring characters and reusable locations/environments. */
export class ContinuityProfileService {
  constructor(private readonly store: ProfileStore) {}

  private async create(kind: ProfileKind, input: {
    organizationId: string; projectId: string; name: string; description?: string;
    canonicalTraits?: ContinuityProfile['canonicalTraits']; referenceAssetIds?: string[];
  }) {
    if (!input.name.trim()) throw new Error('profile name is required');
    const now = new Date().toISOString();
    return this.store.create({
      id: kind + '_' + crypto.randomUUID().replace(/-/g, ''),
      organizationId: input.organizationId,
      projectId: input.projectId,
      kind,
      name: input.name.trim(),
      description: input.description ?? '',
      canonicalTraits: input.canonicalTraits ?? {},
      referenceAssetIds: [...new Set(input.referenceAssetIds ?? [])],
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
  }

  createCharacter(input: CreateProfileInput) {
    return this.create('character', input);
  }

  createEnvironment(input: CreateProfileInput) {
    return this.create('environment', input);
  }

  listCharacters(organizationId: string, projectId: string) {
    return this.store.list(organizationId, projectId, 'character');
  }

  listEnvironments(organizationId: string, projectId: string) {
    return this.store.list(organizationId, projectId, 'environment');
  }

  update(organizationId: string, id: string, expectedVersion: number, patch: Parameters<ProfileStore['update']>[3]) {
    return this.store.update(organizationId, id, expectedVersion, {
      ...patch,
      ...(patch.referenceAssetIds ? { referenceAssetIds: [...new Set(patch.referenceAssetIds)] } : {}),
    });
  }

  archive(organizationId: string, id: string) {
    return this.store.archive(organizationId, id);
  }
}
