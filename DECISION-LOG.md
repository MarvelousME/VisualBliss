# Decision Log

## Baseline Architectural Decisions (Preserved)
1. Website IR is the canonical format; provider output is validated before persistence or export.
2. Tenant identity comes from a signed user session resolved against persisted user records. Public `X-Tenant-ID` is ignored for identity.
3. WordPress integration uses a dedicated bearer service token mapped server-side to the WordPress tenant.
4. Browser cookie mutations require the explicitly configured `VISUALBLISS_APP_ORIGIN`; only same-scheme/same-port localhost, IPv4 loopback and IPv6 loopback aliases are additionally accepted.
5. Uploaded assets are tenant-scoped, content-addressed, stored on a named volume, and served with `private, no-store`.
6. URL import enforces validated public IP resolution, redirects/robots checks, and response/time limits.
7. ZIP import is streamed and bounded; imported content is parsed/sanitized rather than executed or extracted into an application path.
8. PostgreSQL is the primary multi-tenant server database; Redis is isolated to the Compose network.
9. Published Docker ports bind to loopback by default. Remote use requires an intentional TLS reverse proxy boundary.
10. Backups exclude `.env` secrets. Restore replaces only a selected known volume and requires explicit PowerShell confirmation.
11. External service credentials are deployment configuration, never source-controlled or bundled into release archives.
12. WordPress publishing uses the server-side service token, updates pages by `_visualbliss_project_id`, and defaults to draft.

## Remediation Architectural Decisions (`VB-R01`–`VB-R22`)
13. **Canonical IR v2.0 with Lossless Opaque Passthrough (`VB-R01`)**: Upgraded IR to v2.0 with atomic validated patch operations and `opaque` node payloads so unsupported editor/design constructs round-trip without silent data loss while remaining backward-compatible with v1.0 revisions.
14. **Egress-Isolated Playwright Capture Worker (`VB-R02`)**: Isolated live URL rendering into `apps/scraper-worker` (`cap_drop: ALL`, `no-new-privileges`, dedicated `scraper-bridge` + `scraper-egress` Compose networks) with IPv4/IPv6 private-range rejection and DNS rebinding pinning.
15. **Secret-Stripped Isolated Framework Builds (`VB-R03`)**: ZIP framework builds strip all host secrets from process environments and execute with `--ignore-scripts` so untrusted archives cannot exfiltrate credentials.
16. **Stylesheet-First Responsive Rendering (`VB-R04`, `VB-R07`)**: Full HTML page rendering (`renderPageHtml`) emits base styles in `<style>` so `@media` breakpoint rules override cleanly without inline-style specificity conflicts, while standalone WordPress markup retains safe inline styles for `wp_kses_post` compatibility.
17. **Four Live Editing Engines Under Shared Contract (`VB-R06`)**: Mounted GrapesJS, Puck, Craft.js, and Freeform canvas editors under `EditorContract.ts` with pre-conversion loss reporting whenever switching editors.
18. **Zero-`dangerouslySetInnerHTML` Native Code Export (`VB-R09`)**: React and Next.js exporters emit native JSX/TSX component trees verified via TypeScript transpilation rather than wrapping raw HTML strings; static HTML ZIP exports bundle offline assets, styles, scripts, and a CSP permitting `file:` + `'self'`.
19. **AES-256-GCM Encryption at Rest for External OAuth & Desktop Secrets (`VB-R15`, `VB-R16`)**: Figma OAuth tokens (`IntegrationToken`) and Electron desktop secrets (`DesktopSecretStore`) are encrypted with authenticated AES-256-GCM; Electron enforces `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and a per-launch loopback bearer token.
20. **Docker-Free Desktop Offline Runtime (`VB-R16`)**: Embedded `local-runtime.ts` backed by `SqliteWebsiteRepository` allows full offline create/edit/export/restart workflows on Windows without Docker.
21. **Conflict-Safe WordPress Bidirectional Sync (`VB-R18`)**: Tracked remote post IDs, SHA-256 content hashes, and media maps in `WordPressSyncMapping`, returning `HTTP 409` with explicit diff preview on concurrent edits rather than silently overwriting content.
22. **POPIA Statutory Retention Separation (`VB-R20`)**: Deletion workflows erase user projects/assets across PostgreSQL and object storage while preserving legally required billing/audit records with an immutable `PrivacyRequest` trail.
23. **Production TLS Overlay & Automated Secret Scanning (`VB-R21`, `VB-R22`)**: Added non-root `apps/web/Dockerfile` copying all 9 workspace manifests, `deploy/nginx/visualbliss-tls.conf` (TLS 1.2/1.3 + HSTS + rate limits), `deploy/docker-compose.prod.yml` (`internal: true` backend networks), `scripts/security/secret-scan.mjs`, SHA-256 multi-volume backup/restore drill scripts, and GitHub Actions CI (`.github/workflows/ci.yml`).
