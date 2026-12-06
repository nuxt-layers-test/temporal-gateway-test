import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { existsSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const dir = fileURLToPath(new URL('../fixtures/node-only/',import.meta.url))
const result = spawnSync(process.execPath, ['check.mjs'], { cwd: dir, stdio:'inherit' })
assert.equal(result.status,0)
const store = new URL('../fixtures/node-only/node_modules/.pnpm/',import.meta.url)
assert(existsSync(store), 'Expected isolated pnpm store')
assert(!readdirSync(store).some(name=>/^(nuxt|vue|nitropack|@nuxt-layers\+ui)@/.test(name)), 'Framework dependency leaked into Node-only graph')
