/**
 * Postgres connection + tenant-scoped query helpers.
 *
 * Every query runs inside a transaction that sets the session GUCs
 * `app.organization_id` and `app.user_id` BEFORE the statement executes.
 * RLS (forced) then filters every row by the tenant — this is the second
 * security layer; application-level authorization remains the first.
 */
import postgres from 'postgres';

export interface DbConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  /** Max connections (respect the 3.6GB VM). */
  max?: number;
  /** TLS for managed Postgres (Neon/Supabase). 'require' = encrypted. */
  ssl?: boolean | 'require' | 'allow' | 'prefer' | 'verify-full' | object;
}

export interface TenantContext {
  organizationId?: string;
  userId?: string;
}

export class Database {
  private readonly sql: postgres.Sql;

  constructor(config: DbConfig) {
    this.sql = postgres({
      host: config.host,
      port: config.port,
      database: config.database,
      username: config.user,
      password: config.password,
      max: config.max ?? 6,
      idle_timeout: 20,
      connect_timeout: 10,
      ...(config.ssl ? { ssl: config.ssl } : {}),
    });
  }

  /** Run a function inside a transaction with the tenant GUCs set. */
  async tx<T>(context: TenantContext, fn: (q: Query) => Promise<T>): Promise<T> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result: unknown = await this.sql.begin(async (q: any) => {
      if (context.organizationId) {
        await q`SELECT set_config('app.organization_id', ${context.organizationId}, true)`;
      } else {
        await q`SELECT set_config('app.organization_id', '', true)`;
      }
      if (context.userId) {
        await q`SELECT set_config('app.user_id', ${context.userId}, true)`;
      } else {
        await q`SELECT set_config('app.user_id', '', true)`;
      }
      return fn(q as unknown as Query);
    });
    return result as T;
  }

  async end(): Promise<void> {
    await this.sql.end();
  }
}

export type Query = postgres.Sql;
