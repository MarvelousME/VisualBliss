# VisualBliss SWOT and Prioritized Gap/Fix Register

Updated on 2026-12-08 after completing all 22 remediation work packages (`VB-R01`–`VB-R22`) on `remediation/enterprise-completion`.

## Gap Closure Summary

| Baseline Gap | Remediation Package(s) | Current Status |
|---|---|---|
| Single-page IR / lossy conversion | `VB-R01`, `VB-R05` | **CLOSED** — Canonical IR v2.0, atomic patches, opaque passthrough, multi-page architecture & Pages API |
| Non-browser URL fetcher / IPv6 & egress gaps | `VB-R02`, `VB-R21` | **CLOSED** — Isolated Playwright capture worker, IPv4/IPv6/DNS-rebinding checks, egress-isolated Compose networks |
| Basic ZIP parsing without framework build safety | `VB-R03`, `VB-R21` | **CLOSED** — Multi-framework ZIP importer (static/React/Next/WP), adversarial ZIP corpus defense, secret-stripped isolated builds |
| Limited CSS/design reconstruction fidelity | `VB-R04` | **CLOSED** — CSS AST, cascade, nested `@media`, tokens, components & Chromium desktop/mobile parity |
| Only GrapesJS live editor; decorative inspector & motion | `VB-R06`, `VB-R07`, `VB-R08` | **CLOSED** — Four live editors (GrapesJS, Puck, Craft.js, Freeform), 3-breakpoint visual inspector, functional Motion Studio with ScrollTrigger + reduced-motion |
| Incomplete React/Next/WP exporters | `VB-R09` | **CLOSED** — Complete ZIP compilers for offline HTML, native TSX React/Next.js (zero `dangerouslySetInnerHTML`) & installable WP themes |
| Asset Vault UI, Wizard, Library & Integrations missing | `VB-R10`, `VB-R11`, `VB-R13`, `VB-R14` | **CLOSED** — Full Asset Vault, resumable Creation Wizard, searchable Library & versioned Integration Registry |
| AI agent orchestration, Figma OAuth & PayFast billing | `VB-R12`, `VB-R15`, `VB-R19` | **IMPLEMENTED / LIVE CREDENTIALS REQUIRED** — Full implementation & automated contract/security tests pass; live provider credentials not supplied |
| Docker-dependent desktop app | `VB-R16` | **IMPLEMENTED / CLEAN VM REQUIRED** — Embedded Docker-free SQLite runtime, IPC preload & AES-256-GCM secret store verified locally; clean Windows VM installer test pending |
| Partial WordPress admin & one-way publish | `VB-R17`, `VB-R18` | **CLOSED** — All 13 connector screens live with strict capabilities/nonces + bidirectional sync with media, diffs & 409 conflict resolution |
| POPIA operational workflows missing | `VB-R20` | **CLOSED** — Authorized export, correction, DB+storage deletion with statutory billing/audit retention exceptions |
| Production TLS, secret scan, CI & QA harness | `VB-R21`, `VB-R22` | **IMPLEMENTED / EXTERNAL INFRA & REVIEW PENDING** — Non-root Dockerfile, Nginx TLS 1.2/1.3, prod Compose overlay, secret scanner (0 findings), 5-volume restore drill script, CI workflow, 27-file/78-test pass; live TLS deploy & independent security review pending |

## Current SWOT Snapshot

- **Strengths**: Full creation-to-publish enterprise lifecycle implemented across 11 TypeScript workspaces; 27/27 test files (78/78 tests) passing including live Chromium visual/motion/capture/accessibility/export verification; 0 `npm audit` vulnerabilities; 0 secret-scan findings across 218 files; clean Next.js 16 & Electron builds; automated GitHub Actions CI.
- **Remaining External Dependencies (Honest Blockers)**:
  1. Live credentials for AI providers (`OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `OLLAMA_BASE_URL`), Figma OAuth (`FIGMA_CLIENT_ID` / `FIGMA_CLIENT_SECRET`), and PayFast (`PAYFAST_MERCHANT_ID` / `PAYFAST_MERCHANT_KEY`).
  2. Clean Windows VM execution of the packaged desktop installer.
  3. Provisioned production TLS host (PKI certs + live 5-volume Docker restore drill) and independent third-party penetration/security review.
