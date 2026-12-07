import { NextRequest, NextResponse } from "next/server";
import { WebsiteIRSchema } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../lib/auth";
import { prisma } from "../../../lib/prisma";
import { createProject } from "../../../lib/project-service";

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const projects = await prisma.project.findMany({
    where: { tenantId: principal.tenantId },
    select: { id: true, name: true, ir: true, createdAt: true, updatedAt: true },
    orderBy: { updatedAt: "desc" }
  });
  return NextResponse.json({ projects });
}

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  const parsed = WebsiteIRSchema.safeParse(body.website);
  if (!parsed.success) return NextResponse.json({ error: "Invalid Website IR", issues: parsed.error.issues }, { status: 400 });
  const saved = await createProject(principal, parsed.data, String(body.name ?? parsed.data.title));
  return NextResponse.json({ id: saved.project.id, project: saved.website }, { status: 201 });
}
