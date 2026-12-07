# VisualBliss Enterprise 1.0.0

VisualBliss is a tenant-isolated visual website engineering platform for browser and desktop use.

## Quick start

```powershell
npm install
npm run db:generate
npm run dev
```

For the complete Windows Docker deployment, run:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\scripts\windows\INSTALL-VISUALBLISS.ps1
```

The installer binds published services to `127.0.0.1` by default. Change
`VISUALBLISS_BIND_ADDRESS` in `.env` only when remote access is intentional and
protected by an appropriate network boundary.

In Studio, select **GrapesJS** to edit the canonical project, use **Preview** for
the sandboxed responsive preview, **Export HTML** to download a site, or choose
Draft / Publish now and select **Publish to WordPress**. Publishing defaults to
a WordPress draft. The connector uses the internal service token and updates the
same WordPress page when a project is published again.

The current first-pass engine runtime is GrapesJS. Puck/Craft.js conversion
adapters have tested supported subsets but are not yet integrated editor
runtimes. SQLite storage has a tenant-isolated repository adapter, but the web
application still uses PostgreSQL; the adapter uses Node 24's experimental
`node:sqlite` API.

Back up the deployment's named Docker volumes with:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\scripts\windows\BACKUP-VISUALBLISS.ps1
```

Backups exclude `.env` credentials. Restore one volume at a time with the
matching archive and explicit confirmation; restoring replaces that volume's
current contents:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\scripts\windows\RESTORE-VISUALBLISS.ps1 `
  -Volume visualbliss-postgres -Archive .\VisualBliss-Backups\visualbliss-postgres-<timestamp>.tar.gz -Confirm
```

For a non-destructive PostgreSQL restore drill, create an empty Docker volume
named `visualbliss-enterprise_restore-drill-` followed by 32 lowercase hex
characters, then pass that exact name via `-IsolatedTargetVolume`. The script
does not stop the live services for this isolated target. Only use a fresh,
empty volume; its contents are replaced during restore. A PostgreSQL restore
drill has passed, but restore of the other volume types and clean-machine
recovery remain unverified.

The release is not cleared for public exposure: network egress controls,
independent security review, comprehensive accessibility/performance testing,
and live external provider acceptance remain outstanding.
