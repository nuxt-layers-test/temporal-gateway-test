import { createRequiredClock } from '@nuxt-layers/clock/core'
import { readDesktopUtc, requiredDesktopUtcProvider } from './desktop-utc.ts'

/** The independent host consumes the same accepted Clock and infrastructure assurance policy as the Nuxt host. */
export const qualifiedClock = Object.freeze({
  async now(): Promise<string | null> {
    try {
      const snapshot = await readDesktopUtc()
      if (snapshot.status !== 'publisher-reports-trusted' || !snapshot.evidence) return null
      return createRequiredClock(requiredDesktopUtcProvider(snapshot.evidence)).now()
    } catch { return null }
  },
})
