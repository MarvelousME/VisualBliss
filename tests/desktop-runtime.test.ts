import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyIRPatch, demoWebsite } from "../packages/shared/src";
import {
  DesktopSecretStore,
  isAllowedIpcChannel,
  startDesktopLocalRuntime,
  type DesktopLocalRuntime
} from "../apps/desktop/src/local-runtime";

describe("VB-R16 Independent desktop runtime (SQLite offline, restart recovery, IPC & secret isolation)", () => {
  it("runs offline without Docker, creates/edits/exports projects, survives restart and enforces IPC/secret security", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "vb-desktop-rt-"));
    let rt1: DesktopLocalRuntime | null = null;
    let rt2: DesktopLocalRuntime | null = null;
    try {
      // 1. Start embedded SQLite runtime
      rt1 = await startDesktopLocalRuntime({ dataDir: dir });

      // Health endpoint reports Docker-free SQLite mode
      const health = await fetch(`${rt1.baseUrl}/api/health`).then((r) => r.json());
      expect(health).toMatchObject({ status: "ok", mode: "desktop-sqlite", dockerRequired: false });

      // Unauthorized API calls rejected without per-launch token
      const unauth = await fetch(`${rt1.baseUrl}/api/projects`);
      expect(unauth.status).toBe(401);
      await unauth.text();

      const authHeaders = {
        "x-visualbliss-desktop-token": rt1.sessionToken,
        "content-type": "application/json"
      };

      // Create & edit project offline
      const created = await fetch(`${rt1.baseUrl}/api/projects`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ website: demoWebsite() })
      }).then((r) => r.json());
      expect(created.id).toBeTruthy();

      const editedSite = applyIRPatch(
        { ...created.website, title: "Offline Desktop Project" },
        { op: "updatePageSeo", pageId: "page-home", seo: { title: "Offline Desktop Project" } }
      );
      const patched = await fetch(`${rt1.baseUrl}/api/projects/${created.id}`, {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ website: editedSite, label: "Offline edit" })
      });
      expect(patched.status).toBe(200);
      await patched.text();

      // Export offline HTML
      const exportedHtml = await fetch(`${rt1.baseUrl}/api/exports/html`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ website: editedSite })
      }).then((r) => r.text());
      expect(exportedHtml).toContain("<!doctype html>");
      expect(exportedHtml).toContain("Offline Desktop Project");

      // Encrypted desktop secret storage
      await rt1.secrets.set("OPENAI_API_KEY", "sk-desktop-local-secret");
      expect(await rt1.secrets.has("OPENAI_API_KEY")).toBe(true);
      expect(await rt1.secrets.get("OPENAI_API_KEY")).toBe("sk-desktop-local-secret");

      // Close runtime completely (simulate desktop app quit)
      await rt1.close();
      rt1 = null;

      // 2. Restart runtime against same data directory -> recover project, revisions & secrets!
      rt2 = await startDesktopLocalRuntime({ dataDir: dir });
      const recoveredHeaders = { "x-visualbliss-desktop-token": rt2.sessionToken };
      const recovered = await fetch(`${rt2.baseUrl}/api/projects/${created.id}`, {
        headers: recoveredHeaders
      }).then((r) => r.json());
      expect(recovered.ir.title).toBe("Offline Desktop Project");

      const revisions = await fetch(`${rt2.baseUrl}/api/projects/${created.id}/revisions`, {
        headers: recoveredHeaders
      }).then((r) => r.json());
      expect(revisions.revisions).toHaveLength(2);

      const secretStore2 = new DesktopSecretStore(dir);
      expect(await secretStore2.get("OPENAI_API_KEY")).toBe("sk-desktop-local-secret");
      await secretStore2.delete("OPENAI_API_KEY");
      expect(await secretStore2.has("OPENAI_API_KEY")).toBe(false);

      await rt2.close();
      rt2 = null;

      // 3. IPC channel allowlist isolation
      expect(isAllowedIpcChannel("vb:projects:save")).toBe(true);
      expect(isAllowedIpcChannel("vb:shell:exec")).toBe(false);
      expect(isAllowedIpcChannel("fs:readFile")).toBe(false);
    } finally {
      if (rt1) await rt1.close().catch(() => {});
      if (rt2) await rt2.close().catch(() => {});
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
});
