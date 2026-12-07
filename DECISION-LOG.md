# Decision Log

1. Website IR is the canonical format; provider output is validated before persistence or export.
2. Tenant identity comes from a signed user session resolved against persisted user records. Public `X-Tenant-ID` is ignored for identity.
3. WordPress integration uses a dedicated bearer service token mapped server-side to the WordPress tenant.
4. Browser cookie mutations require the explicitly configured `VISUALBLISS_APP_ORIGIN`; only same-scheme/same-port localhost, IPv4 loopback and IPv6 loopback aliases are additionally accepted.
5. Uploaded assets are tenant-scoped, content-addressed, stored on a named volume, and served with `private, no-store`.
6. URL import is a constrained HTTP(S) fetcher, not an unrestricted browser crawler; it pins validated public IPv4 resolution, checks redirects/robots and enforces response limits.
7. ZIP import is streamed and bounded; imported content is parsed/sanitized rather than executed or extracted into an application path.
8. PostgreSQL is the current durable API database; Redis is isolated to the Compose network. A tenant-scoped SQLite repository adapter exists but is not wired into the web runtime and depends on experimental Node 24 `node:sqlite`.
9. Published Docker ports bind to loopback by default. Remote use requires an intentional network boundary.
10. Backups exclude `.env` secrets. Restore replaces only a selected known volume and requires explicit PowerShell confirmation.
11. External service credentials are deployment configuration, never source-controlled or bundled into release archives.
12. GrapesJS is the first integrated visual editor. Puck/Craft.js currently have supported-subset serialization adapters only; lossy or unsupported input must be reported.
13. WordPress publishing uses the server-side service token, updates pages by `_visualbliss_project_id`, and defaults to draft. The local plain-permalink deployment uses the internal `index.php?rest_route=...` endpoint.
