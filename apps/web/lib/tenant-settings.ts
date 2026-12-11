import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { encryptToken } from "./token-crypto";

export const BrandConfigSchema = z.object({
  platformName: z.string().min(1).max(80).default("VISUALBLISS"),
  brandMark: z.string().min(1).max(4).default("V"),
  tagline: z.string().max(160).default("Enterprise Visual Website Engineering"),
  logoUrl: z.string().max(500).default(""),
  faviconUrl: z.string().max(500).default(""),
  primaryAccentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#b8cf66"),
  surfaceColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#111311"),
  customDomain: z.string().max(255).default(""),
  supportEmail: z.string().max(254).default("admin@visualbliss.local"),
  footerText: z.string().max(200).default("Powered by VisualBliss Enterprise"),
  defaultTheme: z.enum(["dark", "light"]).default("dark"),
  defaultLocale: z.string().min(2).max(20).default("en-ZA"),
  customCss: z.string().max(20000).default("")
});

export const AiConfigSchema = z.object({
  activeProvider: z.enum(["ollama", "openai", "anthropic"]).default("ollama"),
  openaiModel: z.string().min(1).max(100).default("gpt-4o-mini"),
  anthropicModel: z.string().min(1).max(100).default("claude-3-5-haiku-latest"),
  ollamaBaseUrl: z.string().max(500).default(""),
  ollamaModel: z.string().min(1).max(100).default("llama3.2"),
  monthlyTokenBudget: z.number().int().min(1000).max(500_000_000).default(2_000_000),
  maxTokensPerRun: z.number().int().min(256).max(128_000).default(16_000),
  requirePatchApproval: z.boolean().default(true)
});

export const IntegrationsConfigSchema = z.object({
  wordpressApiUrl: z.string().max(500).default(""),
  wordpressStudioUrl: z.string().max(500).default(""),
  defaultPublishStatus: z.enum(["draft", "publish"]).default("draft"),
  figmaEnabled: z.boolean().default(false),
  figmaClientId: z.string().max(200).default(""),
  payfastMerchantId: z.string().max(100).default(""),
  payfastSandbox: z.boolean().default(true)
});

export const SecurityConfigSchema = z.object({
  allowPublicSignup: z.boolean().default(false),
  enforceStrongPasswords: z.boolean().default(true),
  sessionTtlHours: z.number().int().min(1).max(720).default(12),
  maxLoginAttempts: z.number().int().min(3).max(50).default(10),
  allowedEmailDomains: z.array(z.string().max(120)).max(50).default([]),
  captureTimeoutSeconds: z.number().int().min(30).max(600).default(300),
  maxAssetsPerImport: z.number().int().min(10).max(1000).default(250),
  maxImportTotalMb: z.number().int().min(5).max(500).default(100),
  maxZipSizeMb: z.number().int().min(5).max(500).default(100),
  enabledEditors: z.array(z.enum(["preview", "freeform", "grapesjs", "puck", "craftjs"])).min(1).default(["preview", "freeform", "grapesjs", "puck", "craftjs"]),
  defaultEditor: z.enum(["preview", "freeform", "grapesjs", "puck", "craftjs"]).default("preview")
});

export const ComplianceConfigSchema = z.object({
  popiaInformationOfficer: z.string().max(160).default("Information Officer"),
  popiaContactEmail: z.string().max(254).default("privacy@visualbliss.local"),
  billingRetentionYears: z.number().int().min(1).max(15).default(5),
  auditRetentionYears: z.number().int().min(1).max(15).default(3),
  privacyPolicyUrl: z.string().max(500).default(""),
  termsOfServiceUrl: z.string().max(500).default(""),
  requireUrlCaptureAuthorization: z.boolean().default(true)
});

export const SecretUpdatesSchema = z.object({
  openaiApiKey: z.string().max(500).nullable().optional(),
  anthropicApiKey: z.string().max(500).nullable().optional(),
  wordpressServiceToken: z.string().max(500).nullable().optional(),
  figmaClientSecret: z.string().max(500).nullable().optional(),
  payfastMerchantKey: z.string().max(500).nullable().optional(),
  payfastPassphrase: z.string().max(500).nullable().optional()
});

export const TenantSettingsPatchSchema = z.object({
  tenantName: z.string().min(1).max(120).optional(),
  brandConfig: BrandConfigSchema.partial().optional(),
  aiConfig: AiConfigSchema.partial().optional(),
  integrationsConfig: IntegrationsConfigSchema.partial().optional(),
  securityConfig: SecurityConfigSchema.partial().optional(),
  complianceConfig: ComplianceConfigSchema.partial().optional(),
  secrets: SecretUpdatesSchema.optional()
});

export type BrandConfig = z.infer<typeof BrandConfigSchema>;
export type AiConfig = z.infer<typeof AiConfigSchema>;
export type IntegrationsConfig = z.infer<typeof IntegrationsConfigSchema>;
export type SecurityConfig = z.infer<typeof SecurityConfigSchema>;
export type ComplianceConfig = z.infer<typeof ComplianceConfigSchema>;
export type TenantSettingsPatch = z.infer<typeof TenantSettingsPatchSchema>;

export interface SecretStatusMap {
  openaiApiKey: boolean;
  anthropicApiKey: boolean;
  wordpressServiceToken: boolean;
  figmaClientSecret: boolean;
  payfastMerchantKey: boolean;
  payfastPassphrase: boolean;
}

export interface ResolvedTenantSettings {
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  brandConfig: BrandConfig;
  aiConfig: AiConfig;
  integrationsConfig: IntegrationsConfig;
  securityConfig: SecurityConfig;
  complianceConfig: ComplianceConfig;
  secretStatus: SecretStatusMap;
  updatedAt: string | null;
  updatedBy: string | null;
}

export const PLAN_SEAT_LIMITS: Record<string, number> = {
  FREE: 5,
  PRO: 25,
  ENTERPRISE: 500
};

function toJson(val: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(val)) as Prisma.InputJsonValue;
}

export async function getTenantSettings(tenantId: string): Promise<ResolvedTenantSettings> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: { settings: true }
  });
  if (!tenant) throw new Error("Tenant not found");

  const row = tenant.settings;
  const enc = (row?.encryptedSecrets && typeof row.encryptedSecrets === "object"
    ? row.encryptedSecrets
    : {}) as Record<string, string | undefined>;

  return {
    tenantId: tenant.id,
    tenantName: tenant.name,
    tenantSlug: tenant.slug,
    brandConfig: BrandConfigSchema.parse(row?.brandConfig ?? {}),
    aiConfig: AiConfigSchema.parse({
      activeProvider: process.env.AI_PROVIDER === "openai" || process.env.AI_PROVIDER === "anthropic" ? process.env.AI_PROVIDER : "ollama",
      openaiModel: process.env.OPENAI_MODEL || "gpt-4o-mini",
      anthropicModel: process.env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest",
      ollamaBaseUrl: process.env.OLLAMA_BASE_URL || "",
      ollamaModel: process.env.OLLAMA_MODEL || "llama3.2",
      ...(row?.aiConfig && typeof row.aiConfig === "object" ? row.aiConfig : {})
    }),
    integrationsConfig: IntegrationsConfigSchema.parse({
      wordpressApiUrl: process.env.WORDPRESS_API_URL || "",
      wordpressStudioUrl: process.env.VISUALBLISS_APP_ORIGIN || "",
      figmaClientId: process.env.FIGMA_CLIENT_ID || "",
      payfastMerchantId: process.env.PAYFAST_MERCHANT_ID || "",
      ...(row?.integrationsConfig && typeof row.integrationsConfig === "object" ? row.integrationsConfig : {})
    }),
    securityConfig: SecurityConfigSchema.parse(row?.securityConfig ?? {}),
    complianceConfig: ComplianceConfigSchema.parse(row?.complianceConfig ?? {}),
    secretStatus: {
      openaiApiKey: Boolean(enc.openaiApiKey || process.env.OPENAI_API_KEY),
      anthropicApiKey: Boolean(enc.anthropicApiKey || process.env.ANTHROPIC_API_KEY),
      wordpressServiceToken: Boolean(enc.wordpressServiceToken || process.env.WORDPRESS_SERVICE_TOKEN),
      figmaClientSecret: Boolean(enc.figmaClientSecret || process.env.FIGMA_CLIENT_SECRET),
      payfastMerchantKey: Boolean(enc.payfastMerchantKey || process.env.PAYFAST_MERCHANT_KEY),
      payfastPassphrase: Boolean(enc.payfastPassphrase || process.env.PAYFAST_PASSPHRASE)
    },
    updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
    updatedBy: row?.updatedBy ?? null
  };
}

export async function updateTenantSettings(
  tenantId: string,
  actorId: string,
  patch: TenantSettingsPatch
): Promise<ResolvedTenantSettings> {
  const current = await getTenantSettings(tenantId);
  const existingRow = await prisma.tenantSettings.findUnique({ where: { tenantId } });
  const encryptedSecrets: Record<string, string> = existingRow?.encryptedSecrets && typeof existingRow.encryptedSecrets === "object"
    ? { ...(existingRow.encryptedSecrets as Record<string, string>) }
    : {};

  const changedSections: string[] = [];

  if (patch.tenantName && patch.tenantName !== current.tenantName) {
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { name: patch.tenantName.trim() }
    });
    changedSections.push("tenantName");
  }

  const nextBrand = patch.brandConfig ? BrandConfigSchema.parse({ ...current.brandConfig, ...patch.brandConfig }) : current.brandConfig;
  if (patch.brandConfig) changedSections.push("brandConfig");

  const nextAi = patch.aiConfig ? AiConfigSchema.parse({ ...current.aiConfig, ...patch.aiConfig }) : current.aiConfig;
  if (patch.aiConfig) changedSections.push("aiConfig");

  const nextIntegrations = patch.integrationsConfig
    ? IntegrationsConfigSchema.parse({ ...current.integrationsConfig, ...patch.integrationsConfig })
    : current.integrationsConfig;
  if (patch.integrationsConfig) changedSections.push("integrationsConfig");

  const nextSecurity = patch.securityConfig
    ? SecurityConfigSchema.parse({ ...current.securityConfig, ...patch.securityConfig })
    : current.securityConfig;
  if (patch.securityConfig) changedSections.push("securityConfig");

  const nextCompliance = patch.complianceConfig
    ? ComplianceConfigSchema.parse({ ...current.complianceConfig, ...patch.complianceConfig })
    : current.complianceConfig;
  if (patch.complianceConfig) changedSections.push("complianceConfig");

  const rotatedSecrets: string[] = [];
  if (patch.secrets) {
    for (const key of [
      "openaiApiKey",
      "anthropicApiKey",
      "wordpressServiceToken",
      "figmaClientSecret",
      "payfastMerchantKey",
      "payfastPassphrase"
    ] as const) {
      const val = patch.secrets[key];
      if (val === undefined) continue;
      if (val === null || val.trim() === "") {
        delete encryptedSecrets[key];
        rotatedSecrets.push(`${key}:cleared`);
      } else {
        encryptedSecrets[key] = encryptToken(val.trim());
        rotatedSecrets.push(`${key}:rotated`);
      }
    }
    if (rotatedSecrets.length > 0) changedSections.push("secrets");
  }

  await prisma.tenantSettings.upsert({
    where: { tenantId },
    create: {
      tenantId,
      brandConfig: toJson(nextBrand),
      aiConfig: toJson(nextAi),
      integrationsConfig: toJson(nextIntegrations),
      securityConfig: toJson(nextSecurity),
      complianceConfig: toJson(nextCompliance),
      encryptedSecrets: toJson(encryptedSecrets),
      updatedBy: actorId
    },
    update: {
      brandConfig: toJson(nextBrand),
      aiConfig: toJson(nextAi),
      integrationsConfig: toJson(nextIntegrations),
      securityConfig: toJson(nextSecurity),
      complianceConfig: toJson(nextCompliance),
      encryptedSecrets: toJson(encryptedSecrets),
      updatedBy: actorId
    }
  });

  await prisma.auditLog.create({
    data: {
      tenantId,
      actorId,
      action: "admin.settings.updated",
      metadata: {
        sections: changedSections,
        rotatedSecrets
      }
    }
  });

  return getTenantSettings(tenantId);
}
