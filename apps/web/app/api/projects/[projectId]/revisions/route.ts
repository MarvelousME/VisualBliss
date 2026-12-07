import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { WebsiteIRSchema } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../../lib/auth";
import { prisma } from "../../../../../lib/prisma";

type RouteContext = { params: Promise<{ projectId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { projectId } = await context.params;
  const project = await prisma.project.findFirst({ where: { id: projectId, tenantId: principal.tenantId }, select: { id: true } });
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  const revisions = await prisma.revision.findMany({
    where: { projectId },
    select: { id: true, label: true, createdAt: true },
    orderBy: { createdAt: "desc" }
  });
  return NextResponse.json({ revisions });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const { projectId } = await context.params;
  const body = await request.json().catch(() => null);
  if (typeof body?.revisionId !== "string") return NextResponse.json({ error: "revisionId is required" }, { status: 400 });
  const project = await prisma.project.findFirst({ where: { id: projectId, tenantId: principal.tenantId }, select: { id: true } });
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  const revision = await prisma.revision.findFirst({ where: { id: body.revisionId, projectId } });
  if (!revision) return NextResponse.json({ error: "Revision not found" }, { status: 404 });
  const validatedIR = WebsiteIRSchema.parse(revision.ir);
  const ir = JSON.parse(JSON.stringify(validatedIR)) as Prisma.InputJsonValue;
  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.project.update({ where: { id: projectId }, data: { ir } });
    const rollback = await tx.revision.create({ data: { projectId, ir, label: `Rollback to ${revision.id}` } });
    await tx.auditLog.create({
      data: { tenantId: principal.tenantId, actorId: principal.subject, action: "project.rollback", metadata: { projectId, revisionId: revision.id } }
    });
    return { updated, rollback };
  });
  return NextResponse.json({ project: result.updated, revision: result.rollback });
}
