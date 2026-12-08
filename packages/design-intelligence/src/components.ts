import type { ComponentDefinition, WebsiteNode } from "@visualbliss/shared";
import { collectAllNodes } from "@visualbliss/shared";

function structuralSignature(node: WebsiteNode): string {
  const childSig = node.children.map((c) => c.type).join(",");
  return `${node.type}:${node.tagName ?? ""}[${childSig}]`;
}

function cloneWithComponentLocalIds(node: WebsiteNode, prefix: string, counter = { n: 0 }): WebsiteNode {
  counter.n += 1;
  return {
    ...structuredClone(node),
    id: `${prefix}-n${counter.n}`,
    children: node.children.map((c) => cloneWithComponentLocalIds(c, prefix, counter))
  };
}

/**
 * Infers reusable component definitions from repeating multi-child structural subtrees
 * (e.g., cards, pricing tiles, feature items, navigation blocks).
 */
export function detectReusableComponents(roots: WebsiteNode[]): ComponentDefinition[] {
  const groups = new Map<string, WebsiteNode[]>();

  for (const root of roots) {
    for (const node of collectAllNodes(root)) {
      if (node.type === "root" || node.children.length === 0) continue;
      if (!["container", "section", "listItem"].includes(node.type)) continue;
      const sig = structuralSignature(node);
      const bucket = groups.get(sig) ?? [];
      bucket.push(node);
      groups.set(sig, bucket);
    }
  }

  const definitions: ComponentDefinition[] = [];
  let compIdx = 0;

  for (const [, instances] of groups.entries()) {
    if (instances.length < 2) continue;
    compIdx += 1;
    const sample = instances[0];
    const compId = `comp-inferred-${compIdx}`;
    const hasImage = sample.children.some((c) => c.type === "image");
    const hasHeading = sample.children.some((c) => c.type === "heading");
    const category = hasImage && hasHeading ? "Cards" : sample.type === "section" ? "Sections" : "Blocks";
    const name = hasImage && hasHeading
      ? `Feature Card ${compIdx}`
      : hasHeading
        ? `Content Block ${compIdx}`
        : `Repeated ${sample.type} ${compIdx}`;

    definitions.push({
      id: compId,
      name,
      category,
      description: `Inferred reusable pattern matched ${instances.length} times`,
      root: cloneWithComponentLocalIds(sample, compId),
      variants: [
        { id: `${compId}-default`, name: "Default" }
      ],
      assetRefIds: []
    });

    if (definitions.length >= 12) break;
  }

  return definitions;
}
