# Temporal Gateway independent acceptance

Independent Node.js harness consuming compiled Gateway exports. A separately scoped Reader connection corroborates provider history; its explicit negative permission probes verify server enforcement. SQLite is an acceptance-owned durable ledger fixture, not a Gateway database or production ledger.

Gateway is pinned to the squash-merged master revision 5a6a9b9cb7e3f6f69b36344346209eb2c1cd6fdc. Error Normalisation is composed by the acceptance host, not by the Gateway. No local package link is required.

Generate the lockfile locally after dependency changes, then retain frozen installation. Provision dedicated temporal-gateway-test Reader, Writer and Worker roles once using infrastructure tooling. Run scripts/invoke-local-acceptance.ps1 in PowerShell 7 with Docker Desktop running; it resolves existing consumer directories, validates presence of required files, and runs contract and real provider tests. Use -ContractsOnly for the headless suite. Never commit credentials.

Prior local acceptance: two contracts and two secured Temporal tests passed against the activity-enabled development revision, including forced worker replacement and durable heartbeat recovery. The accepted master pin, Error Normalisation composition and new provider-denial probes require local verification. Provider restart/outage, credential renewal, additional schedule semantics, operational dashboard and enforced security gates remain outstanding.

Optional disruptive recovery check: close other development Temporal consumers, then run `./scripts/invoke-local-acceptance.ps1 -AcceptTemporalRestart`. This stops and starts only the existing Docker Desktop development Temporal service container, without removing it or its persistence. The test requires initial readiness, a persisted workflow, degraded/unknown observations during outage, and recovery of the same execution. Routine acceptance does not restart the provider. Run only in the local development environment; an interrupted process may require the operator to start the same container manually.
