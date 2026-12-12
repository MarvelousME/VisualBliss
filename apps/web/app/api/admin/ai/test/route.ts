import { NextRequest, NextResponse } from "next/server";
import { testProviderConnection, type ProviderApiFormat } from "@visualbliss/agents";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../../lib/auth";
import { prisma } from "../../../../../lib/prisma";
import { getDecryptedTenantSecrets, getTenantSettings } from "../../../../../lib/tenant-settings";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "ADMIN")) return NextResponse.json({ error: "Administrator role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const body = await request.json().catch(() => null) as {
    modelEntryId?: string;
    provider?: "ollama" | "openai" | "anthropic" | "custom";
    modelId?: string;
    baseUrl?: string;
    apiFormat?: ProviderApiFormat;
    apiKey?: string;
    prompt?: string;
  } | null;

  if (!body) return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });

  const [settings, secrets] = await Promise.all([
    getTenantSettings(principal.tenantId),
    getDecryptedTenantSecrets(principal.tenantId)
  ]);

  const savedEntry = body.modelEntryId
    ? settings.aiConfig.models.find((m) => m.id === body.modelEntryId)
    : undefined;

  const provider = body.provider ?? savedEntry?.provider ?? settings.aiConfig.activeProvider;
  const modelId = (body.modelId ?? savedEntry?.modelId ?? "").trim();
  if (!modelId) {
    return NextResponse.json({ error: "Model ID is required to test an AI model" }, { status: 400 });
  }

  const apiFormat: ProviderApiFormat = body.apiFormat
    ?? savedEntry?.apiFormat
    ?? (provider === "anthropic" ? "anthropic" : provider === "ollama" ? "ollama" : "openai-compatible");

  const baseUrl = (body.baseUrl ?? savedEntry?.baseUrl ?? (provider === "ollama" ? settings.aiConfig.ollamaBaseUrl : "")).trim() || undefined;
  const resolvedApiKey = body.apiKey?.trim()
    || (savedEntry ? secrets.customModelKeys[savedEntry.id] : undefined)
    || (body.modelEntryId ? secrets.customModelKeys[body.modelEntryId] : undefined)
    || (provider === "openai" ? secrets.openaiApiKey : provider === "anthropic" ? secrets.anthropicApiKey : undefined);

  const result = await testProviderConnection(
    {
      provider,
      model: modelId,
      baseUrl,
      apiFormat,
      apiKey: resolvedApiKey,
      maxTokens: 128
    },
    {
      prompt: body.prompt,
      timeoutMs: 20_000
    }
  );

  await prisma.auditLog.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      action: "admin.ai.model_tested",
      metadata: {
        modelEntryId: savedEntry?.id ?? body.modelEntryId ?? null,
        provider,
        modelId,
        ok: result.ok,
        latencyMs: result.latencyMs,
        error: result.error ?? null
      }
    }
  });

  return NextResponse.json({ result }, { status: 200 });
}
