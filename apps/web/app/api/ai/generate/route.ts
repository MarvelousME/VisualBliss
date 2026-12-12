import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createConfiguredProvider, createProviderFromConfig, runAgentOrchestration, type AgentProgressEvent } from "@visualbliss/agents";
import { WebsiteIRSchema } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";
import { appendToProject, applyProjectPatches, createProject } from "../../../../lib/project-service";
import { getDecryptedTenantSecrets, getTenantSettings } from "../../../../lib/tenant-settings";

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const body = await request.json().catch(() => null);
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt || prompt.length > 4000) {
    return NextResponse.json({ error: "Prompt must be 1-4000 characters" }, { status: 400 });
  }

  let provider;
  let tenantMaxTokens = Number(process.env.AI_MAX_TOKENS ?? 24_000);
  try {
    const [tenantSettings, tenantSecrets] = await Promise.all([
      getTenantSettings(principal.tenantId).catch(() => null),
      getDecryptedTenantSecrets(principal.tenantId).catch(() => null)
    ]);
    const requestedModelEntryId = typeof body?.modelEntryId === "string" ? body.modelEntryId.trim() : "";
    const activeEntry = tenantSettings
      ? (
          (requestedModelEntryId ? tenantSettings.aiConfig.models.find((m) => m.id === requestedModelEntryId && m.enabled) : undefined)
          ?? tenantSettings.aiConfig.models.find((m) => m.id === tenantSettings.aiConfig.activeModelId && m.enabled)
          ?? tenantSettings.aiConfig.models.find((m) => m.provider === tenantSettings.aiConfig.activeProvider && m.enabled)
          ?? tenantSettings.aiConfig.models.find((m) => m.enabled)
        )
      : undefined;

    if (activeEntry && tenantSettings) {
      tenantMaxTokens = Math.min(activeEntry.maxTokens, tenantSettings.aiConfig.maxTokensPerRun);
      const apiKey = tenantSecrets?.customModelKeys[activeEntry.id]
        || (activeEntry.provider === "openai" ? tenantSecrets?.openaiApiKey : activeEntry.provider === "anthropic" ? tenantSecrets?.anthropicApiKey : undefined);
      provider = createProviderFromConfig({
        provider: activeEntry.provider,
        model: activeEntry.modelId,
        baseUrl: activeEntry.baseUrl || (activeEntry.provider === "ollama" ? tenantSettings.aiConfig.ollamaBaseUrl : undefined),
        apiFormat: activeEntry.apiFormat,
        apiKey,
        maxTokens: tenantMaxTokens
      });
    } else {
      provider = createConfiguredProvider(process.env.AI_PROVIDER);
    }
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Unsupported AI provider configuration" }, { status: 500 });
  }

  const requireApproval = body?.requireApproval === true;
  const projectId = typeof body?.projectId === "string" ? body.projectId : undefined;
  let existingWebsite;
  if (projectId) {
    const project = await prisma.project.findFirst({
      where: { id: projectId, tenantId: principal.tenantId },
      select: { ir: true }
    });
    if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    existingWebsite = WebsiteIRSchema.parse(project.ir);
  }

  const events: AgentProgressEvent[] = [];
  try {
    const result = await runAgentOrchestration({
      prompt,
      projectId: projectId ?? randomUUID(),
      existingWebsite,
      provider,
      requireApproval,
      budget: {
        maxTokens: tenantMaxTokens,
        maxCostUsd: Number(process.env.AI_MAX_COST_USD ?? 0.25)
      },
      onEvent: (ev) => events.push(ev)
    });

    if (result.status === "awaiting_approval") {
      return NextResponse.json({
        runId: result.runId,
        status: "awaiting_approval",
        proposedPatches: result.proposedPatches,
        previewWebsite: result.website,
        tokensUsed: result.tokensUsed,
        estimatedCostUsd: result.estimatedCostUsd,
        events
      }, { status: 202 });
    }

    if (!result.website) {
      return NextResponse.json({ error: "AI orchestration produced no website output" }, { status: 502 });
    }

    if (projectId && result.proposedPatches.length > 0) {
      const updated = await applyProjectPatches(principal, projectId, result.proposedPatches, `AI Agent run ${result.runId.slice(0, 8)}`);
      return NextResponse.json({
        id: projectId,
        website: updated?.website ?? result.website,
        provider: provider.name,
        runId: result.runId,
        tokensUsed: result.tokensUsed,
        estimatedCostUsd: result.estimatedCostUsd,
        events
      });
    }

    const appendToProjectId = typeof body?.appendToProjectId === "string" && body.appendToProjectId.trim()
      ? body.appendToProjectId.trim()
      : undefined;
    if (appendToProjectId) {
      const appended = await appendToProject(principal, appendToProjectId, result.website, `Resume Wizard AI append`);
      if (appended) {
        return NextResponse.json({
          id: appended.project.id,
          website: appended.website,
          provider: provider.name,
          runId: result.runId,
          tokensUsed: result.tokensUsed,
          estimatedCostUsd: result.estimatedCostUsd,
          events
        });
      }
    }

    const saved = await createProject(principal, result.website, result.website.title);
    return NextResponse.json({
      id: saved.project.id,
      website: saved.website,
      provider: provider.name,
      runId: result.runId,
      tokensUsed: result.tokensUsed,
      estimatedCostUsd: result.estimatedCostUsd,
      events
    });
  } catch (error) {
    console.error("AI generation failed", error);
    const message = error instanceof Error ? error.message : "AI provider request failed";
    const status = message.includes("not configured") ? 503 : message.includes("budget") || message.includes("cost") ? 429 : 502;
    return NextResponse.json({ error: message, events }, { status });
  }
}
