import { NextRequest, NextResponse } from "next/server";
import { WebsiteIRSchema } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";
import { updateProject } from "../../../../lib/project-service";

type RouteContext = { params: Promise<{ projectId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { projectId } = await context.params;
  const project = await prisma.project.findFirst({ where: { id: projectId, tenantId: principal.tenantId } });
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  return NextResponse.json({ project });
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const { projectId } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  const parsed = WebsiteIRSchema.safeParse(body?.website);
  if (!parsed.success) return NextResponse.json({ error: "Invalid Website IR", issues: parsed.error.issues }, { status: 400 });
  const updated = await updateProject(principal, projectId, parsed.data, String(body.name ?? parsed.data.title), typeof body.label === "string" ? body.label : undefined);
  if (!updated) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  return NextResponse.json({ id: updated.project.id, website: updated.website });
}
