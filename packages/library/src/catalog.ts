import { randomUUID } from "node:crypto";
import {
  applyIRPatches,
  collectAllNodes,
  getActivePage,
  type AssetReference,
  type ComponentDefinition,
  type IRPatchOperation,
  type WebsiteIR,
  type WebsiteNode
} from "@visualbliss/shared";

export type LibraryItemKind = "template" | "section" | "component";

export interface LibraryEntry {
  id: string;
  kind: LibraryItemKind;
  name: string;
  category: string;
  description: string;
  tags: string[];
  root: WebsiteNode;
  variants: Array<{ id: string; name: string; propsOverride?: Record<string, unknown>; stylesOverride?: Record<string, string> }>;
  assets: AssetReference[];
}

export const BUILTIN_LIBRARY_ENTRIES: LibraryEntry[] = [
  {
    id: "lib-sec-hero-editorial",
    kind: "section",
    name: "Editorial Split Hero",
    category: "Hero",
    description: "Two-column editorial hero with eyebrow, headline, summary and primary CTA.",
    tags: ["hero", "editorial", "landing"],
    root: {
      id: "tpl-hero-sec",
      type: "section",
      tagName: "section",
      name: "Editorial Hero",
      props: { "aria-label": "Editorial Hero" },
      styles: {
        base: { display: "grid", gap: "24px", padding: "80px 8%", background: "#f5f2ea", color: "#18201b" },
        mobile: { padding: "48px 5%" }
      },
      children: [
        { id: "tpl-hero-h1", type: "heading", tagName: "h1", props: { text: "Craft spaces that endure." }, styles: { base: { fontSize: "clamp(2.5rem, 6vw, 5rem)", lineHeight: "0.98", margin: "0" } }, children: [] },
        { id: "tpl-hero-p", type: "text", tagName: "p", props: { text: "A modern visual engineering system built for precision teams." }, styles: { base: { maxWidth: "600px", lineHeight: "1.6" } }, children: [] },
        { id: "tpl-hero-cta", type: "link", tagName: "a", props: { text: "Explore work", href: "#work" }, styles: { base: { display: "inline-block", width: "max-content", padding: "14px 24px", borderRadius: "999px", background: "#18201b", color: "#ffffff", textDecoration: "none" } }, children: [] }
      ]
    },
    variants: [
      { id: "var-light", name: "Cream Light" },
      { id: "var-dark", name: "Forest Dark", stylesOverride: { background: "#18201b", color: "#f5f2ea" } }
    ],
    assets: []
  },
  {
    id: "lib-sec-pricing-3col",
    kind: "section",
    name: "Three-Tier Pricing Grid",
    category: "Pricing",
    description: "Responsive 3-column SaaS pricing section with tier cards.",
    tags: ["pricing", "saas", "cards"],
    root: {
      id: "tpl-pricing-sec",
      type: "section",
      tagName: "section",
      name: "Pricing Section",
      props: { "aria-label": "Pricing" },
      styles: {
        base: { display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "24px", padding: "64px 8%" },
        mobile: { gridTemplateColumns: "1fr", padding: "40px 5%" }
      },
      children: [
        {
          id: "tpl-tier-starter",
          type: "container",
          tagName: "div",
          name: "Starter Card",
          props: {},
          styles: { base: { padding: "28px", border: "1px solid rgba(0,0,0,0.12)", borderRadius: "12px" } },
          children: [
            { id: "tpl-tier-starter-h", type: "heading", tagName: "h3", props: { text: "Starter" }, styles: { base: { margin: "0 0 8px" } }, children: [] },
            { id: "tpl-tier-starter-p", type: "text", tagName: "p", props: { text: "Essential tools for solo builders." }, styles: { base: {} }, children: [] }
          ]
        },
        {
          id: "tpl-tier-pro",
          type: "container",
          tagName: "div",
          name: "Pro Card",
          props: {},
          styles: { base: { padding: "28px", border: "2px solid #18201b", borderRadius: "12px" } },
          children: [
            { id: "tpl-tier-pro-h", type: "heading", tagName: "h3", props: { text: "Pro" }, styles: { base: { margin: "0 0 8px" } }, children: [] },
            { id: "tpl-tier-pro-p", type: "text", tagName: "p", props: { text: "Full multi-engine workflow and exports." }, styles: { base: {} }, children: [] }
          ]
        },
        {
          id: "tpl-tier-enterprise",
          type: "container",
          tagName: "div",
          name: "Enterprise Card",
          props: {},
          styles: { base: { padding: "28px", border: "1px solid rgba(0,0,0,0.12)", borderRadius: "12px" } },
          children: [
            { id: "tpl-tier-ent-h", type: "heading", tagName: "h3", props: { text: "Enterprise" }, styles: { base: { margin: "0 0 8px" } }, children: [] },
            { id: "tpl-tier-ent-p", type: "text", tagName: "p", props: { text: "Dedicated tenants, governance & support." }, styles: { base: {} }, children: [] }
          ]
        }
      ]
    },
    variants: [{ id: "var-default", name: "Default" }],
    assets: []
  },
  {
    id: "lib-comp-cta-banner",
    kind: "component",
    name: "CTA Action Banner",
    category: "Conversion",
    description: "Reusable call-to-action banner with headline and button.",
    tags: ["cta", "banner", "conversion"],
    root: {
      id: "tpl-cta-box",
      type: "container",
      tagName: "div",
      name: "CTA Banner",
      props: {},
      styles: { base: { padding: "40px", borderRadius: "16px", background: "#18201b", color: "#f5f2ea", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "16px" } },
      children: [
        { id: "tpl-cta-heading", type: "heading", tagName: "h2", props: { text: "Ready to ship?" }, styles: { base: { margin: "0" } }, children: [] },
        { id: "tpl-cta-btn", type: "button", tagName: "a", props: { text: "Get started", href: "/contact" }, styles: { base: { padding: "12px 22px", borderRadius: "999px", background: "#b8cf66", color: "#18201b", textDecoration: "none", fontWeight: "700" } }, children: [] }
      ]
    },
    variants: [{ id: "var-accent", name: "Lime Accent" }],
    assets: []
  }
];

export function searchLibraryEntries(
  entries: LibraryEntry[],
  options: { query?: string; kind?: LibraryItemKind; category?: string }
): LibraryEntry[] {
  const q = options.query?.trim().toLowerCase() ?? "";
  return entries.filter((entry) => {
    if (options.kind && entry.kind !== options.kind) return false;
    if (options.category && entry.category.toLowerCase() !== options.category.toLowerCase()) return false;
    if (!q) return true;
    return entry.name.toLowerCase().includes(q)
      || entry.description.toLowerCase().includes(q)
      || entry.category.toLowerCase().includes(q)
      || entry.tags.some((tag) => tag.toLowerCase().includes(q));
  });
}

function collectUsedNodeIds(website: WebsiteIR): Set<string> {
  const used = new Set<string>();
  for (const page of website.pages) {
    for (const node of collectAllNodes(page.root)) used.add(node.id);
  }
  for (const layout of website.sharedLayouts) {
    if (layout.header) for (const n of collectAllNodes(layout.header)) used.add(n.id);
    if (layout.footer) for (const n of collectAllNodes(layout.footer)) used.add(n.id);
  }
  return used;
}

function remapSubtree(
  node: WebsiteNode,
  usedIds: Set<string>,
  assetIdMap: Map<string, string>,
  prefix: string,
  componentRefId?: string,
  variantId?: string
): WebsiteNode {
  let newId = `${prefix}-${node.id}`;
  let suffix = 2;
  while (usedIds.has(newId)) {
    newId = `${prefix}-${node.id}-${suffix++}`;
  }
  usedIds.add(newId);

  const remappedAssetRef = node.assetRefId ? (assetIdMap.get(node.assetRefId) ?? node.assetRefId) : undefined;
  return {
    ...structuredClone(node),
    id: newId,
    ...(remappedAssetRef ? { assetRefId: remappedAssetRef } : {}),
    ...(componentRefId ? { componentRefId } : {}),
    ...(variantId ? { variantId } : {}),
    children: node.children.map((child) => remapSubtree(child, usedIds, assetIdMap, prefix))
  };
}

/**
 * Inserts a library template, section or component into the target page (default: active page)
 * with guaranteed collision-free remapped node IDs, merged asset dependencies, variant overrides,
 * and registered ComponentDefinition!
 */
export function insertLibraryEntryIntoWebsite(
  website: WebsiteIR,
  entry: LibraryEntry,
  options?: { pageId?: string; parentId?: string; variantId?: string }
): { website: WebsiteIR; insertedRootId: string } {
  const targetPage = options?.pageId
    ? website.pages.find((p) => p.id === options.pageId) ?? getActivePage(website)
    : getActivePage(website);
  const parentId = options?.parentId ?? targetPage.root.id;
  const usedNodeIds = collectUsedNodeIds(website);
  const ops: IRPatchOperation[] = [];

  // Merge required asset dependencies cleanly (deduplicating by contentHash or ID)
  const assetIdMap = new Map<string, string>();
  const existingAssetIds = new Set(website.assets.map((a) => a.id));
  const entryAssets = Array.isArray(entry.assets) ? entry.assets : [];
  const entryVariants = Array.isArray(entry.variants) ? entry.variants : [];
  for (const asset of entryAssets) {
    const byHash = asset.contentHash
      ? website.assets.find((a) => a.contentHash === asset.contentHash)
      : undefined;
    if (byHash) {
      assetIdMap.set(asset.id, byHash.id);
    } else {
      let targetAssetId = asset.id;
      if (existingAssetIds.has(targetAssetId)) {
        targetAssetId = `${asset.id}-${randomUUID().slice(0, 6)}`;
      }
      existingAssetIds.add(targetAssetId);
      assetIdMap.set(asset.id, targetAssetId);
      ops.push({ op: "upsertAsset", asset: { ...asset, id: targetAssetId } });
    }
  }

  // Register reusable ComponentDefinition when inserting a component
  let componentRefId: string | undefined;
  if (entry.kind === "component") {
    componentRefId = entry.id;
    const compDef: ComponentDefinition = {
      id: entry.id,
      name: entry.name,
      category: entry.category,
      description: entry.description,
      root: structuredClone(entry.root),
      variants: entryVariants,
      assetRefIds: entryAssets.map((a) => assetIdMap.get(a.id) ?? a.id)
    };
    ops.push({ op: "upsertComponent", component: compDef });
  }

  const instancePrefix = `inst-${randomUUID().slice(0, 6)}`;
  const remappedRoot = remapSubtree(entry.root, usedNodeIds, assetIdMap, instancePrefix, componentRefId, options?.variantId);

  // Apply variant overrides if selected
  if (options?.variantId) {
    const variant = entryVariants.find((v) => v.id === options.variantId);
    if (variant?.propsOverride) {
      remappedRoot.props = { ...remappedRoot.props, ...variant.propsOverride };
    }
    if (variant?.stylesOverride) {
      remappedRoot.styles = {
        ...remappedRoot.styles,
        base: { ...remappedRoot.styles.base, ...variant.stylesOverride }
      };
    }
  }

  ops.push({
    op: "insertNode",
    pageId: targetPage.id,
    parentId,
    node: remappedRoot
  });

  const result = applyIRPatches(website, ops);
  return { website: result.website, insertedRootId: remappedRoot.id };
}
