import type { AuditEvent } from '@cineflow/shared';
import { auditEventSchema } from '@cineflow/shared';

/**
 * Audit log (Phase 15). Immutable, tenant-scoped records of who did what,
 * with previous and new state. Secrets are never stored in audit events;
 * the event schema carries no credential fields.
 */

export interface AuditStore {
  record(event: AuditEvent): Promise<AuditEvent>;
  list(organizationId: string, limit?: number): Promise<AuditEvent[]>;
  listForResource(organizationId: string, resource: string, resourceId: string, limit?: number): Promise<AuditEvent[]>;
}

export class InMemoryAuditStore implements AuditStore {
  private readonly events: AuditEvent[] = [];

  async record(event: AuditEvent): Promise<AuditEvent> {
    const parsed = auditEventSchema.parse(event);
    this.events.push(structuredClone(parsed));
    return structuredClone(parsed);
  }

  async list(organizationId: string, limit = 100): Promise<AuditEvent[]> {
    return this.events
      .filter((event) => event.organizationId === organizationId)
      .slice(-limit)
      .reverse()
      .map((event) => structuredClone(event));
  }

  async listForResource(organizationId: string, resource: string, resourceId: string, limit = 50): Promise<AuditEvent[]> {
    return this.events
      .filter((event) => event.organizationId === organizationId && event.resource === resource && event.resourceId === resourceId)
      .slice(-limit)
      .reverse()
      .map((event) => structuredClone(event));
  }
}

export interface AuditLogger {
  record(input: {
    organizationId: string; userId: string; action: string; resource: string; resourceId: string;
    previousState?: Record<string, unknown>; newState?: Record<string, unknown>; ip?: string;
  }): Promise<AuditEvent>;
}

export class AuditService implements AuditLogger {
  constructor(private readonly store: AuditStore) {}

  async record(input: {
    organizationId: string; userId: string; action: string; resource: string; resourceId: string;
    previousState?: Record<string, unknown>; newState?: Record<string, unknown>; ip?: string;
  }): Promise<AuditEvent> {
    const event = auditEventSchema.parse({
      schemaVersion: '1.0.0',
      eventId: `audit:${input.organizationId}:${Date.now()}:${Math.floor(Math.random() * 1e6)}`,
      organizationId: input.organizationId,
      userId: input.userId,
      action: input.action,
      resource: input.resource,
      resourceId: input.resourceId,
      previousState: input.previousState,
      newState: input.newState,
      timestamp: new Date().toISOString(),
      ip: input.ip,
    });
    return this.store.record(event);
  }
}

/** Sanitize states before audit: strip anything that looks like a secret. */
export function sanitizeState(state: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!state) return undefined;
  const banned = /secret|token|password|api[_-]?key|credential/i;
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(state)) {
    if (banned.test(key)) continue;
    if (typeof value === 'string' && banned.test(value)) continue;
    sanitized[key] = value;
  }
  return sanitized;
}
