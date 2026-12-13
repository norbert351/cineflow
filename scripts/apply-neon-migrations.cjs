// Backwards-compatible entry point for older deployment scripts.
const { spawnSync } = require('node:child_process')
const path = require('node:path')

const script = path.resolve(__dirname, '../packages/platform/scripts/apply-migrations.mjs')
const result = spawnSync(process.execPath, [script, ...process.argv.slice(2)], { stdio: 'inherit' })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
