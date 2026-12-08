# VisualBliss Enterprise Task Tree

Preserves prior baseline tasks (`VB-01`–`VB-12`) and records all 22 remediation work packages (`VB-R01`–`VB-R22`) executed on `remediation/enterprise-completion`.

## Remediation Work Packages (`VB-R01`–`VB-R22`)

| ID | Title | Status | Commit | Tests & Evidence |
|---|---|---|---|---|
| VB-R01 | Canonical Website IR v2 | implemented | `cbc412c` | `tests/website-ir.test.ts` (8 tests): v2 schema, atomic patches, opaque passthrough, Prisma/SQLite migration + rollback |
| VB-R02 | Isolated live URL capture | implemented | `c052f4d` | `tests/scraper-worker.test.ts` (4 tests, Chromium): isolated Playwright worker, IPv4/IPv6/DNS-rebinding policy, `CaptureJob` queue |
| VB-R03 | Multi-framework ZIP import | implemented | `fb3daf8` | `tests/zip-importers.test.ts` (6 tests): static/React/Next/WP import, traversal/symlink/encrypted/duplicate/bomb rejection, isolated build |
| VB-R04 | Design intelligence compiler | implemented | `3773111` | `tests/design-intelligence.test.ts` (3 tests, Chromium): CSS AST, cascade, nested `@media`, tokens, components, visual parity |
| VB-R05 | Multi-page website architecture | implemented | `58d7a6e` | `tests/multi-page.test.ts` (2 tests): Pages API, shared layouts, navigation, SEO, `PageManager.tsx` |
| VB-R06 | Four live editing engines | implemented | `bc49697` | `tests/editors-four-engines.test.ts` (1 test): GrapesJS, Puck, Craft.js, Freeform hosts + pre-conversion loss report |
| VB-R07 | Advanced visual inspector | implemented | `5e39548` | `tests/visual-inspector.test.ts` (1 test, Chromium): layout, typography, spacing, tokens, 3-breakpoint isolation, A11y, interactions |
| VB-R08 | Functional Motion Studio | implemented | `74c1bdc` | `tests/motion-studio.test.ts` (2 tests, Chromium): GSAP ScrollTrigger, offline WAAPI runtime, `prefers-reduced-motion` |
| VB-R09 | Complete export compilers | implemented | `40a9995` | `tests/exporters.test.ts` (4 tests, Chromium): offline HTML ZIP, native React TSX (zero `dangerouslySetInnerHTML`), Next.js, WP theme |
| VB-R10 | Asset Vault completion | implemented | `532ddf2` | `tests/asset-vault.test.ts` (3 tests): storage abstraction, media signatures, dependency-aware deletion, ZIP export |
| VB-R11 | Adaptive creation wizard | implemented | `564d8ed` | `tests/creation-wizard.test.ts` (3 tests): resumable state, cancellation, Figma gating |
| VB-R12 | AI agent orchestration | implemented-live-unverified | `8ef2501` | `tests/ai-agents.test.ts` (3 tests); external blocker: live AI provider credentials not supplied |
| VB-R13 | Template and component libraries | implemented | `a2e2f72` | `tests/library.test.ts` (1 test): searchable catalog, ID remapping, `LibraryItem` Prisma model & drawer |
| VB-R14 | Framework integration registry | implemented | `0fc008c` | `tests/integrations.test.ts` (1 test): Tailwind/Bootstrap/GSAP/Framer Motion/Three.js adapters, conflict & script-injection checks |
| VB-R15 | Figma and design import | implemented-live-unverified | `9dfb199` | `tests/figma-import.test.ts` (2 tests); external blocker: live Figma OAuth credentials not supplied |
| VB-R16 | Independent desktop runtime | implemented-vm-unverified | `b18f51d` | `tests/desktop-runtime.test.ts` (1 test) + `electron:build`; external blocker: clean Windows VM required for installer test |
| VB-R17 | Native WordPress administration | implemented | `e14a96b` | `tests/wordpress-connector.test.ts` (1 test): 13 live screens, role capabilities, nonces, zero dead controls |
| VB-R18 | WordPress bidirectional sync | implemented | `ed37458` | `tests/wordpress-bidirectional-sync.test.ts` (2 tests) + `tests/wordpress-publish-api.test.ts` (3 tests): media, diff, 409 conflict resolution |
| VB-R19 | SaaS subscriptions and PayFast | implemented-live-unverified | `61411ba` | `tests/billing-payfast.test.ts` (1 test); external blocker: live/sandbox PayFast credentials not supplied |
| VB-R20 | POPIA operational workflows | implemented | `86199aa` | `tests/popia-privacy.test.ts` (1 test): export, correction, DB+storage deletion, retention exceptions & `PrivacyRequest` audit |
| VB-R21 | Security and production hardening | implemented-review-pending | `edc763a` | `tests/security-hardening.test.ts` (5 tests), secret scan (0 findings), TLS/Compose hardening, restore drill script; external blocker: third-party security review & live TLS/Docker host |
| VB-R22 | Complete QA and release packaging | implemented-external-gates-pending | HEAD | `.github/workflows/ci.yml`, `tests/qa-accessibility-performance.test.ts` (2 tests), full 27-file/78-test pass, 0 audit vulns, Next/Electron builds + SHA-256 manifest; external blockers documented |

## Prior Baseline Engineering Tasks (`VB-01`–`VB-12`)

Preserved intact in [tasktree.json](./tasktree.json) with full baseline evidence recorded in [docs/VERIFICATION-EVIDENCE.md](./docs/VERIFICATION-EVIDENCE.md) and [ACCEPTANCE-REPORT.md](./ACCEPTANCE-REPORT.md).
