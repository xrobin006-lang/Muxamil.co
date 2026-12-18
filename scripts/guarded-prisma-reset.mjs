import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing Prisma reset: NODE_ENV=production.')
  process.exit(1)
}
if (process.env.ALLOW_DB_RESET !== 'true' || process.env.CONFIRM_DB_RESET !== 'YES') {
  console.error('Database reset is destructive. For a disposable LOCAL database only, set ALLOW_DB_RESET=true and CONFIRM_DB_RESET=YES, then rerun npm run db:reset.')
  process.exit(1)
}

const cli = resolve('node_modules/prisma/build/index.js')
if (!existsSync(cli)) {
  console.error('Prisma CLI is not installed. Run npm install first.')
  process.exit(1)
}
const result = spawnSync(process.execPath, [cli, 'migrate', 'reset'], { stdio: 'inherit' })
if (result.error) {
  console.error(result.error.message)
  process.exit(1)
}
process.exit(result.status ?? 1)
