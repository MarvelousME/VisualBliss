import { describe, expect, it } from "vitest";
import { createBlankWebsite, mergeWebsiteIRAppend, WebsiteIRSchema } from "../packages/shared/src";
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
    expect(isBranchEnabled("styling", false)).toBe(true);
    expect(isBranchEnabled("zip", false)).toBe(true);
    expect(isBranchEnabled("design", false)).toBe(false);
    expect(isBranchEnabled("design", true)).toBe(true);

    const stylingDraft = serializeWizardState({
      ...createInitialWizardState("styling"),
      sourceUrl: "https://styles.example.org",
      urlAuthorized: true
    });
    const restoredStyling = restoreWizardState(stylingDraft);
    expect(restoredStyling.branch).toBe("styling");
    expect(restoredStyling.sourceUrl).toBe("https://styles.example.org");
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

  it("appends incoming sections, assets and tokens via Resume Wizard without duplicating identical content", () => {
    const base = createBlankWebsite("Primary Site", true);
    const incoming = createBlankWebsite("Added Section", true);
    incoming.tokens.push({ id: "t-1", name: "accent", value: "#00ff88", category: "color", cssVar: "--accent", mode: "observed" });
    incoming.assets.push({ id: "a-1", vaultAssetId: "vault-1", kind: "image", mimeType: "image/png", filename: "hero.png" });

    const firstMerge = mergeWebsiteIRAppend(base, incoming);
    expect(firstMerge.website.title).toBe("Primary Site");
    expect(firstMerge.addedNodes).toBe(1);
    expect(firstMerge.skippedDuplicates).toBe(0);
    expect(firstMerge.addedAssets).toBe(1);
    expect(firstMerge.addedTokens).toBe(1);
    expect(firstMerge.website.root.children).toHaveLength(2);

    // Repeating the exact same Resume Wizard append skips duplicate sections, assets and tokens
    const secondMerge = mergeWebsiteIRAppend(firstMerge.website, incoming);
    expect(secondMerge.addedNodes).toBe(0);
    expect(secondMerge.skippedDuplicates).toBe(1);
    expect(secondMerge.addedAssets).toBe(0);
    expect(secondMerge.addedTokens).toBe(0);
    expect(secondMerge.website.root.children).toHaveLength(2);

    // Styling-only merge preserves existing DOM nodes while merging assets, tokens & motion timelines
    const styleKit = createBlankWebsite("Style Kit", true);
    styleKit.tokens.push({ id: "t-style", name: "brand", value: "#ff5500", category: "color", cssVar: "--brand", mode: "observed" });
    styleKit.assets.push({ id: "a-css", vaultAssetId: "vault-css", kind: "stylesheet", mimeType: "text/css", filename: "theme.css" });
    styleKit.motion.timelines.push({
      id: "tl-fade",
      name: "@keyframes fadeIn",
      targetNodeId: "non-existent-node",
      trigger: { type: "load", once: true },
      durationMs: 500,
      delayMs: 0,
      easing: "ease-out",
      iterations: 1,
      keyframes: [
        { offset: 0, properties: { opacity: 0 } },
        { offset: 1, properties: { opacity: 1 } }
      ],
      reducedMotionBehavior: "instantEnd"
    });
    const styleMerge = mergeWebsiteIRAppend(base, styleKit, { stylingOnly: true });
    expect(styleMerge.addedNodes).toBe(0);
    expect(styleMerge.website.root.children).toHaveLength(base.root.children.length);
    expect(styleMerge.addedAssets).toBe(1);
    expect(styleMerge.addedTokens).toBe(1);
    expect(styleMerge.addedTimelines).toBe(1);
    expect(styleMerge.website.motion.timelines[0]?.targetNodeId).toBe(base.root.children[0]?.id);
  });
});
