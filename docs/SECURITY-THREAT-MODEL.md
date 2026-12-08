# VisualBliss Enterprise — Security Threat Model & Hardening Baseline

## 1. Security Architecture Overview

VisualBliss Enterprise enforces defense-in-depth across its web studio (`apps/web`), isolated Playwright capture worker (`apps/scraper-worker`), desktop runtime (`apps/desktop`), WordPress connector (`wordpress/plugins/visualbliss-connector`), and database/storage tiers.

## 2. STRIDE Threat Matrix Across Attack Surfaces

| Surface | Primary Threats | Implemented Controls | Verification |
| --- | --- | --- | --- |
| **Authentication & Sessions** (`apps/web/lib/auth.ts`) | Session forgery, CSRF, privilege escalation, token replay | HMAC-SHA256 signed cookies (`vb_session`), `timingSafeEqual` verification, strict `sameOriginForCookieMutation` origin check, constant-time WordPress service token comparison, minimum 32-byte `AUTH_SECRET` requirement | `tests/security-hardening.test.ts`, `tests/auth-and-isolation.test.ts` |
| **Multi-Tenant Data Isolation** (`Prisma` + `apps/web/lib/project-service.ts`) | IDOR / cross-tenant reads or writes | Every query scoped to `principal.tenantId`; cross-tenant project/page/asset/sync requests return `404` | `tests/auth-and-isolation.test.ts`, `tests/wordpress-bidirectional-sync.test.ts`, `tests/asset-vault.test.ts` |
| **Live URL Capture** (`apps/scraper-worker`, `apps/web/lib/safe-crawl.ts`) | SSRF, cloud metadata exfiltration (`169.254.169.254`), IPv6 bypass, DNS rebinding, resource exhaustion | Egress-isolated `scraper-worker` container (`cap_drop: ALL`, `no-new-privileges`, `scraper-bridge` internal network), IPv4/IPv6 private-range rejection, DNS pinning & rebinding detection, strict HTTP/HTTPS port & scheme checks, byte/page/time capture budgets | `tests/security-hardening.test.ts`, `tests/scraper-worker.test.ts`, `tests/safe-crawl.test.ts` |
| **ZIP & Framework Import** (`packages/importers`) | Zip Slip path traversal, symlink escape, zip bombs, encrypted archive bypass, build-time secret exfiltration | Streaming inspection (`zip-safety.ts`) rejecting `..`, absolute paths, symlinks, encrypted flags, duplicate entries, ratio/size bombs; `isolated-build.ts` strips all host secrets (`DATABASE_URL`, `AUTH_SECRET`, API keys, tokens) and runs with `--ignore-scripts` | `tests/zip-importers.test.ts`, `tests/security-hardening.test.ts` |
| **Visual Editors & Exports** (`packages/shared`, `packages/exporters`, `packages/integrations`) | Stored XSS, unsafe HTML/script injection, untrusted framework CDN injection | Schema-validated IR patches (`ir-patches.ts`), opaque node passthrough without unsanitized execution, `safeUrl()` protocol filtering, CSP headers in `next.config.ts` and static HTML exports, versioned adapter registry rejecting arbitrary `<script>` tags | `tests/website-ir.test.ts`, `tests/exporters.test.ts`, `tests/integrations.test.ts` |
| **Figma OAuth & Desktop Secrets** (`apps/web/lib/token-crypto.ts`, `apps/desktop/src/local-runtime.ts`) | Token theft at rest, OAuth CSRF, Electron renderer RCE | AES-256-GCM authenticated encryption at rest, signed OAuth state parameter, explicit revocation endpoint, Electron `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, allowlisted preload IPC bridge, per-launch ephemeral loopback bearer token | `tests/figma-import.test.ts`, `tests/desktop-runtime.test.ts` |
| **WordPress Connector & Sync** (`visualbliss-connector.php`, `apps/web/lib/wordpress-sync.ts`) | Unauthorized WP admin actions, CSRF, content injection, silent overwrite | Granular WordPress capabilities (`manage_options`, `edit_posts`, `upload_files`, `publish_pages`), `wp_verify_nonce` on all settings/AJAX/REST calls, constant-time bearer auth, `wp_kses_post` sanitization, SHA-256 conflict detection (`HTTP 409`) | `tests/wordpress-connector.test.ts`, `tests/wordpress-bidirectional-sync.test.ts` |
| **Billing & PayFast Webhooks** (`apps/web/lib/payfast.ts`, `/api/billing/*`) | Spoofed ITN callbacks, replay attacks, quota bypass | MD5 signature verification with `timingSafeEqual`, server-to-server PayFast ITN validation, unique `PaymentWebhookEvent` idempotency guard, plan quota enforcement | `tests/billing-payfast.test.ts` |
| **POPIA Privacy Operations** (`/api/privacy/*`) | Unauthorized data export or erasure, violation of statutory retention | Authenticated principal scoping, ADMIN requirement for tenant-wide actions, asset storage + DB deletion with documented statutory billing/audit retention exceptions and immutable `PrivacyRequest` audit records | `tests/popia-privacy.test.ts` |

## 3. RBAC Role Matrix

| Capability / Endpoint | Unauthenticated | `VIEWER` | `EDITOR` | `ADMIN` | `WORDPRESS_SERVICE` |
| --- | :---: | :---: | :---: | :---: | :---: |
| `GET /api/health` | Allow | Allow | Allow | Allow | Allow |
| `GET /api/projects`, `GET /api/projects/[id]` | 401 | Tenant Read | Tenant Read | Tenant Read | WP Tenant Read |
| `POST/PATCH /api/projects/*`, `/pages/*` | 401 | 403 | Allow (CSRF checked) | Allow (CSRF checked) | WP Tenant Allow |
| `DELETE /api/projects/[id]` | 401 | 403 | 403 | Allow (CSRF checked) | 403 |
| `POST /api/import/url`, `POST /api/import/zip` | 401 | 403 | Allow (CSRF checked) | Allow (CSRF checked) | 403 |
| `GET/POST /api/assets`, `DELETE /api/assets/[id]` | 401 | Read only (403 on write/delete) | Read/Write/Delete | Read/Write/Delete | WP Tenant Read/Write |
| `POST /api/projects/[id]/sync/wordpress` | 401 | 403 | Allow (CSRF checked) | Allow (CSRF checked) | WP Tenant Allow |
| `GET/POST /api/integrations/figma/*` | 401 | 403 | Allow (CSRF checked) | Allow (CSRF checked) | 403 |
| `GET/POST/DELETE /api/billing/subscription` | 401 | Read only (403 on mutate) | Read only (403 on mutate) | Full Billing Control | 403 |
| `POST /api/billing/payfast/itn` | Signed PayFast ITN only | N/A | N/A | N/A | N/A |
| `GET /api/privacy/export`, `PATCH /api/privacy/correction`, `POST /api/privacy/deletion` | 401 | Self only | Self only | Self + Tenant Admin | 403 |

## 4. Production Deployment & Secret Hygiene

1. **TLS Termination**: Deploy with `deploy/docker-compose.prod.yml` and `deploy/nginx/visualbliss-tls.conf` enforcing TLS 1.2/1.3, HSTS (`max-age=63072000; includeSubDomains; preload`), and per-route rate limits.
2. **Non-Root Containers & Network Isolation**: `apps/web/Dockerfile` runs as non-root `node` user; `deploy/docker-compose.prod.yml` sets `cap_drop: [ALL]`, `no-new-privileges:true`, read-only root filesystems, and isolates `postgres`/`redis`/`wordpress-db` on an `internal: true` Docker network.
3. **Secret Scanning**: Run `node scripts/security/secret-scan.mjs` in CI and before every release. `.env` files are git-ignored and excluded from backup archives.
4. **Backup & Restore Verification**: Run `scripts/windows/BACKUP-VISUALBLISS.ps1` (emitting SHA-256 verified manifests across all 5 Docker volumes) and periodically validate with `scripts/windows/RESTORE-DRILL-ALL-VOLUMES.ps1`.

## 5. External Security Prerequisites (Not Automated Locally)

- Independent external penetration test / third-party security review of the production deployment.
- Live TLS certificate provisioning (ACME / enterprise PKI) and live multi-volume Docker restore drill on a provisioned Docker host.
