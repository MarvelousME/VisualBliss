import { describe, expect, it } from "vitest";
import {
  WebsiteIRSchema,
  applyIRPatches,
  demoWebsite,
  findNodeById,
  renderPageHtml,
  validateWebsiteIRIntegrity
} from "../packages/shared/src";

describe("VB-R07 Advanced visual inspector validated IR patches & breakpoint isolation", () => {
  it("applies layout, typography, spacing, colors, responsive overrides, accessibility and interactions via validated patches", async () => {
    const initial = demoWebsite();

    const patched = applyIRPatches(initial, [
      // Layout
      { op: "updateNodeStyles", nodeId: "hero", breakpoint: "base", styles: { display: "flex", "flex-direction": "column", gap: "24px" }, merge: true },
      // Typography
      { op: "updateNodeStyles", nodeId: "heading", breakpoint: "base", styles: { "font-size": "56px", "font-weight": "700", "text-align": "center" }, merge: true },
      // Spacing & Colors
      { op: "updateNodeStyles", nodeId: "cta", breakpoint: "base", styles: { padding: "18px 32px", "border-radius": "12px", "background-color": "#2f5d3a", color: "#ffffff" }, merge: true },
      // Responsive breakpoint isolation: mobile override only
      { op: "updateNodeStyles", nodeId: "heading", breakpoint: "mobile", styles: { "font-size": "24px", color: "#884422" }, merge: true },
      // Tablet override isolated from base & mobile
      { op: "updateNodeStyles", nodeId: "heading", breakpoint: "tablet", styles: { "font-size": "38px" }, merge: true },
      // Accessibility
      { op: "updateNodeAccessibility", nodeId: "cta", accessibility: { ariaLabel: "Begin building now", role: "button", tabIndex: 0 } },
      // Interaction
      { op: "upsertNodeInteraction", nodeId: "cta", interaction: { id: "int-hero-jump", event: "click", action: "scrollTo", targetId: "hero" } },
      // Security: unsafe CSS values must be stripped by patch sanitizer
      { op: "updateNodeStyles", nodeId: "cta", breakpoint: "base", styles: { background: "expression(alert(1))" }, merge: true }
    ]).website;

    expect(validateWebsiteIRIntegrity(patched).valid).toBe(true);

    // Persistence round-trip
    const persisted = WebsiteIRSchema.parse(JSON.parse(JSON.stringify(patched)));
    const heading = findNodeById(persisted.root, "heading")!;
    const cta = findNodeById(persisted.root, "cta")!;

    // Breakpoint isolation check
    expect(heading.styles.base["font-size"]).toBe("56px");
    expect(heading.styles.tablet?.["font-size"]).toBe("38px");
    expect(heading.styles.mobile?.["font-size"]).toBe("24px");
    expect(heading.styles.base.color).toBeUndefined();
    expect(heading.styles.mobile?.color).toBe("#884422");

    // Accessibility & interactions persisted
    expect(cta.accessibility?.ariaLabel).toBe("Begin building now");
    expect(cta.accessibility?.tabIndex).toBe(0);
    expect(cta.interactions).toHaveLength(1);
    expect(cta.styles.base.background).not.toContain("expression");

    // Verify rendered preview HTML & live Chromium breakpoint isolation
    const html = renderPageHtml(persisted, persisted.activePageId);
    expect(html).toContain('aria-label="Begin building now"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain("data-vb-interactions=");

    const { chromium } = await import("@playwright/test");
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.setContent(html);
      expect(await page.locator('[data-vb-id="heading"]').evaluate((el) => getComputedStyle(el).fontSize)).toBe("56px");

      await page.setViewportSize({ width: 768, height: 1024 });
      expect(await page.locator('[data-vb-id="heading"]').evaluate((el) => getComputedStyle(el).fontSize)).toBe("38px");

      await page.setViewportSize({ width: 390, height: 844 });
      expect(await page.locator('[data-vb-id="heading"]').evaluate((el) => getComputedStyle(el).fontSize)).toBe("24px");
    } finally {
      await browser.close();
    }
  }, 30_000);
});
