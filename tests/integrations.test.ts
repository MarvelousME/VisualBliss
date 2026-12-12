import ts from "typescript";
import { describe, expect, it } from "vitest";
import { demoWebsite, renderPageHtml } from "../packages/shared/src";
import { applyIntegrationUsageToWebsite, defaultIntegrationRegistry } from "../packages/integrations/src";

describe("VB-R14 Framework integration registry", () => {
  it("enables representative CSS, motion and 3D adapters, rejects conflicts & script injection, and builds clean export hooks", () => {
    let site = demoWebsite();

    // Enable CSS (Tailwind), Motion (GSAP), and 3D (Three.js)
    site = defaultIntegrationRegistry.enableOnWebsite(site, "tailwind-css", { darkMode: "class" });
    site = defaultIntegrationRegistry.enableOnWebsite(site, "gsap-scrolltrigger", { respectReducedMotion: true });
    site = defaultIntegrationRegistry.enableOnWebsite(site, "threejs-scene", { backgroundHex: "#18201b" });

    expect(site.integrations).toHaveLength(3);

    // Reject conflicting CSS adapter (Bootstrap conflicts with Tailwind)
    expect(() => defaultIntegrationRegistry.enableOnWebsite(site, "bootstrap-css"))
      .toThrow(/Integration conflict.*bootstrap-css.*tailwind-css/i);

    // Reject conflicting Motion adapter (Framer Motion conflicts with GSAP)
    expect(() => defaultIntegrationRegistry.enableOnWebsite(site, "framer-motion"))
      .toThrow(/Integration conflict.*framer-motion.*gsap-scrolltrigger/i);

    // Reject arbitrary script injection in adapter config
    expect(() => defaultIntegrationRegistry.enableOnWebsite(demoWebsite(), "tailwind-css", { prefix: "<script>alert(1)</script>" }))
      .toThrow(/Unsafe script injection/i);

    // Collect export contributions for React and verify emitted TS files compile cleanly
    const contrib = defaultIntegrationRegistry.collectExportContributions(site, "react");
    expect(contrib.npmDevDependencies.tailwindcss).toBeDefined();
    expect(contrib.npmDependencies.gsap).toBeDefined();
    expect(contrib.npmDependencies.three).toBeDefined();
    expect(contrib.files.length).toBeGreaterThanOrEqual(3);

    for (const file of contrib.files) {
      if (!file.path.endsWith(".ts") && !file.path.endsWith(".tsx")) continue;
      const res = ts.transpileModule(file.content, {
        fileName: file.path,
        reportDiagnostics: true,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX }
      });
      expect(res.diagnostics ?? []).toHaveLength(0);
    }

    // Reject format incompatibility (Framer Motion not supported on static html-zip)
    const framerSite = defaultIntegrationRegistry.enableOnWebsite(demoWebsite(), "framer-motion");
    expect(() => defaultIntegrationRegistry.collectExportContributions(framerSite, "html-zip"))
      .toThrow(/not supported for export format/i);
  });

  it("registers all 14 requested frameworks, motion/scroll engines, renderers & bundlers and applies webpage & element usage cleanly", () => {
    const required14 = [
      "react",
      "nextjs",
      "vuejs",
      "angular",
      "svelte",
      "threejs-scene",
      "gsap-scrolltrigger",
      "barba-js",
      "locomotive-scroll",
      "pixijs",
      "lottie",
      "webpack",
      "lenis",
      "gsap-motionpath"
    ];

    let site = demoWebsite();
    const heroId = site.root.children[0].id;
    const ctaId = site.root.children[0].children.find((c) => c.id === "cta")?.id ?? heroId;

    for (const id of required14) {
      const adapter = defaultIntegrationRegistry.get(id);
      expect(adapter, `Missing adapter ${id}`).toBeDefined();
      expect(adapter!.usageRecipes.length).toBeGreaterThanOrEqual(1);
      site = defaultIntegrationRegistry.enableOnWebsite(site, id);
    }

    // Verify all 14 export contributions compile cleanly with zero TypeScript diagnostics
    const contrib = defaultIntegrationRegistry.collectExportContributions(site, "nextjs");
    expect(contrib.npmDependencies["@barba/core"]).toBeDefined();
    expect(contrib.npmDependencies["locomotive-scroll"]).toBeDefined();
    expect(contrib.npmDependencies["pixi.js"]).toBeDefined();
    expect(contrib.npmDependencies["lottie-web"]).toBeDefined();
    expect(contrib.npmDependencies.lenis).toBeDefined();
    expect(contrib.npmDependencies.vue).toBeDefined();
    expect(contrib.npmDependencies["@angular/core"]).toBeDefined();
    expect(contrib.npmDependencies.svelte).toBeDefined();
    expect(contrib.npmDevDependencies.webpack).toBeDefined();

    for (const file of contrib.files) {
      if (!file.path.endsWith(".ts") && !file.path.endsWith(".tsx")) continue;
      const res = ts.transpileModule(file.content, {
        fileName: file.path,
        reportDiagnostics: true,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX }
      });
      expect(res.diagnostics ?? []).toHaveLength(0);
    }

    // Apply webpage-level usage (Barba.js + Lenis) & element-level usage (MotionPathPlugin + PixiJS + Lottie + Locomotive parallax)
    let work = demoWebsite();
    const barbaApplied = applyIntegrationUsageToWebsite(work, "barba-js", "barba-page-fade", { scope: "webpage" });
    expect(barbaApplied.autoEnabled).toBe(true);
    work = barbaApplied.website;

    const lenisApplied = applyIntegrationUsageToWebsite(work, "lenis", "lenis-gsap-sync", { scope: "webpage" });
    work = lenisApplied.website;

    const mpApplied = applyIntegrationUsageToWebsite(work, "gsap-motionpath", "motionpath-bezier-flight", {
      scope: "element",
      targetNodeIds: [ctaId]
    });
    expect(mpApplied.timelinesAdded).toBe(1);
    expect(mpApplied.renderedCode).toContain("MotionPathPlugin");
    work = mpApplied.website;

    const pixiApplied = applyIntegrationUsageToWebsite(work, "pixijs", "pixijs-v8-stage", {
      scope: "element",
      targetNodeIds: [heroId]
    });
    expect(pixiApplied.renderedCode).toContain("await app.init");
    work = pixiApplied.website;

    const lottieApplied = applyIntegrationUsageToWebsite(work, "lottie", "lottie-element-mount", {
      scope: "element",
      targetNodeIds: [ctaId]
    });
    expect(lottieApplied.renderedCode).toContain("lottie.loadAnimation");
    work = lottieApplied.website;

    const locoApplied = applyIntegrationUsageToWebsite(work, "locomotive-scroll", "locomotive-element-parallax", {
      scope: "element",
      targetNodeIds: [heroId]
    });
    work = locoApplied.website;

    const rendered = renderPageHtml(work);
    expect(rendered).toContain('data-barba="container"');
    expect(rendered).toContain('data-vb-lenis="enabled"');
    expect(rendered).toContain('data-vb-pixi="stage"');
    expect(rendered).toContain('data-vb-lottie="player"');
    expect(rendered).toContain('data-vb-motionpath="bezier"');
    expect(rendered).toContain('data-scroll-speed="0.35"');
  });
});
