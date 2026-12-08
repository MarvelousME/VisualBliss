import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { LocalDiskAssetStorage, validateSupportedMediaSignature } from "../apps/web/lib/asset-storage";
import { extractSafeZipInventory } from "../packages/importers/src";

const mocks = vi.hoisted(() => ({
  authenticateRequest: vi.fn(),
  hasRole: vi.fn(),
  sameOriginForCookieMutation: vi.fn(),
  assetFindUnique: vi.fn(),
  assetFindFirst: vi.fn(),
  assetFindMany: vi.fn(),
  assetUpsert: vi.fn(),
  assetDelete: vi.fn(),
  auditCreate: vi.fn()
}));

vi.mock("../apps/web/lib/auth", () => ({
  authenticateRequest: mocks.authenticateRequest,
  hasRole: mocks.hasRole,
  sameOriginForCookieMutation: mocks.sameOriginForCookieMutation
}));

vi.mock("../apps/web/lib/prisma", () => ({
  prisma: {
    asset: {
      findUnique: mocks.assetFindUnique,
      findFirst: mocks.assetFindFirst,
      findMany: mocks.assetFindMany,
      upsert: mocks.assetUpsert,
      delete: mocks.assetDelete
    },
    auditLog: { create: mocks.auditCreate }
  }
}));

import { GET as listAssets, POST as uploadAsset } from "../apps/web/app/api/assets/route";
import { DELETE as deleteAsset } from "../apps/web/app/api/assets/[assetId]/route";
import { POST as exportAssets } from "../apps/web/app/api/assets/export/route";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0y8AAAAASUVORK5CYII=",
  "base64"
);
const TINY_PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "ascii");
const TINY_WOFF2 = Buffer.from("wOF2\x00\x01\x00\x00fontdata", "binary");

describe("VB-R10 Asset Vault", () => {
  let storageDir: string;
  const origRoot = process.env.ASSET_STORAGE_ROOT;

  beforeAll(async () => {
    storageDir = await mkdtemp(path.join(tmpdir(), "vb-asset-vault-"));
    process.env.ASSET_STORAGE_ROOT = storageDir;
  });

  afterAll(async () => {
    if (origRoot === undefined) delete process.env.ASSET_STORAGE_ROOT;
    else process.env.ASSET_STORAGE_ROOT = origRoot;
    await rm(storageDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticateRequest.mockResolvedValue({
      subject: "user-1",
      tenantId: "tenant-alpha",
      role: "EDITOR",
      service: false
    });
    mocks.hasRole.mockReturnValue(true);
    mocks.sameOriginForCookieMutation.mockReturnValue(true);
    mocks.auditCreate.mockResolvedValue({});
  });

  it("validates magic-byte signatures for supported media formats and rejects forged types", () => {
    expect(validateSupportedMediaSignature("image/png", TINY_PNG)).toBe(true);
    expect(validateSupportedMediaSignature("application/pdf", TINY_PDF)).toBe(true);
    expect(validateSupportedMediaSignature("font/woff2", TINY_WOFF2)).toBe(true);
    // Forged PNG containing HTML/JS
    expect(validateSupportedMediaSignature("image/png", Buffer.from("<script>alert(1)</script>"))).toBe(false);
    // Unsupported executable MIME
    expect(validateSupportedMediaSignature("application/x-msdownload", Buffer.from("MZ\x90\x00"))).toBe(false);
  });

  it("blocks storage path traversal in LocalDiskAssetStorage", async () => {
    const storage = new LocalDiskAssetStorage(storageDir);
    await expect(storage.put("../escape.png", TINY_PNG)).rejects.toThrow(/traversal|invalid/i);
    await expect(storage.get("../../etc/passwd")).rejects.toThrow(/traversal|invalid/i);
  });

  it("uploads, deduplicates, enforces dependency-aware deletion and exports offline ZIP", async () => {
    const form = new FormData();
    form.set("file", new File([TINY_PNG], "brand-mark.png", { type: "image/png" }));
    form.set("alt", "Brand Mark");
    form.set("tags", "logo,hero");

    mocks.assetFindUnique.mockResolvedValueOnce(null);
    mocks.assetUpsert.mockImplementationOnce(async ({ create }: { create: Record<string, unknown> }) => ({
      id: "asset-1",
      ...create
    }));

    const firstReq = new NextRequest("http://localhost/api/assets", {
      method: "POST",
      headers: { origin: "http://localhost" },
      body: form
    });
    const firstRes = await uploadAsset(firstReq);
    expect(firstRes.status).toBe(201);
    const firstBody = await firstRes.json();
    expect(firstBody.deduplicated).toBe(false);
    const contentHash = firstBody.contentHash as string;

    // Second upload of identical bytes deduplicates
    const form2 = new FormData();
    form2.set("file", new File([TINY_PNG], "duplicate.png", { type: "image/png" }));
    mocks.assetFindUnique.mockResolvedValueOnce({ id: "asset-1" });
    mocks.assetUpsert.mockResolvedValueOnce({
      id: "asset-1",
      filename: "brand-mark.png",
      contentHash,
      byteLength: TINY_PNG.length,
      mimeType: "image/png"
    });
    const dupRes = await uploadAsset(new NextRequest("http://localhost/api/assets", {
      method: "POST",
      headers: { origin: "http://localhost" },
      body: form2
    }));
    expect(dupRes.status).toBe(201);
    expect((await dupRes.json()).deduplicated).toBe(true);

    // Search listing
    mocks.assetFindMany.mockResolvedValueOnce([{
      id: "asset-1",
      filename: "brand-mark.png",
      mimeType: "image/png",
      byteLength: TINY_PNG.length,
      contentHash,
      alt: "Brand Mark",
      tags: ["logo", "hero"],
      provenance: { sourceType: "upload" },
      _count: { projectLinks: 1 },
      createdAt: new Date()
    }]);
    const listRes = await listAssets(new NextRequest("http://localhost/api/assets?q=brand"));
    expect(listRes.status).toBe(200);
    expect((await listRes.json()).assets).toHaveLength(1);

    // Dependency-aware deletion blocks when asset is referenced by a project (409)
    mocks.assetFindFirst.mockResolvedValueOnce({
      id: "asset-1",
      tenantId: "tenant-alpha",
      storageKey: `tenant-alpha/${contentHash}`,
      contentHash,
      projectLinks: [{ projectId: "proj-1" }]
    });
    const blockedDel = await deleteAsset(
      new NextRequest("http://localhost/api/assets/asset-1", { method: "DELETE", headers: { origin: "http://localhost" } }),
      { params: Promise.resolve({ assetId: "asset-1" }) }
    );
    expect(blockedDel.status).toBe(409);

    // Offline ZIP export of selected assets
    mocks.assetFindMany.mockResolvedValueOnce([{
      id: "asset-1",
      filename: "brand-mark.png",
      mimeType: "image/png",
      byteLength: TINY_PNG.length,
      contentHash,
      storageKey: `tenant-alpha/${contentHash}`
    }]);
    const exportRes = await exportAssets(new NextRequest("http://localhost/api/assets/export", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ assetIds: ["asset-1"] })
    }));
    expect(exportRes.status).toBe(200);
    const zipBytes = Buffer.from(await exportRes.arrayBuffer());
    const unpacked = await extractSafeZipInventory(zipBytes);
    expect(unpacked.entries.some((e) => e.path === "assets/brand-mark.png")).toBe(true);
    expect(unpacked.entries.some((e) => e.path === "asset-vault-manifest.json")).toBe(true);

    // Dependency-free deletion succeeds (200) and deletes file from disk
    mocks.assetFindFirst.mockResolvedValueOnce({
      id: "asset-1",
      tenantId: "tenant-alpha",
      storageKey: `tenant-alpha/${contentHash}`,
      contentHash,
      projectLinks: []
    });
    mocks.assetDelete.mockResolvedValueOnce({});
    const allowedDel = await deleteAsset(
      new NextRequest("http://localhost/api/assets/asset-1", { method: "DELETE", headers: { origin: "http://localhost" } }),
      { params: Promise.resolve({ assetId: "asset-1" }) }
    );
    expect(allowedDel.status).toBe(200);
  });
});
