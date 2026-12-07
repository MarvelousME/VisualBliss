# Acceptance Report

## Passed executable gates

- `npm install` completed through the Windows installer; standard peer resolution also passed a dry run.
- Full and production-only dependency audits report zero vulnerabilities.
- `npm run typecheck`, `npm run lint`, `npm test` (23 tests/6 files), `npm run build`, and the previously verified `npm run electron:build` passed.
- Docker built and deployed the updated application. The installer reused all five compatible local base images and did not pull them again.
- After adding model and WordPress publishing configuration, `docker compose --env-file .env config --quiet` and fresh installer rebuilds passed; the deployment verifier passed five container-health and four HTTP checks.
- PostgreSQL, Redis, Studio, WordPress database and WordPress containers reported healthy.
- The second Prisma migration was applied; a repeat deployment reported no pending migrations. Demo and WordPress tenants and the administrator were seeded.
- Authenticated Playwright passed sign-in via `127.0.0.1`, GrapesJS initialization, sandboxed preview, project create/update, revision rollback, safe HTML export, idempotent WordPress draft publishing, tenant-header spoof rejection, bounded asset upload/read, cross-tenant denial, WordPress service-token scoping, and explicit AI configuration failure. That side-effecting E2E ran before the final root-style preservation adapter update; its temporary published test draft was removed.
- Studio, API, WordPress and `/wp-admin/` returned HTTP 200; seeded WordPress admin login established a session cookie.
- WP-CLI confirmed connector/theme activation. PHP 8.3 lint passed for the connector with its authenticated/idempotent project publishing endpoint and native dashboard/history/settings/diagnostics screens; `www-data` wrote and removed an uploads test file.
- All PowerShell scripts parsed. Latest `VERIFY-VISUALBLISS.ps1` passed five container-health and four HTTP checks.
- Enterprise, WordPress connector and WordPress theme ZIPs were packaged; archive entries were read for integrity, `.env`/`node_modules`/`.next` exclusions were checked, and SHA-256 checksums were generated.
- Backup/restore drill passed: all five named volumes were backed up, the PostgreSQL archive was restored into a newly created isolated volume, PostgreSQL started without network access, and restored tenant records were queried. The temporary volume and backup directory were removed; live volumes were not overwritten.

## Implemented in this remediation increment

- Signed server-side sessions derive tenant and role from persisted users; the public tenant header is not identity.
- WordPress service bearer authentication maps to the dedicated WordPress tenant.
- Login throttling, password hashing, origin checks, project/revision/audit persistence and tenant-scoped content-addressed asset storage.
- Bounded ZIP parsing and HTML sanitisation; public IPv4-only URL fetching with redirect/robots checks and pinned DNS.
- Asset and ZIP multipart request bodies are byte-limited while streaming, including requests without a declared content length.
- Structured JSON AI output validation and explicit provider failures.
- Loopback-only published ports by default, installer image reuse, explicit public app origin, and safer per-volume backup/confirmed restore scripts.
- A live GrapesJS editor feeds the canonical IR; Puck/Craft serialization adapters now report unsupported nodes and have supported-subset round-trip tests.
- Safe shared HTML rendering powers the sandboxed preview and HTML/React/Next.js/WordPress exports. Authenticated project publishing creates or updates an idempotent WordPress page, defaults to draft, and records an audit event.
- A tenant-scoped SQLite website repository adapter has restart/persistence tests. It uses experimental Node 24 `node:sqlite` and is not wired as the web app's runtime database.
- Final source passes TypeScript, lint, 23 unit/security tests, and Next.js production build. It was rebuilt and redeployed; the five-container health and four HTTP checks passed. The authenticated live E2E result predates only the root-style preservation adapter update; that adapter's round-trip tests pass on final source.

## Partial or unverified acceptance

- This release increment does not complete the entire requested SaaS: Puck/Craft live editor runtimes and broad conversion fidelity, SQLite application/runtime selection, full WordPress content/media import and all native admin journeys, complete design import/crawling fidelity, broad accessibility/visual regression, and other listed product features remain partial.
- Live OpenAI, Anthropic, Ollama, PayFast and Figma flows remain UNVERIFIED because credentials/services were not provided. The unconfigured Ollama path was verified to fail explicitly, not to generate live content.
- `.env.example` documents supported AI provider/model variables, but the private `.env` currently has no AI provider credentials or Ollama endpoint. Compose therefore uses the Ollama default, which reports a clear configuration error until configured.
- `PAYFAST_*` and `FIGMA_*` values in `.env.example` are reserved placeholders; those integrations are not implemented and these values are not consumed by the application.
- No independent production security review or clean-machine recovery exercise is claimed.
- An earlier Docker overlay metadata error temporarily interrupted deployment. Docker recovered without a reset; the latest installer run completed and final service checks passed. The E2E was not repeated after the final adapter-only change.

Detailed command/results are recorded in [docs/VERIFICATION-EVIDENCE.md](./docs/VERIFICATION-EVIDENCE.md). No unexecuted gate is marked passed.
