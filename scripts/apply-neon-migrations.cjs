// Apply CineFlow supabase/migrations/*.sql to the Neon cineflow DB via node pg.
// psql hangs on the Neon pooler; node pg (postgres.js-compatible TLS) works.
const { Client } = require('pg')
const fs = require('fs')
const path = require('path')

const URL = process.env.NEON_CINEFLOW_URL
const DIR = process.argv[2] ?? path.resolve(__dirname, '../supabase/migrations')

async function main() {
  const c = new Client({ connectionString: URL, statement_timeout: 60000, query_timeout: 60000 })
  await c.connect()
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort()
  for (const f of files) {
    const sql = fs.readFileSync(path.join(DIR, f), 'utf8')
    try {
      await c.query(sql)
      console.log(`applied ${f}`)
    } catch (e) {
      console.error(`FAILED ${f}:`, e.message.slice(0, 300))
      process.exitCode = 1
    }
  }
  const t = await c.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1")
  console.log('tables (' + t.rows.length + '):', t.rows.map((r) => r.table_name).join(', '))
  await c.end()
}

main().catch((e) => { console.error('FATAL:', e.message); process.exit(1) })