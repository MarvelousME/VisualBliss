import { describe, expect, it } from "vitest";
import {
  applyElementPresetToWebsite,
  scopePresetCssToElement,
  type ElementPreset
} from "../packages/library/src";
import { createBlankWebsite, findNodeById, renderPageHtml } from "../packages/shared/src";
import {
  extractPresetFromHtmlPage,
  loadAllLocalPresetCatalogs,
  queryLocalPresets
} from "../apps/web/lib/preset-crawler";

describe("FreeFrontend Element Presets — Crawler, CSS Scoping, Local Catalog & Element Apply", () => {
  it("extracts HTML, CSS, JS, external deps and category from FreeFrontend tab-panel pages and ignores 404 pages", () => {
    const samplePage = `<!doctype html><html><head>
      <title>Liquid Glass Pill Button | CSS</title>
      <meta name="description" content="Frosted liquid glass pill button with hover shine">
    </head><body>
      <div class="tab-panel active" id=tab-html-abc123><pre>&lt;button class=&#34;glass-btn&#34;&gt;Click&lt;/button&gt;</pre></div>
      <div class=tab-panel id=tab-css-abc123><pre>body { min-height: 100vh; display: flex; }
@keyframes shine { from { opacity: 0.5; } to { opacity: 1; } }
.glass-btn { background: rgba(255,255,255,0.1); border-radius: 999px; animation: shine 1s ease; }
.glass-btn:hover { transform: scale(1.05); }</pre></div>
      <div class=tab-panel id=tab-js-abc123><pre>console.log("glass ready");</pre></div>
    </body></html>`;

    const preset = extractPresetFromHtmlPage("https://freefrontend.com/code/2026-11-21-liquid-glass-pill-button/", samplePage);
    expect(preset).not.toBeNull();
    expect(preset?.title).toBe("Liquid Glass Pill Button");
    expect(preset?.category).toBe("Buttons");
    expect(preset?.targetElementTypes).toContain("button");
    expect(preset?.html).toContain('<button class="glass-btn">Click</button>');
    expect(preset?.css).toContain(".glass-btn:hover");
    expect(preset?.js).toContain('console.log("glass ready")');
    expect(preset?.hasAnimation).toBe(true);
    expect(preset?.hasJs).toBe(true);

    // 404 pages are cleanly rejected
    const notFound = extractPresetFromHtmlPage("https://freefrontend.com/-/2026/dead/", "<html><head><title>404 Page not found</title></head><body></body></html>");
    expect(notFound).toBeNull();
  });

  it("strips demo body/html resets and scopes preset CSS safely to the selected element", () => {
    const rawCss = `
      * { margin: 0; }
      body { min-height: 100vh; display: flex; background: #000; }
      @keyframes glowPulse { from { opacity: 0.6; } to { opacity: 1; } }
      .neon-btn { padding: 14px 28px; position: fixed; animation: glowPulse 1s infinite; }
      .neon-btn:hover { box-shadow: 0 0 20px #00ff66; }
    `;
    const scoped = scopePresetCssToElement(rawCss, '[data-vb-id="cta-1"]', "neon-btn");
    expect(scoped).not.toMatch(/\bbody\s*\{/);
    expect(scoped).not.toContain("min-height: 100vh");
    expect(scoped).toContain("@keyframes glowPulse");
    expect(scoped).toContain('[data-vb-id="cta-1"] {');
    expect(scoped).toContain('[data-vb-id="cta-1"]:hover {');
    expect(scoped).not.toContain("position: fixed");
    expect(scoped).toContain("position: relative");
  });

  it("applies presets directly to selected elements (preserving text) and inserts widgets cleanly", () => {
    const base = createBlankWebsite("Preset Target Test", true);
    const btnId = base.root.children[0].children.find((c) => c.type === "button")?.id ?? base.root.children[0].id;
    const originalText = findNodeById(base.root, btnId)?.props.text;

    const preset: ElementPreset = {
      id: "ff-test-neon-btn",
      slug: "test-neon-btn",
      title: "Neon Shine Button",
      description: "Glowing hover CTA",
      category: "Buttons",
      tags: ["css", "button", "animated"],
      targetElementTypes: ["button", "link"],
      sourceUrl: "https://freefrontend.com/code/test-neon-btn/",
      html: '<button class="neon-btn">Demo Label</button>',
      css: "@keyframes pulseBtn { from { opacity: 0.7; } to { opacity: 1; } } .neon-btn { border: 2px solid #00ff66; border-radius: 999px; }",
      js: "",
      externalDeps: [],
      hasAnimation: true,
      hasJs: false
    };

    const applied = applyElementPresetToWebsite(base, preset, { targetNodeIds: [btnId], mode: "style" });
    const updatedNode = findNodeById(applied.website.root, btnId);
    // Preserves the user's own element text while applying scoped preset CSS & keyframes timeline!
    expect(updatedNode?.props.text).toBe(originalText);
    expect(String(updatedNode?.props.className)).toContain("vb-preset-");
    expect(applied.website.customCss).toContain(`[data-vb-id="${btnId}"]`);
    expect(applied.timelinesAdded).toBe(1);

    const rendered = renderPageHtml(applied.website);
    expect(rendered).toContain("border: 2px solid #00ff66");
    expect(rendered).toContain("@keyframes pulseBtn");

    // Also supports inserting full widget HTML
    const inserted = applyElementPresetToWebsite(base, preset, { targetNodeIds: [base.root.children[0].id], mode: "insert" });
    expect(inserted.website.root.children[0].children.some((c) => c.name === "Neon Shine Button")).toBe(true);
  });

  it("loads the locally crawled FreeFrontend catalog (270+ presets) and filters by category, search & element type", () => {
    const { meta, presets } = loadAllLocalPresetCatalogs();
    expect(meta.totalPresets).toBeGreaterThanOrEqual(250);
    expect(presets.length).toBeGreaterThanOrEqual(250);

    const buttonQuery = queryLocalPresets({ category: "Buttons", limit: 10 });
    expect(buttonQuery.total).toBeGreaterThan(100);
    expect(buttonQuery.items.every((p) => p.category === "Buttons")).toBe(true);

    const glassSearch = queryLocalPresets({ q: "glass", limit: 20 });
    expect(glassSearch.total).toBeGreaterThan(0);

    const recommendedForButton = queryLocalPresets({ category: "Recommended", elementType: "button", limit: 10 });
    expect(recommendedForButton.total).toBeGreaterThan(100);
    expect(recommendedForButton.items.every((p) => p.targetElementTypes.includes("button"))).toBe(true);
  });
});
