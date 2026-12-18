import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// @next/env is CommonJS. Use Node's CJS bridge instead of a synthetic ESM
// named import, which is not reliably exposed by Node 26's module interop.
const require = createRequire(import.meta.url)
const { loadEnvConfig } = require('@next/env')
if (typeof loadEnvConfig !== 'function') {
  throw new Error('Unable to load Next.js environment configuration from @next/env.')
}

const projectRoot = process.cwd()
process.env.NODE_ENV ||= 'production'

// Mirror Next.js environment-file precedence for a plain standalone Node process.
// Existing hosting-provider environment variables take precedence over files.
loadEnvConfig(projectRoot, process.env.NODE_ENV === 'development')

const serverPath = resolve(projectRoot, '.next', 'standalone', 'server.js')
if (!existsSync(serverPath)) {
  console.error('Standalone server not found. Run `npm run build` first.')
  process.exit(1)
}

await import(pathToFileURL(serverPath).href)
