# VisualBliss Enterprise Remediation

Baseline: master, audited commit f503319 (short SHA). Revalidate current HEAD before implementation. This is a proposed plan, not executed code. Existing VB-01–VB-12 records must be preserved. NEW paths are proposed; confirm actual paths before editing. Retain npm workspaces unless a separately approved migration is justified.

## Execution protocol

1. Inventory HEAD, working tree, lockfile and existing task tree; record baseline tests.
2. Work on a remediation branch; preserve data and existing features.
3. Apply VB-R21 security gates continuously, then execute dependency-ready packages in order.
4. For each package implement, test, review, record evidence and commit; stop on failed regression.
5. Do not mark blocked provider tests as passed. Do not expose secrets or bypass site access controls.
6. Merge these proposed task records into the existing task tree only after checking IDs and dependencies.

## VB-R01 — Canonical IR v2 and migrations

Priority: P0 | Status: planned | Dependencies: Existing foundation

**Affected paths:**
- `packages/shared/src/website-ir.ts`
- `prisma/schema.prisma`
- `packages/shared/src/editor-adapters.ts`

**Implementation contract:** Add versioned pages, stable IDs, responsive rules, motion, interactions, asset references and opaque passthrough. Migrate v1 without deleting original revisions.

**Acceptance tests:** Migrate v1 fixtures; validate references and unique IDs; round-trip unknown nodes; rollback migration on copied database.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R02 — Isolated Playwright capture worker

Priority: P0 | Status: planned | Dependencies: VB-R01

**Affected paths:**
- `apps/web/lib/safe-crawl.ts`
- `apps/web/app/api/import/url/route.ts`
- `NEW apps/scraper-worker`
- `docker-compose.yml`

**Implementation contract:** Queue capture jobs; enforce robots and authorization, connection-time public IP policy, isolated browser, bounded crawl and resource capture; persist snapshots, computed styles and progress.

**Acceptance tests:** Capture authorized multi-page JS fixture at three widths; deny private IP redirects and rebinding; cancel job; enforce budgets.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R03 — Multi-framework ZIP import

Priority: P0 | Status: planned | Dependencies: VB-R01

**Affected paths:**
- `apps/web/app/api/import/zip/route.ts`
- `packages/shared/src/html-import.ts`
- `NEW packages/importers`

**Implementation contract:** Preserve archive safety; inventory all files, detect frameworks, resolve assets and routes; build only in isolated no-secret environment with explicit approval.

**Acceptance tests:** Import static, React, Next and WordPress fixtures; reject traversal, symlinks and expansion bombs; report unsupported server behavior.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R04 — Design intelligence compiler

Priority: P0 | Status: planned | Dependencies: VB-R01, VB-R02, VB-R03

**Affected paths:**
- `packages/shared/src/html-import.ts`
- `NEW packages/design-intelligence`

**Implementation contract:** Compile DOM, CSS AST, observed computed styles, tokens, reusable components and provenance into IR; distinguish observed and inferred behavior.

**Acceptance tests:** Golden fixtures for cascade, nested media, pseudo-elements and tokens; compare screenshots and report unsupported features.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R05 — Multi-page website architecture

Priority: P0 | Status: planned | Dependencies: VB-R01

**Affected paths:**
- `apps/web/app/page.tsx`
- `packages/shared/src/website-ir.ts`
- `apps/web/lib/project-service.ts`

**Implementation contract:** Add page CRUD, route uniqueness, navigation, shared layouts, SEO and page selection; persist atomically.

**Acceptance tests:** Create three pages; navigate preview; reload and rollback; reject duplicate routes and cross-tenant access.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R06 — Four live editing engines

Priority: P0 | Status: planned | Dependencies: VB-R01, VB-R05

**Affected paths:**
- `apps/web/app/GrapesEditor.tsx`
- `packages/shared/src/editor-adapters.ts`
- `NEW apps/web/components/editors`

**Implementation contract:** Mount Puck, Craft.js and freeform iframe alongside GrapesJS; common selection and patch contract; preserve opaque data and report losses before conversion.

**Acceptance tests:** Edit same fixture in each engine; switch engines; preserve unsupported nodes, IDs and assets; undo/redo and reload.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R07 — Advanced visual inspector

Priority: P0 | Status: planned | Dependencies: VB-R06

**Affected paths:**
- `apps/web/app/page.tsx`
- `NEW apps/web/components/inspector`

**Implementation contract:** Implement layout, typography, spacing, colors, responsive overrides, accessibility and interactions using validated IR patches.

**Acceptance tests:** Change each property; verify preview, persistence, keyboard operation and breakpoint isolation.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R08 — Functional motion studio

Priority: P0 | Status: planned | Dependencies: VB-R06, VB-R07

**Affected paths:**
- `apps/web/app/page.tsx`
- `NEW packages/motion`
- `NEW apps/web/components/motion`

**Implementation contract:** Replace decorative timeline with keyframes, easing, triggers, playback, GSAP/ScrollTrigger and reduced-motion support.

**Acceptance tests:** Scrub and replay timeline; save/reload; verify scroll triggers and reduced motion; export animation fixture.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R09 — Complete export compilers

Priority: P0 | Status: planned | Dependencies: VB-R04, VB-R05, VB-R06, VB-R07, VB-R08

**Affected paths:**
- `apps/web/app/api/exports/[format]/route.ts`
- `packages/shared/src/html-render.ts`
- `NEW packages/exporters`

**Implementation contract:** Produce ZIPs with pages, assets, styles, scripts and manifests; native React components, Next routes, installable WordPress theme; report unsupported features.

**Acceptance tests:** Unpack offline HTML; install/build React and Next; activate theme in clean WordPress; verify links, assets and visual parity.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R10 — Asset Vault

Priority: P1 | Status: planned | Dependencies: VB-R02, VB-R03, VB-R04

**Affected paths:**
- `apps/web/app/api/assets/route.ts`
- `prisma/schema.prisma`
- `NEW apps/web/components/assets`

**Implementation contract:** Add project references, metadata, provenance, supported media validation, storage abstraction, search, deletion and selected/all ZIP export.

**Acceptance tests:** Upload supported formats; verify signatures, deduplication, tenant isolation, dependency-aware deletion and offline export.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R11 — Adaptive creation wizard

Priority: P1 | Status: planned | Dependencies: VB-R02, VB-R03, VB-R04, VB-R05, VB-R06

**Affected paths:**
- `apps/web/app/page.tsx`
- `NEW apps/web/components/wizard`

**Implementation contract:** Implement resumable AI, URL, ZIP, manual and design branches; progress, errors, cancellation and project creation; design branch gated until R15.

**Acceptance tests:** Complete each enabled branch; resume after reload; cancel safely; verify no fake success.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R12 — AI agent orchestration

Priority: P1 | Status: planned | Dependencies: VB-R01, VB-R11

**Affected paths:**
- `apps/web/app/api/ai/generate/route.ts`
- `NEW packages/agents`

**Implementation contract:** Add coordinator, specialist tasks, validated IR patches, approval, streaming progress, cost limits and revision history.

**Acceptance tests:** Mock provider contract tests; reject invalid patches; cancel and resume; live provider acceptance with credentials.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R13 — Template and component libraries

Priority: P1 | Status: planned | Dependencies: VB-R04, VB-R06

**Affected paths:**
- `apps/web/app/page.tsx`
- `NEW packages/library`

**Implementation contract:** Persist searchable reusable templates, sections, variants and component definitions; insert with remapped IDs and dependencies.

**Acceptance tests:** Create, save, search and insert reusable component across pages; verify assets and revisions.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R14 — Framework integration registry

Priority: P1 | Status: planned | Dependencies: VB-R08, VB-R09

**Affected paths:**
- `NEW packages/integrations`
- `apps/web/app/page.tsx`

**Implementation contract:** Register versioned adapters with capabilities, dependencies, compatibility checks, configuration and export hooks; no arbitrary script injection.

**Acceptance tests:** Enable representative CSS, motion and 3D adapters; reject conflicts; build exported fixture for each supported adapter.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R15 — Figma and design import

Priority: P1 | Status: planned | Dependencies: VB-R04, VB-R10

**Affected paths:**
- `NEW apps/web/app/api/integrations/figma`
- `NEW packages/importers/figma`

**Implementation contract:** Implement scoped OAuth, secure token lifecycle, supported design-node mapping, asset import and loss report; wire wizard branch.

**Acceptance tests:** Mock OAuth and design fixtures; revoke tokens; verify mapping; live acceptance requires authorized credentials.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R16 — Independent desktop runtime

Priority: P1 | Status: planned | Dependencies: VB-R02, VB-R03, VB-R04, VB-R05, VB-R06, VB-R07, VB-R08, VB-R09, VB-R10

**Affected paths:**
- `apps/desktop/src/main.ts`
- `apps/desktop/package.json`
- `packages/shared/src/sqlite-repository.node.ts`

**Implementation contract:** Bundle local runtime, SQLite repository selection, local capture, secure IPC and secret storage; package Windows installer.

**Acceptance tests:** Install on clean Windows VM without Docker; create/edit/export offline; restart and recover; verify IPC isolation.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R17 — Native WordPress administration

Priority: P1 | Status: planned | Dependencies: VB-R06, VB-R09

**Affected paths:**
- `wordpress/plugins/visualbliss-connector/visualbliss-connector.php`
- `wordpress/themes/visualbliss`

**Implementation contract:** Connect admin screens to real workflows with scoped authentication, capability checks and clear feature status.

**Acceptance tests:** Exercise each admin screen with admin/editor roles; verify nonce checks and no dead controls.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R18 — WordPress bidirectional sync

Priority: P1 | Status: planned | Dependencies: VB-R10, VB-R17

**Affected paths:**
- `apps/web/app/api/projects/[projectId]/publish/route.ts`
- `wordpress/plugins/visualbliss-connector/visualbliss-connector.php`

**Implementation contract:** Import content/media, maintain remote IDs and revision mappings, preview diffs and resolve conflicts; idempotent sync.

**Acceptance tests:** Import, edit, publish and reimport; verify media, conflicts, tenant boundaries and retries.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R19 — SaaS subscriptions and PayFast

Priority: P2 | Status: planned | Dependencies: Existing foundation

**Affected paths:**
- `prisma/schema.prisma`
- `NEW apps/web/app/api/billing`

**Implementation contract:** Implement plans, entitlements, quotas, signed and validated payment notifications, idempotency and subscription lifecycle.

**Acceptance tests:** Sandbox payment, duplicate callback, invalid signature, cancellation and quota enforcement; live credentials required.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R20 — POPIA operational workflows

Priority: P2 | Status: planned | Dependencies: VB-R10, VB-R19

**Affected paths:**
- `prisma/schema.prisma`
- `NEW apps/web/app/api/privacy`

**Implementation contract:** Implement authorized data access/export, correction, deletion, retention and audit policies; document legal retention exceptions.

**Acceptance tests:** Exercise export and deletion across DB/storage; verify authorization, retention exceptions and audit evidence.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R21 — Security and production hardening

Priority: P0 | Status: planned | Dependencies: Existing foundation

**Affected paths:**
- `docker-compose.yml`
- `apps/web/lib/auth.ts`
- `apps/web/lib/safe-crawl.ts`
- `scripts/windows`
- `NEW deployment configuration`

**Implementation contract:** Continuous threat modeling, egress isolation, TLS, secrets, role matrix, quotas, audit and recovery; gate each new surface.

**Acceptance tests:** Adversarial SSRF/ZIP tests; tenant isolation; secret scan; TLS deployment; restore all volumes; independent review.

**Evidence:** exact commit, test logs, changed files and limitations.

## VB-R22 — Complete QA and release packaging

Priority: P0 | Status: planned | Dependencies: VB-R01, VB-R02, VB-R03, VB-R04, VB-R05, VB-R06, VB-R07, VB-R08, VB-R09, VB-R10, VB-R11, VB-R12, VB-R13, VB-R14, VB-R15, VB-R16, VB-R17, VB-R18, VB-R19, VB-R20, VB-R21

**Affected paths:**
- `tests/`
- `scripts/windows/`
- `docs/VERIFICATION-EVIDENCE.md`
- `tasktree.json`
- `NEW CI workflow`

**Implementation contract:** Automate build, lint, typecheck, unit, integration, E2E, accessibility, visual regression, performance and clean-machine installation; publish checksummed artifacts.

**Acceptance tests:** All mandatory tests pass at exact commit; no open critical defects; actual CI logs, artifacts, restore evidence and acceptance signoff.

**Evidence:** exact commit, test logs, changed files and limitations.

## Release gate

All 22 packages must pass their acceptance tests. External AI, Figma and PayFast credentials, clean Windows environment and independent security review remain prerequisites for full acceptance. Set measurable visual/performance budgets with owner approval before running those gates. No repository changes or runtime tests were performed in producing this plan.
