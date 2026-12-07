import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { WebsiteIR } from "@visualbliss/shared";
import type { Principal } from "./auth";
import { prisma } from "./prisma";

function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export async function createProject(principal: Principal, website: WebsiteIR, name = website.title) {
  const id = randomUUID();
  const ir: WebsiteIR = { ...website, projectId: id };
  const project = await prisma.$transaction(async (tx) => {
    const saved = await tx.project.create({
      data: { id, tenantId: principal.tenantId, name: name.trim().slice(0, 160), ir: json(ir) }
    });
    await tx.revision.create({ data: { projectId: id, ir: json(ir), label: "Initial revision" } });
    await tx.auditLog.create({
      data: { tenantId: principal.tenantId, actorId: principal.subject, action: "project.created", metadata: { projectId: id, name: saved.name } }
    });
    return saved;
  });
  return { project, website: ir };
}

export async function updateProject(principal: Principal, projectId: string, website: WebsiteIR, name: string, label?: string) {
  const existing = await prisma.project.findFirst({ where: { id: projectId, tenantId: principal.tenantId }, select: { id: true } });
  if (!existing) return null;
  const ir: WebsiteIR = { ...website, projectId };
  const project = await prisma.$transaction(async (tx) => {
    const updated = await tx.project.update({
      where: { id: projectId },
      data: { name: name.trim().slice(0, 160), ir: json(ir) }
    });
    await tx.revision.create({ data: { projectId, ir: json(ir), label: label?.trim().slice(0, 120) || null } });
    await tx.auditLog.create({
      data: { tenantId: principal.tenantId, actorId: principal.subject, action: "project.updated", metadata: { projectId } }
    });
    return updated;
  });
  return { project, website: ir };
}
