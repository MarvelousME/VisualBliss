import { createHash, timingSafeEqual } from "node:crypto";

export type PlanCode = "FREE" | "PRO" | "ENTERPRISE";

export interface PlanEntitlements {
  code: PlanCode;
  name: string;
  monthlyZar: number;
  maxProjects: number;
  maxPagesPerProject: number;
  maxAssetsBytes: number;
  aiMonthlyTokens: number;
  wordpressSync: boolean;
  figmaImport: boolean;
}

export const PLAN_CATALOG: Record<PlanCode, PlanEntitlements> = {
  FREE: {
    code: "FREE",
    name: "Starter Free",
    monthlyZar: 0,
    maxProjects: 3,
    maxPagesPerProject: 5,
    maxAssetsBytes: 50 * 1024 * 1024,
    aiMonthlyTokens: 25_000,
    wordpressSync: false,
    figmaImport: false
  },
  PRO: {
    code: "PRO",
    name: "Studio Pro",
    monthlyZar: 499,
    maxProjects: 50,
    maxPagesPerProject: 50,
    maxAssetsBytes: 2 * 1024 * 1024 * 1024,
    aiMonthlyTokens: 500_000,
    wordpressSync: true,
    figmaImport: true
  },
  ENTERPRISE: {
    code: "ENTERPRISE",
    name: "Enterprise",
    monthlyZar: 2499,
    maxProjects: 1000,
    maxPagesPerProject: 500,
    maxAssetsBytes: 25 * 1024 * 1024 * 1024,
    aiMonthlyTokens: 5_000_000,
    wordpressSync: true,
    figmaImport: true
  }
};

export function getPlanEntitlements(planCode: string | null | undefined, status = "ACTIVE"): PlanEntitlements {
  if (status !== "ACTIVE" && status !== "TRIALING") return PLAN_CATALOG.FREE;
  if (planCode === "PRO" || planCode === "ENTERPRISE") return PLAN_CATALOG[planCode];
  return PLAN_CATALOG.FREE;
}

export function checkQuota(
  entitlements: PlanEntitlements,
  metric: "projects" | "pages" | "assetsBytes",
  currentUsage: number
): { allowed: boolean; limit: number; current: number; message?: string } {
  const limit =
    metric === "projects"
      ? entitlements.maxProjects
      : metric === "pages"
        ? entitlements.maxPagesPerProject
        : entitlements.maxAssetsBytes;
  if (currentUsage >= limit) {
    return {
      allowed: false,
      limit,
      current: currentUsage,
      message: `Plan "${entitlements.name}" quota exceeded for ${metric} (${currentUsage}/${limit}). Upgrade subscription to continue.`
    };
  }
  return { allowed: true, limit, current: currentUsage };
}

function payfastEncode(value: string): string {
  return encodeURIComponent(value.trim()).replace(/%20/g, "+");
}

/**
 * Generates a PayFast MD5 signature per PayFast South Africa ITN specification.
 * Keys with empty values and the "signature" field itself are excluded.
 */
export function generatePayFastSignature(params: Record<string, string>, passphrase = ""): string {
  const pairs: string[] = [];
  for (const [key, val] of Object.entries(params)) {
    if (key === "signature" || val === undefined || val === "") continue;
    pairs.push(`${key}=${payfastEncode(val)}`);
  }
  if (passphrase.trim()) {
    pairs.push(`passphrase=${payfastEncode(passphrase)}`);
  }
  const paramString = pairs.join("&");
  return createHash("md5").update(paramString).digest("hex");
}

export function verifyPayFastSignature(params: Record<string, string>, passphrase = ""): boolean {
  const received = (params.signature ?? "").trim().toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(received)) return false;
  const expected = generatePayFastSignature(params, passphrase).toLowerCase();
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function buildPayFastCheckoutPayload(input: {
  tenantId: string;
  planCode: Exclude<PlanCode, "FREE">;
  email: string;
  returnUrl: string;
  cancelUrl: string;
  notifyUrl: string;
}): { endpoint: string; fields: Record<string, string> } {
  const merchantId = process.env.PAYFAST_MERCHANT_ID;
  const merchantKey = process.env.PAYFAST_MERCHANT_KEY;
  const passphrase = process.env.PAYFAST_PASSPHRASE ?? "";
  const mode = process.env.PAYFAST_MODE === "live" ? "live" : "sandbox";
  if (!merchantId || !merchantKey) {
    throw new Error("PayFast credentials (PAYFAST_MERCHANT_ID / PAYFAST_MERCHANT_KEY) are not configured");
  }
  const plan = PLAN_CATALOG[input.planCode];
  const fields: Record<string, string> = {
    merchant_id: merchantId,
    merchant_key: merchantKey,
    return_url: input.returnUrl,
    cancel_url: input.cancelUrl,
    notify_url: input.notifyUrl,
    email_address: input.email,
    m_payment_id: `vb-${input.tenantId}-${Date.now()}`,
    amount: plan.monthlyZar.toFixed(2),
    item_name: `VisualBliss ${plan.name}`,
    custom_str1: input.tenantId,
    custom_str2: plan.code,
    subscription_type: "1",
    billing_date: new Date().toISOString().slice(0, 10),
    recurring_amount: plan.monthlyZar.toFixed(2),
    frequency: "3",
    cycles: "0"
  };
  fields.signature = generatePayFastSignature(fields, passphrase);
  const endpoint = mode === "live"
    ? "https://www.payfast.co.za/eng/process"
    : "https://sandbox.payfast.co.za/eng/process";
  return { endpoint, fields };
}
