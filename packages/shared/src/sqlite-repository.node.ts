import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { WebsiteRepository } from "./repositories";
import { AnyWebsiteIRSchema, migrateIRv1ToV2, type WebsiteIR } from "./website-ir";

type StoredJsonRow = { payload: string; schema_version?: string };

function serialize(value: unknown): string {
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new TypeError("Repository values must be JSON serializable");
  return encoded;
}

export interface MigrationReport {
  migratedProjects: number;
  preservedRevisions: number;
  fromVersion: string;
  toVersion: string;
}

export class SqliteWebsiteRepository implements WebsiteRepository {
  private readonly database: DatabaseSync;

  constructor(filename: string) {
    this.database = new DatabaseSync(filename);
    this.database.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS website_projects (
        tenant_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        payload TEXT NOT NULL CHECK (json_valid(payload)),
        updated_at TEXT NOT NULL,
        PRIMARY KEY (tenant_id, project_id)
      );
      CREATE TABLE IF NOT EXISTS website_revisions (
        tenant_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        revision_id TEXT NOT NULL,
        payload TEXT NOT NULL CHECK (json_valid(payload)),
        created_at TEXT NOT NULL,
        PRIMARY KEY (tenant_id, project_id, revision_id)
      );
      CREATE INDEX IF NOT EXISTS website_revisions_order
        ON website_revisions (tenant_id, project_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL,
        status TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS project_migration_snapshots (
        id TEXT PRIMARY KEY,
        migration_id TEXT NOT NULL,
        tenant_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        previous_payload TEXT NOT NULL CHECK (json_valid(previous_payload)),
        migrated_revision_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  async getProject(tenantId: string, projectId: string): Promise<unknown | null> {
    const row = this.database.prepare(
      "SELECT payload FROM website_projects WHERE tenant_id = ? AND project_id = ?"
    ).get(tenantId, projectId) as StoredJsonRow | undefined;
    return row ? JSON.parse(row.payload) as unknown : null;
  }

  async listProjects(tenantId: string): Promise<Array<{ id: string; payload: unknown; updatedAt: string }>> {
    const rows = this.database.prepare(
      "SELECT project_id, payload, updated_at FROM website_projects WHERE tenant_id = ? ORDER BY updated_at DESC"
    ).all(tenantId) as Array<{ project_id: string; payload: string; updated_at: string }>;
    return rows.map((r) => ({ id: r.project_id, payload: JSON.parse(r.payload) as unknown, updatedAt: r.updated_at }));
  }

  async deleteProject(tenantId: string, projectId: string): Promise<boolean> {
    const res = this.database.prepare(
      "DELETE FROM website_projects WHERE tenant_id = ? AND project_id = ?"
    ).run(tenantId, projectId);
    this.database.prepare(
      "DELETE FROM website_revisions WHERE tenant_id = ? AND project_id = ?"
    ).run(tenantId, projectId);
    return Number(res.changes ?? 0) > 0;
  }

  async saveProject(tenantId: string, projectId: string, value: unknown): Promise<void> {
    this.database.prepare(`
      INSERT INTO website_projects (tenant_id, project_id, payload, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (tenant_id, project_id)
      DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
    `).run(tenantId, projectId, serialize(value), new Date().toISOString());
  }

  async createRevision(tenantId: string, projectId: string, revision: unknown): Promise<void> {
    const revisionId = typeof revision === "object" && revision !== null && "id" in revision
      && typeof revision.id === "string" && revision.id.length > 0
      ? revision.id
      : randomUUID();
    this.database.prepare(`
      INSERT INTO website_revisions (tenant_id, project_id, revision_id, payload, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(tenantId, projectId, revisionId, serialize(revision), new Date().toISOString());
  }

  async listRevisions(tenantId: string, projectId: string): Promise<unknown[]> {
    const rows = this.database.prepare(`
      SELECT payload FROM website_revisions
      WHERE tenant_id = ? AND project_id = ?
      ORDER BY created_at DESC, revision_id DESC
    `).all(tenantId, projectId) as StoredJsonRow[];
    return rows.map(({ payload }) => JSON.parse(payload) as unknown);
  }

  /**
   * Non-destructively migrates all stored v1.0 projects to IR v2.0.
   * Original revisions remain completely untouched, and a rollback snapshot is stored.
   */
  migrateAllV1ToV2(migrationId = "20261208000000_ir_v2"): MigrationReport {
    const rows = this.database.prepare(
      "SELECT tenant_id, project_id, payload FROM website_projects"
    ).all() as Array<{ tenant_id: string; project_id: string; payload: string }>;

    let migratedProjects = 0;
    const now = new Date().toISOString();

    this.database.exec("BEGIN");
    try {
      for (const row of rows) {
        const parsed = AnyWebsiteIRSchema.safeParse(JSON.parse(row.payload));
        if (!parsed.success || parsed.data.schemaVersion !== "1.0") continue;

        const migrated: WebsiteIR = migrateIRv1ToV2(parsed.data);
        const migratedRevId = `mig-${randomUUID()}`;

        this.database.prepare(`
          INSERT INTO project_migration_snapshots (id, migration_id, tenant_id, project_id, previous_payload, migrated_revision_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(randomUUID(), migrationId, row.tenant_id, row.project_id, row.payload, migratedRevId, now);

        this.database.prepare(`
          UPDATE website_projects SET payload = ?, updated_at = ?
          WHERE tenant_id = ? AND project_id = ?
        `).run(serialize(migrated), now, row.tenant_id, row.project_id);

        this.database.prepare(`
          INSERT INTO website_revisions (tenant_id, project_id, revision_id, payload, created_at)
          VALUES (?, ?, ?, ?, ?)
        `).run(row.tenant_id, row.project_id, migratedRevId, serialize({ id: migratedRevId, label: "Migrated IR v1.0 -> v2.0", ir: migrated }), now);

        migratedProjects += 1;
      }

      this.database.prepare(`
        INSERT INTO schema_migrations (id, applied_at, status)
        VALUES (?, ?, 'APPLIED')
        ON CONFLICT(id) DO UPDATE SET applied_at = excluded.applied_at, status = 'APPLIED'
      `).run(migrationId, now);

      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }

    const revCountRow = this.database.prepare("SELECT COUNT(*) AS count FROM website_revisions").get() as { count: number };
    return {
      migratedProjects,
      preservedRevisions: revCountRow.count,
      fromVersion: "1.0",
      toVersion: "2.0"
    };
  }

  /**
   * Rolls back a previously applied v1->v2 migration without losing any original v1 revisions.
   */
  rollbackMigration(migrationId = "20261208000000_ir_v2"): { restoredProjects: number } {
    const snapshots = this.database.prepare(`
      SELECT id, tenant_id, project_id, previous_payload, migrated_revision_id
      FROM project_migration_snapshots
      WHERE migration_id = ?
    `).all(migrationId) as Array<{
      id: string;
      tenant_id: string;
      project_id: string;
      previous_payload: string;
      migrated_revision_id: string;
    }>;

    const now = new Date().toISOString();
    this.database.exec("BEGIN");
    try {
      for (const snap of snapshots) {
        this.database.prepare(`
          UPDATE website_projects SET payload = ?, updated_at = ?
          WHERE tenant_id = ? AND project_id = ?
        `).run(snap.previous_payload, now, snap.tenant_id, snap.project_id);

        this.database.prepare(`
          DELETE FROM website_revisions
          WHERE tenant_id = ? AND project_id = ? AND revision_id = ?
        `).run(snap.tenant_id, snap.project_id, snap.migrated_revision_id);
      }
      this.database.prepare("DELETE FROM project_migration_snapshots WHERE migration_id = ?").run(migrationId);
      this.database.prepare("UPDATE schema_migrations SET status = 'ROLLED_BACK', applied_at = ? WHERE id = ?").run(now, migrationId);
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }

    return { restoredProjects: snapshots.length };
  }

  close(): void {
    this.database.close();
  }
}
