import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";
import {
  PLAN_SEAT_LIMITS,
  TenantSettingsPatchSchema,
  getTenantSettings,
  updateTenantSettings
} from "../../../../lib/tenant-settings";

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "ADMIN")) return NextResponse.json({ error: "Administrator role required" }, { status: 403 });

  const [settings, userCount, projectCount, assetAgg, subscription, captureJobCount, privacyCount] = await Promise.all([
    getTenantSettings(principal.tenantId),
    prisma.user.count({ where: { tenantId: principal.tenantId } }),
    prisma.project.count({ where: { tenantId: principal.tenantId } }),
    prisma.asset.aggregate({
      where: { tenantId: principal.tenantId },
      _count: { id: true },
      _sum: { byteLength: true }
    }),
    prisma.subscription.findUnique({ where: { tenantId: principal.tenantId } }),
    prisma.captureJob.count({ where: { tenantId: principal.tenantId } }),
    prisma.privacyRequest.count({ where: { tenantId: principal.tenantId } })
  ]);

  const planCode = subscription?.planCode ?? "FREE";

  return NextResponse.json({
    settings,
    usage: {
      users: userCount,
      seatLimit: PLAN_SEAT_LIMITS[planCode] ?? 5,
      projects: projectCount,
      assets: assetAgg._count.id,
      assetStorageBytes: assetAgg._sum.byteLength ?? 0,
      captureJobs: captureJobCount,
      privacyRequests: privacyCount
    },
    subscription: subscription ?? {
      planCode: "FREE",
      status: "ACTIVE",
      provider: "manual",
      currentPeriodEnd: null
    },
    runtimeDiagnostics: {
      scraperWorkerConfigured: Boolean(process.env.SCRAPER_WORKER_URL && process.env.SCRAPER_WORKER_TOKEN),
      databaseConnected: true,
      nodeVersion: process.version
    }
  });
}

export async function PATCH(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "ADMIN")) return NextResponse.json({ error: "Administrator role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const parsed = TenantSettingsPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid settings payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const settings = await updateTenantSettings(principal.tenantId, principal.subject, parsed.data);
  return NextResponse.json({ settings });
}
