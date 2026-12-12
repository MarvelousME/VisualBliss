import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  applyIRPatch,
  collectAllNodes,
  demoWebsite,
  getActivePage,
  validateWebsiteIRIntegrity
} from "../packages/shared/src";
import {
  ANIMATED_PAGE_TRANSITIONS,
  FREE_UI_CONTROL_LIBRARIES,
  FREE_WEBPAGE_LAYOUTS,
  applyPageTransitionToWebsite,
  applyWebpageLayoutToWebsite,
  insertLibraryEntryIntoWebsite
} from "../packages/library/src";
import { defaultIntegrationRegistry } from "../packages/integrations/src";

describe("30 Animated Page Transitions, 15 Webpage Layouts, 5 UI Control Libraries & Element Drag-and-Drop", () => {
  it("provides exactly 30 free animated page transitions and applies CSS View Transitions + MotionTimeline cleanly", () => {
    expect(ANIMATED_PAGE_TRANSITIONS).toHaveLength(30);
    const ids = new Set(ANIMATED_PAGE_TRANSITIONS.map((t) => t.id));
    expect(ids.size).toBe(30);

    let site = demoWebsite();
    for (const transition of [ANIMATED_PAGE_TRANSITIONS[0], ANIMATED_PAGE_TRANSITIONS[14], ANIMATED_PAGE_TRANSITIONS[29]]) {
      expect(transition.viewTransitionCss).toContain("@view-transition");
      expect(transition.viewTransitionCss).toContain("prefers-reduced-motion");
      expect(transition.barbaGsapSnippet).toContain("barba.init");

      const applied = applyPageTransitionToWebsite(site, transition.id);
      site = applied.website;
      expect(site.customCss).toContain(`VisualBliss Page Transition: ${transition.name}`);
      expect(site.motion.timelines.some((tl) => tl.presetId === transition.id)).toBe(true);
      expect(validateWebsiteIRIntegrity(site).valid).toBe(true);
    }

    // Applying a new transition replaces the prior page-transition block without duplicating markers
    const matches = (site.customCss ?? "").match(/vb-page-transition:start/g) ?? [];
    expect(matches).toHaveLength(1);
  });

  it("provides exactly 15 free MIT webpage layouts and supports both replace and append modes", () => {
    expect(FREE_WEBPAGE_LAYOUTS).toHaveLength(15);
    const ids = new Set(FREE_WEBPAGE_LAYOUTS.map((l) => l.id));
    expect(ids.size).toBe(15);

    for (const layout of FREE_WEBPAGE_LAYOUTS) {
      expect(layout.license).toMatch(/MIT/i);
      const replaced = applyWebpageLayoutToWebsite(demoWebsite(), layout.id, "replace");
      expect(validateWebsiteIRIntegrity(replaced.website).valid).toBe(true);
      expect(getActivePage(replaced.website).root.children.length).toBeGreaterThanOrEqual(2);
    }

    const appended = applyWebpageLayoutToWebsite(demoWebsite(), FREE_WEBPAGE_LAYOUTS[0].id, "append");
    expect(validateWebsiteIRIntegrity(appended.website).valid).toBe(true);
    expect(getActivePage(appended.website).root.children.length).toBeGreaterThan(
      getActivePage(demoWebsite()).root.children.length
    );
  });

  it("provides 5 free MIT UI Control Libraries registered in integrations with draggable controls and TS-clean exports", () => {
    expect(FREE_UI_CONTROL_LIBRARIES).toHaveLength(5);
    const expectedIds = ["daisyui", "flowbite", "shoelace", "radix-ui", "pico-css"];
    expect(FREE_UI_CONTROL_LIBRARIES.map((l) => l.id)).toEqual(expectedIds);

    let site = demoWebsite();
    for (const lib of FREE_UI_CONTROL_LIBRARIES) {
      expect(lib.license).toMatch(/MIT/i);
      expect(lib.controls.length).toBeGreaterThanOrEqual(2);
      const adapter = defaultIntegrationRegistry.get(lib.id);
      expect(adapter, `Missing integration adapter for ${lib.id}`).toBeDefined();
      site = defaultIntegrationRegistry.enableOnWebsite(site, lib.id);

      // Insert first control from each library
      const ctrl = lib.controls[0];
      const inserted = insertLibraryEntryIntoWebsite(site, {
        id: ctrl.id,
        kind: "component",
        name: ctrl.name,
        category: ctrl.category,
        description: ctrl.description,
        tags: [lib.id],
        root: ctrl.node,
        variants: [],
        assets: []
      });
      site = inserted.website;
      expect(validateWebsiteIRIntegrity(site).valid).toBe(true);
    }

    const contrib = defaultIntegrationRegistry.collectExportContributions(site, "nextjs");
    expect(contrib.npmDevDependencies.daisyui).toBeDefined();
    expect(contrib.npmDependencies.flowbite).toBeDefined();
    expect(contrib.npmDependencies["@shoelace-style/shoelace"]).toBeDefined();
    expect(contrib.npmDependencies["@radix-ui/react-tabs"]).toBeDefined();
    expect(contrib.npmDependencies["@picocss/pico"]).toBeDefined();

    for (const file of contrib.files) {
      if (!file.path.endsWith(".ts") && !file.path.endsWith(".tsx")) continue;
      const res = ts.transpileModule(file.content, {
        fileName: file.path,
        reportDiagnostics: true,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX }
      });
      expect(res.diagnostics ?? []).toHaveLength(0);
    }
  });

  it("supports drag-and-drop reordering and reparenting of elements via moveNode IR patch", () => {
    let site = demoWebsite();
    const page = getActivePage(site);
    const section = page.root.children[0];
    expect(section.children.length).toBeGreaterThanOrEqual(2);

    const firstChildId = section.children[0].id;
    const secondChildId = section.children[1].id;

    // Simulate dragging second child before first child
    site = applyIRPatch(site, {
      op: "moveNode",
      pageId: page.id,
      nodeId: secondChildId,
      newParentId: section.id,
      index: 0
    });

    const updatedSection = getActivePage(site).root.children[0];
    expect(updatedSection.children[0].id).toBe(secondChildId);
    expect(updatedSection.children[1].id).toBe(firstChildId);
    expect(validateWebsiteIRIntegrity(site).valid).toBe(true);

    // Ensure every node remains accounted for
    const allIds = collectAllNodes(getActivePage(site).root).map((n) => n.id);
    expect(allIds).toContain(firstChildId);
    expect(allIds).toContain(secondChildId);
  });
});
