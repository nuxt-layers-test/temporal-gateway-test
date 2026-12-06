import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, copyFileSync, rmSync, readdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const source = fileURLToPath(new URL('../fixtures/node-only/',import.meta.url))
const dir = mkdtempSync(join(tmpdir(),'tg-node-only-'))
try {
  for (const file of ['package.json','pnpm-workspace.yaml','pnpm-lock.yaml','check.mjs']) copyFileSync(join(source,file),join(dir,file))
  // An external directory prevents Node from accidentally resolving framework dependencies from the Nuxt fixture's parent.
  const install = spawnSync('pnpm',['install','--frozen-lockfile'],{cwd:dir,stdio:'inherit',shell:process.platform==='win32'})
  assert.equal(install.status,0,'isolated frozen install')
  const result = spawnSync(process.execPath,['check.mjs'],{cwd:dir,stdio:'inherit'})
  assert.equal(result.status,0)
  const store = join(dir,'node_modules','.pnpm')
  assert(existsSync(store),'Expected isolated pnpm store')
  assert(!readdirSync(store).some(name=>/^(nuxt|vue|nitropack|@nuxt-layers\+ui)@/.test(name)),'Framework dependency leaked into Node-only graph')
} finally { rmSync(dir,{recursive:true,force:true,maxRetries:3}) }
