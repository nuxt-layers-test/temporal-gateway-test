import { readFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import policy from './desktop-utc-policy.json'

// Infrastructure owns this contract and policy (a9880ab, desktop UTC v2).
// This independent acceptance host verifies the same published evidence and policy as the application template;
// it does not query time sources, adjust clocks, or grant business permissions.
const instant = z.iso.datetime({ offset: true })
const number = z.number().finite().nullable()
const nonnegative = z.number().finite().nonnegative().nullable()
const name = z.string().min(1)
const evidenceSchema = z.strictObject({
  schemaVersion: z.literal(1), environment: z.literal('docker-desktop-development'),
  hostIdentity: name, desiredPolicyRevision: name, appliedPolicyRevision: name.nullable(),
  requestedSources: z.array(name).min(1), requestedWitnessSources: z.array(name).min(1),
  appliedSource: name.nullable(), witnessSource: name.nullable(),
  nativeAuthentication: z.literal('unverified'), witnessAuthentication: z.enum(['unverified', 'nts']),
  state: z.enum(['synchronised', 'degraded', 'holdover', 'unavailable']), reason: z.string(),
  observedAt: instant, validUntil: instant.nullable(), lastTrustedSynchronisation: instant.nullable(),
  nativeAgeSeconds: number, ageSeconds: number, offsetMilliseconds: number,
  containerOffsetMilliseconds: number, uncertaintyMilliseconds: nonnegative,
  driftPpm: number, skewPpm: nonnegative, leapPolicy: z.literal('unsmeared-utc'), trusted: z.boolean(),
})
type Evidence = z.infer<typeof evidenceSchema>
const samePeers = (actual: string[], expected: string[]) => actual.length === expected.length && actual.every((v, i) => v === expected[i])

export function qualifiesDesktopUtc(e: Evidence, now: number, machine: string): boolean {
  const observed = Date.parse(e.observedAt), expiry = Date.parse(e.validUntil ?? '')
  const elapsed = now - observed
  return Number.isFinite(now) && Number.isFinite(observed) && Number.isFinite(expiry) &&
    e.hostIdentity.toLowerCase() === machine.toLowerCase() &&
    e.state === 'synchronised' && e.trusted && e.witnessAuthentication === 'nts' &&
    e.desiredPolicyRevision === policy.revision && e.appliedPolicyRevision === policy.revision &&
    samePeers(e.requestedSources, policy.windowsPeers) && samePeers(e.requestedWitnessSources, policy.ntsPeers) &&
    e.appliedSource !== null && policy.windowsPeers.includes(e.appliedSource.toLowerCase()) &&
    e.witnessSource !== null && policy.ntsPeers.includes(e.witnessSource.toLowerCase()) &&
    e.lastTrustedSynchronisation !== null &&
    elapsed >= 0 && expiry > now && expiry - observed <= policy.validForSeconds * 1000 + 2 &&
    e.ageSeconds !== null && e.ageSeconds >= 0 && e.ageSeconds + elapsed / 1000 <= policy.maxWitnessAgeSeconds &&
    e.nativeAgeSeconds !== null && e.nativeAgeSeconds >= 0 && e.nativeAgeSeconds + elapsed / 1000 <= policy.maxNativeAgeSeconds &&
    e.offsetMilliseconds !== null && Math.abs(e.offsetMilliseconds) <= policy.maxOffsetMilliseconds &&
    e.containerOffsetMilliseconds !== null && Math.abs(e.containerOffsetMilliseconds) <= policy.maxOffsetMilliseconds &&
    e.uncertaintyMilliseconds !== null && e.uncertaintyMilliseconds <= policy.maxUncertaintyMilliseconds &&
    e.driftPpm !== null && e.skewPpm !== null && e.skewPpm <= policy.maxSkewPpm
}

export function parseDesktopUtc(raw: unknown) { return evidenceSchema.parse(raw) }

export async function readDesktopUtc() {
  if (process.platform !== 'win32' || !process.env.ProgramData) return { status: 'not-configured' as const, evidence: null }
  try {
    const evidence = parseDesktopUtc(JSON.parse(await readFile(join(process.env.ProgramData, 'NuxtLayers-UTC', 'consumer', 'status.json'), 'utf8')))
    return { status: qualifiesDesktopUtc(evidence, Date.now(), hostname()) ? 'publisher-reports-trusted' as const : 'not-currently-trusted' as const, evidence }
  } catch { return { status: 'unavailable' as const, evidence: null } }
}

export function requiredDesktopUtcProvider(evidence: Evidence) {
  return { now() {
    const now = Date.now()
    if (!qualifiesDesktopUtc(evidence, now, hostname())) throw new Error('Current infrastructure UTC evidence required')
    return new Date(now).toISOString()
  } }
}
