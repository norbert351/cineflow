import type { CostKind, QuotaLimit, QuotaUsage, UsageEvent } from '@cineflow/shared';
import { quotaLimitSchema, usageEventSchema } from '@cineflow/shared';

/**
 * Usage tracking and quotas (Phase 15). Usage events are IMMUTABLE records:
 * historical events are never modified. Costs carry an explicit kind
 * (ESTIMATED, ACTUAL, UNKNOWN) and are never presented as exact when only
 * an estimate exists. Quotas are billing-ready limits with BLOCK, WARN or
 * ALLOW_OVERAGE behavior.
 */

export interface UsageStore {
  record(event: UsageEvent): Promise<UsageEvent>;
  get(eventId: string): Promise<UsageEvent | undefined>;
  list(organizationId: string, since?: string): Promise<UsageEvent[]>;
}

export class InMemoryUsageStore implements UsageStore {
  private readonly events = new Map<string, UsageEvent>();

  async record(event: UsageEvent): Promise<UsageEvent> {
    const parsed = usageEventSchema.parse(event);
    if (this.events.has(parsed.eventId)) {
      throw new Error(`usage event ${parsed.eventId} already exists; usage events are immutable`);
    }
    this.events.set(parsed.eventId, structuredClone(parsed));
    return structuredClone(parsed);
  }

  async get(eventId: string): Promise<UsageEvent | undefined> {
    const event = this.events.get(eventId);
    return event ? structuredClone(event) : undefined;
  }

  async list(organizationId: string, since?: string): Promise<UsageEvent[]> {
    return [...this.events.values()]
      .filter((event) => event.organizationId === organizationId)
      .filter((event) => (since ? event.timestamp >= since : true))
      .sort((a, b) => (a.timestamp < b.timestamp ? -1 : 1))
      .map((event) => structuredClone(event));
  }
}

/** Provider-independent cost model. Never claims exact cost for estimates. */
export interface CostModel {
  estimate(provider: string, operation: string, units: number): { costKind: CostKind; estimatedCostUsd?: number };
}

const DEFAULT_OPERATION_COST_USD: Record<string, number> = {
  RESEARCH_CALL: 0.02,
  AI_CALL: 0.01,
  AI_GENERATION: 0.04,
  VISION_ANALYSIS: 0.005,
  RENDERED_MINUTE: 0.02,
  STORAGE_GB_MONTH: 0.023,
  UPLOAD: 0.001,
  ANALYTICS_REQUEST: 0.0005,
  ASSET_DOWNLOAD: 0.0001,
};

export class DefaultCostModel implements CostModel {
  estimate(provider: string, operation: string, units: number): { costKind: CostKind; estimatedCostUsd?: number } {
    const perUnit = DEFAULT_OPERATION_COST_USD[operation];
    if (perUnit === undefined) {
      return { costKind: 'UNKNOWN' };
    }
    return { costKind: 'ESTIMATED', estimatedCostUsd: Math.round(perUnit * units * 10000) / 10000 };
  }
}

export type QuotaMetric = QuotaLimit['metric'];

export interface QuotaStore {
  set(limit: QuotaLimit): Promise<QuotaLimit>;
  list(organizationId: string): Promise<QuotaLimit[]>;
}

export class InMemoryQuotaStore implements QuotaStore {
  private readonly limits = new Map<string, QuotaLimit>();

  private key(organizationId: string, metric: string): string {
    return `${organizationId}:${metric}`;
  }

  async set(limit: QuotaLimit): Promise<QuotaLimit> {
    const parsed = quotaLimitSchema.parse(limit);
    this.limits.set(this.key(parsed.organizationId, parsed.metric), structuredClone(parsed));
    return structuredClone(parsed);
  }

  async list(organizationId: string): Promise<QuotaLimit[]> {
    return [...this.limits.values()]
      .filter((limit) => limit.organizationId === organizationId)
      .map((limit) => structuredClone(limit));
  }
}

export class QuotaService {
  constructor(
    private readonly store: QuotaStore,
    private readonly usage: UsageStore,
  ) {}

  async check(organizationId: string, metric: QuotaMetric, period: QuotaLimit['period'] = 'MONTHLY'): Promise<QuotaUsage> {
    const limits = await this.store.list(organizationId);
    const limit = limits.find((entry) => entry.metric === metric && entry.period === period);
    if (!limit) {
      return { metric, used: 0, limit: 0, action: 'ALLOW_OVERAGE', exceeded: false };
    }
    const used = await this.usedFor(organizationId, metric, period);
    const exceeded = used >= limit.limit;
    return { metric, used, limit: limit.limit, action: limit.action, exceeded };
  }

  /** Units used this period for a metric. */
  async usedFor(organizationId: string, metric: QuotaMetric, period: QuotaLimit['period'] = 'MONTHLY', now?: Date): Promise<number> {
    const events = await this.usage.list(organizationId);
    const refNowMs = now ? now.getTime() : (events.length > 0
      ? Math.max(...events.map((e) => new Date(e.timestamp).getTime()))
      : Date.now());
    const cutoff = period === 'MONTHLY' ? new Date(refNowMs - 30 * 86_400_000).toISOString() : '1970-01-01T00:00:00Z';
    return events
      .filter((event) => event.timestamp >= cutoff)
      .filter((event) => metricMatches(event, metric))
      .reduce((sum, event) => sum + event.units, 0);
  }

  /** Enforce the quota action for a new usage event; BLOCK throws. */
  async enforce(organizationId: string, metric: QuotaMetric, _units: number): Promise<void> {
    const quota = await this.check(organizationId, metric);
    if (quota.exceeded && quota.action === 'BLOCK') {
      throw new Error(`quota ${metric} exceeded for ${organizationId}: ${quota.used}/${quota.limit} (BLOCK)`);
    }
  }
}

function metricMatches(event: UsageEvent, metric: QuotaMetric): boolean {
  switch (metric) {
    case 'PRODUCTIONS': return event.operation === 'PRODUCTION';
    case 'RENDERED_MINUTES': return event.operation === 'RENDERED_MINUTE';
    case 'AI_CALLS': return event.operation === 'AI_CALL' || event.operation === 'AI_GENERATION' || event.operation === 'VISION_ANALYSIS';
    case 'STORAGE_GB': return event.operation === 'STORAGE_GB_MONTH';
    case 'CHANNELS': return event.operation === 'CHANNEL';
    case 'MEMBERS': return event.operation === 'MEMBER';
    case 'ANALYTICS_REQUESTS': return event.operation === 'ANALYTICS_REQUEST';
    default: return false;
  }
}
