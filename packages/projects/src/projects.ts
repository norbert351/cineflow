import type { SaasProject } from '@cineflow/shared';
import { saasProjectSchema } from '@cineflow/shared';

/**
 * Projects (Phase 15). Organize production work per channel: series,
 * campaigns, content batches, one-offs. Tenant-scoped by organization and
 * channel; a project never exists without both.
 */

export interface ProjectStore {
  create(project: SaasProject): Promise<SaasProject>;
  get(organizationId: string, projectId: string): Promise<SaasProject | undefined>;
  list(organizationId: string, channelId?: string): Promise<SaasProject[]>;
  archive(organizationId: string, projectId: string): Promise<SaasProject>;
}

export class InMemoryProjectStore implements ProjectStore {
  private readonly projects = new Map<string, SaasProject>();

  private key(organizationId: string, projectId: string): string {
    return `${organizationId}:${projectId}`;
  }

  async create(project: SaasProject): Promise<SaasProject> {
    const parsed = saasProjectSchema.parse(project);
    this.projects.set(this.key(parsed.organizationId, parsed.projectId), structuredClone(parsed));
    return structuredClone(parsed);
  }

  async get(organizationId: string, projectId: string): Promise<SaasProject | undefined> {
    const project = this.projects.get(this.key(organizationId, projectId));
    return project ? structuredClone(project) : undefined;
  }

  async list(organizationId: string, channelId?: string): Promise<SaasProject[]> {
    return [...this.projects.values()]
      .filter((project) => project.organizationId === organizationId)
      .filter((project) => (channelId ? project.channelId === channelId : true))
      .map((project) => structuredClone(project));
  }

  async archive(organizationId: string, projectId: string): Promise<SaasProject> {
    const existing = await this.get(organizationId, projectId);
    if (!existing) throw new Error(`project ${projectId} not found in organization ${organizationId}`);
    const updated = saasProjectSchema.parse({ ...existing, status: 'ARCHIVED', updatedAt: new Date().toISOString() });
    this.projects.set(this.key(organizationId, projectId), updated);
    return structuredClone(updated);
  }
}
