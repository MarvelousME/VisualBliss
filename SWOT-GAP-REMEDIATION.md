# VisualBliss SWOT and Prioritized Gap/Fix Register

Assessment updated after P0 implementation and successful redeployment. This records verified behavior, not completion of the full original product scope.

## Environment and acceptance recheck

| Item | Result |
|---|---|
| Docker Desktop engine | PASS; Engine 29.9.3 responding after transient storage error recovered |
| Host PHP executable | UNAVAILABLE; PHP 8.3 lint ran inside the WordPress container |
| Docker deployment | PASS; latest installer rebuilt and started services |
| Migrations and seed | PASS; login-throttling migration applied, latest rerun had no pending migrations |
| AI model Compose configuration | PASS; `docker compose --env-file .env config --quiet`, rebuild and post-rebuild health/HTTP verification passed |
| Editor/export/WordPress journey | PASS for tested slice; GrapesJS loads, sandboxed preview and HTML export work, idempotent WordPress draft publishing passed live E2E |
| Backup/restore | PASS for isolated PostgreSQL drill; five-volume backup completed, restored PostgreSQL started with network disabled and tenant records were verified |
| WordPress | PASS; connector/theme activated, admin login created a session, PHP user can write uploads |
| Dependency audit | PASS; both full and production audits report zero vulnerabilities |
| Authenticated browser/API | PASS for tested flow; E2E predates final root-style preservation adapter update, whose unit round-trip tests pass |
| External credentials | NOT PROVIDED; live AI, PayFast and Figma acceptance remains UNVERIFIED |

## SWOT

### Strengths

- Production builds, typecheck, lint, Electron compilation, 23 unit tests and authenticated Playwright acceptance pass.
- Tenant identity is derived from signed user sessions or the dedicated WordPress service token, not `X-Tenant-ID`.
- Projects, immutable revisions, audit events and content-addressed asset metadata use PostgreSQL; uploaded assets persist in a named volume.
- ZIP import is streamed with path/entry/size/ratio/symlink limits; imported HTML is allowlisted and scripts are not executed.
- Asset and ZIP multipart requests are byte-limited while streaming, including requests without a declared content length.
- URL fetches validate public IPv4 addresses, pin DNS, inspect redirects and robots policy, and bound time/response size.
- Installer generates secrets, binds to loopback by default, reuses local compatible images and verifies health.
- WordPress plugin/theme activation and PHP 8.3 syntax have been checked in Docker.
- The Studio has one integrated GrapesJS runtime, safe IR preview/export, and audited idempotent WordPress publishing; the tested round-trip subset reports unsupported editor nodes.
- The backup workflow has completed a real isolated PostgreSQL restore without touching live data.

### Weaknesses

- This is a remediation increment, not a feature-complete enterprise SaaS. Only GrapesJS is an integrated engine; Puck/Craft.js have serialization adapters, not live runtimes. SQLite has a tested Node 24 adapter, but the web app remains PostgreSQL-only. Motion workflows, WordPress content/media import and several admin journeys remain partial.
- URL crawling deliberately does not support IPv6; container network egress is not independently restricted.
- ZIP and URL security have focused controls/tests but no adversarial corpus, fuzzing or independent production security review.
- A transient read-only Docker overlay metadata error interrupted one install attempt; Docker recovered without a reset, and the next install plus E2E passed.
- Live AI provider, Figma and PayFast flows cannot be verified without credentials.
- PostgreSQL backup/restore passed in an isolated volume; other-volume restores and clean-machine recovery remain unverified.
- Accessibility, visual regression, load/performance and full POPIA retention/deletion acceptance remain open.

### Opportunities

- Expand the passing author-edit-persist-export-publish slice with project-list/WordPress content import, media lifecycle, revisions UI and publish diagnostics.
- Add adversarial ZIP/SSRF testing and a security review before exposing the service beyond loopback.
- Extend the passed isolated PostgreSQL restore drill to the other volumes and a clean-machine recovery; define encrypted/offsite backup handling.
- Implement PayFast sandbox validation and Figma OAuth only after secure tenant-specific credentials are supplied.
- Expand the WordPress screens and editor adapters behind the already-working authenticated service boundary.

### Threats

- Exposing the stack beyond loopback without a reverse proxy, TLS, network policy and deployment-specific hardening.
- URL import is still an outbound-request surface; IPv6 destinations and network-level egress boundaries need a deliberate policy.
- Incomplete feature coverage can be mistaken for full mission acceptance; keep release claims tied to this evidence.
- Unconfigured providers and incomplete commercial/privacy workflows prevent paid production acceptance.

## Prioritized gap/fix register

### P0 — Security and trust boundary

1. **Authentication, authorization and tenant isolation — IMPLEMENTED / TESTED**
   - Signed, expiring HttpOnly sessions; tenant and role are loaded from persisted users.
   - WordPress bearer token maps to the WordPress tenant; browser origin is explicitly configured.
   - Latest Playwright verifies anonymous rejection, forged tenant-header rejection, cross-tenant project/asset denial, revisions/rollback and logout.
   - Follow-up: add role-matrix tests for every route and independent review before internet-facing use.

2. **Durable project, revision, audit and asset storage — IMPLEMENTED / TESTED**
   - Project mutations/revisions/audits use database transactions; asset objects are content-addressed and tenant scoped.
   - PostgreSQL migration/seed and project, rollback, upload/read flows passed against the previously running deployment.
   - Asset responses use `private, no-store` to prevent cross-account cache reuse.
   - Follow-up: verify restart/restore durability and add retention/quota policies.

3. **Untrusted ZIP/HTML handling — IMPLEMENTED / PARTIALLY TESTED**
   - Replaced the previous archive parser with streaming `yauzl`; enforce entry count, size, total expansion, ratio, duplicate, traversal, encrypted-entry and symlink checks.
   - HTML import uses parsing and tag/attribute/style allowlists; imported code is not executed.
   - Follow-up: adversarial ZIP corpus, malformed archive tests, fuzzing and isolated worker/resource limits remain unverified.

4. **SSRF-safe URL import — IMPLEMENTED / PARTIAL**
   - Public IPv4 validation, pinned connections, redirect checks, robots handling and response/time limits are implemented.
   - Follow-up: IPv6 support or explicit rejection coverage, network-level egress controls and DNS-rebinding/redirect integration tests.

5. **Dependency risk — PASS, ZERO CURRENT AUDIT FINDINGS**
   - Updated Playwright, Vitest and Prisma 6.19.3; pinned Prisma transitive dependency overrides.
   - `npm audit` and `npm audit --omit=dev` both report zero known vulnerabilities; typecheck, tests, migrations and Docker build pass.
   - Keep overrides monitored and review future Prisma dependency changes.

### P1 — Product reliability and workflows

6. **Structured AI output — IMPLEMENTED / LIVE PROVIDERS UNVERIFIED**
   - AI response is validated into canonical Website IR; malformed responses fail explicitly.
   - Missing provider configuration is surfaced in the browser rather than returning demo success.
   - Follow-up: provider contract tests, credentials, rate/cost limits and live acceptance.

7. **Editor engines and conversion — PARTIAL**
   - GrapesJS is mounted in Studio and its changes feed the canonical Website IR; the sandboxed preview and safe HTML export work.
   - GrapesJS/Puck/Craft.js supported-subset round trips and unsupported-node reporting have focused tests.
   - Remaining: mount Puck/Craft.js runtimes, preserve broader style/responsive/source metadata, report all lossy conversions, and test adapter behavior against real engine fixtures.

8. **WordPress workflow — PARTIAL**
   - Connector and theme install/activate; service authentication, native dashboard/history/settings/diagnostics screens, and PHP admin-user uploads permissions pass.
   - Studio publishes a stored project to an idempotent WordPress page using the internal shared-token endpoint; draft is default and publishing is explicit.
   - Complete content/media import, additional native journeys, revisions synchronization, and production credential rotation policy.

9. **Windows deployment and recovery — INSTALL/VERIFY PASS; ISOLATED POSTGRES RESTORE PASS**
   - Installer is repeatable, preserves selected ports, binds published ports to loopback, reuses available compatible images and applies migrations/seeds.
   - Start/stop/verify/repair scripts check process results; backups cover named volumes and omit `.env` secrets; restore targets one explicit volume and requires confirmation.
   - One transient Docker overlay metadata error recovered without a reset; latest install/image reuse, health checks and E2E passed.
   - Follow-up: test the remaining volume types and a clean-machine recovery.

### P2 — Commercial and operational readiness

10. **PayFast and Figma — BLOCKED ON CREDENTIALS**
    - Supply sandbox merchant and OAuth app details; implement/test signed idempotent billing callbacks and scoped token lifecycle.
    - Do not put credentials in source or release archives.

11. **SQLite, POPIA, accessibility and observability — PARTIAL / OPEN**
    - Tenant-scoped SQLite repository adapter and restart/isolation tests exist, but the web runtime still uses PostgreSQL. It relies on Node 24's experimental `node:sqlite` API; production database parity is not claimed.
    - Add data export/deletion/retention evidence, accessibility/keyboard checks, visual baselines, production logging policy and deployment security review.

## External credentials

No external AI, PayFast or Figma credentials were supplied. AI variable names and model settings are now listed in `.env.example`; secret values remain blank for local/secret-manager configuration.

The application currently supports these AI configuration keys through Docker Compose: `AI_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `OLLAMA_BASE_URL` and `OLLAMA_MODEL`. The private `.env` has no AI provider keys or Ollama endpoint, so Compose selects the Ollama default and generation returns an explicit configuration error. Add only the provider settings you intend to use to the private `.env`; do not commit secrets.

The `.env.example` entries `PAYFAST_MODE`, `PAYFAST_MERCHANT_ID`, `PAYFAST_MERCHANT_KEY`, `PAYFAST_PASSPHRASE`, `FIGMA_CLIENT_ID`, `FIGMA_CLIENT_SECRET` and `FIGMA_REDIRECT_URI` are **reserved placeholders only**. No current code reads them; PayFast billing and Figma OAuth/import still require implementation as well as credentials. Do not treat adding keys as enabling either integration.
