import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { getAssetStorage } from "../../../../lib/asset-storage";
import { prisma } from "../../../../lib/prisma";

export const POPIA_LEGAL_RETENTION_EXCEPTIONS = [
  {
    recordType: "PaymentWebhookEvent",
    statute: "South African Tax Administration Act 28 of 2011 (Section 29) & POPIA Section 14(1)(a)",
    retentionPeriodDays: 1825,
    treatment: "Retained in anonymized/de-identified financial ledger for 5 years for statutory tax audit compliance."
  },
  {
    recordType: "AuditLog & PrivacyRequest",
    statute: "POPIA Section 14(1)(b) & Security Accountability Evidence",
    retentionPeriodDays: 365,
    treatment: "Retained to evidence lawful processing, security incident response and completion of deletion requests."
  }
];

/**
 * POPIA Section 24 — Authorized Data Deletion across DB & Asset Storage with documented
 * statutory retention exceptions.
 */
export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "ADMIN")) {
    return NextResponse.json({ error: "Tenant Administrator role is required for tenant data deletion" }, { status: 403 });
  }
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const body = await request.json().catch(() => null);
  if (body?.confirm !== "DELETE_TENANT_DATA") {
    return NextResponse.json(
      { error: 'Explicit confirmation { "confirm": "DELETE_TENANT_DATA" } is required' },
      { status: 400 }
    );
  }

  // 1. Collect tenant asset storage keys before DB removal
  const assets = await prisma.asset.findMany({
    where: { tenantId: principal.tenantId },
    select: { id: true, storageKey: true }
  });

  // 2. Delete tenant-owned operational data atomically while retaining legally mandated tax/audit records
  const counts = await prisma.$transaction(async (tx) => {
    const deletedLinks = await tx.projectAssetLink.deleteMany({ where: { tenantId: principal.tenantId } });
    const deletedProjects = await tx.project.deleteMany({ where: { tenantId: principal.tenantId } });
    const deletedAssets = await tx.asset.deleteMany({ where: { tenantId: principal.tenantId } });
    const deletedCaptureJobs = await tx.captureJob.deleteMany({ where: { tenantId: principal.tenantId } });
    const deletedLibrary = await tx.libraryItem.deleteMany({ where: { tenantId: principal.tenantId } });
    const deletedTokens = await tx.integrationToken.deleteMany({ where: { tenantId: principal.tenantId } });

    const retainedBillingCount = await tx.paymentWebhookEvent.count({ where: { tenantId: principal.tenantId } });

    const privacyReq = await tx.privacyRequest.create({
      data: {
        tenantId: principal.tenantId,
        actorId: principal.subject,
        requestType: "DELETION",
        status: "COMPLETED",
        retentionExceptions: POPIA_LEGAL_RETENTION_EXCEPTIONS,
        summary: {
          deletedProjects: deletedProjects.count,
          deletedAssets: deletedAssets.count,
          deletedAssetLinks: deletedLinks.count,
          deletedCaptureJobs: deletedCaptureJobs.count,
          deletedLibraryItems: deletedLibrary.count,
          deletedIntegrationTokens: deletedTokens.count,
          retainedBillingRecordsForTaxLaw: retainedBillingCount
        },
        completedAt: new Date()
      }
    });

    await tx.auditLog.create({
      data: {
        tenantId: principal.tenantId,
        actorId: principal.subject,
        action: "privacy.popia.deleted",
        metadata: {
          privacyRequestId: privacyReq.id,
          deletedProjects: deletedProjects.count,
          deletedAssets: deletedAssets.count,
          retentionExceptionsApplied: POPIA_LEGAL_RETENTION_EXCEPTIONS.length
        }
      }
    });

    return {
      privacyRequestId: privacyReq.id,
      deletedProjects: deletedProjects.count,
      deletedAssets: deletedAssets.count,
      deletedCaptureJobs: deletedCaptureJobs.count,
      deletedLibraryItems: deletedLibrary.count,
      deletedIntegrationTokens: deletedTokens.count,
      retainedBillingRecordsForTaxLaw: retainedBillingCount
    };
  });

  // 3. Remove asset binaries from disk storage
  const storage = getAssetStorage();
  let deletedStorageFiles = 0;
  for (const asset of assets) {
    await storage.delete(asset.storageKey);
    deletedStorageFiles += 1;
  }

  return NextResponse.json({
    deleted: true,
    ...counts,
    deletedStorageFiles,
    retentionExceptions: POPIA_LEGAL_RETENTION_EXCEPTIONS
  });
}
