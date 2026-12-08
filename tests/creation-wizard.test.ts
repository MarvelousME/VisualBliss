import { describe, expect, it } from "vitest";
import {
  createInitialWizardState,
  isBranchEnabled,
  restoreWizardState,
  serializeWizardState
} from "../apps/web/components/wizard/wizard-state";

describe("VB-R11 Adaptive creation wizard resumable state & branch gating", () => {
  it("persists and resumes wizard branch progress across reloads without fake running state", () => {
    const draft = {
      ...createInitialWizardState("url"),
      step: 2,
      sourceUrl: "https://example.org",
      urlAuthorized: true,
      urlJobId: "job-123",
      status: "running" as const,
      progressMessage: "Capturing..."
    };

    const serialized = serializeWizardState(draft);
    const restored = restoreWizardState(serialized);

    expect(restored.branch).toBe("url");
    expect(restored.step).toBe(2);
    expect(restored.sourceUrl).toBe("https://example.org");
    expect(restored.urlAuthorized).toBe(true);
    expect(restored.urlJobId).toBe("job-123");
    // Reloading never fakes an in-flight running state
    expect(restored.status).toBe("idle");
  });

  it("gates the design branch until Figma integration (VB-R15) is enabled", () => {
    expect(isBranchEnabled("manual", false)).toBe(true);
    expect(isBranchEnabled("ai", false)).toBe(true);
    expect(isBranchEnabled("url", false)).toBe(true);
    expect(isBranchEnabled("zip", false)).toBe(true);
    expect(isBranchEnabled("design", false)).toBe(false);
    expect(isBranchEnabled("design", true)).toBe(true);
  });

  it("falls back safely on corrupted persisted draft JSON", () => {
    const recovered = restoreWizardState("{not-valid-json");
    expect(recovered.branch).toBe("manual");
    expect(recovered.status).toBe("idle");
  });
});
