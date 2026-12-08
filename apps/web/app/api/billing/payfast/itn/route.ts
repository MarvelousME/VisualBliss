import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { PLAN_CATALOG, verifyPayFastSignature, type PlanCode } from "../../../../../lib/payfast";
import { prisma } from "../../../../../lib/prisma";

export async function POST(request: NextRequest) {
  const merchantId = process.env.PAYFAST_MERCHANT_ID;
  const passphrase = process.env.PAYFAST_PASSPHRASE ?? "";
  if (!merchantId) {
    return NextResponse.json({ error: "PayFast merchant is not configured" }, { status: 503 });
  }

  const rawBody = await request.text();
  if (!rawBody || rawBody.length > 64 * 1024) {
    return NextResponse.json({ error: "Invalid ITN payload size" }, { status: 400 });
  }

  const formParams = new URLSearchParams(rawBody);
  const params: Record<string, string> = {};
  for (const [k, v] of formParams.entries()) params[k] = v;

  // 1. Constant-time cryptographic signature check
  if (!verifyPayFastSignature(params, passphrase)) {
    return NextResponse.json({ error: "Invalid PayFast signature" }, { status: 403 });
  }

  // 2. Merchant ID match
  if (params.merchant_id !== merchantId) {
    return NextResponse.json({ error: "Merchant ID mismatch" }, { status: 403 });
  }

  const eventId = params.pf_payment_id?.trim();
  const tenantId = params.custom_str1?.trim();
  const planCode = params.custom_str2?.trim() as PlanCode;
  const paymentStatus = params.payment_status?.trim().toUpperCase();
  const amountGross = params.amount_gross?.trim() ?? "0.00";

  if (!eventId || !tenantId || (planCode !== "PRO" && planCode !== "ENTERPRISE")) {
    return NextResponse.json({ error: "Missing required ITN fields" }, { status: 400 });
  }

  // 3. Amount verification against plan catalog
  const expectedAmount = PLAN_CATALOG[planCode].monthlyZar.toFixed(2);
  if (paymentStatus === "COMPLETE" && Number(amountGross).toFixed(2) !== expectedAmount) {
    return NextResponse.json({ error: "Payment amount does not match selected plan" }, { status: 400 });
  }

  // 4. Server-to-server PayFast ITN validation (when enabled / not skipped in unit mock)
  if (process.env.PAYFAST_VALIDATE_REMOTE !== "false") {
    const mode = process.env.PAYFAST_MODE === "live" ? "live" : "sandbox";
    const validateUrl = mode === "live"
      ? "https://www.payfast.co.za/eng/query/validate"
      : "https://sandbox.payfast.co.za/eng/query/validate";
    const valRes = await fetch(validateUrl, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: rawBody
    }).catch(() => null);
    const valText = valRes ? (await valRes.text()).trim() : "";
    if (!valRes || !valRes.ok || valText !== "VALID") {
      return NextResponse.json({ error: "PayFast server ITN validation failed" }, { status: 403 });
    }
  }

  // 5. Idempotency check (duplicate callback must NOT re-apply or error!)
  const alreadyProcessed = await prisma.paymentWebhookEvent.findUnique({
    where: { providerEventId: eventId },
    select: { id: true }
  });
  if (alreadyProcessed) {
    return NextResponse.json({ received: true, duplicate: true, eventId });
  }

  const nextStatus = paymentStatus === "COMPLETE"
    ? "ACTIVE"
    : paymentStatus === "CANCELLED"
      ? "CANCELLED"
      : "PAST_DUE";

  const periodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await tx.paymentWebhookEvent.create({
      data: {
        tenantId,
        provider: "payfast",
        providerEventId: eventId,
        paymentStatus: paymentStatus || "UNKNOWN",
        amountGross,
        payload: JSON.parse(JSON.stringify(params)) as Prisma.InputJsonValue
      }
    });

    await tx.subscription.upsert({
      where: { tenantId },
      create: {
        tenantId,
        planCode,
        status: nextStatus,
        payfastToken: params.token || null,
        currentPeriodStart: new Date(),
        currentPeriodEnd: periodEnd,
        cancelledAt: nextStatus === "CANCELLED" ? new Date() : null
      },
      update: {
        planCode,
        status: nextStatus,
        payfastToken: params.token || undefined,
        currentPeriodEnd: nextStatus === "ACTIVE" ? periodEnd : undefined,
        cancelledAt: nextStatus === "CANCELLED" ? new Date() : null
      }
    });

    await tx.auditLog.create({
      data: {
        tenantId,
        actorId: "payfast-itn",
        action: "billing.payfast.itn",
        metadata: { eventId, planCode, paymentStatus, amountGross }
      }
    });
  });

  return NextResponse.json({ received: true, duplicate: false, eventId, status: nextStatus });
}
