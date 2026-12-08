import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";

/**
 * POPIA Section 23 — Authorized Data Subject Access & Portability Export.
 * Exports tenant/subject records across DB without exposing password hashes or encrypted OAuth tokens.
 */
export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const [user, tenant, projects, assets, subscription, paymentEvents, auditLogs] = await Promise.all([
    prisma.user.findUnique({
      where: { id: principal.subject },
      select: { id: true, email: true, role: true, createdAt: true, updatedAt: true }
    }),
    prisma.tenant.findUnique({
      where: { id: principal.tenantId },
      select: { id: true, name: true, slug: true, createdAt: true }
    }),
    prisma.project.findMany({
      where: { tenantId: principal.tenantId },
      select: { id: true, name: true, irSchemaVersion: true, createdAt: true, updatedAt: true }
    }),
    prisma.asset.findMany({
      where: { tenantId: principal.tenantId },
      select: { id: true, filename: true, mimeType: true, byteLength: true, contentHash: true, alt: true, createdAt: true }
    }),
    prisma.subscription.findUnique({
      where: { tenantId: principal.tenantId },
      select: { planCode: true, status: true, currentPeriodStart: true, currentPeriodEnd: true, cancelledAt: true }
    }),
    prisma.paymentWebhookEvent.findMany({
      where: { tenantId: principal.tenantId },
      select: { providerEventId: true, paymentStatus: true, amountGross: true, processedAt: true },
      orderBy: { processedAt: "desc" },
      take: 100
    }),
    prisma.auditLog.findMany({
      where: { tenantId: principal.tenantId },
      select: { id: true, action: true, actorId: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 250
    })
  ]);

  const privacyReq = await prisma.privacyRequest.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      requestType: "ACCESS_EXPORT",
      status: "COMPLETED",
      summary: { projectCount: projects.length, assetCount: assets.length, paymentCount: paymentEvents.length },
      completedAt: new Date()
    }
  });

  await prisma.auditLog.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      action: "privacy.popia.exported",
      metadata: { privacyRequestId: privacyReq.id }
    }
  });

  return NextResponse.json(
    {
      privacyRequestId: privacyReq.id,
      exportedAt: new Date().toISOString(),
      legislation: "POPIA (Protection of Personal Information Act 4 of 2013, South Africa)",
      subject: user,
      tenant,
      projects,
      assets,
      billing: { subscription, paymentEvents },
      auditLogs
    },
    { headers: { "cache-control": "private, no-store" } }
  );
}
