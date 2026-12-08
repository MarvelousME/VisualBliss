import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { PLAN_CATALOG, buildPayFastCheckoutPayload, checkQuota, getPlanEntitlements } from "../../../../lib/payfast";
import { prisma } from "../../../../lib/prisma";

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const subscription = await prisma.subscription.findUnique({ where: { tenantId: principal.tenantId } });
  const entitlements = getPlanEntitlements(subscription?.planCode, subscription?.status);
  const projectCount = await prisma.project.count({ where: { tenantId: principal.tenantId } });
  const assetAggregate = await prisma.asset.aggregate({
    where: { tenantId: principal.tenantId },
    _sum: { byteLength: true }
  });
  const totalAssetBytes = assetAggregate._sum.byteLength ?? 0;

  return NextResponse.json({
    subscription: subscription ?? { planCode: "FREE", status: "ACTIVE" },
    entitlements,
    quotas: {
      projects: checkQuota(entitlements, "projects", projectCount),
      assetsBytes: checkQuota(entitlements, "assetsBytes", totalAssetBytes)
    },
    plans: Object.values(PLAN_CATALOG),
    payfastConfigured: Boolean(process.env.PAYFAST_MERCHANT_ID && process.env.PAYFAST_MERCHANT_KEY)
  });
}

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "ADMIN")) return NextResponse.json({ error: "Admin role required for billing changes" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const body = await request.json().catch(() => null);
  const planCode = body?.planCode;
  if (planCode !== "PRO" && planCode !== "ENTERPRISE") {
    return NextResponse.json({ error: "planCode must be PRO or ENTERPRISE" }, { status: 400 });
  }

  const user = await prisma.user.findUnique({ where: { id: principal.subject }, select: { email: true } });
  const origin = process.env.VISUALBLISS_APP_ORIGIN ?? request.nextUrl.origin;

  try {
    const checkout = buildPayFastCheckoutPayload({
      tenantId: principal.tenantId,
      planCode,
      email: user?.email ?? "billing@visualbliss.local",
      returnUrl: `${origin}/?billing=success`,
      cancelUrl: `${origin}/?billing=cancelled`,
      notifyUrl: `${origin}/api/billing/payfast/itn`
    });
    return NextResponse.json({ checkout });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "PayFast is not configured" }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "ADMIN")) return NextResponse.json({ error: "Admin role required for billing changes" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const existing = await prisma.subscription.findUnique({ where: { tenantId: principal.tenantId } });
  if (!existing) return NextResponse.json({ error: "No active paid subscription found" }, { status: 404 });

  const cancelled = await prisma.subscription.update({
    where: { tenantId: principal.tenantId },
    data: { status: "CANCELLED", cancelledAt: new Date() }
  });

  await prisma.auditLog.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      action: "billing.subscription.cancelled",
      metadata: { planCode: cancelled.planCode }
    }
  });

  return NextResponse.json({ subscription: cancelled, effectiveEntitlements: PLAN_CATALOG.FREE });
}
