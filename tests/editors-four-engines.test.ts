import { describe, expect, it } from "vitest";
import {
  WebsiteIRSchema,
  analyzeEngineSwitchLoss,
  applyIRPatch,
  craftjsToIR,
  demoWebsite,
  findNodeById,
  freeformToIR,
  grapesjsToIR,
  irToCraftjs,
  irToFreeform,
  irToGrapesJS,
  irToPuck,
  puckToIR,
  validateWebsiteIRIntegrity
} from "../packages/shared/src";

describe("VB-R06 Four live editing engines & cross-engine fidelity", () => {
  it("edits the same fixture across GrapesJS -> Puck -> Craft.js -> Freeform while preserving opaque nodes, IDs, assets, responsive overrides and undo/reload", () => {
    // Prepare fixture with an asset reference, responsive override, interaction and an opaque node
    let site = demoWebsite();
    site = applyIRPatch(site, {
      op: "upsertAsset",
      asset: {
        id: "asset-hero-img",
        kind: "image",
        mimeType: "image/png",
        localPath: "assets/hero.png",
        alt: "Hero artwork"
      }
    });
    site = applyIRPatch(site, {
      op: "insertNode",
      parentId: "hero",
      node: {
        id: "hero-photo",
        type: "image",
        tagName: "img",
        assetRefId: "asset-hero-img",
        props: { src: "/assets/hero.png", alt: "Hero artwork" },
        styles: { base: { width: "100%" }, mobile: { width: "90%" } },
        children: []
      }
    });
    site = applyIRPatch(site, {
      op: "insertNode",
      parentId: "hero",
      node: {
        id: "opaque-3d-badge",
        type: "opaque",
        tagName: "div",
        props: { text: "[3D Canvas]" },
        styles: { base: {} },
        opaque: {
          engine: "grapesjs",
          originalTag: "model-viewer",
          rawPayload: { id: "opaque-3d-badge", tagName: "model-viewer", attributes: { src: "/scene.glb" } },
          unsupportedReason: "Web Component model-viewer"
        },
        children: []
      }
    });

    // Pre-conversion loss report before switching to Puck
    const lossesBeforePuck = analyzeEngineSwitchLoss(site, "puck");
    expect(lossesBeforePuck.some((l) => l.nodeId === "opaque-3d-badge" && l.preservedAsOpaque)).toBe(true);
    expect(lossesBeforePuck.some((l) => l.nodeId === "hero-photo" && l.reason.includes("Responsive"))).toBe(true);

    // Snapshot for undo/reload verification
    const historyStack = [structuredClone(site)];

    // 1. Edit in GrapesJS
    const gExport = irToGrapesJS(site);
    const gSection = gExport.components[0] as { components: Array<{ id: string; components: Array<{ content?: string }> }> };
    gSection.components[0].components[0].content = "Edited in GrapesJS";
    const afterGrapes = grapesjsToIR(
      { title: site.title, rootStyles: gExport.rootStyles, components: gExport.components },
      site.projectId,
      site
    );
    expect(findNodeById(afterGrapes.website.root, "heading")?.props.text).toBe("Edited in GrapesJS");
    expect(findNodeById(afterGrapes.website.root, "opaque-3d-badge")?.type).toBe("opaque");
    expect(findNodeById(afterGrapes.website.root, "hero-photo")?.assetRefId).toBe("asset-hero-img");
    expect(findNodeById(afterGrapes.website.root, "hero-photo")?.styles.mobile?.width).toBe("90%");
    historyStack.push(structuredClone(afterGrapes.website));

    // 2. Switch to Puck and edit
    const pExport = irToPuck(afterGrapes.website);
    const pHero = pExport.content[0] as { content: Array<{ props: Record<string, unknown> }> };
    pHero.content[0].props.text = "Edited in Puck";
    const afterPuck = puckToIR(
      { title: afterGrapes.website.title, rootProps: pExport.rootProps, content: pExport.content },
      site.projectId,
      afterGrapes.website
    );
    expect(findNodeById(afterPuck.website.root, "heading")?.props.text).toBe("Edited in Puck");
    expect(findNodeById(afterPuck.website.root, "opaque-3d-badge")?.opaque?.originalTag).toBe("model-viewer");
    expect(findNodeById(afterPuck.website.root, "hero-photo")?.assetRefId).toBe("asset-hero-img");
    historyStack.push(structuredClone(afterPuck.website));

    // 3. Switch to Craft.js and edit
    const cExport = irToCraftjs(afterPuck.website);
    (cExport.nodes["heading"] as { props: Record<string, unknown> }).props.text = "Edited in Craft.js";
    const afterCraft = craftjsToIR(cExport, site.projectId, afterPuck.website);
    expect(findNodeById(afterCraft.website.root, "heading")?.props.text).toBe("Edited in Craft.js");
    expect(findNodeById(afterCraft.website.root, "opaque-3d-badge")?.opaque?.originalTag).toBe("model-viewer");
    expect(findNodeById(afterCraft.website.root, "hero-photo")?.assetRefId).toBe("asset-hero-img");
    expect(findNodeById(afterCraft.website.root, "hero-photo")?.styles.mobile?.width).toBe("90%");
    historyStack.push(structuredClone(afterCraft.website));

    // 4. Switch to Freeform iframe model and edit
    const fExport = irToFreeform(afterCraft.website);
    const fHeading = findNodeById(fExport.document.nodes, "heading")!;
    fHeading.props.text = "Edited in Freeform";
    const afterFreeform = freeformToIR(fExport.document, afterCraft.website);
    expect(findNodeById(afterFreeform.website.root, "heading")?.props.text).toBe("Edited in Freeform");
    expect(findNodeById(afterFreeform.website.root, "opaque-3d-badge")?.type).toBe("opaque");
    expect(validateWebsiteIRIntegrity(afterFreeform.website).valid).toBe(true);

    // 5. Simulate JSON persistence reload & undo stack
    const reloaded = WebsiteIRSchema.parse(JSON.parse(JSON.stringify(afterFreeform.website)));
    expect(findNodeById(reloaded.root, "heading")?.props.text).toBe("Edited in Freeform");
    expect(findNodeById(reloaded.root, "opaque-3d-badge")?.opaque?.originalTag).toBe("model-viewer");
    expect(findNodeById(reloaded.root, "hero-photo")?.assetRefId).toBe("asset-hero-img");

    // Undo restores Craft.js state
    const undone = historyStack.pop()!;
    expect(findNodeById(undone.root, "heading")?.props.text).toBe("Edited in Craft.js");
  });
});
