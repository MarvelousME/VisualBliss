import { NextRequest, NextResponse } from "next/server";
import { WebsiteIRSchema, renderPageMarkup } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../../../lib/auth";
import { prisma } from "../../../../../../lib/prisma";
import { updateProject } from "../../../../../../lib/project-service";
import {
  computeWordPressSyncDiff,
  mergeWordPressExportIntoIR,
  sha256,
  type WordPressExportPayload
} from "../../../../../../lib/wordpress-sync";

type RouteContext = { params: Promise<{ projectId: string }> };

function resolveWpRestUrl(routeSuffix: string): URL | null {
  const publishUrl = process.env.WORDPRESS_API_URL ?? "http://wordpress/index.php?rest_route=/visualbliss/v1/projects/publish";
  try {
    const parsed = new URL(publishUrl);
    if (parsed.searchParams.has("rest_route")) {
      parsed.searchParams.set("rest_route", `/visualbliss/v1/${routeSuffix}`);
      return parsed;
    }
    return new URL(`/wp-json/visualbliss/v1/${routeSuffix}`, parsed.origin);
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { projectId } = await context.params;
  const project = await prisma.project.findFirst({
    where: { id: projectId, tenantId: principal.tenantId },
    select: { id: true, name: true, ir: true }
  });
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const serviceToken = process.env.WORDPRESS_SERVICE_TOKEN;
  const exportUrl = resolveWpRestUrl("content/export");
  if (!serviceToken || Buffer.byteLength(serviceToken) < 32 || !exportUrl) {
    return NextResponse.json({ error: "WordPress sync is not configured" }, { status: 503 });
  }

  const res = await fetch(exportUrl, {
    signal: AbortSignal.timeout(15_000),
    headers: { authorization: `Bearer ${serviceToken}` }
  }).catch(() => null);
  if (!res || !res.ok) {
    return NextResponse.json({ error: "Unable to fetch WordPress content for diff preview" }, { status: 502 });
  }

  const exported = await res.json() as WordPressExportPayload;
  const mappings = await prisma.wordPressSyncMapping.findMany({
    where: { tenantId: principal.tenantId, projectId }
  });
  const website = WebsiteIRSchema.parse(project.ir);
  const diffs = computeWordPressSyncDiff(website, exported.pages ?? [], mappings);

  return NextResponse.json({
    projectId,
    diffs,
    conflicts: diffs.filter((d) => d.state === "conflict"),
    remoteMediaCount: exported.media?.length ?? 0
  });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const { projectId } = await context.params;
  const body = await request.json().catch(() => null);
  const action = body?.action;
  if (!["pull", "push"].includes(action)) {
    return NextResponse.json({ error: 'action must be "pull" or "push"' }, { status: 400 });
  }

  const project = await prisma.project.findFirst({
    where: { id: projectId, tenantId: principal.tenantId },
    select: { id: true, name: true, ir: true }
  });
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const serviceToken = process.env.WORDPRESS_SERVICE_TOKEN;
  if (!serviceToken || Buffer.byteLength(serviceToken) < 32) {
    return NextResponse.json({ error: "WordPress sync is not configured" }, { status: 503 });
  }

  const website = WebsiteIRSchema.parse(project.ir);
  const mappings = await prisma.wordPressSyncMapping.findMany({
    where: { tenantId: principal.tenantId, projectId }
  });

  if (action === "pull") {
    const exportUrl = resolveWpRestUrl("content/export");
    if (!exportUrl) return NextResponse.json({ error: "Invalid WordPress URL" }, { status: 503 });
    const res = await fetch(exportUrl, {
      signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Bearer ${serviceToken}` }
    }).catch(() => null);
    if (!res || !res.ok) {
      return NextResponse.json({ error: "Unable to pull content from WordPress" }, { status: 502 });
    }
    const exported = await res.json() as WordPressExportPayload;
    const merged = mergeWordPressExportIntoIR(website, exported, mappings);
    const saved = await updateProject(principal, projectId, merged.website, merged.website.title, "WordPress pull sync");
    if (!saved) return NextResponse.json({ error: "Project not found" }, { status: 404 });

    for (const item of merged.importedPageIds) {
      await prisma.wordPressSyncMapping.upsert({
        where: { tenantId_projectId_pageId: { tenantId: principal.tenantId, projectId, pageId: item.pageId } },
        create: {
          tenantId: principal.tenantId,
          projectId,
          pageId: item.pageId,
          remotePostId: item.remotePostId,
          remoteContentHash: item.remoteContentHash,
          remoteModifiedGmt: item.remoteModifiedGmt,
          lastSyncedAt: new Date()
        },
        update: {
          remotePostId: item.remotePostId,
          remoteContentHash: item.remoteContentHash,
          remoteModifiedGmt: item.remoteModifiedGmt,
          lastSyncedAt: new Date()
        }
      });
    }

    return NextResponse.json({
      action: "pull",
      website: saved.website,
      syncedPages: merged.importedPageIds.length,
      importedMediaCount: merged.importedMediaCount
    });
  }

  // Push all pages idempotently with conflict detection
  const publishUrl = resolveWpRestUrl("projects/publish");
  if (!publishUrl) return NextResponse.json({ error: "Invalid WordPress URL" }, { status: 503 });
  const force = body?.resolution === "keep-local";
  const status = body?.status === "publish" ? "publish" : "draft";
  const mappingByPage = new Map(mappings.map((m) => [m.pageId, m]));
  const pushed: Array<{ pageId: string; remotePostId: number; status: string }> = [];

  for (const page of website.pages) {
    const existing = mappingByPage.get(page.id);
    const markup = renderPageMarkup(website, page.id);
    const pushRes = await fetch(publishUrl, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
      headers: {
        authorization: `Bearer ${serviceToken}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        project_id: project.id,
        page_slug: page.slug,
        title: page.title,
        content: markup,
        status,
        expected_remote_hash: existing?.remoteContentHash ?? "",
        force
      })
    }).catch(() => null);

    if (!pushRes) return NextResponse.json({ error: "Unable to reach WordPress during push sync" }, { status: 502 });
    if (pushRes.status === 409) {
      const conflictBody = await pushRes.json().catch(() => ({}));
      return NextResponse.json({
        conflict: true,
        pageId: page.id,
        message: "Conflict detected: remote WordPress page changed since last sync. Retry with resolution: 'keep-local' or run pull.",
        remote: conflictBody
      }, { status: 409 });
    }
    if (!pushRes.ok) {
      return NextResponse.json({ error: `WordPress rejected page "${page.slug}" (HTTP ${pushRes.status})` }, { status: 502 });
    }

    const result = await pushRes.json() as { id: number; status: string; content_hash?: string; modified_gmt?: string };
    const finalHash = result.content_hash ?? sha256(markup);
    await prisma.wordPressSyncMapping.upsert({
      where: { tenantId_projectId_pageId: { tenantId: principal.tenantId, projectId, pageId: page.id } },
      create: {
        tenantId: principal.tenantId,
        projectId,
        pageId: page.id,
        remotePostId: result.id,
        remoteContentHash: finalHash,
        remoteModifiedGmt: result.modified_gmt ?? "",
        lastSyncedAt: new Date()
      },
      update: {
        remotePostId: result.id,
        remoteContentHash: finalHash,
        remoteModifiedGmt: result.modified_gmt ?? "",
        lastSyncedAt: new Date()
      }
    });
    pushed.push({ pageId: page.id, remotePostId: result.id, status: result.status });
  }

  await prisma.auditLog.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      action: "project.wordpress.synced",
      metadata: { projectId, pages: pushed.length, force }
    }
  });

  return NextResponse.json({ action: "push", pushed });
}
