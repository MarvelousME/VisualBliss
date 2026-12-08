import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { LocalDiskAssetStorage } from "../apps/web/lib/asset-storage";

const mocks = vi.hoisted(() => ({
  authenticateRequest: vi.fn(),
  hasRole: vi.fn(),
  sameOriginForCookieMutation: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  tenantFindUnique: vi.fn(),
  projectFindMany: vi.fn(),
  projectDeleteMany: vi.fn(),
  assetFindMany: vi.fn(),
  assetDeleteMany: vi.fn(),
  linkDeleteMany: vi.fn(),
  captureDeleteMany: vi.fn(),
  libDeleteMany: vi.fn(),
  tokenDeleteMany: vi.fn(),
  subFindUnique: vi.fn(),
  paymentFindMany: vi.fn(),
  paymentCount: vi.fn(),
  auditFindMany: vi.fn(),
  auditCreate: vi.fn(),
  privacyCreate: vi.fn()
}));

vi.mock("../apps/web/lib/auth", () => ({
  authenticateRequest: mocks.authenticateRequest,
  hasRole: mocks.hasRole,
  sameOriginForCookieMutation: mocks.sameOriginForCookieMutation
}));

vi.mock("../apps/web/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique, update: mocks.userUpdate },
    tenant: { findUnique: mocks.tenantFindUnique },
    project: { findMany: mocks.projectFindMany, deleteMany: mocks.projectDeleteMany },
    asset: { findMany: mocks.assetFindMany, deleteMany: mocks.assetDeleteMany },
    projectAssetLink: { deleteMany: mocks.linkDeleteMany },
    captureJob: { deleteMany: mocks.captureDeleteMany },
    libraryItem: { deleteMany: mocks.libDeleteMany },
    integrationToken: { deleteMany: mocks.tokenDeleteMany },
    subscription: { findUnique: mocks.subFindUnique },
    paymentWebhookEvent: { findMany: mocks.paymentFindMany, count: mocks.paymentCount },
    auditLog: { findMany: mocks.auditFindMany, create: mocks.auditCreate },
    privacyRequest: { create: mocks.privacyCreate },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        projectAssetLink: { deleteMany: mocks.linkDeleteMany },
        project: { deleteMany: mocks.projectDeleteMany },
        asset: { deleteMany: mocks.assetDeleteMany },
        captureJob: { deleteMany: mocks.captureDeleteMany },
        libraryItem: { deleteMany: mocks.libDeleteMany },
        integrationToken: { deleteMany: mocks.tokenDeleteMany },
        paymentWebhookEvent: { count: mocks.paymentCount },
        privacyRequest: { create: mocks.privacyCreate },
        auditLog: { create: mocks.auditCreate }
      })
  }
}));

import { GET as exportPrivacy } from "../apps/web/app/api/privacy/export/route";
import { POST as correctPrivacy } from "../apps/web/app/api/privacy/correction/route";
import { POST as deletePrivacy } from "../apps/web/app/api/privacy/deletion/route";

describe("VB-R20 POPIA operational workflows (export, correction, deletion, retention exceptions & audit)", () => {
  let storageDir: string;
  const origRoot = process.env.ASSET_STORAGE_ROOT;

  beforeAll(async () => {
    storageDir = await mkdtemp(path.join(tmpdir(), "vb-popia-"));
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
      subject: "user-admin",
      tenantId: "tenant-popia",
      role: "ADMIN",
      service: false
    });
    mocks.hasRole.mockReturnValue(true);
    mocks.sameOriginForCookieMutation.mockReturnValue(true);
    mocks.privacyCreate.mockResolvedValue({ id: "priv-req-1" });
    mocks.auditCreate.mockResolvedValue({});
  });

  it("exports tenant/subject data with private no-store headers, performs correction, and executes DB+disk deletion with legal retention exceptions", async () => {
    // 1. Export (POPIA s23)
    mocks.userFindUnique.mockResolvedValueOnce({ id: "user-admin", email: "owner@example.co.za", role: "ADMIN" });
    mocks.tenantFindUnique.mockResolvedValueOnce({ id: "tenant-popia", name: "Karoo Studio", slug: "karoo" });
    mocks.projectFindMany.mockResolvedValueOnce([{ id: "p1", name: "Site 1", irSchemaVersion: "2.0" }]);
    mocks.assetFindMany.mockResolvedValueOnce([{ id: "a1", filename: "logo.png", mimeType: "image/png", byteLength: 68 }]);
    mocks.subFindUnique.mockResolvedValueOnce({ planCode: "PRO", status: "ACTIVE" });
    mocks.paymentFindMany.mockResolvedValueOnce([{ providerEventId: "pf-1", paymentStatus: "COMPLETE", amountGross: "499.00" }]);
    mocks.auditFindMany.mockResolvedValueOnce([]);

    const expRes = await exportPrivacy(new NextRequest("http://localhost/api/privacy/export"));
    expect(expRes.status).toBe(200);
    expect(expRes.headers.get("cache-control")).toBe("private, no-store");
    const expBody = await expRes.json();
    expect(expBody.subject.email).toBe("owner@example.co.za");
    expect(expBody.projects).toHaveLength(1);
    expect(expBody.billing.paymentEvents).toHaveLength(1);

    // 2. Correction (POPIA s24)
    mocks.userFindUnique.mockResolvedValueOnce(null);
    mocks.userUpdate.mockResolvedValueOnce({ id: "user-admin", email: "updated@example.co.za", role: "ADMIN" });
    const corrRes = await correctPrivacy(new NextRequest("http://localhost/api/privacy/correction", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({ email: "updated@example.co.za" })
    }));
    expect(corrRes.status).toBe(200);
    expect((await corrRes.json()).user.email).toBe("updated@example.co.za");

    // 3. Non-ADMIN denied deletion (403)
    mocks.hasRole.mockReturnValueOnce(false);
    const denied = await deletePrivacy(new NextRequest("http://localhost/api/privacy/deletion", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({ confirm: "DELETE_TENANT_DATA" })
    }));
    expect(denied.status).toBe(403);

    // 4. Authorized ADMIN deletion removes DB records AND physical disk asset files while documenting tax retention exceptions
    const storage = new LocalDiskAssetStorage(storageDir);
    const key = "tenant-popia/deadbeef";
    await storage.put(key, Buffer.from("asset-bytes"));

    mocks.assetFindMany.mockResolvedValueOnce([{ id: "a1", storageKey: key }]);
    mocks.linkDeleteMany.mockResolvedValueOnce({ count: 1 });
    mocks.projectDeleteMany.mockResolvedValueOnce({ count: 1 });
    mocks.assetDeleteMany.mockResolvedValueOnce({ count: 1 });
    mocks.captureDeleteMany.mockResolvedValueOnce({ count: 0 });
    mocks.libDeleteMany.mockResolvedValueOnce({ count: 0 });
    mocks.tokenDeleteMany.mockResolvedValueOnce({ count: 0 });
    mocks.paymentCount.mockResolvedValueOnce(1);

    const delRes = await deletePrivacy(new NextRequest("http://localhost/api/privacy/deletion", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({ confirm: "DELETE_TENANT_DATA" })
    }));
    expect(delRes.status).toBe(200);
    const delBody = await delRes.json();
    expect(delBody.deletedProjects).toBe(1);
    expect(delBody.deletedStorageFiles).toBe(1);
    expect(delBody.retainedBillingRecordsForTaxLaw).toBe(1);
    expect(delBody.retentionExceptions.some((r: { statute: string }) => r.statute.includes("Tax Administration Act"))).toBe(true);

    // Physical file was removed from disk storage
    await expect(stat(path.join(storageDir, key))).rejects.toThrow();
    expect(mocks.auditCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "privacy.popia.deleted" })
    }));
  });
});
