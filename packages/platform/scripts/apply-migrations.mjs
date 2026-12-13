// Apply the core and durable Studio PostgreSQL migrations in order.
// This script lives in @cineflow/platform so it resolves the platform's
// declared postgres.js dependency without relying on an undeclared pg package.
import postgres from 'postgres';
import { readdir, readFile } from 'node:fs/promises';
import { resolve, relative, sep, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const connectionString = process.env.MIGRATIONS_DATABASE_URL ?? process.env.DATABASE_URL ?? process.env.NEON_CINEFLOW_URL;
if (!connectionString) throw new Error('DATABASE_URL or NEON_CINEFLOW_URL must be configured');

const migrationDirs = process.argv[2]
  ? [resolve(process.argv[2])]
  : [
      join(root, 'supabase/migrations'),
      join(root, 'packages/control-plane/migrations'),
    ];

const connectionUrl = new URL(connectionString);
const sslMode = process.env.CINEFLOW_PG_SSL ?? connectionUrl.searchParams.get('sslmode');
const sql = postgres(connectionString, {
  max: 1,
  idle_timeout: 20,
  connect_timeout: 10,
  application_name: 'cineflow-migrations',
  ...(sslMode === 'true' || ['require', 'verify-ca', 'verify-full'].includes(sslMode ?? '') ? { ssl: 'require' } : {}),
});

try {
  await sql`
    CREATE TABLE IF NOT EXISTS public.cineflow_schema_migrations (
      migration_id text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `;

  for (const directory of migrationDirs) {
    const entries = await readdir(directory, { withFileTypes: true });
    const files = entries.filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
      .map((entry) => entry.name).sort();
    const source = relative(root, directory).split(sep).join('/');

    for (const file of files) {
      const migrationId = `${source}/${file}`;
      const migrationSql = await readFile(join(directory, file), 'utf8');
      await sql.begin(async (tx) => {
        await tx`SELECT pg_advisory_xact_lock(hashtext(${'cineflow:migrations'}))`;
        const existing = await tx`
          SELECT 1 FROM public.cineflow_schema_migrations WHERE migration_id = ${migrationId}
        `;
        if (existing.length) return;
        await tx.unsafe(migrationSql);
        await tx`INSERT INTO public.cineflow_schema_migrations (migration_id) VALUES (${migrationId})`;
      });
      console.log(`applied or verified ${migrationId}`);
    }
  }

  const tables = await sql`
    SELECT table_schema, table_name
    FROM information_schema.tables
    WHERE table_schema IN ('public', 'saas') AND table_type = 'BASE TABLE'
    ORDER BY table_schema, table_name
  `;
  console.log(`CINEFLOW tables (${tables.length}):`);
  for (const table of tables) console.log(`  ${table.table_schema}.${table.table_name}`);
} finally {
  await sql.end({ timeout: 5 });
}
