// Apply all versioned CINEFLOW PostgreSQL migrations.
// Core tables are applied before the durable Studio schema. Each file is
// tracked independently and committed atomically, so a failed migration
// stops deployment without leaving a partially applied version.
const { Client } = require('pg')
const fs = require('fs')
const path = require('path')

const URL = process.env.DATABASE_URL || process.env.NEON_CINEFLOW_URL
const ROOT = path.resolve(__dirname, '..')
const MIGRATION_DIRS = process.argv[2]
  ? [path.resolve(process.argv[2])]
  : [
      path.join(ROOT, 'supabase/migrations'),
      path.join(ROOT, 'packages/control-plane/migrations'),
    ]

async function main() {
  if (!URL) throw new Error('DATABASE_URL or NEON_CINEFLOW_URL must be configured')

  const client = new Client({
    connectionString: URL,
    statement_timeout: 60000,
    query_timeout: 60000,
    connectionTimeoutMillis: 10000,
    application_name: 'cineflow-migrations',
  })

  await client.connect()
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.cineflow_schema_migrations (
        migration_id text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `)

    for (const directory of MIGRATION_DIRS) {
      if (!fs.existsSync(directory)) throw new Error(`Migration directory not found: ${directory}`)
      const files = fs.readdirSync(directory).filter((file) => file.endsWith('.sql')).sort()
      const source = path.relative(ROOT, directory).split(path.sep).join('/')

      for (const file of files) {
        const migrationId = `${source}/${file}`
        const sql = fs.readFileSync(path.join(directory, file), 'utf8')
        await client.query('BEGIN')
        try {
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['cineflow:migrations'])
          const existing = await client.query(
            'SELECT 1 FROM public.cineflow_schema_migrations WHERE migration_id = $1',
            [migrationId],
          )
          if (existing.rowCount) {
            await client.query('COMMIT')
            console.log(`skipped ${migrationId} (already applied)`)
            continue
          }

          await client.query(sql)
          await client.query(
            'INSERT INTO public.cineflow_schema_migrations (migration_id) VALUES ($1)',
            [migrationId],
          )
          await client.query('COMMIT')
          console.log(`applied ${migrationId}`)
        } catch (error) {
          await client.query('ROLLBACK')
          throw new Error(`FAILED ${migrationId}: ${error.message}`, { cause: error })
        }
      }
    }

    const tables = await client.query(`
      SELECT table_schema, table_name
      FROM information_schema.tables
      WHERE table_schema IN ('public', 'saas') AND table_type = 'BASE TABLE'
      ORDER BY table_schema, table_name
    `)
    console.log(`CINEFLOW tables (${tables.rows.length}):`)
    for (const table of tables.rows) console.log(`  ${table.table_schema}.${table.table_name}`)
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error('Migration failed:', error.message)
  process.exitCode = 1
})
