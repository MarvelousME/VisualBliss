# VisualBliss Enterprise Task Tree

Status reflects the implementation increment and evidence available now. “Partial” means the larger mission requirement is not complete.

| ID | Requirement | Status | Depends on | Implementation / tests | Acceptance evidence |
|---|---|---|---|---|---|
| VB-01 | Next.js engineering workspace | Partial | Website IR | `apps/web/app`; `tests/e2e/studio.spec.ts` | Authenticated edit/preview/save/export/publish journey passes; broader workspace and accessibility coverage remain incomplete |
| VB-02 | Electron desktop app | Partial | Shared workspace | `apps/desktop`; `npm run electron:build` | TypeScript compilation passes; desktop feature parity unverified |
| VB-03 | Canonical Website IR | Implemented | None | `packages/shared/src/website-ir.ts`; `tests/security-and-generation.test.ts` | Runtime validation and structured conversion tests pass |
| VB-04 | Editing engines/adapters | Partial | Website IR | `apps/web/app/GrapesEditor.tsx`, `packages/shared/src/editor-adapters.ts`, `tests/adapters-and-render.test.ts` | GrapesJS runtime and supported-subset GrapesJS/Puck/Craft.js round trips pass; Puck/Craft runtimes and broad fidelity remain open |
| VB-05 | AI providers and generation | Implemented / live unverified | Auth, IR | `apps/web/app/api/ai/generate/route.ts`, `packages/shared/src/ai-output.ts` | Structured output tests pass; live provider credentials absent |
| VB-06 | URL and ZIP import | Partial | Auth, IR | `apps/web/lib/safe-crawl.ts`, `apps/web/app/api/import/zip/route.ts`, `packages/shared/src/html-import.ts` | Size/structure/HTML sanitization and URL policy tests pass; adversarial ZIP corpus, IPv6/egress and fidelity remain open |
| VB-07 | Tenant-scoped asset vault | Backend implemented | Auth, persistent store | `apps/web/app/api/assets`, `prisma/schema.prisma` | Playwright upload/read and cross-tenant denial pass |
| VB-08 | Website exporters | Partial | Website IR | `packages/shared/src/html-render.ts`, `apps/web/app/api/exports/[format]/route.ts`, project publish route | Safe HTML export and live idempotent WordPress draft publishing pass; full React/Next output execution/fidelity matrix remains open |
| VB-09 | PostgreSQL tenants/projects/revisions | Implemented for current APIs; SQLite adapter partial | Auth, migrations | `apps/web/lib/project-service.ts`, `packages/shared/src/sqlite-repository.node.ts`, `prisma/` | PostgreSQL tenant/revision flows and SQLite reopen/isolation tests pass; web runtime still uses PostgreSQL |
| VB-10 | WordPress connector/theme | Partial | Service auth, Docker | `wordpress/`, `apps/web/app/api/projects/[projectId]/publish/route.ts` | Install, activation, PHP lint, native dashboard/history/settings/diagnostics and authenticated idempotent draft publish pass; content/media import and other journeys remain open |
| VB-11 | Windows Docker operations | Install/verify and isolated PostgreSQL restore passed | Docker, secrets | `docker-compose.yml`, `scripts/windows/` | Installer, image reuse, five healthy services, HTTP checks and isolated PostgreSQL backup/restore/data check pass; other volume restores and clean-machine recovery remain open |
| VB-12 | Quality/security gates | Selected gates pass | All implemented parts | `tests/`, `docs/VERIFICATION-EVIDENCE.md` | Build/lint/typecheck/23 unit tests/live E2E/dependency audit/PHP/health/isolated restore pass; independent security, comprehensive accessibility, visual/performance regression and full acceptance remain open |

Use [ACCEPTANCE-REPORT.md](./ACCEPTANCE-REPORT.md) and [docs/VERIFICATION-EVIDENCE.md](./docs/VERIFICATION-EVIDENCE.md) as the current evidence source.
