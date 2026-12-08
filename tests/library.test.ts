import { describe, expect, it } from "vitest";
import {
  addPageToWebsite,
  collectAllNodes,
  demoWebsite,
  validateWebsiteIRIntegrity
} from "../packages/shared/src";
import {
  BUILTIN_LIBRARY_ENTRIES,
  insertLibraryEntryIntoWebsite,
  searchLibraryEntries,
  type LibraryEntry
} from "../packages/library/src";

describe("VB-R13 Template and component libraries", () => {
  it("searches, inserts reusable components across multiple pages with remapped unique IDs, variants and asset dependencies", () => {
    const matches = searchLibraryEntries(BUILTIN_LIBRARY_ENTRIES, { query: "pricing" });
    expect(matches).toHaveLength(1);
    expect(matches[0].id).toBe("lib-sec-pricing-3col");

    const customComponent: LibraryEntry = {
      id: "comp-brand-card",
      kind: "component",
      name: "Brand Feature Card",
      category: "Cards",
      description: "Reusable card with image asset",
      tags: ["card", "brand"],
      root: {
        id: "card-root",
        type: "container",
        tagName: "div",
        props: {},
        styles: { base: { padding: "24px", background: "#ffffff" } },
        children: [
          {
            id: "card-img",
            type: "image",
            tagName: "img",
            assetRefId: "lib-asset-1",
            props: { src: "/assets/card.png", alt: "Card image" },
            styles: { base: {} },
            children: []
          },
          { id: "card-title", type: "heading", tagName: "h3", props: { text: "Feature" }, styles: { base: {} }, children: [] }
        ]
      },
      variants: [
        { id: "var-dark", name: "Dark", stylesOverride: { background: "#18201b", color: "#ffffff" } }
      ],
      assets: [
        { id: "lib-asset-1", kind: "image", mimeType: "image/png", filename: "card.png", contentHash: "abc123" }
      ]
    };

    // Create 2-page site
    let site = demoWebsite();
    const aboutAdded = addPageToWebsite(site, { title: "About", route: "/about", select: false });
    site = aboutAdded.website;

    // Insert reusable component on Home page (default variant)
    const firstInsert = insertLibraryEntryIntoWebsite(site, customComponent, { pageId: "page-home" });
    site = firstInsert.website;

    // Insert same component again on About page (Dark variant) — IDs must remap without collision, asset deduplicated by contentHash
    const secondInsert = insertLibraryEntryIntoWebsite(site, customComponent, {
      pageId: aboutAdded.page.id,
      variantId: "var-dark"
    });
    site = secondInsert.website;

    expect(firstInsert.insertedRootId).not.toBe(secondInsert.insertedRootId);
    expect(site.components.some((c) => c.id === "comp-brand-card")).toBe(true);
    // Asset deduplicated by contentHash (not duplicated twice!)
    expect(site.assets).toHaveLength(1);
    // Variant style applied on About page instance
    const aboutNodes = collectAllNodes(site.pages.find((p) => p.id === aboutAdded.page.id)!.root);
    const aboutInstance = aboutNodes.find((n) => n.id === secondInsert.insertedRootId);
    expect(aboutInstance?.styles.base.background).toBe("#18201b");
    expect(aboutInstance?.variantId).toBe("var-dark");

    // Full integrity check passes with zero duplicate IDs and valid asset/component refs
    expect(validateWebsiteIRIntegrity(site).valid).toBe(true);
  });
});
