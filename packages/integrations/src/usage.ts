import {
  MotionTimelineSchema,
  WebsiteIRSchema,
  findNodeById,
  getActivePage,
  sanitizeImportedCss,
  type WebsiteIR
} from "@visualbliss/shared";
import {
  defaultIntegrationRegistry,
  type FrameworkIntegrationRegistry,
  type IntegrationUsageRecipe
} from "./registry";

export interface ApplyIntegrationUsageOptions {
  /** Selected element ID(s) when applying to elements; falls back to active page root for webpage scope. */
  targetNodeIds?: string[];
  /** Override target scope ("webpage" applies to active page root, "element" applies to selected element(s)). */
  scope?: "webpage" | "element";
  /** Optional custom CSS selector to inject into generated code snippet. */
  customSelector?: string;
}

export interface ApplyIntegrationUsageResult {
  website: WebsiteIR;
  adapterName: string;
  recipe: IntegrationUsageRecipe;
  renderedCode: string;
  appliedSelector: string;
  appliedCount: number;
  autoEnabled: boolean;
  timelinesAdded: number;
}

export function renderRecipeCode(recipe: IntegrationUsageRecipe, selector: string): string {
  const safeSel = selector.trim() || "main";
  return recipe.codeTemplate.replace(/%%SELECTOR%%/g, safeSel);
}

/**
 * Applies any framework/motion/scroll/3D/build integration usage recipe directly to a webpage
 * or selected element(s) in the canonical Website IR, auto-enabling the adapter on the project,
 * attaching safe data-* attributes & classes, scoping helper CSS, and registering Motion timelines.
 */
export function applyIntegrationUsageToWebsite(
  websiteInput: WebsiteIR,
  adapterId: string,
  recipeId: string,
  options: ApplyIntegrationUsageOptions = {},
  registry: FrameworkIntegrationRegistry = defaultIntegrationRegistry
): ApplyIntegrationUsageResult {
  const adapter = registry.get(adapterId);
  if (!adapter) throw new Error(`Unknown integration adapter "${adapterId}"`);
  const recipe = adapter.usageRecipes.find((r) => r.id === recipeId) ?? adapter.usageRecipes[0];
  if (!recipe) throw new Error(`No usage recipes found for integration "${adapterId}"`);

  let next = WebsiteIRSchema.parse(structuredClone(websiteInput));
  const wasEnabled = next.integrations.some((i) => i.id === adapter.id && i.enabled);
  if (!wasEnabled) {
    next = registry.enableOnWebsite(next, adapter.id);
  }

  const activePage = getActivePage(next);
  const resolvedScope: "webpage" | "element" = options.scope
    ?? (recipe.scope === "webpage" ? "webpage" : options.targetNodeIds?.length ? "element" : "webpage");

  const targetIds = resolvedScope === "webpage"
    ? [activePage.root.id]
    : (options.targetNodeIds && options.targetNodeIds.length > 0
        ? [...new Set(options.targetNodeIds)]
        : [activePage.root.children[0]?.id ?? activePage.root.id]);

  const appliedSelector = options.customSelector?.trim()
    || (targetIds.length > 1
      ? targetIds.map((id) => `[data-vb-id="${id}"]`).join(", ")
      : `[data-vb-id="${targetIds[0]}"]`);

  const renderedCode = renderRecipeCode(recipe, appliedSelector);
  const cssBlocks: string[] = [];
  let appliedCount = 0;
  let timelinesAdded = 0;

  for (const nodeId of targetIds) {
    const node = findNodeById(activePage.root, nodeId);
    if (!node) continue;
    appliedCount += 1;

    if (recipe.dataAttrs) {
      const existingData = (node.props.dataAttrs && typeof node.props.dataAttrs === "object")
        ? { ...(node.props.dataAttrs as Record<string, string>) }
        : {};
      node.props.dataAttrs = { ...existingData, ...recipe.dataAttrs };
    }

    if (recipe.className) {
      const existingClasses = typeof node.props.className === "string"
        ? node.props.className.split(/\s+/).filter(Boolean)
        : [];
      for (const cls of recipe.className.split(/\s+/).filter(Boolean)) {
        if (!existingClasses.includes(cls)) existingClasses.push(cls);
      }
      node.props.className = existingClasses.join(" ");
    }

    const nodeSelector = `[data-vb-id="${node.id}"]`;
    if (recipe.cssTemplate) {
      const css = sanitizeImportedCss(recipe.cssTemplate.replace(/%%SELECTOR%%/g, nodeSelector));
      if (css) {
        cssBlocks.push(`/* vb-int:${adapter.id}:${recipe.id}:${node.id} */\n${css}\n/* /vb-int:${adapter.id}:${recipe.id}:${node.id} */`);
      }
    }

    if (recipe.motionPreset) {
      const tl = MotionTimelineSchema.parse({
        id: `tl-int-${adapter.id}-${recipe.id}-${node.id}-${Date.now().toString(36).slice(-4)}`,
        name: `${adapter.name}: ${recipe.motionPreset.name}`.slice(0, 120),
        targetNodeId: node.id,
        targetSelector: nodeSelector,
        targetMode: "element",
        pageId: activePage.id,
        trigger: recipe.motionPreset.trigger,
        durationMs: recipe.motionPreset.durationMs,
        delayMs: 0,
        easing: recipe.motionPreset.easing,
        iterations: recipe.motionPreset.iterations ?? 1,
        yoyo: recipe.motionPreset.yoyo,
        presetId: recipe.id,
        generatedCode: renderedCode,
        keyframes: recipe.motionPreset.keyframes,
        reducedMotionBehavior: "instantEnd"
      });
      next.motion.timelines.push(tl);
      timelinesAdded += 1;
    }
  }

  if (cssBlocks.length > 0) {
    let mergedCss = next.customCss ?? "";
    for (const block of cssBlocks) {
      const header = block.split("\n", 1)[0];
      const footer = header.replace("/* vb-int:", "/* /vb-int:");
      const startIdx = mergedCss.indexOf(header);
      if (startIdx !== -1) {
        const endIdx = mergedCss.indexOf(footer, startIdx);
        if (endIdx !== -1) {
          mergedCss = `${mergedCss.slice(0, startIdx)}${mergedCss.slice(endIdx + footer.length)}`.trim();
        }
      }
      mergedCss = [mergedCss, block].filter(Boolean).join("\n\n");
    }
    next.customCss = mergedCss.slice(0, 1_500_000);
  }

  next.root = activePage.root;
  return {
    website: WebsiteIRSchema.parse(next),
    adapterName: adapter.name,
    recipe,
    renderedCode,
    appliedSelector,
    appliedCount,
    autoEnabled: !wasEnabled,
    timelinesAdded
  };
}
