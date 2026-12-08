import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  PLAN_CATALOG,
  checkQuota,
  generatePayFastSignature,
  getPlanEntitlements,
  verifyPayFastSignature
} from "../apps/web/lib/payfast";

const mocks = vi.hoisted(() => ({
  authenticateRequest: vi.fn(),
  hasRole: vi.fn(),
  sameOriginForCookieMutation: vi.fn(),
  eventFindUnique: vi.fn(),
  eventCreate: vi.fn(),
  subFindUnique: vi.fn(),
  subUpsert: vi.fn(),
  subUpdate: vi.fn(),
  auditCreate: vi.fn()
}));

vi.mock("../apps/web/lib/auth", () => ({
  authenticateRequest: mocks.authenticateRequest,
  hasRole: mocks.hasRole,
  sameOriginForCookieMutation: mocks.sameOriginForCookieMutation
}));

vi.mock("../apps/web/lib/prisma", () => ({
  prisma: {
    paymentWebhookEvent: { findUnique: mocks.eventFindUnique, create: mocks.eventCreate },
    subscription: { findUnique: mocks.subFindUnique, upsert: mocks.subUpsert, update: mocks.subUpdate },
    auditLog: { create: mocks.auditCreate },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        paymentWebhookEvent: { create: mocks.eventCreate },
        subscription: { upsert: mocks.subUpsert },
        auditLog: { create: mocks.auditCreate }
      })
  }
}));

import { POST as handlePayFastItn } from "../apps/web/app/api/billing/payfast/itn/route";
import { DELETE as cancelSubscription } from "../apps/web/app/api/billing/subscription/route";

describe("VB-R19 SaaS subscriptions, quotas & PayFast ITN security", () => {
  const origMerchantId = process.env.PAYFAST_MERCHANT_ID;
  const origMerchantKey = process.env.PAYFAST_MERCHANT_KEY;
  const origPassphrase = process.env.PAYFAST_PASSPHRASE;
  const origValidateRemote = process.env.PAYFAST_VALIDATE_REMOTE;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.PAYFAST_MERCHANT_ID = "10000100";
    process.env.PAYFAST_MERCHANT_KEY = "46f0cd694581a";
    process.env.PAYFAST_PASSPHRASE = "sandbox-passphrase-test";
    process.env.PAYFAST_VALIDATE_REMOTE = "true";
    mocks.authenticateRequest.mockResolvedValue({
      subject: "admin-1",
      tenantId: "tenant-1",
      role: "ADMIN",
      service: false
    });
    mocks.hasRole.mockReturnValue(true);
    mocks.sameOriginForCookieMutation.mockReturnValue(true);
    mocks.eventCreate.mockResolvedValue({});
    mocks.subUpsert.mockResolvedValue({});
    mocks.auditCreate.mockResolvedValue({});
  });

  afterAll(() => {
    if (origMerchantId === undefined) delete process.env.PAYFAST_MERCHANT_ID; else process.env.PAYFAST_MERCHANT_ID = origMerchantId;
    if (origMerchantKey === undefined) delete process.env.PAYFAST_MERCHANT_KEY; else process.env.PAYFAST_MERCHANT_KEY = origMerchantKey;
    if (origPassphrase === undefined) delete process.env.PAYFAST_PASSPHRASE; else process.env.PAYFAST_PASSPHRASE = origPassphrase;
    if (origValidateRemote === undefined) delete process.env.PAYFAST_VALIDATE_REMOTE; else process.env.PAYFAST_VALIDATE_REMOTE = origValidateRemote;
  });

  it("verifies PayFast signatures, rejects tampered signatures, enforces idempotency on duplicate callbacks, and handles cancellation & quotas", async () => {
    const baseFields: Record<string, string> = {
      merchant_id: "10000100",
      pf_payment_id: "pf-evt-9001",
      payment_status: "COMPLETE",
      amount_gross: PLAN_CATALOG.PRO.monthlyZar.toFixed(2),
      custom_str1: "tenant-1",
      custom_str2: "PRO",
      token: "tok-sub-1"
    };
    const validSig = generatePayFastSignature(baseFields, "sandbox-passphrase-test");
    const signedFields = { ...baseFields, signature: validSig };
    expect(verifyPayFastSignature(signedFields, "sandbox-passphrase-test")).toBe(true);
    expect(verifyPayFastSignature({ ...signedFields, amount_gross: "1.00" }, "sandbox-passphrase-test")).toBe(false);

    // 1. Invalid signature rejected with HTTP 403
    const badRes = await handlePayFastItn(new NextRequest("http://localhost/api/billing/payfast/itn", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ ...baseFields, signature: "0".repeat(32) }).toString()
    }));
    expect(badRes.status).toBe(403);

    // 2. Valid sandbox ITN callback activates PRO subscription
    const fetchMock = vi.fn().mockImplementation(async () => new Response("VALID", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      mocks.eventFindUnique.mockResolvedValueOnce(null);
      const okRes = await handlePayFastItn(new NextRequest("http://localhost/api/billing/payfast/itn", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(signedFields).toString()
      }));
      expect(okRes.status).toBe(200);
      const okBody = await okRes.json();
      expect(okBody.duplicate).toBe(false);
      expect(okBody.status).toBe("ACTIVE");
      expect(mocks.subUpsert).toHaveBeenCalledOnce();

      // 3. Duplicate callback is idempotent (returns 200 duplicate:true without re-mutating subscription)
      mocks.eventFindUnique.mockResolvedValueOnce({ id: "evt-row-1" });
      const dupRes = await handlePayFastItn(new NextRequest("http://localhost/api/billing/payfast/itn", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(signedFields).toString()
      }));
      expect(dupRes.status).toBe(200);
      expect((await dupRes.json()).duplicate).toBe(true);
      expect(mocks.subUpsert).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }

    // 4. Cancellation downgrades effective entitlements to FREE
    mocks.subFindUnique.mockResolvedValueOnce({ tenantId: "tenant-1", planCode: "PRO", status: "ACTIVE" });
    mocks.subUpdate.mockResolvedValueOnce({ tenantId: "tenant-1", planCode: "PRO", status: "CANCELLED" });
    const cancelRes = await cancelSubscription(new NextRequest("http://localhost/api/billing/subscription", {
      method: "DELETE",
      headers: { origin: "http://localhost" }
    }));
    expect(cancelRes.status).toBe(200);
    const cancelledEntitlements = getPlanEntitlements("PRO", "CANCELLED");
    expect(cancelledEntitlements.code).toBe("FREE");

    // 5. Quota enforcement blocks project creation at FREE limit (3 projects)
    expect(checkQuota(cancelledEntitlements, "projects", 2).allowed).toBe(true);
    expect(checkQuota(cancelledEntitlements, "projects", 3).allowed).toBe(false);
    expect(checkQuota(PLAN_CATALOG.PRO, "projects", 3).allowed).toBe(true);
  });
});
