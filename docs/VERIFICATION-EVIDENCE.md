# Verification Evidence

Evidence from the current VisualBliss workspace and Docker deployment.

## Code and dependency gates

| Command | Result |
|---|---|
| `npm install` | PASS, executed by the installer |
| `npm install --dry-run --ignore-scripts` | PASS, standard peer resolution |
| `npm audit` | PASS, 0 vulnerabilities |
| `npm audit --omit=dev` | PASS, 0 vulnerabilities |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm test` | PASS, 6 files and 23 tests |
| `npm run build` | PASS, Next.js 16 production build |
| `npm run electron:build` | PASS |

Vitest emits a non-fatal warning that the current config loader will change in a future Vite major version.

## Browser and API acceptance

- `npm run test:e2e`: 1 authenticated Playwright scenario passed through the `127.0.0.1` origin before the final root-style preservation adapter update. After that update, unit tests/typecheck/lint and a fresh production build passed, and the latest image was redeployed with all health/HTTP checks passing; the side-effecting WordPress E2E was not repeated.
- Browser acceptance loaded the real GrapesJS editor, switched to sandboxed responsive preview, exported safe HTML, and published/re-published a WordPress draft idempotently; the test-created draft was deleted afterward.
- Verified login/session cookie; anonymous API rejection despite `X-Tenant-ID`; project create/update; immutable revisions and rollback.
- Verified PNG upload/read, `private, no-store` response policy, and 404 for WordPress-tenant reads of demo-tenant project/assets.
- Verified a WordPress service token creates content only in its mapped tenant, despite a forged `X-Tenant-ID`.
- Verified the unconfigured Ollama path returns a clear configuration error rather than success-shaped generated output.
- Unit tests verify request bodies at the byte limit are accepted and oversized streams are rejected.
- Unit tests cover supported-subset GrapesJS/Puck/Craft.js round-trips, unsupported-node reports, HTML export escaping/URL/CSS filtering, WordPress publish authorization/audit behavior, HTML size/structure limits, and SQLite persistence/reopen tenant isolation.
- Latest scenario also verified logout clears the session and bounded multipart upload behavior.
- Reproduced the reported 403 by sending the configured login flow from the `127.0.0.1` alias; after the fix, full authenticated E2E passed from `http://127.0.0.1:2052`.

## Docker and WordPress

- `docker compose --env-file .env config --quiet`: PASS.
- `docker compose --env-file .env config --quiet`: PASS after AI model-variable pass-through was added.
- Windows installer: PASS; most recent rerun retained assignments, reused all five compatible local base images, rebuilt Studio, seeded, and reported no pending migrations.
- Applied `20261207010000_login_attempt_limits`; both migrations are recorded as applied.
- `VERIFY-VISUALBLISS.ps1`: PASS. PostgreSQL, Redis, Studio, WordPress database and WordPress all reported healthy; Studio/API/WordPress/admin HTTP checks returned 200.
- A verification run after that rebuild again passed all five container-health checks and all four HTTP checks (Studio health, API health, WordPress home and WordPress admin).
- WordPress connector and theme activation: PASS via WP-CLI.
- WordPress admin POST login: session cookie established.
- PHP 8.3 `php -l`: PASS for connector and both theme PHP files.
- WordPress uploads write test: PASS as `www-data`; the temporary test file was removed.
- PowerShell parser: PASS for all `scripts/windows/*.ps1`.
- The WordPress REST URL uses the `index.php?rest_route=...` form because this install uses plain permalinks. Internal bearer-authenticated draft creation and idempotent update passed; the diagnostic page was removed.

## Transient Docker issue and recovery

- One installer attempt failed with `commit failed: write ... overlayfs/metadata.db: read-only file system`; Docker temporarily became unavailable.
- Docker later recovered without a reset. The installer completed successfully. After the final code update, the latest image was rebuilt/redeployed, all five services became healthy, and all four HTTP checks passed. The full WordPress-publishing E2E result predates only the final root-style preservation change.

## Release packaging

- `PACKAGE-VISUALBLISS.ps1`: PASS; generated enterprise, connector and theme ZIPs plus `SHA256SUMS.txt`.
- All ZIP entries were decompressed for integrity checking. Verified no `.env`, `node_modules` or `.next` paths were included.

## Backup and restore drill

- `BACKUP-VISUALBLISS.ps1`: PASS; all five named volumes were snapshotted while services were stopped and restarted by the script.
- `RESTORE-VISUALBLISS.ps1`: PASS for PostgreSQL into a newly created, unique `visualbliss-enterprise_restore-drill-*` volume. The isolated restored cluster started with Docker `--network none`; `pg_isready` succeeded and the restored tenant table contained rows.
- The temporary test volume/container and backup directory were removed. No live data volume was overwritten. Restore of the other four volumes and clean-machine recovery remain unverified.

## Explicitly unverified

- Restore of volumes other than PostgreSQL and clean-machine recovery.
- Live AI provider calls, PayFast sandbox/webhooks and Figma OAuth/import; required credentials were not supplied.
- The private `.env` currently has no AI provider credentials or Ollama endpoint; Compose defaults to Ollama and generation fails explicitly until configured. PayFast/Figma entries in `.env.example` are reserved and currently unused.
- Full accessibility, visual-regression, production network-egress and independent security-review gates.
- SQLite persistence is unit-tested with Node 24's experimental `node:sqlite` API but is not integrated into the web application's PostgreSQL runtime.
- Remaining product gaps listed in `SWOT-GAP-REMEDIATION.md`.
