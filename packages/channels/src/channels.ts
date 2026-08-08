import type { SaasChannel } from '@cineflow/shared';
import { saasChannelSchema } from '@cineflow/shared';

/**
 * Channel management (Phase 15). Every channel carries explicit
 * organizationId ownership. All reads are tenant-scoped: a channel is
 * always fetched by (organizationId, channelId), never by channelId alone.
 */

export interface ChannelStore {
  create(channel: SaasChannel): Promise<SaasChannel>;
  get(organizationId: string, channelId: string): Promise<SaasChannel | undefined>;
  list(organizationId: string): Promise<SaasChannel[]>;
  update(organizationId: string, channelId: string, patch: Partial<Pick<SaasChannel, 'name' | 'description' | 'niche' | 'language' | 'audience' | 'status'>>): Promise<SaasChannel>;
  archive(organizationId: string, channelId: string): Promise<SaasChannel>;
}

export class InMemoryChannelStore implements ChannelStore {
  private readonly channels = new Map<string, SaasChannel>();

  private key(organizationId: string, channelId: string): string {
    return `${organizationId}:${channelId}`;
  }

  async create(channel: SaasChannel): Promise<SaasChannel> {
    const parsed = saasChannelSchema.parse(channel);
    this.channels.set(this.key(parsed.organizationId, parsed.channelId), structuredClone(parsed));
    return structuredClone(parsed);
  }

  async get(organizationId: string, channelId: string): Promise<SaasChannel | undefined> {
    const channel = this.channels.get(this.key(organizationId, channelId));
    return channel ? structuredClone(channel) : undefined;
  }

  async list(organizationId: string): Promise<SaasChannel[]> {
    return [...this.channels.values()]
      .filter((channel) => channel.organizationId === organizationId)
      .map((channel) => structuredClone(channel));
  }

  async update(organizationId: string, channelId: string, patch: Partial<Pick<SaasChannel, 'name' | 'description' | 'niche' | 'language' | 'audience' | 'status'>>): Promise<SaasChannel> {
    const existing = await this.get(organizationId, channelId);
    if (!existing) throw new Error(`channel ${channelId} not found in organization ${organizationId}`);
    const updated = saasChannelSchema.parse({ ...existing, ...patch, updatedAt: new Date().toISOString() });
    this.channels.set(this.key(organizationId, channelId), updated);
    return structuredClone(updated);
  }

  async archive(organizationId: string, channelId: string): Promise<SaasChannel> {
    return this.update(organizationId, channelId, { status: 'ARCHIVED' });
  }
}
