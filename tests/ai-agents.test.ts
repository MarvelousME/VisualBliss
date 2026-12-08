import { describe, expect, it } from "vitest";
import { demoWebsite, findNodeById } from "../packages/shared/src";
import {
  runAgentOrchestration,
  validateProposedPatches,
  type AIProviderAdapter,
  type AgentProgressEvent
} from "../packages/agents/src";

function makeMockProvider(responseText: string, tokens = 500, cost = 0.01): AIProviderAdapter {
  return {
    name: "mock",
    model: "mock-v1",
    async complete() {
      return {
        text: responseText,
        inputTokens: Math.floor(tokens / 2),
        outputTokens: Math.ceil(tokens / 2),
        estimatedCostUsd: cost,
        provider: "mock",
        model: "mock-v1"
      };
    }
  };
}

describe("VB-R12 AI agent orchestration (mock contract, validation, approval, budgets & cancel/resume)", () => {
  it("orchestrates specialist tasks, validates IR patches, streams progress and supports approval gate", async () => {
    const events: AgentProgressEvent[] = [];
    const base = demoWebsite();
    const provider = makeMockProvider(JSON.stringify({
      operations: [
        { op: "updateNodeProps", nodeId: "heading", props: { text: "AI Refined Headline" }, merge: true },
        { op: "updateNodeStyles", nodeId: "heading", breakpoint: "mobile", styles: { "font-size": "28px" }, merge: true }
      ]
    }));

    // Step 1: Pause for user approval
    const pending = await runAgentOrchestration({
      prompt: "Refine the headline and mobile font size",
      existingWebsite: base,
      provider,
      requireApproval: true,
      onEvent: (ev) => events.push(ev)
    });

    expect(pending.status).toBe("awaiting_approval");
    expect(pending.proposedPatches).toHaveLength(2);
    expect(findNodeById(pending.website!.root, "heading")?.props.text).toBe("AI Refined Headline");
    expect(events.some((e) => e.type === "patch.validated")).toBe(true);
    expect(events.some((e) => e.type === "run.awaiting_approval")).toBe(true);

    // Step 2: Resume & apply from checkpoint after approval
    const applied = await runAgentOrchestration({
      prompt: "Refine the headline and mobile font size",
      existingWebsite: base,
      provider,
      requireApproval: false,
      resumeFrom: pending.checkpoint
    });
    expect(applied.status).toBe("completed");
    expect(findNodeById(applied.website!.root, "heading")?.props.text).toBe("AI Refined Headline");
  });

  it("rejects invalid AI patches (e.g. deleting root node or malformed ops)", async () => {
    const base = demoWebsite();
    const badCheck = validateProposedPatches(base, [{ op: "deleteNode", nodeId: "root" }]);
    expect(badCheck.valid).toBe(false);
    expect(badCheck.error).toContain("Cannot delete the root node");

    const badProvider = makeMockProvider(JSON.stringify({
      operations: [{ op: "deleteNode", nodeId: "root" }]
    }));
    await expect(runAgentOrchestration({
      prompt: "Break the page",
      existingWebsite: base,
      provider: badProvider
    })).rejects.toThrow(/Cannot delete the root node/);
  });

  it("enforces token and cost budgets and supports cancellation", async () => {
    const expensiveProvider = makeMockProvider(JSON.stringify({
      title: "Botanical",
      intro: "Studio",
      primaryColor: "#18201b",
      backgroundColor: "#f5f2ea",
      sections: [{ heading: "About", body: "Craft" }]
    }), 50_000, 1.5);

    await expect(runAgentOrchestration({
      prompt: "Build a site",
      provider: expensiveProvider,
      budget: { maxTokens: 10_000, maxCostUsd: 0.1 }
    })).rejects.toThrow(/budget exceeded|cost limit/i);

    // Cancellation via AbortSignal
    const controller = new AbortController();
    controller.abort();
    const cancelled = await runAgentOrchestration({
      prompt: "Build a site",
      provider: expensiveProvider,
      signal: controller.signal
    });
    expect(cancelled.status).toBe("cancelled");
  });
});
