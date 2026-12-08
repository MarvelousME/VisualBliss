import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { applyIRPatch, demoWebsite, renderPageMarkup } from "../packages/shared/src";
import { computeWordPressSyncDiff, mergeWordPressExportIntoIR, sha256, type WordPressExportPayload } from "../apps/web/lib/wordpress-sync";

const mocks = vi.hoisted(() => ({
  authenticateRequest: vi.fn(),
  hasRole: vi.fn(),
  sameOriginForCookieMutation: vi.fn(),
  projectFindFirst: vi.fn(),
  mappingFindMany: vi.fn(),
  mappingUpsert: vi.fn(),
  auditCreate: vi.fn(),
  updateProject: vi.fn()
}));

vi.mock("../apps/web/lib/auth", () => ({
  authenticateRequest: mocks.authenticateRequest,
  hasRole: mocks.hasRole,
  sameOriginForCookieMutation: mocks.sameOriginForCookieMutation
}));

vi.mock("../apps/web/lib/prisma", () => ({
  prisma: {
    project: { findFirst: mocks.projectFindFirst },
    wordPressSyncMapping: { findMany: mocks.mappingFindMany, upsert: mocks.mappingUpsert },
    auditLog: { create: mocks.auditCreate }
  }
}));

vi.mock("../apps/web/lib/project-service", () => ({
  updateProject: mocks.updateProject
}));

import { GET as previewSyncDiff, POST as runSync } from "../apps/web/app/api/projects/[projectId]/sync/wordpress/route";

describe("VB-R18 WordPress bidirectional sync (import, edit, diff, conflict, idempotent retry & tenant boundaries)", () => {
  const origToken = process.env.WORDPRESS_SERVICE_TOKEN;
  const origUrl = process.env.WORDPRESS_API_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.WORDPRESS_SERVICE_TOKEN = "test-service-token-with-at-least-32-bytes";
    process.env.WORDPRESS_API_URL = "http://wordpress/index.php?rest_route=/visualbliss/v1/projects/publish";
    mocks.authenticateRequest.mockResolvedValue({
      subject: "user-1",
      tenantId: "tenant-alpha",
      role: "EDITOR",
      service: false
    });
    mocks.hasRole.mockReturnValue(true);
    mocks.sameOriginForCookieMutation.mockReturnValue(true);
    mocks.mappingUpsert.mockResolvedValue({});
    mocks.auditCreate.mockResolvedValue({});
  });

  afterAll(() => {
    if (origToken === undefined) delete process.env.WORDPRESS_SERVICE_TOKEN; else process.env.WORDPRESS_SERVICE_TOKEN = origToken;
    if (origUrl === undefined) delete process.env.WORDPRESS_API_URL; else process.env.WORDPRESS_API_URL = origUrl;
  });

  it("imports WP pages & media idempotently, computes diff and detects local+remote conflicts", () => {
    const base = demoWebsite();
    const wpExport: WordPressExportPayload = {
      site_name: "WordPress Demo",
      site_url: "http://localhost:2050/",
      pages: [
        {
          id: 42,
          post_type: "page",
          slug: "services",
          title: "Services",
          status: "publish",
          content: "<section><h1>Our Services</h1><p>Design & Engineering</p></section>",
          content_hash: sha256("<section><h1>Our Services</h1><p>Design & Engineering</p></section>"),
          modified_gmt: "2026-12-08 10:00:00",
          link: "http://localhost:2050/?page_id=42",
          visualbliss_project_id: "",
          visualbliss_revision_id: ""
        }
      ],
      media: [
        {
          id: 7,
          title: "studio-banner",
          mime_type: "image/png",
          url: "http://localhost:2050/wp-content/uploads/banner.png",
          alt: "Studio banner",
          asset_hash: "a".repeat(64)
        }
      ]
    };

    // 1. First import creates /services page and imports 1 media asset
    const firstMerge = mergeWordPressExportIntoIR(base, wpExport, []);
    expect(firstMerge.website.pages.some((p) => p.slug === "services")).toBe(true);
    expect(firstMerge.importedMediaCount).toBe(1);
    expect(firstMerge.website.assets.some((a) => a.id === "asset-wp-7")).toBe(true);

    // 2. Reimport with existing mapping is idempotent (no duplicate page or media)
    const servicesPage = firstMerge.website.pages.find((p) => p.slug === "services")!;
    const lastSyncedMarkupHash = sha256(renderPageMarkup(firstMerge.website, servicesPage.id));
    const mappings = [{
      pageId: servicesPage.id,
      remotePostId: 42,
      remoteContentHash: lastSyncedMarkupHash,
      remoteModifiedGmt: "2026-12-08 10:00:00",
      localRevisionId: null
    }];

    const secondMerge = mergeWordPressExportIntoIR(firstMerge.website, wpExport, mappings);
    expect(secondMerge.website.pages).toHaveLength(firstMerge.website.pages.length);
    expect(secondMerge.importedMediaCount).toBe(0);

    // 3. Edit locally AND simulate remote edit -> diff reports CONFLICT!
    const locallyEdited = applyIRPatch(firstMerge.website, {
      op: "updateNodeProps",
      pageId: servicesPage.id,
      nodeId: servicesPage.root.children[0].id,
      props: { text: "Local Studio Edit" },
      merge: true
    });
    const remoteChangedPages = [{
      ...wpExport.pages[0],
      content: "<section><h1>Remote WP Admin Edit</h1></section>",
      content_hash: sha256("<section><h1>Remote WP Admin Edit</h1></section>")
    }];

    const diffs = computeWordPressSyncDiff(locallyEdited, remoteChangedPages, mappings);
    const serviceDiff = diffs.find((d) => d.pageId === servicesPage.id);
    expect(serviceDiff?.state).toBe("conflict");
  });

  it("enforces conflict HTTP 409 on push, resolves with keep-local, and enforces tenant isolation", async () => {
    const site = demoWebsite();
    mocks.projectFindFirst.mockResolvedValue({ id: "proj-1", name: site.title, ir: site });
    mocks.mappingFindMany.mockResolvedValue([{
      pageId: "page-home",
      remotePostId: 10,
      remoteContentHash: "old-hash-123",
      remoteModifiedGmt: "2026-12-08 09:00:00",
      localRevisionId: null
    }]);

    // 1. Push hits conflict (409 from WordPress connector)
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ conflict: true, remote_hash: "remote-edited-hash" }), { status: 409 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 10, status: "draft", content_hash: "new-synced-hash", modified_gmt: "2026-12-08 11:00:00" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const conflictRes = await runSync(
        new NextRequest("http://localhost/api/projects/proj-1/sync/wordpress", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost" },
          body: JSON.stringify({ action: "push" })
        }),
        { params: Promise.resolve({ projectId: "proj-1" }) }
      );
      expect(conflictRes.status).toBe(409);

      // 2. Retry with explicit conflict resolution "keep-local" succeeds idempotently
      const resolvedRes = await runSync(
        new NextRequest("http://localhost/api/projects/proj-1/sync/wordpress", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost" },
          body: JSON.stringify({ action: "push", resolution: "keep-local" })
        }),
        { params: Promise.resolve({ projectId: "proj-1" }) }
      );
      expect(resolvedRes.status).toBe(200);
      expect(mocks.mappingUpsert).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }

    // 3. Cross-tenant boundary returns 404
    mocks.projectFindFirst.mockResolvedValue(null);
    const crossTenant = await previewSyncDiff(
      new NextRequest("http://localhost/api/projects/proj-1/sync/wordpress"),
      { params: Promise.resolve({ projectId: "proj-1" }) }
    );
    expect(crossTenant.status).toBe(404);
  });
});
