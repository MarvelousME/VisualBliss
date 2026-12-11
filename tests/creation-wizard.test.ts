import { describe, expect, it } from "vitest";
import { createBlankWebsite, WebsiteIRSchema } from "../packages/shared/src";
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

  it("creates clean blank websites with zero demo content leftovers for new wizard requests", () => {
    const cleared = createBlankWebsite("Creating project...", false);
    expect(WebsiteIRSchema.safeParse(cleared).success).toBe(true);
    expect(cleared.root.children).toHaveLength(0);
    expect(cleared.assets).toHaveLength(0);
    expect(cleared.motion.timelines).toHaveLength(0);

    const fresh = createBlankWebsite("Fresh Brand Site", true);
    expect(WebsiteIRSchema.safeParse(fresh).success).toBe(true);
    expect(fresh.title).toBe("Fresh Brand Site");
    expect(JSON.stringify(fresh)).not.toContain("Aster & Oak");
    expect(JSON.stringify(fresh)).not.toContain("Build remarkable digital places.");
  });
});
