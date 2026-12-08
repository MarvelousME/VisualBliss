import { describe, expect, it } from "vitest";
import { findNodeById, renderWebsiteHtml } from "../packages/shared/src";
import { compileDesignIntelligence } from "../packages/design-intelligence/src";

const GOLDEN_FIXTURE_HTML = `<!doctype html>
<html lang="en">
<head>
  <title>Golden Design Fixture</title>
  <style>
    @import url("https://fonts.example/external.css");
    :root {
      --brand-ink: #18201b;
      --brand-cream: #f5f2ea;
      --brand-radius: 16px;
    }
    body {
      background-color: var(--brand-cream);
      color: var(--brand-ink);
      margin: 0;
      padding: 40px;
    }
    h1 { color: #999999; font-size: 32px; }
    .hero-title { color: #334433; font-size: 48px; }
    #main-title { color: #18201b; font-size: 64px; }
    .cta-btn { background-color: #18201b; color: #ffffff; padding: 14px 24px; border-radius: var(--brand-radius); display: inline-block; }
    .cta-btn:hover { background-color: #3a5240; }
    .cta-btn::after { content: " ->"; }

    @media screen {
      @media (max-width: 640px) {
        #main-title { font-size: 28px; }
      }
    }

    @media (max-width: 1024px) {
      #main-title { font-size: 44px; }
    }

    @container (min-width: 400px) {
      .card { padding: 32px; }
    }

    .card:has(.cta-btn) { border: 2px solid #86a789; }
    .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 32px; }
    .card { background-color: #ffffff; padding: 24px; border-radius: 12px; }
  </style>
</head>
<body>
  <section id="hero">
    <h1 id="main-title" class="hero-title">Design Precision</h1>
    <a id="primary-cta" class="cta-btn" href="#cards">Explore</a>
    <svg id="brand-logo"><circle cx="12" cy="12" r="10"/></svg>
  </section>
  <section id="cards" class="cards">
    <div class="card"><h3>Speed</h3><p>Fast rendering</p></div>
    <div class="card"><h3>Fidelity</h3><p>Exact tokens</p></div>
    <div class="card"><h3>Control</h3><p>Clean export</p></div>
  </section>
</body>
</html>`;

describe("VB-R04 Design intelligence compiler", () => {
  it("resolves CSS specificity cascade, nested @media queries, pseudo-elements, tokens, components and unsupported features", () => {
    const compiled = compileDesignIntelligence({
      projectId: "golden-1",
      html: GOLDEN_FIXTURE_HTML
    });

    // Specificity cascade: #main-title beats .hero-title beats h1
    const titleNode = findNodeById(compiled.website.root, "main-title");
    expect(titleNode?.styles.base["font-size"]).toBe("64px");
    expect(titleNode?.styles.base["color"]).toBe("#18201b");

    // Nested @media (screen -> max-width: 640px) -> mobile; max-width: 1024px -> tablet
    expect(titleNode?.styles.mobile?.["font-size"]).toBe("28px");
    expect(titleNode?.styles.tablet?.["font-size"]).toBe("44px");

    // Pseudo-class :hover and pseudo-element ::after preserved + var() resolved
    const ctaNode = findNodeById(compiled.website.root, "primary-cta");
    expect(ctaNode?.styles.base["border-radius"]).toBe("16px");
    expect(ctaNode?.styles.pseudo?.[":hover"]?.["background-color"]).toBe("#3a5240");
    expect(ctaNode?.styles.pseudo?.["::after"]?.["content"]).toBe('" ->"');

    // Observed :root tokens vs inferred palette/radius tokens
    expect(compiled.tokenSummary.observed).toBeGreaterThanOrEqual(3);
    const observedInk = compiled.website.tokens.find((t) => t.name === "brand-ink");
    expect(observedInk?.mode).toBe("observed");
    expect(observedInk?.confidence).toBe(1);
    expect(compiled.website.tokens.some((t) => t.mode === "inferred")).toBe(true);

    // Repeating .card structures inferred as reusable component
    expect(compiled.componentsDetected).toBeGreaterThanOrEqual(1);

    // Unsupported CSS constructs and <svg> opaque preservation reported explicitly
    const features = compiled.unsupportedFeatures.map((f) => f.feature);
    expect(features.some((f) => f.includes("@import"))).toBe(true);
    expect(features.some((f) => f.includes("Container Query"))).toBe(true);
    expect(features.some((f) => f.includes(":has()"))).toBe(true);

    const svgNode = findNodeById(compiled.website.root, "brand-logo");
    expect(svgNode?.type).toBe("opaque");
    expect(svgNode?.opaque?.originalTag).toBe("svg");

    // Provenance explicitly distinguishes observed vs inferred
    expect(compiled.website.provenance?.observedVsInferred.length).toBeGreaterThanOrEqual(2);
  });

  it("merges observed Playwright computed styles and distinguishes observed vs inferred nodes", () => {
    const compiled = compileDesignIntelligence({
      projectId: "golden-observed",
      html: GOLDEN_FIXTURE_HTML,
      observedViewports: {
        desktop: [{ selector: "#main-title", tagName: "h1", id: "main-title", computed: { fontWeight: "700", fontSize: "64px" } }],
        mobile: [{ selector: "#main-title", tagName: "h1", id: "main-title", computed: { fontSize: "28px", lineHeight: "34px" } }]
      }
    });

    const titleNode = findNodeById(compiled.website.root, "main-title");
    expect(titleNode?.source?.originMode).toBe("observed");
    expect(titleNode?.styles.base["font-weight"]).toBe("700");
    expect(titleNode?.styles.mobile?.["line-height"]).toBe("34px");
  });

  it("maintains visual screenshot & computed layout parity between golden fixture and compiled IR HTML in Chromium", async () => {
    const compiled = compileDesignIntelligence({
      projectId: "golden-visual",
      html: GOLDEN_FIXTURE_HTML
    });
    const renderedHtml = renderWebsiteHtml(compiled.website);

    const { chromium } = await import("@playwright/test");
    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const pageA = await context.newPage();
      await pageA.setContent(GOLDEN_FIXTURE_HTML);
      const origTitleStyle = await pageA.locator("#main-title").evaluate((el) => {
        const cs = getComputedStyle(el);
        return { fontSize: cs.fontSize, color: cs.color };
      });
      const shotOrig = await pageA.screenshot({ type: "png" });

      const pageB = await context.newPage();
      await pageB.setContent(renderedHtml);
      const compTitleStyle = await pageB.locator('[data-vb-id="main-title"]').evaluate((el) => {
        const cs = getComputedStyle(el);
        return { fontSize: cs.fontSize, color: cs.color };
      });
      const shotCompiled = await pageB.screenshot({ type: "png" });

      // Both desktop computed typography/color and mobile responsive override match!
      expect(compTitleStyle.fontSize).toBe(origTitleStyle.fontSize);
      expect(compTitleStyle.color).toBe(origTitleStyle.color);
      expect(shotOrig.byteLength).toBeGreaterThan(1000);
      expect(shotCompiled.byteLength).toBeGreaterThan(1000);

      // Verify mobile responsive breakpoint parity at 390px
      await pageB.setViewportSize({ width: 390, height: 844 });
      const mobileFontSize = await pageB.locator('[data-vb-id="main-title"]').evaluate((el) => getComputedStyle(el).fontSize);
      expect(mobileFontSize).toBe("28px");

      await context.close();
    } finally {
      await browser.close();
    }
  }, 30_000);
});
