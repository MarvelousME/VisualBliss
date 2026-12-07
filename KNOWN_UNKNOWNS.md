# Known Unknowns

- The host Windows environment has no PHP executable. PHP 8.3 lint and a WordPress uploads write test passed inside the running WordPress container instead.
- One Docker redeploy attempt hit a read-only overlay metadata error. Docker recovered without a reset; the latest installer, health verification and authenticated E2E now pass.
- No OpenAI, Anthropic, Ollama, PayFast or Figma credentials were supplied. Live provider generation, billing and design import remain UNVERIFIED.
- A five-volume backup was created, then PostgreSQL was restored to a new isolated volume and verified by starting the restored database and querying tenant data. Restore of the other four volume types and clean-machine recovery remain unverified.
- URL import intentionally supports public IPv4 destinations only. IPv6 crawling and network-level egress enforcement are not implemented.
- GrapesJS is integrated and the supported editor-conversion subset is tested; Puck/Craft.js runtimes, broad conversion fidelity, the complete WordPress workflow set, full design-source import, accessibility and visual-regression acceptance remain incomplete.
- SQLite persistence has a tenant-isolated repository adapter and reopen tests, but the web runtime is PostgreSQL-only. The adapter depends on experimental Node 24 `node:sqlite`.
- A production security review and clean-machine disaster-recovery acceptance have not been performed.
- Current `npm audit` and `npm audit --omit=dev` both report zero known advisories. Prisma 6.19.3 uses pinned `deepmerge-ts` 8.0.0 and `effect` 3.22.1 overrides; typecheck, unit tests, Prisma generation/migrations and Docker build passed with these pins.
