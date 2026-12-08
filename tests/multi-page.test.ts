import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  addPageToWebsite,
  applyIRPatches,
  createDefaultSharedLayout,
  demoWebsite,
  renderPageHtml,
  resolvePageByRoute
} from "../packages/shared/src";

const mocks = vi.hoisted(() => ({
  authenticateRequest: vi.fn(),
  hasRole: vi.fn(),
  sameOriginForCookieMutation: vi.fn(),
  findFirst: vi.fn(),
  updateProject: vi.fn(),
  createRevision: vi.fn(),
  createAudit: vi.fn()
}));

vi.mock("../apps/web/lib/auth", () => ({
  authenticateRequest: mocks.authenticateRequest,
  hasRole: mocks.hasRole,
  sameOriginForCookieMutation: mocks.sameOriginForCookieMutation
}));

vi.mock("../apps/web/lib/prisma", () => ({
  prisma: {
    project: { findFirst: mocks.findFirst, update: mocks.updateProject },
    revision: { create: mocks.createRevision },
    auditLog: { create: mocks.createAudit },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        project: { update: mocks.updateProject },
        revision: { create: mocks.createRevision },
        auditLog: { create: mocks.createAudit }
      })
  }
}));

import { GET as listPages, POST as createPage } from "../apps/web/app/api/projects/[projectId]/pages/route";
import { DELETE as deletePage, PATCH as patchPage } from "../apps/web/app/api/projects/[projectId]/pages/[pageId]/route";

describe("VB-R05 Multi-page website architecture", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticateRequest.mockResolvedValue({
      subject: "user-1",
      tenantId: "tenant-a",
      role: "EDITOR",
      service: false
    });
    mocks.hasRole.mockReturnValue(true);
    mocks.sameOriginForCookieMutation.mockReturnValue(true);
    mocks.updateProject.mockImplementation(async ({ data }: { data: { ir: unknown; name: string } }) => ({
      id: "proj-1",
      name: data.name,
      ir: data.ir
    }));
    mocks.createRevision.mockResolvedValue({ id: "rev-2" });
    mocks.createAudit.mockResolvedValue({});
  });

  it("creates three pages, attaches shared layout + SEO, navigates previews and supports rollback", () => {
    const initial = demoWebsite();
    const step1 = addPageToWebsite(initial, {
      title: "About",
      route: "/about",
      seo: { title: "About Aster & Oak", description: "Our story" }
    });
    const step2 = addPageToWebsite(step1.website, {
      title: "Pricing",
      route: "/pricing",
      seo: { title: "Pricing Plans", description: "Transparent pricing" }
    });

    const layout = createDefaultSharedLayout(step2.website, "Main Layout");
    const withLayout = applyIRPatches(step2.website, [
      { op: "upsertLayout", layout },
      ...step2.website.pages.map((p) => ({ op: "updatePageMeta" as const, pageId: p.id, layoutId: layout.id }))
    ]).website;

    expect(withLayout.pages).toHaveLength(3);
    expect(withLayout.pages.map((p) => p.route)).toEqual(["/", "/about", "/pricing"]);
    expect(withLayout.navigation).toHaveLength(3);

    // Navigate preview across all three routes
    const aboutPage = resolvePageByRoute(withLayout, "/about");
    const pricingPage = resolvePageByRoute(withLayout, "/pricing");
    expect(aboutPage).toBeDefined();
    expect(pricingPage).toBeDefined();

    const aboutHtml = renderPageHtml(withLayout, aboutPage!.id);
    expect(aboutHtml).toContain("<title>About Aster &amp; Oak</title>");
    expect(aboutHtml).toContain('meta name="description" content="Our story"');
    expect(aboutHtml).toContain("<header");
    expect(aboutHtml).toContain("<footer");
    expect(aboutHtml).toContain("About");

    const pricingHtml = renderPageHtml(withLayout, pricingPage!.id);
    expect(pricingHtml).toContain("<title>Pricing Plans</title>");
    expect(pricingHtml).toContain("Pricing");

    // Duplicate route rejected by IR patch integrity
    expect(() => addPageToWebsite(withLayout, { title: "Pricing Copy", route: "/pricing" }))
      .toThrow(/DUPLICATE_PAGE_ROUTE/i);

    // Rollback check: initial snapshot remains untouched with 1 page
    expect(initial.pages).toHaveLength(1);
  });

  it("enforces route uniqueness, atomic persistence, role checks and cross-tenant isolation via Pages API", async () => {
    const site = demoWebsite();
    mocks.findFirst.mockResolvedValue({ id: "proj-1", name: site.title, ir: site });

    // Create /about atomically
    const createRes = await createPage(
      new NextRequest("http://localhost/api/projects/proj-1/pages", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost" },
        body: JSON.stringify({ title: "About", route: "/about" })
      }),
      { params: Promise.resolve({ projectId: "proj-1" }) }
    );
    expect(createRes.status).toBe(201);
    const createdBody = await createRes.json();
    expect(createdBody.website.pages).toHaveLength(2);
    expect(mocks.createRevision).toHaveBeenCalledOnce();
    expect(mocks.createAudit).toHaveBeenCalledOnce();

    // Reject duplicate route "/"
    const dupRes = await createPage(
      new NextRequest("http://localhost/api/projects/proj-1/pages", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost" },
        body: JSON.stringify({ title: "Duplicate Home", route: "/" })
      }),
      { params: Promise.resolve({ projectId: "proj-1" }) }
    );
    expect(dupRes.status).toBe(409);

    // Update page SEO & route
    mocks.findFirst.mockResolvedValue({ id: "proj-1", name: site.title, ir: createdBody.website });
    const aboutId = createdBody.page.id as string;
    const patchRes = await patchPage(
      new NextRequest(`http://localhost/api/projects/proj-1/pages/${aboutId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", origin: "http://localhost" },
        body: JSON.stringify({ seo: { description: "Updated SEO" }, select: true })
      }),
      { params: Promise.resolve({ projectId: "proj-1", pageId: aboutId }) }
    );
    expect(patchRes.status).toBe(200);

    // Delete page
    const delRes = await deletePage(
      new NextRequest(`http://localhost/api/projects/proj-1/pages/${aboutId}`, {
        method: "DELETE",
        headers: { origin: "http://localhost" }
      }),
      { params: Promise.resolve({ projectId: "proj-1", pageId: aboutId }) }
    );
    expect(delRes.status).toBe(200);

    // Cross-tenant isolation: findFirst with tenant-b returns null -> 404
    mocks.findFirst.mockResolvedValue(null);
    const crossTenant = await listPages(
      new NextRequest("http://localhost/api/projects/proj-1/pages"),
      { params: Promise.resolve({ projectId: "proj-1" }) }
    );
    expect(crossTenant.status).toBe(404);

    // VIEWER denied mutation -> 403
    mocks.hasRole.mockReturnValue(false);
    const viewerDenied = await createPage(
      new NextRequest("http://localhost/api/projects/proj-1/pages", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost" },
        body: JSON.stringify({ title: "Nope", route: "/nope" })
      }),
      { params: Promise.resolve({ projectId: "proj-1" }) }
    );
    expect(viewerDenied.status).toBe(403);
  });
});
