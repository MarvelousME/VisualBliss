import { describe, expect, it } from "vitest";
import {
  INITIAL_TOUR_STEPS,
  searchFeatureGuides
} from "../apps/web/components/tour/feature-guide";

describe("Studio Guided Tour & Sequential Feature Finder", () => {
  it("defines a complete initial onboarding tour with unique selectors", () => {
    expect(INITIAL_TOUR_STEPS.length).toBeGreaterThanOrEqual(7);
    const selectors = new Set(INITIAL_TOUR_STEPS.map((s) => s.selector));
    expect(selectors.size).toBe(INITIAL_TOUR_STEPS.length);
  });

  it("resolves natural-language 'where is...' queries to single-step highlights and multi-step sequential guides", () => {
    const fullPageMatches = searchFeatureGuides("where is full page preview?", true);
    expect(fullPageMatches[0]?.id).toBe("find-full-page");
    expect(fullPageMatches[0]?.steps).toHaveLength(1);

    const urlMatches = searchFeatureGuides("where is import url?", true);
    expect(urlMatches[0]?.id).toBe("find-import-url");
    expect(urlMatches[0]?.steps.length).toBeGreaterThan(1);

    const editorMatches = searchFeatureGuides("where is puck editor?", true);
    expect(editorMatches[0]?.id).toBe("find-editors");
    expect(editorMatches[0]?.steps.length).toBe(2);

    const brandingMatches = searchFeatureGuides("where do i configure white label branding?", true);
    expect(brandingMatches[0]?.id).toBe("find-bespoke-branding");
    expect(brandingMatches[0]?.steps.length).toBe(2);
  });

  it("hides admin-only flows for non-admin users", () => {
    const adminResults = searchFeatureGuides("user management", true);
    expect(adminResults.some((f) => f.id === "find-admin-users")).toBe(true);

    const editorResults = searchFeatureGuides("user management", false);
    expect(editorResults.some((f) => f.id === "find-admin-users")).toBe(false);
  });
});
