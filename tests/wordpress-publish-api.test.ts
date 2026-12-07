import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { demoWebsite } from "../packages/shared/src";

const mocks = vi.hoisted(() => ({
  authenticateRequest: vi.fn(),
  hasRole: vi.fn(),
  sameOriginForCookieMutation: vi.fn(),
  findFirst: vi.fn(),
  createAudit: vi.fn()
}));

vi.mock("../apps/web/lib/auth", () => ({
  authenticateRequest: mocks.authenticateRequest,
  hasRole: mocks.hasRole,
  sameOriginForCookieMutation: mocks.sameOriginForCookieMutation
}));
vi.mock("../apps/web/lib/prisma", () => ({
  prisma: { project: { findFirst: mocks.findFirst }, auditLog: { create: mocks.createAudit } }
}));

import { POST } from "../apps/web/app/api/projects/[projectId]/publish/route";

describe("WordPress publish endpoint", () => {
  const originalToken = process.env.WORDPRESS_SERVICE_TOKEN;
  const originalUrl = process.env.WORDPRESS_API_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.WORDPRESS_SERVICE_TOKEN = "test-service-token-with-at-least-32-bytes";
    process.env.WORDPRESS_API_URL = "http://wordpress/wp-json/visualbliss/v1/projects/publish";
    mocks.authenticateRequest.mockResolvedValue({
      subject: "user-1", tenantId: "tenant-1", role: "EDITOR", service: false
    });

    afterAll(() => {
      if (originalToken === undefined) delete process.env.WORDPRESS_SERVICE_TOKEN;
      else process.env.WORDPRESS_SERVICE_TOKEN = originalToken;
      if (originalUrl === undefined) delete process.env.WORDPRESS_API_URL;
      else process.env.WORDPRESS_API_URL = originalUrl;
    });
    mocks.hasRole.mockReturnValue(true);
    mocks.sameOriginForCookieMutation.mockReturnValue(true);
    mocks.findFirst.mockResolvedValue({ id: "project-1", name: "Published project", ir: demoWebsite() });
    mocks.createAudit.mockResolvedValue({});
  });

  it("publishes sanitized stored IR as a draft through the private WordPress service", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: 12, link: "http://localhost:2050/?page_id=12", status: "draft"
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const request = new NextRequest("http://localhost/api/projects/project-1/publish", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost" },
        body: JSON.stringify({})
      });
      const response = await POST(request, { params: Promise.resolve({ projectId: "project-1" }) });
      expect(response.status).toBe(200);
      expect(fetchMock).toHaveBeenCalledOnce();
      const [url, options] = fetchMock.mock.calls[0] as [URL, RequestInit];
      expect(url.hostname).toBe("wordpress");
      expect(new Headers(options.headers).get("authorization")).toBe(`Bearer ${process.env.WORDPRESS_SERVICE_TOKEN}`);
      expect(JSON.parse(String(options.body))).toMatchObject({
        project_id: "project-1", status: "draft", title: "Published project"
      });
      expect(JSON.parse(String(options.body)).content).toContain("<main");
      expect(mocks.createAudit).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ action: "project.published", tenantId: "tenant-1" })
      }));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects roles and refuses cross-tenant/nonexistent projects", async () => {
    mocks.hasRole.mockReturnValue(false);
    const request = new NextRequest("http://localhost/api/projects/project-1/publish", { method: "POST", body: "{}" });
    const denied = await POST(request, { params: Promise.resolve({ projectId: "project-1" }) });
    expect(denied.status).toBe(403);

    mocks.hasRole.mockReturnValue(true);
    mocks.findFirst.mockResolvedValue(null);
    const missing = await POST(request, { params: Promise.resolve({ projectId: "project-1" }) });
    expect(missing.status).toBe(404);
  });

  it("rejects invalid publication status before making an outbound request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    try {
      const request = new NextRequest("http://localhost/api/projects/project-1/publish", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "private" })
      });
      const response = await POST(request, { params: Promise.resolve({ projectId: "project-1" }) });
      expect(response.status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
