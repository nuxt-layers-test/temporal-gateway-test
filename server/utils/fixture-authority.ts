import { timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
// Acceptance-only, loopback server; no production identity authority.
export function permitted(event: H3Event) {
  const expected = process.env.TG_PRESENTATION_TOKEN
  const supplied = getCookie(event, 'tg-fixture') ?? ''
  if (!expected || expected.length !== 64 || supplied.length !== expected.length) return false
  const a = Buffer.from(supplied), b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}
