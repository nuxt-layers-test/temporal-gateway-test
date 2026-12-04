# Temporal Gateway independent acceptance

Independent Node.js harness. Uses only compiled Gateway package exports for dispatch and lifecycle; a separately scoped read-only Temporal SDK connection corroborates provider history. SQLite is an acceptance-owned durable ledger fixture, not a Gateway database or production ledger.

## Development prerequisite

Build the Gateway development branch locally; set TG_GATEWAY_DIR to its absolute package root. Temporary local package resolution is intentional until an immutable reviewed revision includes compiled exports and a lockfile. After that replace the local entry point with a pinned dependency and commit the generated lockfile.

Run pnpm install --no-frozen-lockfile, then pnpm test:contract. Provision dedicated temporal-gateway-test Reader, Writer and Worker roles using the infrastructure new-desktop-temporal-consumer.ps1 script. Set TG_OWNER=temporal-gateway-test and TG_READER_DIR, TG_WRITER_DIR, TG_WORKER_DIR to the provisioned consumer directories. Run pnpm test:temporal with secured Docker Desktop running. Never copy credentials into this repository.

Contract tests cover denial, stable identity, persistence, conflict and conservative unknown. Real tests cover authenticated readiness, manifest mismatch, dispatch, persisted workflow task history, forced worker process failure and replacement, signal, cancellation, interval schedule adaptation and a deliberately lost acknowledgement after real submission. This is initial acceptance, not full TG-01–TG-05 evidence: activity heartbeat recovery, provider restart/outage, token renewal, cross-namespace and server-side role denial, additional schedule semantics, operational dashboard and security gates remain outstanding. No test results are claimed.
