# Architecture

## Monorepo Applications & Packages

### Applications (`apps/`)
- `apps/web`: Next.js 16.5 Studio (Turbopack) and authenticated API (29 routes covering auth, projects, multi-page CRUD, revisions, Asset Vault, URL/ZIP imports, ZIP exports, AI agents, component library, Figma OAuth/import, WordPress publish & bidirectional sync, PayFast subscriptions, and POPIA privacy workflows).
- `apps/scraper-worker`: Isolated Playwright Chromium capture microservice (`Dockerfile` with `cap_drop: ALL`, `no-new-privileges`, egress-isolated Compose network) enforcing IPv4/IPv6/DNS-rebinding SSRF policy, robots.txt, multi-width layout extraction, and capture budgets.
- `apps/desktop`: Independent Docker-free Electron desktop runtime (`local-runtime.ts`, allowlisted `preload.ts` contextBridge, `DesktopSecretStore` with AES-256-GCM encryption, and embedded `SqliteWebsiteRepository`).

### Workspace Libraries (`packages/`)
- `packages/shared`: Canonical Website IR v2.0 (`website-ir.ts`), atomic validated patch engine (`ir-patches.ts`), multi-page helpers (`pages.ts`), lossless opaque-preserving editor adapters (`editor-adapters.ts`), safe v2 HTML/CSS renderer (`html-render.ts`), HTML importer (`html-import.ts`), and `SqliteWebsiteRepository` (`sqlite-repository.node.ts`).
- `packages/importers`: Streaming safe ZIP extractor (`zip-safety.ts`), framework detector (`framework-detector.ts`), secret-stripped isolated build runner (`isolated-build.ts`), ZIP importer (`zip-importer.ts`), and Figma design-node IR mapper (`figma.ts`).
- `packages/design-intelligence`: CSS AST parser, cascade/nested `@media` resolver, design token extractor, component detector, and full-fidelity IR compiler.
- `packages/motion`: Motion timeline compiler emitting GSAP/ScrollTrigger bindings, zero-dependency offline WAAPI runtime, and `prefers-reduced-motion` policies.
- `packages/exporters`: Complete ZIP export compilers for offline static HTML, native React + Vite TypeScript (zero `dangerouslySetInnerHTML`), Next.js App Router, and installable WordPress themes.
- `packages/agents`: Specialist AI agent orchestrator with structured JSON/IR patch validation, user approval flow, and tenant token/cost limits.
- `packages/library`: Searchable template and reusable component library with ID remapping and variant preservation across pages.
- `packages/integrations`: Versioned framework integration registry (Tailwind, Bootstrap, GSAP, Framer Motion, Three.js) with conflict checks and anti-script-injection validation.

### WordPress Integration (`wordpress/`)
- `wordpress/plugins/visualbliss-connector/visualbliss-connector.php` (v2.0.0): 13 native admin screens connected to live Studio/WP workflows with granular capabilities (`manage_options`, `edit_posts`, `upload_files`, `publish_pages`), REST/AJAX/settings nonces, and constant-time service-token authentication.
- `wordpress/themes/visualbliss`: Active WordPress theme with registered menus and enqueued stylesheets.

## Data & Persistence

- **Server Runtime**: PostgreSQL via Prisma (`prisma/schema.prisma`) with additive migrations and rollback scripts (`prisma/migrations/20261208000000`–`20261208070000`) covering Projects/Revisions, `CaptureJob`, `Asset`/`ProjectAssetLink`, `LibraryItem`, `IntegrationToken` (AES-256-GCM), `WordPressSyncMapping`, `Subscription`/`PaymentWebhookEvent`, and `PrivacyRequest`.
- **Desktop Offline Runtime**: Embedded `SqliteWebsiteRepository` (`node:sqlite`) providing full offline project/page/revision persistence without Docker.

## Four Live Editing Engines

`apps/web/components/editors/EditorWorkspace.tsx` mounts four live editing hosts sharing the canonical IR v2.0 contract (`EditorContract.ts`) with pre-conversion loss reporting and opaque node preservation:
1. **GrapesJS** (`GrapesEditor.tsx`)
2. **Puck** (`PuckEditorHost.tsx`)
3. **Craft.js** (`CraftEditorHost.tsx`)
4. **Freeform Canvas** (`FreeformEditorHost.tsx`)

Paired with `PageManager.tsx` (multi-page navigation/SEO), `VisualInspector.tsx` (3-breakpoint responsive styles, typography, accessibility, interactions), `MotionStudio.tsx` (keyframe timeline & ScrollTrigger), `AssetVaultDrawer.tsx`, `LibraryDrawer.tsx`, `IntegrationsDrawer.tsx`, and `CreationWizard.tsx`.

## Security & Production Deployment

- See [docs/SECURITY-THREAT-MODEL.md](./docs/SECURITY-THREAT-MODEL.md) for the complete STRIDE threat model and RBAC role matrix.
- Production deployment uses hardened non-root `apps/web/Dockerfile`, `deploy/nginx/visualbliss-tls.conf` (TLS 1.2/1.3, HSTS, rate limits), `deploy/docker-compose.prod.yml` (`cap_drop: ALL`, `no-new-privileges`, `internal: true` data networks, egress-isolated `scraper-worker`), automated secret scanning (`scripts/security/secret-scan.mjs`), and SHA-256 multi-volume backup/restore scripts (`scripts/windows/BACKUP-VISUALBLISS.ps1`, `scripts/windows/RESTORE-DRILL-ALL-VOLUMES.ps1`).
