import { z } from "zod";
import {
  AssetReferenceSchema,
  ComponentDefinitionSchema,
  DesignTokenSchema,
  MotionTimelineSchema,
  NavigationItemSchema,
  NodeAccessibilitySchema,
  NodeInteractionSchema,
  PageSeoSchema,
  SharedLayoutSchema,
  WebsiteIRSchema,
  WebsiteNodeSchema,
  WebsitePageSchema,
  collectAllNodes,
  syncActivePageRoot,
  validateWebsiteIRIntegrity,
  type WebsiteIR,
  type WebsiteNode
} from "./website-ir";

export const BreakpointKeySchema = z.enum(["base", "desktop", "tablet", "mobile"]);
export type BreakpointKey = z.infer<typeof BreakpointKeySchema>;

export const IRPatchOperationSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("updateNodeProps"),
    pageId: z.string().min(1).optional(),
    nodeId: z.string().min(1),
    props: z.record(z.string(), z.unknown()),
    merge: z.boolean().default(true)
  }),
  z.object({
    op: z.literal("updateNodeStyles"),
    pageId: z.string().min(1).optional(),
    nodeId: z.string().min(1),
    breakpoint: BreakpointKeySchema.default("base"),
    styles: z.record(z.string(), z.string()),
    merge: z.boolean().default(true)
  }),
  z.object({
    op: z.literal("updateNodeAccessibility"),
    pageId: z.string().min(1).optional(),
    nodeId: z.string().min(1),
    accessibility: NodeAccessibilitySchema
  }),
  z.object({
    op: z.literal("upsertNodeInteraction"),
    pageId: z.string().min(1).optional(),
    nodeId: z.string().min(1),
    interaction: NodeInteractionSchema
  }),
  z.object({
    op: z.literal("removeNodeInteraction"),
    pageId: z.string().min(1).optional(),
    nodeId: z.string().min(1),
    interactionId: z.string().min(1)
  }),
  z.object({
    op: z.literal("insertNode"),
    pageId: z.string().min(1).optional(),
    parentId: z.string().min(1),
    index: z.number().int().nonnegative().optional(),
    node: WebsiteNodeSchema
  }),
  z.object({
    op: z.literal("deleteNode"),
    pageId: z.string().min(1).optional(),
    nodeId: z.string().min(1)
  }),
  z.object({
    op: z.literal("moveNode"),
    pageId: z.string().min(1).optional(),
    nodeId: z.string().min(1),
    newParentId: z.string().min(1),
    index: z.number().int().nonnegative().optional()
  }),
  z.object({
    op: z.literal("upsertPage"),
    page: WebsitePageSchema
  }),
  z.object({
    op: z.literal("deletePage"),
    pageId: z.string().min(1)
  }),
  z.object({
    op: z.literal("selectPage"),
    pageId: z.string().min(1)
  }),
  z.object({
    op: z.literal("updatePageSeo"),
    pageId: z.string().min(1),
    seo: PageSeoSchema
  }),
  z.object({
    op: z.literal("updatePageMeta"),
    pageId: z.string().min(1),
    title: z.string().min(1).max(160).optional(),
    slug: z.string().min(1).max(120).regex(/^[a-z0-9-]+$/).optional(),
    route: z.string().min(1).max(240).regex(/^\/[a-z0-9/_-]*$/).optional(),
    layoutId: z.string().min(1).nullable().optional(),
    isHome: z.boolean().optional()
  }),
  z.object({
    op: z.literal("upsertLayout"),
    layout: SharedLayoutSchema
  }),
  z.object({
    op: z.literal("deleteLayout"),
    layoutId: z.string().min(1)
  }),
  z.object({
    op: z.literal("setNavigation"),
    items: z.array(NavigationItemSchema)
  }),
  z.object({
    op: z.literal("upsertToken"),
    token: DesignTokenSchema
  }),
  z.object({
    op: z.literal("upsertAsset"),
    asset: AssetReferenceSchema
  }),
  z.object({
    op: z.literal("removeAsset"),
    assetId: z.string().min(1)
  }),
  z.object({
    op: z.literal("upsertMotionTimeline"),
    timeline: MotionTimelineSchema
  }),
  z.object({
    op: z.literal("deleteMotionTimeline"),
    timelineId: z.string().min(1)
  }),
  z.object({
    op: z.literal("setReducedMotionPolicy"),
    policy: z.enum(["respect", "simplify", "disable"])
  }),
  z.object({
    op: z.literal("upsertComponent"),
    component: ComponentDefinitionSchema
  })
]);

export type IRPatchOperation = z.infer<typeof IRPatchOperationSchema>;

export const IRPatchBatchSchema = z.object({
  operations: z.array(IRPatchOperationSchema).min(1).max(200),
  label: z.string().max(120).optional()
});

export type IRPatchBatch = z.infer<typeof IRPatchBatchSchema>;

function isSafeCssProperty(name: string): boolean {
  return /^(?:--[a-zA-Z0-9_-]+|[a-zA-Z][a-zA-Z0-9-]*)$/.test(name);
}

function isSafeCssValue(value: string): boolean {
  return value.length <= 500
    && !/[\u0000-\u001f]/.test(value)
    && !/\b(?:expression|behavior|import)\s*\(/i.test(value)
    && !/javascript:/i.test(value);
}

function sanitizeStyles(styles: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(styles)) {
    if (!isSafeCssProperty(key)) continue;
    if (value === "") continue;
    if (!isSafeCssValue(value)) continue;
    clean[key] = value;
  }
  return clean;
}

function updateNodeInTree(
  node: WebsiteNode,
  targetId: string,
  updater: (target: WebsiteNode) => WebsiteNode
): { node: WebsiteNode; updated: boolean } {
  if (node.id === targetId) {
    return { node: updater(node), updated: true };
  }
  let changed = false;
  const children = node.children.map((child) => {
    if (changed) return child;
    const result = updateNodeInTree(child, targetId, updater);
    if (result.updated) changed = true;
    return result.node;
  });
  return changed ? { node: { ...node, children }, updated: true } : { node, updated: false };
}

function removeNodeFromTree(
  node: WebsiteNode,
  targetId: string
): { node: WebsiteNode; removed: WebsiteNode | null } {
  let removed: WebsiteNode | null = null;
  const children: WebsiteNode[] = [];
  for (const child of node.children) {
    if (child.id === targetId) {
      removed = child;
      continue;
    }
    const result = removeNodeFromTree(child, targetId);
    if (result.removed) removed = result.removed;
    children.push(result.node);
  }
  return { node: removed ? { ...node, children } : node, removed };
}

function insertNodeIntoTree(
  node: WebsiteNode,
  parentId: string,
  childToInsert: WebsiteNode,
  index?: number
): { node: WebsiteNode; inserted: boolean } {
  if (node.id === parentId) {
    const nextChildren = [...node.children];
    const targetIndex = index === undefined ? nextChildren.length : Math.min(index, nextChildren.length);
    nextChildren.splice(targetIndex, 0, childToInsert);
    return { node: { ...node, children: nextChildren }, inserted: true };
  }
  let inserted = false;
  const children = node.children.map((child) => {
    if (inserted) return child;
    const result = insertNodeIntoTree(child, parentId, childToInsert, index);
    if (result.inserted) inserted = true;
    return result.node;
  });
  return inserted ? { node: { ...node, children }, inserted: true } : { node, inserted: false };
}

export interface PatchApplicationResult {
  website: WebsiteIR;
  appliedCount: number;
}

export function applyIRPatch(websiteInput: WebsiteIR, operation: IRPatchOperation): WebsiteIR {
  const result = applyIRPatches(websiteInput, [operation]);
  return result.website;
}

export function applyIRPatches(websiteInput: WebsiteIR, operations: IRPatchOperation[]): PatchApplicationResult {
  let draft: WebsiteIR = structuredClone(WebsiteIRSchema.parse(websiteInput));

  const resolvePageIndex = (pageId?: string): number => {
    const targetId = pageId ?? draft.activePageId;
    const index = draft.pages.findIndex((p) => p.id === targetId);
    if (index < 0) throw new Error(`Page "${targetId}" not found`);
    return index;
  };

  for (const rawOp of operations) {
    const op = IRPatchOperationSchema.parse(rawOp);
    switch (op.op) {
      case "updateNodeProps": {
        const pageIdx = resolvePageIndex(op.pageId);
        const res = updateNodeInTree(draft.pages[pageIdx].root, op.nodeId, (target) => ({
          ...target,
          props: op.merge ? { ...target.props, ...op.props } : { ...op.props }
        }));
        if (!res.updated) throw new Error(`Node "${op.nodeId}" not found`);
        draft.pages[pageIdx].root = res.node;
        draft.pages[pageIdx].updatedAt = new Date().toISOString();
        break;
      }

      case "updateNodeStyles": {
        const pageIdx = resolvePageIndex(op.pageId);
        const sanitized = sanitizeStyles(op.styles);
        const res = updateNodeInTree(draft.pages[pageIdx].root, op.nodeId, (target) => {
          const existing = (target.styles[op.breakpoint] ?? {}) as Record<string, string>;
          const merged = op.merge ? { ...existing, ...sanitized } : { ...sanitized };
          for (const [k, v] of Object.entries(op.styles)) {
            if (v === "") delete merged[k];
          }
          return {
            ...target,
            styles: {
              ...target.styles,
              [op.breakpoint]: merged
            }
          };
        });
        if (!res.updated) throw new Error(`Node "${op.nodeId}" not found`);
        draft.pages[pageIdx].root = res.node;
        draft.pages[pageIdx].updatedAt = new Date().toISOString();
        break;
      }

      case "updateNodeAccessibility": {
        const pageIdx = resolvePageIndex(op.pageId);
        const res = updateNodeInTree(draft.pages[pageIdx].root, op.nodeId, (target) => ({
          ...target,
          accessibility: { ...target.accessibility, ...op.accessibility }
        }));
        if (!res.updated) throw new Error(`Node "${op.nodeId}" not found`);
        draft.pages[pageIdx].root = res.node;
        draft.pages[pageIdx].updatedAt = new Date().toISOString();
        break;
      }

      case "upsertNodeInteraction": {
        const pageIdx = resolvePageIndex(op.pageId);
        const res = updateNodeInTree(draft.pages[pageIdx].root, op.nodeId, (target) => {
          const list = [...(target.interactions ?? [])];
          const existingIdx = list.findIndex((item) => item.id === op.interaction.id);
          if (existingIdx >= 0) list[existingIdx] = op.interaction;
          else list.push(op.interaction);
          return { ...target, interactions: list };
        });
        if (!res.updated) throw new Error(`Node "${op.nodeId}" not found`);
        draft.pages[pageIdx].root = res.node;
        break;
      }

      case "removeNodeInteraction": {
        const pageIdx = resolvePageIndex(op.pageId);
        const res = updateNodeInTree(draft.pages[pageIdx].root, op.nodeId, (target) => ({
          ...target,
          interactions: (target.interactions ?? []).filter((item) => item.id !== op.interactionId)
        }));
        if (!res.updated) throw new Error(`Node "${op.nodeId}" not found`);
        draft.pages[pageIdx].root = res.node;
        break;
      }

      case "insertNode": {
        const pageIdx = resolvePageIndex(op.pageId);
        const res = insertNodeIntoTree(draft.pages[pageIdx].root, op.parentId, op.node, op.index);
        if (!res.inserted) throw new Error(`Parent node "${op.parentId}" not found`);
        draft.pages[pageIdx].root = res.node;
        draft.pages[pageIdx].updatedAt = new Date().toISOString();
        break;
      }

      case "deleteNode": {
        const pageIdx = resolvePageIndex(op.pageId);
        if (draft.pages[pageIdx].root.id === op.nodeId) {
          throw new Error("Cannot delete the root node of a page");
        }
        const res = removeNodeFromTree(draft.pages[pageIdx].root, op.nodeId);
        if (!res.removed) throw new Error(`Node "${op.nodeId}" not found`);
        draft.pages[pageIdx].root = res.node;
        const removedIds = new Set(collectAllNodes(res.removed).map((n) => n.id));
        draft.motion.timelines = draft.motion.timelines.filter((tl) => !removedIds.has(tl.targetNodeId));
        draft.pages[pageIdx].updatedAt = new Date().toISOString();
        break;
      }

      case "moveNode": {
        const pageIdx = resolvePageIndex(op.pageId);
        if (op.nodeId === op.newParentId) throw new Error("Cannot move a node inside itself");
        const removed = removeNodeFromTree(draft.pages[pageIdx].root, op.nodeId);
        if (!removed.removed) throw new Error(`Node "${op.nodeId}" not found`);
        const descendantIds = new Set(collectAllNodes(removed.removed).map((n) => n.id));
        if (descendantIds.has(op.newParentId)) throw new Error("Cannot move a node into its own descendant");
        const inserted = insertNodeIntoTree(removed.node, op.newParentId, removed.removed, op.index);
        if (!inserted.inserted) throw new Error(`Target parent "${op.newParentId}" not found`);
        draft.pages[pageIdx].root = inserted.node;
        draft.pages[pageIdx].updatedAt = new Date().toISOString();
        break;
      }

      case "upsertPage": {
        const existingIdx = draft.pages.findIndex((p) => p.id === op.page.id);
        if (op.page.isHome) {
          draft.pages = draft.pages.map((p) => ({ ...p, isHome: p.id === op.page.id }));
        }
        if (existingIdx >= 0) {
          draft.pages[existingIdx] = { ...op.page, updatedAt: new Date().toISOString() };
        } else {
          draft.pages.push({ ...op.page, createdAt: op.page.createdAt ?? new Date().toISOString(), updatedAt: new Date().toISOString() });
        }
        break;
      }

      case "deletePage": {
        if (draft.pages.length <= 1) throw new Error("Cannot delete the last remaining page");
        const target = draft.pages.find((p) => p.id === op.pageId);
        if (!target) throw new Error(`Page "${op.pageId}" not found`);
        draft.pages = draft.pages.filter((p) => p.id !== op.pageId);
        if (target.isHome && draft.pages[0]) {
          draft.pages[0].isHome = true;
        }
        if (draft.activePageId === op.pageId) {
          draft.activePageId = draft.pages[0].id;
        }
        const removedNodeIds = new Set(collectAllNodes(target.root).map((n) => n.id));
        draft.motion.timelines = draft.motion.timelines.filter(
          (tl) => tl.pageId !== op.pageId && !removedNodeIds.has(tl.targetNodeId)
        );
        draft.navigation = draft.navigation.filter((item) => item.pageId !== op.pageId);
        break;
      }

      case "selectPage": {
        if (!draft.pages.some((p) => p.id === op.pageId)) {
          throw new Error(`Page "${op.pageId}" not found`);
        }
        draft.activePageId = op.pageId;
        break;
      }

      case "updatePageSeo": {
        const pageIdx = resolvePageIndex(op.pageId);
        draft.pages[pageIdx].seo = { ...draft.pages[pageIdx].seo, ...op.seo };
        draft.pages[pageIdx].updatedAt = new Date().toISOString();
        break;
      }

      case "updatePageMeta": {
        const pageIdx = resolvePageIndex(op.pageId);
        const page = draft.pages[pageIdx];
        if (op.title !== undefined) page.title = op.title;
        if (op.slug !== undefined) page.slug = op.slug;
        if (op.route !== undefined) page.route = op.route;
        if (op.layoutId !== undefined) page.layoutId = op.layoutId ?? undefined;
        if (op.isHome === true) {
          draft.pages = draft.pages.map((p, idx) => ({ ...p, isHome: idx === pageIdx }));
        }
        draft.pages[pageIdx].updatedAt = new Date().toISOString();
        break;
      }

      case "upsertLayout": {
        const idx = draft.sharedLayouts.findIndex((l) => l.id === op.layout.id);
        if (idx >= 0) draft.sharedLayouts[idx] = op.layout;
        else draft.sharedLayouts.push(op.layout);
        break;
      }

      case "deleteLayout": {
        draft.sharedLayouts = draft.sharedLayouts.filter((l) => l.id !== op.layoutId);
        draft.pages = draft.pages.map((p) => (p.layoutId === op.layoutId ? { ...p, layoutId: undefined } : p));
        break;
      }

      case "setNavigation": {
        draft.navigation = [...op.items].sort((a, b) => a.order - b.order);
        break;
      }

      case "upsertToken": {
        const idx = draft.tokens.findIndex((t) => t.category === op.token.category && t.name === op.token.name);
        if (idx >= 0) draft.tokens[idx] = op.token;
        else draft.tokens.push(op.token);
        break;
      }

      case "upsertAsset": {
        const idx = draft.assets.findIndex((a) => a.id === op.asset.id);
        if (idx >= 0) draft.assets[idx] = op.asset;
        else draft.assets.push(op.asset);
        break;
      }

      case "removeAsset": {
        const referencedByNode = draft.pages.some((p) =>
          collectAllNodes(p.root).some((n) => n.assetRefId === op.assetId)
        );
        const referencedBySeo = draft.pages.some((p) => p.seo.ogImageAssetId === op.assetId);
        if (referencedByNode || referencedBySeo) {
          throw new Error(`Asset "${op.assetId}" is still referenced by one or more nodes or pages`);
        }
        draft.assets = draft.assets.filter((a) => a.id !== op.assetId);
        break;
      }

      case "upsertMotionTimeline": {
        const idx = draft.motion.timelines.findIndex((t) => t.id === op.timeline.id);
        if (idx >= 0) draft.motion.timelines[idx] = op.timeline;
        else draft.motion.timelines.push(op.timeline);
        break;
      }

      case "deleteMotionTimeline": {
        draft.motion.timelines = draft.motion.timelines.filter((t) => t.id !== op.timelineId);
        break;
      }

      case "setReducedMotionPolicy": {
        draft.motion.reducedMotionPolicy = op.policy;
        break;
      }

      case "upsertComponent": {
        const idx = draft.components.findIndex((c) => c.id === op.component.id);
        if (idx >= 0) draft.components[idx] = op.component;
        else draft.components.push(op.component);
        break;
      }
    }
  }

  draft = syncActivePageRoot(draft);
  const integrity = validateWebsiteIRIntegrity(draft);
  if (!integrity.valid) {
    const summary = integrity.errors.map((e) => `${e.code} (${e.path}): ${e.message}`).join("; ");
    throw new Error(`IR patch validation failed: ${summary}`);
  }

  return { website: draft, appliedCount: operations.length };
}
