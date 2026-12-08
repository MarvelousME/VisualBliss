import { randomUUID } from "node:crypto";
import {
  IRPatchOperationSchema,
  applyIRPatches,
  generatedContentPrompt,
  generatedTextToWebsite,
  validateWebsiteIRIntegrity,
  type IRPatchOperation,
  type WebsiteIR
} from "@visualbliss/shared";
import type { AIProviderAdapter } from "./providers";

export type SpecialistRole = "coordinator" | "architect" | "design-tokens" | "content-author" | "motion-specialist";

export interface AgentBudget {
  maxTokens: number;
  maxCostUsd: number;
}

export const DEFAULT_AGENT_BUDGET: AgentBudget = {
  maxTokens: 24_000,
  maxCostUsd: 0.25
};

export interface AgentProgressEvent {
  type:
    | "run.started"
    | "task.started"
    | "task.completed"
    | "patch.validated"
    | "patch.rejected"
    | "run.awaiting_approval"
    | "run.completed"
    | "run.cancelled"
    | "run.failed";
  runId: string;
  role?: SpecialistRole;
  message: string;
  tokensUsed: number;
  estimatedCostUsd: number;
  timestamp: string;
}

export interface AgentRunCheckpoint {
  runId: string;
  prompt: string;
  completedRoles: SpecialistRole[];
  proposedPatches: IRPatchOperation[];
  candidateWebsite?: WebsiteIR;
  tokensUsed: number;
  estimatedCostUsd: number;
  status: "running" | "awaiting_approval" | "completed" | "cancelled" | "failed";
  error?: string;
}

export interface OrchestrationRequest {
  prompt: string;
  projectId?: string;
  existingWebsite?: WebsiteIR;
  provider: AIProviderAdapter;
  budget?: Partial<AgentBudget>;
  requireApproval?: boolean;
  resumeFrom?: AgentRunCheckpoint;
  signal?: AbortSignal;
  onEvent?: (event: AgentProgressEvent) => void;
}

export interface OrchestrationResult {
  runId: string;
  status: "completed" | "awaiting_approval" | "cancelled";
  website?: WebsiteIR;
  proposedPatches: IRPatchOperation[];
  tokensUsed: number;
  estimatedCostUsd: number;
  checkpoint: AgentRunCheckpoint;
}

function extractJsonPayload(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Agent response did not contain valid JSON");
  return JSON.parse(trimmed.slice(start, end + 1));
}

export function validateProposedPatches(baseWebsite: WebsiteIR, rawOperations: unknown[]): {
  valid: boolean;
  patches: IRPatchOperation[];
  previewWebsite?: WebsiteIR;
  error?: string;
} {
  const parsedOps: IRPatchOperation[] = [];
  for (const raw of rawOperations) {
    const res = IRPatchOperationSchema.safeParse(raw);
    if (!res.success) {
      return { valid: false, patches: [], error: `Invalid IR patch schema: ${res.error.issues.map((i) => i.message).join("; ")}` };
    }
    parsedOps.push(res.data);
  }
  try {
    const applied = applyIRPatches(baseWebsite, parsedOps);
    const integrity = validateWebsiteIRIntegrity(applied.website);
    if (!integrity.valid) {
      return { valid: false, patches: [], error: integrity.errors.map((e) => e.message).join("; ") };
    }
    return { valid: true, patches: parsedOps, previewWebsite: applied.website };
  } catch (err) {
    return { valid: false, patches: [], error: err instanceof Error ? err.message : "Patch application failed" };
  }
}

export async function runAgentOrchestration(req: OrchestrationRequest): Promise<OrchestrationResult> {
  const runId = req.resumeFrom?.runId ?? randomUUID();
  const budget: AgentBudget = {
    maxTokens: req.budget?.maxTokens ?? DEFAULT_AGENT_BUDGET.maxTokens,
    maxCostUsd: req.budget?.maxCostUsd ?? DEFAULT_AGENT_BUDGET.maxCostUsd
  };

  const checkpoint: AgentRunCheckpoint = req.resumeFrom
    ? structuredClone(req.resumeFrom)
    : {
        runId,
        prompt: req.prompt,
        completedRoles: [],
        proposedPatches: [],
        tokensUsed: 0,
        estimatedCostUsd: 0,
        status: "running"
      };

  const emit = (type: AgentProgressEvent["type"], message: string, role?: SpecialistRole) => {
    req.onEvent?.({
      type,
      runId,
      role,
      message,
      tokensUsed: checkpoint.tokensUsed,
      estimatedCostUsd: checkpoint.estimatedCostUsd,
      timestamp: new Date().toISOString()
    });
  };

  const checkCancelled = () => {
    if (req.signal?.aborted) {
      checkpoint.status = "cancelled";
      emit("run.cancelled", "AI orchestration cancelled by user");
      return true;
    }
    return false;
  };

  const checkBudget = () => {
    if (checkpoint.tokensUsed > budget.maxTokens) {
      throw new Error(`AI token budget exceeded (${checkpoint.tokensUsed} > ${budget.maxTokens})`);
    }
    if (checkpoint.estimatedCostUsd > budget.maxCostUsd) {
      throw new Error(`AI cost limit exceeded ($${checkpoint.estimatedCostUsd.toFixed(4)} > $${budget.maxCostUsd.toFixed(4)})`);
    }
  };

  emit("run.started", req.resumeFrom ? "Resuming AI orchestration from checkpoint" : "Coordinator started website orchestration", "coordinator");

  if (checkCancelled()) {
    return {
      runId,
      status: "cancelled",
      proposedPatches: checkpoint.proposedPatches,
      tokensUsed: checkpoint.tokensUsed,
      estimatedCostUsd: checkpoint.estimatedCostUsd,
      checkpoint
    };
  }

  // Mode A: Patch an existing website via specialist IR patch generation
  if (req.existingWebsite) {
    if (!checkpoint.completedRoles.includes("architect")) {
      emit("task.started", "Specialist generating validated IR patches for existing website", "architect");
      const patchPrompt = [
        "Return ONLY a JSON object: { \"operations\": [ ...IRPatchOperation ] }.",
        "Allowed ops: updateNodeProps, updateNodeStyles, updateNodeAccessibility, upsertToken, upsertMotionTimeline.",
        `Active page ID: ${req.existingWebsite.activePageId}`,
        `User request: ${req.prompt}`
      ].join("\n");

      const completion = await req.provider.complete(patchPrompt, { signal: req.signal });
      checkpoint.tokensUsed += completion.inputTokens + completion.outputTokens;
      checkpoint.estimatedCostUsd += completion.estimatedCostUsd;
      checkBudget();

      if (checkCancelled()) {
        return { runId, status: "cancelled", proposedPatches: [], tokensUsed: checkpoint.tokensUsed, estimatedCostUsd: checkpoint.estimatedCostUsd, checkpoint };
      }

      const payload = extractJsonPayload(completion.text) as { operations?: unknown };
      if (!Array.isArray(payload.operations) || payload.operations.length === 0) {
        emit("patch.rejected", "AI response did not return a non-empty operations array", "architect");
        throw new Error("AI response did not return valid IR patch operations");
      }

      const validation = validateProposedPatches(req.existingWebsite, payload.operations);
      if (!validation.valid || !validation.previewWebsite) {
        emit("patch.rejected", validation.error ?? "Invalid IR patch", "architect");
        throw new Error(validation.error ?? "AI produced invalid IR patches");
      }

      checkpoint.proposedPatches = validation.patches;
      checkpoint.candidateWebsite = validation.previewWebsite;
      checkpoint.completedRoles.push("architect");
      emit("patch.validated", `Validated ${validation.patches.length} IR patch(es)`, "architect");
      emit("task.completed", "Specialist patch validation complete", "architect");
    }

    if (req.requireApproval && checkpoint.status !== "completed") {
      checkpoint.status = "awaiting_approval";
      emit("run.awaiting_approval", `Awaiting user approval for ${checkpoint.proposedPatches.length} patch(es)`, "coordinator");
      return {
        runId,
        status: "awaiting_approval",
        website: checkpoint.candidateWebsite,
        proposedPatches: checkpoint.proposedPatches,
        tokensUsed: checkpoint.tokensUsed,
        estimatedCostUsd: checkpoint.estimatedCostUsd,
        checkpoint
      };
    }

    checkpoint.status = "completed";
    emit("run.completed", "Validated AI patches applied", "coordinator");
    return {
      runId,
      status: "completed",
      website: checkpoint.candidateWebsite,
      proposedPatches: checkpoint.proposedPatches,
      tokensUsed: checkpoint.tokensUsed,
      estimatedCostUsd: checkpoint.estimatedCostUsd,
      checkpoint
    };
  }

  // Mode B: Full structured website generation via coordinator + content specialist + motion specialist
  if (!checkpoint.completedRoles.includes("content-author")) {
    emit("task.started", "Content specialist generating structured website brief", "content-author");
    const completion = await req.provider.complete(generatedContentPrompt(req.prompt), { signal: req.signal });
    checkpoint.tokensUsed += completion.inputTokens + completion.outputTokens;
    checkpoint.estimatedCostUsd += completion.estimatedCostUsd;
    checkBudget();

    if (checkCancelled()) {
      return { runId, status: "cancelled", proposedPatches: [], tokensUsed: checkpoint.tokensUsed, estimatedCostUsd: checkpoint.estimatedCostUsd, checkpoint };
    }

    const baseSite = generatedTextToWebsite(completion.text, req.projectId ?? randomUUID());
    checkpoint.candidateWebsite = baseSite;
    checkpoint.completedRoles.push("content-author");
    emit("task.completed", `Generated "${baseSite.title}" with ${baseSite.root.children.length} section(s)`, "content-author");
  }

  if (checkCancelled()) {
    return { runId, status: "cancelled", proposedPatches: [], tokensUsed: checkpoint.tokensUsed, estimatedCostUsd: checkpoint.estimatedCostUsd, checkpoint };
  }

  if (!checkpoint.completedRoles.includes("motion-specialist") && checkpoint.candidateWebsite) {
    emit("task.started", "Motion specialist attaching reduced-motion-safe entrance timeline", "motion-specialist");
    const heroHeadingId = checkpoint.candidateWebsite.root.children[0]?.children[0]?.id;
    if (heroHeadingId) {
      const motionPatch: IRPatchOperation = {
        op: "upsertMotionTimeline",
        timeline: {
          id: "tl-ai-hero",
          name: "AI Hero Entrance",
          targetNodeId: heroHeadingId,
          pageId: checkpoint.candidateWebsite.activePageId,
          trigger: { type: "load", once: true },
          durationMs: 650,
          delayMs: 80,
          easing: "power2.out",
          iterations: 1,
          keyframes: [
            { offset: 0, properties: { opacity: 0, transform: "translateY(20px)" } },
            { offset: 1, properties: { opacity: 1, transform: "translateY(0px)" } }
          ],
          reducedMotionBehavior: "instantEnd"
        }
      };
      const applied = applyIRPatches(checkpoint.candidateWebsite, [motionPatch]);
      checkpoint.candidateWebsite = applied.website;
      checkpoint.proposedPatches.push(motionPatch);
    }
    checkpoint.completedRoles.push("motion-specialist");
    emit("task.completed", "Motion specialist completed", "motion-specialist");
  }

  if (req.requireApproval) {
    checkpoint.status = "awaiting_approval";
    emit("run.awaiting_approval", "Generated website ready for approval", "coordinator");
    return {
      runId,
      status: "awaiting_approval",
      website: checkpoint.candidateWebsite,
      proposedPatches: checkpoint.proposedPatches,
      tokensUsed: checkpoint.tokensUsed,
      estimatedCostUsd: checkpoint.estimatedCostUsd,
      checkpoint
    };
  }

  checkpoint.status = "completed";
  emit("run.completed", "Website orchestration complete", "coordinator");
  return {
    runId,
    status: "completed",
    website: checkpoint.candidateWebsite,
    proposedPatches: checkpoint.proposedPatches,
    tokensUsed: checkpoint.tokensUsed,
    estimatedCostUsd: checkpoint.estimatedCostUsd,
    checkpoint
  };
}
