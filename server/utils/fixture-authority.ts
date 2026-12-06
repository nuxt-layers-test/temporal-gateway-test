import { timingSafeEqual } from 'node:crypto'
// Acceptance-only, loopback server; no production identity authority.
export function permitted(event: Parameters<typeof getCookie>[0]) {
  const expected = process.env.TG_PRESENTATION_TOKEN
  const supplied = getCookie(event, 'tg-fixture') ?? ''
  if (!expected || expected.length !== 64 || supplied.length !== expected.length) return false
  const a = Buffer.from(supplied), b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}
