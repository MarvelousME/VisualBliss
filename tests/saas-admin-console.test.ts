import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

process.env.AUTH_SECRET = "visualbliss-test-auth-secret-minimum-32-bytes-long";
process.env.VISUALBLISS_APP_ORIGIN = "http://localhost:2051";

const mockUsers = new Map<string, {
  id: string;
  tenantId: string;
  email: string;
  displayName: string | null;
  passwordHash: string;
  role: string;
  status: string;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}>();

const mockSettings = new Map<string, {
  id: string;
  tenantId: string;
  brandConfig: Record<string, unknown>;
  aiConfig: Record<string, unknown>;
  integrationsConfig: Record<string, unknown>;
  securityConfig: Record<string, unknown>;
  complianceConfig: Record<string, unknown>;
  encryptedSecrets: Record<string, string>;
  updatedBy: string | null;
  updatedAt: Date;
}>();

const mockAudits: Array<{ action: string; metadata: unknown }> = [];
let userSeq = 0;

let activePrincipal: { subject: string; tenantId: string; role: "ADMIN" | "EDITOR" | "VIEWER"; service: boolean } | null = null;

vi.mock("../apps/web/lib/auth", async () => {
  const actual = await vi.importActual<typeof import("../apps/web/lib/auth")>("../apps/web/lib/auth");
  return {
    ...actual,
    authenticateRequest: vi.fn(async () => activePrincipal)
  };
});

vi.mock("../apps/web/lib/prisma", () => ({
  prisma: {
    tenant: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        name: "Acme SaaS",
        slug: "acme",
        settings: mockSettings.get(where.id) ?? null
      })),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { name: string } }) => ({
        id: where.id,
        name: data.name
      }))
    },
    tenantSettings: {
      findUnique: vi.fn(async ({ where }: { where: { tenantId: string } }) => mockSettings.get(where.tenantId) ?? null),
      upsert: vi.fn(async ({ where, create, update }: {
        where: { tenantId: string };
        create: Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        const next = {
          id: "set-1",
          tenantId: where.tenantId,
          brandConfig: (update.brandConfig ?? create.brandConfig) as Record<string, unknown>,
          aiConfig: (update.aiConfig ?? create.aiConfig) as Record<string, unknown>,
          integrationsConfig: (update.integrationsConfig ?? create.integrationsConfig) as Record<string, unknown>,
          securityConfig: (update.securityConfig ?? create.securityConfig) as Record<string, unknown>,
          complianceConfig: (update.complianceConfig ?? create.complianceConfig) as Record<string, unknown>,
          encryptedSecrets: (update.encryptedSecrets ?? create.encryptedSecrets) as Record<string, string>,
          updatedBy: String(update.updatedBy ?? create.updatedBy ?? ""),
          updatedAt: new Date()
        };
        mockSettings.set(where.tenantId, next);
        return next;
      })
    },
    user: {
      findMany: vi.fn(async ({ where }: { where: { tenantId: string } }) =>
        [...mockUsers.values()].filter((u) => u.tenantId === where.tenantId)
      ),
      findUnique: vi.fn(async ({ where }: { where: { email?: string; id?: string } }) =>
        [...mockUsers.values()].find((u) => (where.email ? u.email === where.email : u.id === where.id)) ?? null
      ),
      findFirst: vi.fn(async ({ where }: { where: { id: string; tenantId: string } }) => {
        const u = mockUsers.get(where.id);
        return u && u.tenantId === where.tenantId ? u : null;
      }),
      count: vi.fn(async ({ where }: { where: { tenantId: string; role?: string; status?: string } }) =>
        [...mockUsers.values()].filter((u) =>
          u.tenantId === where.tenantId
          && (!where.role || u.role === where.role)
          && (!where.status || u.status === where.status)
        ).length
      ),
      create: vi.fn(async ({ data }: { data: { tenantId: string; email: string; displayName: string | null; passwordHash: string; role: string; status: string } }) => {
        const row = {
          id: `u-${++userSeq}`,
          ...data,
          lastLoginAt: null,
          createdAt: new Date(),
          updatedAt: new Date()
        };
        mockUsers.set(row.id, row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<{ displayName: string | null; role: string; status: string; passwordHash: string }> }) => {
        const existing = mockUsers.get(where.id)!;
        const updated = { ...existing, ...data, updatedAt: new Date() };
        mockUsers.set(where.id, updated);
        return updated;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        const existing = mockUsers.get(where.id)!;
        mockUsers.delete(where.id);
        return existing;
      })
    },
    subscription: {
      findUnique: vi.fn(async () => ({ planCode: "PRO", status: "ACTIVE", provider: "payfast", currentPeriodEnd: null }))
    },
    project: { count: vi.fn(async () => 4) },
    asset: { aggregate: vi.fn(async () => ({ _count: { id: 12 }, _sum: { byteLength: 204800 } })) },
    captureJob: { count: vi.fn(async () => 2), findMany: vi.fn(async () => []) },
    privacyRequest: { count: vi.fn(async () => 1), findMany: vi.fn(async () => []) },
    auditLog: {
      create: vi.fn(async ({ data }: { data: { action: string; metadata: unknown } }) => {
        mockAudits.push({ action: data.action, metadata: data.metadata });
        return { id: `aud-${mockAudits.length}`, ...data, createdAt: new Date() };
      }),
      findMany: vi.fn(async () =>
        mockAudits.map((a, idx) => ({ id: `aud-${idx + 1}`, actorId: "admin-1", ...a, createdAt: new Date() }))
      )
    }
  }
}));

import { GET as getUsers, POST as createUser } from "../apps/web/app/api/admin/users/route";
import { PATCH as patchUser, DELETE as deleteUser } from "../apps/web/app/api/admin/users/[userId]/route";
import { GET as getSettings, PATCH as patchSettings } from "../apps/web/app/api/admin/settings/route";
import { GET as getAudit } from "../apps/web/app/api/admin/audit/route";

describe("SaaS Admin User Management & Bespoke Solution Settings", () => {
  beforeEach(() => {
    mockUsers.clear();
    mockSettings.clear();
    mockAudits.length = 0;
    userSeq = 0;
    mockUsers.set("admin-1", {
      id: "admin-1",
      tenantId: "t-1",
      email: "admin@acme.co.za",
      displayName: "Primary Admin",
      passwordHash: "scrypt:salt:hash",
      role: "ADMIN",
      status: "ACTIVE",
      lastLoginAt: null,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    activePrincipal = { subject: "admin-1", tenantId: "t-1", role: "ADMIN", service: false };
  });

  it("enforces strict ADMIN RBAC on all admin user, settings and audit endpoints", async () => {
    activePrincipal = { subject: "editor-1", tenantId: "t-1", role: "EDITOR", service: false };
    const req = new NextRequest("http://localhost:2051/api/admin/users");
    expect((await getUsers(req)).status).toBe(403);
    expect((await getSettings(new NextRequest("http://localhost:2051/api/admin/settings"))).status).toBe(403);
    expect((await getAudit(new NextRequest("http://localhost:2051/api/admin/audit"))).status).toBe(403);
  });

  it("manages SaaS user provisioning, role updates, suspension, last-admin protection and deletion", async () => {
    // Provision new editor
    const createRes = await createUser(
      new NextRequest("http://localhost:2051/api/admin/users", {
        method: "POST",
        headers: { origin: "http://localhost:2051", "content-type": "application/json" },
        body: JSON.stringify({
          email: "lerato@acme.co.za",
          displayName: "Lerato Mokoena",
          password: "SuperSecurePassword2026!",
          role: "EDITOR"
        })
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).user;
    expect(created.email).toBe("lerato@acme.co.za");
    expect(created.role).toBe("EDITOR");

    // Prevent demoting or suspending the last active ADMIN
    const selfDemote = await patchUser(
      new NextRequest("http://localhost:2051/api/admin/users/admin-1", {
        method: "PATCH",
        headers: { origin: "http://localhost:2051", "content-type": "application/json" },
        body: JSON.stringify({ role: "VIEWER" })
      }),
      { params: Promise.resolve({ userId: "admin-1" }) }
    );
    expect(selfDemote.status).toBe(409);

    // Suspend the editor
    const suspendRes = await patchUser(
      new NextRequest(`http://localhost:2051/api/admin/users/${created.id}`, {
        method: "PATCH",
        headers: { origin: "http://localhost:2051", "content-type": "application/json" },
        body: JSON.stringify({ status: "SUSPENDED", role: "VIEWER" })
      }),
      { params: Promise.resolve({ userId: created.id }) }
    );
    expect(suspendRes.status).toBe(200);
    expect((await suspendRes.json()).user.status).toBe("SUSPENDED");

    // Delete the user cleanly
    const delRes = await deleteUser(
      new NextRequest(`http://localhost:2051/api/admin/users/${created.id}`, {
        method: "DELETE",
        headers: { origin: "http://localhost:2051" }
      }),
      { params: Promise.resolve({ userId: created.id }) }
    );
    expect(delRes.status).toBe(200);
    expect(mockAudits.map((a) => a.action)).toEqual(["admin.user.created", "admin.user.updated", "admin.user.deleted"]);
  });

  it("persists bespoke branding, AI, security, compliance settings and AES-256-GCM encrypted secrets without leaking plaintext", async () => {
    const patchRes = await patchSettings(
      new NextRequest("http://localhost:2051/api/admin/settings", {
        method: "PATCH",
        headers: { origin: "http://localhost:2051", "content-type": "application/json" },
        body: JSON.stringify({
          brandConfig: {
            platformName: "ACME STUDIO",
            brandMark: "AS",
            primaryAccentColor: "#38bdf8",
            customDomain: "builder.acme.co.za"
          },
          aiConfig: {
            activeProvider: "openai",
            monthlyTokenBudget: 5000000
          },
          securityConfig: {
            captureTimeoutSeconds: 300,
            enabledEditors: ["preview", "freeform", "puck"]
          },
          complianceConfig: {
            popiaInformationOfficer: "Thabo Ndlovu",
            billingRetentionYears: 7
          },
          secrets: {
            openaiApiKey: "test-ephemeral-openai-key-value-12345"
          }
        })
      })
    );
    expect(patchRes.status).toBe(200);
    const body = await patchRes.json();
    expect(body.settings.brandConfig.platformName).toBe("ACME STUDIO");
    expect(body.settings.brandConfig.primaryAccentColor).toBe("#38bdf8");
    expect(body.settings.securityConfig.enabledEditors).toEqual(["preview", "freeform", "puck"]);
    expect(body.settings.complianceConfig.popiaInformationOfficer).toBe("Thabo Ndlovu");
    expect(body.settings.secretStatus.openaiApiKey).toBe(true);
    // Plaintext secret MUST NEVER appear in the JSON response or stored ciphertext
    expect(JSON.stringify(body)).not.toContain("test-ephemeral-openai-key-value-12345");
    expect(mockSettings.get("t-1")?.encryptedSecrets.openaiApiKey).not.toContain("test-ephemeral-openai-key-value-12345");
  });
});
