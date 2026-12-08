import ts from "typescript";
import { describe, expect, it } from "vitest";
import { demoWebsite } from "../packages/shared/src";
import { defaultIntegrationRegistry } from "../packages/integrations/src";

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
});
