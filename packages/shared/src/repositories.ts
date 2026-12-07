export interface WebsiteRepository {
  getProject(tenantId: string, projectId: string): Promise<unknown | null>;
  saveProject(tenantId: string, projectId: string, value: unknown): Promise<void>;
  createRevision(tenantId: string, projectId: string, revision: unknown): Promise<void>;
  listRevisions(tenantId: string, projectId: string): Promise<unknown[]>;
}

export class MemoryWebsiteRepository implements WebsiteRepository {
  private readonly projects = new Map<string, unknown>();
  private readonly revisions = new Map<string, unknown[]>();
  private key(tenantId: string, projectId: string) { return `${tenantId}:${projectId}`; }
  async getProject(tenantId: string, projectId: string) { return this.projects.get(this.key(tenantId, projectId)) ?? null; }
  async saveProject(tenantId: string, projectId: string, value: unknown) { this.projects.set(this.key(tenantId, projectId), structuredClone(value)); }
  async createRevision(tenantId: string, projectId: string, revision: unknown) {
    const key = this.key(tenantId, projectId);
    this.revisions.set(key, [...(this.revisions.get(key) ?? []), structuredClone(revision)]);
  }
  async listRevisions(tenantId: string, projectId: string) { return this.revisions.get(this.key(tenantId, projectId)) ?? []; }
}
