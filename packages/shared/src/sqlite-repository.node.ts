import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { WebsiteRepository } from "./repositories";

type StoredJsonRow = { payload: string };

function serialize(value: unknown): string {
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new TypeError("Repository values must be JSON serializable");
  return encoded;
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
    `);
  }

  async getProject(tenantId: string, projectId: string): Promise<unknown | null> {
    const row = this.database.prepare(
      "SELECT payload FROM website_projects WHERE tenant_id = ? AND project_id = ?"
    ).get(tenantId, projectId) as StoredJsonRow | undefined;
    return row ? JSON.parse(row.payload) as unknown : null;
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

  close(): void {
    this.database.close();
  }
}
