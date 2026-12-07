# Architecture

## Applications

- `apps/web`: Next.js 16.5 Studio and authenticated API.
- `apps/web/app/GrapesEditor.tsx`: first integrated GrapesJS editing runtime; its project model is converted through the shared Website IR adapter.
- `apps/desktop`: Electron desktop wrapper; desktop feature parity remains incomplete.
- `packages/shared`: runtime-validated Website IR, engine conversion adapters and safe HTML rendering.
- `wordpress`: connector plugin and theme.

## Data

PostgreSQL is the application's runtime repository through Prisma. `SqliteWebsiteRepository` provides a tenant-scoped local repository adapter and persistence tests using Node 24's built-in `node:sqlite`; that Node API is experimental and the web application's authentication/projects are not yet switchable to SQLite. Do not treat this adapter as production parity.

## Editing, preview and publishing

GrapesJS is the first live editor. Puck and Craft.js have serialization adapters and focused round-trip tests, but are not mounted editing runtimes. The preview and HTML exporter render only allowlisted IR node types, escape text/attributes, reject active URL schemes and block CSS resource URLs. The app preview runs in a sandboxed iframe with a restrictive content-security policy.

The Studio publishes stored project content to the connector over the Docker-internal WordPress endpoint using the shared service token. Publishing defaults to draft; the user must explicitly choose "Publish now". The connector updates a page by its `_visualbliss_project_id` metadata, making retries idempotent. The default REST URL uses `index.php?rest_route=...` for WordPress installs with plain permalinks.

## Security boundaries

Tenant identity comes from a signed user session or the dedicated service token, not request-supplied tenant headers. Docker-published ports remain loopback-bound by default. Imported source is untrusted; the preview does not grant scripts or same-origin access. WordPress publishing uses a server-side token that is not sent to the browser.

## Remaining constraints

Puck/Craft runtime integrations and conversion fidelity beyond the tested subset, full SQLite application selection, WordPress content/media import, additional library/motion screens, network-level egress enforcement, broad accessibility/performance/visual-regression testing, external integrations and production security review remain incomplete or unverified. Keep the deployment loopback-only until the missing production security controls are implemented and reviewed.
