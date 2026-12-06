import { join } from 'node:path'
import { desktopProvider } from '@nuxt-layers/temporal-gateway/temporal/client'
import { observeTemporalOperations } from '@nuxt-layers/temporal-gateway/nuxt/server'
import { qualifiedClock } from '../../fixtures/clock'
const owner = 'temporal-gateway-test'
export default defineEventHandler(event => {
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  if (!permitted(event)) throw createError({ statusCode: 403 })
  const local = process.platform === 'win32' ? process.env.LOCALAPPDATA : undefined
  return observeTemporalOperations({
    namespace: 'nl-' + owner, queue: 'temporal-gateway-test-operations',
    adapterRevision: 'fc19fa3cc808fc3b104f8ba1e5e9cb2e0d77f7f8', clock: qualifiedClock,
    reader: local ? () => desktopProvider({ owner, role: 'Reader', timeoutMs: 5000, clock: qualifiedClock,
      directory: join(local, 'NuxtLayers/development/temporal-security/consumers', owner + '-reader') }) : null,
  })
})
