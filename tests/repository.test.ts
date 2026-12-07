import { describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryWebsiteRepository, demoWebsite } from "../packages/shared/src";
import { SqliteWebsiteRepository } from "../packages/shared/src/sqlite-repository.node";

describe("tenant repository", () => {
  it("isolates projects by tenant", async () => {
    const repository = new MemoryWebsiteRepository();
    const website = demoWebsite();
    await repository.saveProject("tenant-a", "project", website);
    expect(await repository.getProject("tenant-a", "project")).not.toBeNull();
    expect(await repository.getProject("tenant-b", "project")).toBeNull();
  });

  it("persists projects and revisions in SQLite while isolating tenants", async () => {
    const directory = await mkdtemp(join(tmpdir(), "visualbliss-sqlite-"));
    const filename = join(directory, "websites.sqlite");
    const website = demoWebsite();
    try {
      const repository = new SqliteWebsiteRepository(filename);
      await repository.saveProject("tenant-a", "project", website);
      await repository.createRevision("tenant-a", "project", { id: "rev-1", title: website.title });
      repository.close();

      const reopened = new SqliteWebsiteRepository(filename);
      expect(await reopened.getProject("tenant-a", "project")).toEqual(website);
      expect(await reopened.getProject("tenant-b", "project")).toBeNull();
      expect(await reopened.listRevisions("tenant-a", "project")).toEqual([{ id: "rev-1", title: website.title }]);
      expect(await reopened.listRevisions("tenant-b", "project")).toEqual([]);
      reopened.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
