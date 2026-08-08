import type { NotificationEvent, SaasNotification } from '@cineflow/shared';
import { saasNotificationSchema } from '@cineflow/shared';

/**
 * Notifications (Phase 15). Provider-independent: the service fans out to
 * registered NotificationProviders (email, telegram, discord, webhook,
 * push later). No provider is hardcoded; the in-memory provider is the
 * default for development and tests.
 */

export interface NotificationProvider {
  readonly name: string;
  send(notification: SaasNotification): Promise<void>;
}

export interface NotificationStore {
  create(notification: SaasNotification): Promise<SaasNotification>;
  listForUser(organizationId: string, userId: string, unreadOnly?: boolean): Promise<SaasNotification[]>;
  markRead(organizationId: string, notificationId: string): Promise<SaasNotification>;
  countUnread(organizationId: string, userId: string): Promise<number>;
}

export class InMemoryNotificationStore implements NotificationStore {
  private readonly notifications = new Map<string, SaasNotification>();

  async create(notification: SaasNotification): Promise<SaasNotification> {
    const parsed = saasNotificationSchema.parse(notification);
    this.notifications.set(parsed.notificationId, structuredClone(parsed));
    return structuredClone(parsed);
  }

  async listForUser(organizationId: string, userId: string, unreadOnly = false): Promise<SaasNotification[]> {
    return [...this.notifications.values()]
      .filter((notification) => notification.organizationId === organizationId && notification.userId === userId)
      .filter((notification) => (unreadOnly ? !notification.read : true))
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .map((notification) => structuredClone(notification));
  }

  async markRead(organizationId: string, notificationId: string): Promise<SaasNotification> {
    const existing = this.notifications.get(notificationId);
    if (!existing || existing.organizationId !== organizationId) {
      throw new Error(`notification ${notificationId} not found in organization ${organizationId}`);
    }
    const updated = saasNotificationSchema.parse({ ...existing, read: true });
    this.notifications.set(notificationId, updated);
    return structuredClone(updated);
  }

  async countUnread(organizationId: string, userId: string): Promise<number> {
    return (await this.listForUser(organizationId, userId, true)).length;
  }
}

/** In-memory provider: records what was sent, useful for tests and dev. */
export class InMemoryNotificationProvider implements NotificationProvider {
  readonly name = 'in-memory';
  readonly sent: SaasNotification[] = [];

  async send(notification: SaasNotification): Promise<void> {
    this.sent.push(structuredClone(notification));
  }
}

export class NotificationService {
  constructor(
    private readonly store: NotificationStore,
    private readonly providers: NotificationProvider[],
  ) {}

  async notify(input: {
    organizationId: string; userId: string; event: NotificationEvent;
    title: string; body?: string; productionId?: string;
  }): Promise<SaasNotification> {
    const notification = saasNotificationSchema.parse({
      schemaVersion: '1.0.0',
      notificationId: `notif:${input.organizationId}:${Date.now()}:${Math.floor(Math.random() * 1e6)}`,
      organizationId: input.organizationId,
      userId: input.userId,
      event: input.event,
      title: input.title,
      body: input.body,
      productionId: input.productionId,
      read: false,
      createdAt: new Date().toISOString(),
    });
    const stored = await this.store.create(notification);
    for (const provider of this.providers) {
      await provider.send(stored);
    }
    return stored;
  }
}
