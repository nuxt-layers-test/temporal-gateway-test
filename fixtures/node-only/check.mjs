import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { Gateway } from '@nuxt-layers/temporal-gateway'
import { desktopProvider, DesktopWorker } from '@nuxt-layers/temporal-gateway/temporal'
import { desktopProvider as clientProvider } from '@nuxt-layers/temporal-gateway/temporal/client'
assert.equal(clientProvider,desktopProvider)
assert.equal(typeof DesktopWorker,'function')
const require = createRequire(import.meta.url)
assert.equal(typeof Gateway, 'function')
assert.equal(typeof desktopProvider, 'function')
for (const name of ['nuxt','vue','nitropack','@nuxt-layers/ui']) {
  assert.throws(() => require.resolve(name), { code: 'MODULE_NOT_FOUND' }, name+' must not resolve')
}
console.log('PASS: independent Node-only public exports without Nuxt, Vue, Nitro or UI')
