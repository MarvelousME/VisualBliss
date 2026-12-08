import { NextRequest, NextResponse } from "next/server";
import { WebsiteIRSchema, normalizeRoute, type IRPatchOperation } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../../../lib/auth";
import { prisma } from "../../../../../../lib/prisma";
import { applyProjectPatches } from "../../../../../../lib/project-service";

type RouteContext = { params: Promise<{ projectId: string; pageId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { projectId, pageId } = await context.params;
  const project = await prisma.project.findFirst({
    where: { id: projectId, tenantId: principal.tenantId },
    select: { id: true, ir: true }
  });
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  const website = WebsiteIRSchema.parse(project.ir);
  const page = website.pages.find((p) => p.id === pageId);
  if (!page) return NextResponse.json({ error: "Page not found" }, { status: 404 });
  return NextResponse.json({ page });
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const { projectId, pageId } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });

  const project = await prisma.project.findFirst({
    where: { id: projectId, tenantId: principal.tenantId },
    select: { id: true, ir: true }
  });
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const website = WebsiteIRSchema.parse(project.ir);
  if (!website.pages.some((p) => p.id === pageId)) {
    return NextResponse.json({ error: "Page not found" }, { status: 404 });
  }

  const ops: IRPatchOperation[] = [];
  if (typeof body.route === "string") {
    const normalized = normalizeRoute(body.route);
    const conflict = website.pages.some((p) => p.id !== pageId && normalizeRoute(p.route) === normalized);
    if (conflict) {
      return NextResponse.json({ error: `Route "${normalized}" is already in use` }, { status: 409 });
    }
  }

  if (body.title !== undefined || body.slug !== undefined || body.route !== undefined || body.layoutId !== undefined || body.isHome !== undefined) {
    ops.push({
      op: "updatePageMeta",
      pageId,
      ...(typeof body.title === "string" ? { title: body.title.trim() } : {}),
      ...(typeof body.slug === "string" ? { slug: body.slug.trim() } : {}),
      ...(typeof body.route === "string" ? { route: normalizeRoute(body.route) } : {}),
      ...(body.layoutId !== undefined ? { layoutId: body.layoutId === null ? null : String(body.layoutId) } : {}),
      ...(typeof body.isHome === "boolean" ? { isHome: body.isHome } : {})
    });
  }

  if (body.seo && typeof body.seo === "object") {
    ops.push({ op: "updatePageSeo", pageId, seo: body.seo });
  }

  if (body.select === true) {
    ops.push({ op: "selectPage", pageId });
  }

  if (ops.length === 0) {
    return NextResponse.json({ error: "No valid page updates supplied" }, { status: 400 });
  }

  try {
    const updated = await applyProjectPatches(principal, projectId, ops, `Update page ${pageId}`);
    if (!updated) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    return NextResponse.json({ website: updated.website });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Page update failed" }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const { projectId, pageId } = await context.params;
  try {
    const updated = await applyProjectPatches(principal, projectId, [{ op: "deletePage", pageId }], `Delete page ${pageId}`);
    if (!updated) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    return NextResponse.json({ website: updated.website });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Could not delete page";
    const status = msg.includes("not found") ? 404 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
