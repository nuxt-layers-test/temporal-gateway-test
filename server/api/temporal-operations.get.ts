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
    adapterRevision: 'aa6f79caf1769e7c93059758df039a4bc05e0cac', clock: qualifiedClock,
    reader: local ? () => desktopProvider({ owner, role: 'Reader', timeoutMs: 5000, clock: qualifiedClock,
      directory: join(local, 'NuxtLayers/development/temporal-security/consumers', owner + '-reader') }) : null,
  })
})
