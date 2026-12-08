import { NextRequest, NextResponse } from "next/server";
import { WebsiteIRSchema, createBlankPage, normalizeRoute, type IRPatchOperation } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../../lib/auth";
import { prisma } from "../../../../../lib/prisma";
import { applyProjectPatches } from "../../../../../lib/project-service";

type RouteContext = { params: Promise<{ projectId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { projectId } = await context.params;
  const project = await prisma.project.findFirst({
    where: { id: projectId, tenantId: principal.tenantId },
    select: { id: true, ir: true }
  });
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  const website = WebsiteIRSchema.parse(project.ir);
  return NextResponse.json({
    activePageId: website.activePageId,
    pages: website.pages.map((p) => ({
      id: p.id,
      slug: p.slug,
      route: p.route,
      title: p.title,
      isHome: p.isHome,
      layoutId: p.layoutId,
      seo: p.seo
    })),
    sharedLayouts: website.sharedLayouts,
    navigation: website.navigation
  });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const { projectId } = await context.params;
  const body = await request.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  if (!title || title.length > 160) {
    return NextResponse.json({ error: "Page title (1-160 characters) is required" }, { status: 400 });
  }

  const project = await prisma.project.findFirst({
    where: { id: projectId, tenantId: principal.tenantId },
    select: { id: true, ir: true }
  });
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const website = WebsiteIRSchema.parse(project.ir);
  const requestedRoute = typeof body?.route === "string" ? normalizeRoute(body.route) : undefined;
  const newPage = createBlankPage(website, {
    title,
    route: requestedRoute,
    slug: typeof body?.slug === "string" ? body.slug : undefined,
    layoutId: typeof body?.layoutId === "string" ? body.layoutId : undefined,
    seo: typeof body?.seo === "object" && body.seo !== null ? body.seo : undefined
  });

  if (website.pages.some((p) => normalizeRoute(p.route) === normalizeRoute(newPage.route))) {
    return NextResponse.json({ error: `Route "${newPage.route}" already exists in this project` }, { status: 409 });
  }
  if (website.pages.some((p) => p.slug === newPage.slug)) {
    return NextResponse.json({ error: `Slug "${newPage.slug}" already exists in this project` }, { status: 409 });
  }

  const ops: IRPatchOperation[] = [{ op: "upsertPage", page: newPage }];
  if (body?.addToNavigation !== false) {
    ops.push({
      op: "setNavigation",
      items: [
        ...website.navigation,
        {
          id: `nav-${newPage.id}`,
          label: newPage.title.slice(0, 80),
          pageId: newPage.id,
          href: newPage.route,
          target: "_self",
          order: website.navigation.length
        }
      ]
    });
  }
  if (body?.select !== false) {
    ops.push({ op: "selectPage", pageId: newPage.id });
  }

  try {
    const updated = await applyProjectPatches(principal, projectId, ops, `Add page ${newPage.route}`);
    if (!updated) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    return NextResponse.json({ page: newPage, website: updated.website }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Could not create page" }, { status: 400 });
  }
}
