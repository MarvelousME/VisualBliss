import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import {
  AnyWebsiteIRSchema,
  WebsiteIRSchema,
  applyIRPatches,
  mergeWebsiteIRAppend,
  migrateIRv1ToV2,
  validateWebsiteIRIntegrity,
  type IRPatchOperation,
  type WebsiteIR
} from "@visualbliss/shared";
import type { Principal } from "./auth";
import { prisma } from "./prisma";

function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export async function createProject(principal: Principal, website: WebsiteIR, name = website.title) {
  const id = randomUUID();
  const normalized = WebsiteIRSchema.parse({ ...website, projectId: id });
  const integrity = validateWebsiteIRIntegrity(normalized);
  if (!integrity.valid) {
    throw new Error(`Invalid Website IR: ${integrity.errors.map((e) => e.message).join("; ")}`);
  }
  const project = await prisma.$transaction(async (tx) => {
    const saved = await tx.project.create({
      data: {
        id,
        tenantId: principal.tenantId,
        name: name.trim().slice(0, 160),
        irSchemaVersion: normalized.schemaVersion,
        ir: json(normalized)
      }
    });
    await tx.revision.create({
      data: {
        projectId: id,
        irSchemaVersion: normalized.schemaVersion,
        ir: json(normalized),
        label: "Initial revision"
      }
    });
    await tx.auditLog.create({
      data: {
        tenantId: principal.tenantId,
        actorId: principal.subject,
        action: "project.created",
        metadata: { projectId: id, name: saved.name, irSchemaVersion: normalized.schemaVersion }
      }
    });
    return saved;
  });
  return { project, website: normalized };
}

export async function updateProject(principal: Principal, projectId: string, website: WebsiteIR, name: string, label?: string) {
  const existing = await prisma.project.findFirst({ where: { id: projectId, tenantId: principal.tenantId }, select: { id: true } });
  if (!existing) return null;
  const normalized = WebsiteIRSchema.parse({ ...website, projectId });
  const integrity = validateWebsiteIRIntegrity(normalized);
  if (!integrity.valid) {
    throw new Error(`Invalid Website IR: ${integrity.errors.map((e) => e.message).join("; ")}`);
  }
  const project = await prisma.$transaction(async (tx) => {
    const updated = await tx.project.update({
      where: { id: projectId },
      data: {
        name: name.trim().slice(0, 160),
        irSchemaVersion: normalized.schemaVersion,
        ir: json(normalized)
      }
    });
    await tx.revision.create({
      data: {
        projectId,
        irSchemaVersion: normalized.schemaVersion,
        ir: json(normalized),
        label: label?.trim().slice(0, 120) || null
      }
    });
    await tx.auditLog.create({
      data: {
        tenantId: principal.tenantId,
        actorId: principal.subject,
        action: "project.updated",
        metadata: { projectId, irSchemaVersion: normalized.schemaVersion }
      }
    });
    return updated;
  });
  return { project, website: normalized };
}

export async function appendToProject(
  principal: Principal,
  projectId: string,
  incomingWebsite: WebsiteIR,
  label = "Resume Wizard append",
  options?: { stylingOnly?: boolean }
) {
  const existing = await prisma.project.findFirst({
    where: { id: projectId, tenantId: principal.tenantId },
    select: { id: true, name: true, ir: true }
  });
  if (!existing) return null;

  const currentIR = WebsiteIRSchema.parse(existing.ir);
  const merged = mergeWebsiteIRAppend(currentIR, incomingWebsite, options);
  const updated = await updateProject(principal, projectId, merged.website, existing.name, label);
  if (!updated) return null;
  return { ...updated, mergeStats: merged };
}

/**
 * Non-destructively migrates a stored v1.0 project to canonical v2.0.
 * Original v1.0 revisions are preserved untouched; a new v2.0 revision and
 * ProjectMigrationLog entry are recorded atomically.
 */
export async function migrateStoredProjectToV2(principal: Principal, projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, tenantId: principal.tenantId },
    select: { id: true, name: true, ir: true, irSchemaVersion: true }
  });
  if (!project) return null;

  const raw = AnyWebsiteIRSchema.parse(project.ir);
  if (raw.schemaVersion === "2.0") {
    return { project, website: raw, migrated: false };
  }

  const latestV1Revision = await prisma.revision.findFirst({
    where: { projectId },
    orderBy: { createdAt: "desc" },
    select: { id: true }
  });

  const migrated = migrateIRv1ToV2(raw, { originalRevisionId: latestV1Revision?.id });
  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.project.update({
      where: { id: projectId },
      data: { irSchemaVersion: "2.0", ir: json(migrated) }
    });
    const migratedRev = await tx.revision.create({
      data: {
        projectId,
        irSchemaVersion: "2.0",
        ir: json(migrated),
        label: "Migrated IR v1.0 -> v2.0"
      }
    });
    await tx.projectMigrationLog.create({
      data: {
        projectId,
        fromVersion: "1.0",
        toVersion: "2.0",
        sourceRevisionId: latestV1Revision?.id ?? null,
        migratedRevisionId: migratedRev.id,
        status: "COMPLETED",
        details: { pagesCreated: migrated.pages.length, tokensMigrated: migrated.tokens.length }
      }
    });
    await tx.auditLog.create({
      data: {
        tenantId: principal.tenantId,
        actorId: principal.subject,
        action: "project.migrated_ir_v2",
        metadata: { projectId, sourceRevisionId: latestV1Revision?.id ?? null, migratedRevisionId: migratedRev.id }
      }
    });
    return { updated, migratedRev };
  });

  return { project: result.updated, website: migrated, migrated: true, migratedRevisionId: result.migratedRev.id };
}

/**
 * Atomically applies validated IR patch operations to a tenant-scoped project,
 * creating a new immutable revision and audit log entry within one DB transaction.
 */
export async function applyProjectPatches(
  principal: Principal,
  projectId: string,
  operations: IRPatchOperation[],
  label = "IR patch update"
) {
  const existing = await prisma.project.findFirst({
    where: { id: projectId, tenantId: principal.tenantId },
    select: { id: true, name: true, ir: true }
  });
  if (!existing) return null;

  const currentIR = WebsiteIRSchema.parse(existing.ir);
  const patched = applyIRPatches(currentIR, operations);
  const nextIR = patched.website;

  const project = await prisma.$transaction(async (tx) => {
    const updated = await tx.project.update({
      where: { id: projectId },
      data: {
        name: nextIR.title.trim().slice(0, 160),
        irSchemaVersion: nextIR.schemaVersion,
        ir: json(nextIR)
      }
    });
    const revision = await tx.revision.create({
      data: {
        projectId,
        irSchemaVersion: nextIR.schemaVersion,
        ir: json(nextIR),
        label: label.trim().slice(0, 120)
      }
    });
    await tx.auditLog.create({
      data: {
        tenantId: principal.tenantId,
        actorId: principal.subject,
        action: "project.patched",
        metadata: { projectId, operations: operations.map((o) => o.op), revisionId: revision.id }
      }
    });
    return { updated, revision };
  });

  return { project: project.updated, revision: project.revision, website: nextIR };
}
