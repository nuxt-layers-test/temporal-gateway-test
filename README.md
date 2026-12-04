# Temporal Gateway independent acceptance

Independent Node.js harness. Uses only compiled Gateway package exports for dispatch and lifecycle; a separately scoped read-only Temporal SDK connection corroborates provider history. SQLite is an acceptance-owned durable ledger fixture, not a Gateway database or production ledger.

## Development prerequisite

The Gateway dependency is pinned to the initial locally verified development commit 2712c2927ad5e200375fdb619025344475b04374. No local source checkout or link is required. This is a provisional development pin, not an accepted master revision; update to the accepted commit after independent acceptance. Generate and commit the harness lockfile before requiring frozen CI installation.

Run pnpm install --no-frozen-lockfile, then pnpm test:contract. Provision dedicated temporal-gateway-test Reader, Writer and Worker roles using the infrastructure new-desktop-temporal-consumer.ps1 script. Set TG_OWNER=temporal-gateway-test and TG_READER_DIR, TG_WRITER_DIR, TG_WORKER_DIR to the provisioned consumer directories. Run pnpm test:temporal with secured Docker Desktop running. Never copy credentials into this repository.

Contract tests cover denial, stable identity, persistence, conflict and conservative unknown. Real tests cover authenticated readiness, manifest mismatch, dispatch, persisted workflow task history, forced worker process failure and replacement, signal, cancellation, interval schedule adaptation and a deliberately lost acknowledgement after real submission. This is initial acceptance, not full TG-01–TG-05 evidence: activity heartbeat recovery (fixture authored; requires updated Gateway package pin and successful local execution), provider restart/outage, token renewal, cross-namespace and server-side role denial, additional schedule semantics, operational dashboard and security gates remain outstanding. No test results are claimed.
