import { z } from "zod";

// ============================================================================
// Design Tokens & Breakpoints
// ============================================================================

export const DesignTokenCategorySchema = z.enum([
  "color",
  "spacing",
  "typography",
  "radius",
  "shadow",
  "breakpoint",
  "motion",
  "zIndex"
]);

export const DesignTokenSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1),
  value: z.string().min(1),
  category: DesignTokenCategorySchema,
  cssVar: z.string().min(1).optional(),
  mode: z.enum(["observed", "inferred", "authored"]).optional(),
  confidence: z.number().min(0).max(1).optional()
});

export const BreakpointDefinitionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  minWidth: z.number().int().nonnegative().optional(),
  maxWidth: z.number().int().positive().optional()
});

export const DEFAULT_BREAKPOINTS: BreakpointDefinition[] = [
  { id: "desktop", label: "Desktop", minWidth: 1025 },
  { id: "tablet", label: "Tablet", minWidth: 641, maxWidth: 1024 },
  { id: "mobile", label: "Mobile", maxWidth: 640 }
];

// ============================================================================
// Styles, Accessibility, Interactions & Opaque Passthrough
// ============================================================================

const StyleMapSchema = z.record(z.string(), z.string());

export const MediaQueryRuleSchema = z.object({
  query: z.string().min(1).max(200),
  styles: StyleMapSchema
});

export const ResponsiveStylesSchema = z.object({
  base: StyleMapSchema.default({}),
  desktop: StyleMapSchema.optional(),
  tablet: StyleMapSchema.optional(),
  mobile: StyleMapSchema.optional(),
  pseudo: z.record(z.string(), StyleMapSchema).optional(),
  mediaQueries: z.array(MediaQueryRuleSchema).optional(),
  custom: z.record(z.string(), StyleMapSchema).optional()
});

export const NodeAccessibilitySchema = z.object({
  role: z.string().max(80).optional(),
  ariaLabel: z.string().max(300).optional(),
  ariaDescribedBy: z.string().max(120).optional(),
  tabIndex: z.number().int().min(-1).max(32767).optional(),
  landmark: z.string().max(80).optional(),
  alt: z.string().max(500).optional()
});

export const NodeInteractionSchema = z.object({
  id: z.string().min(1),
  event: z.enum(["click", "hover", "focus", "submit", "change", "toggle"]),
  action: z.enum([
    "navigate",
    "scrollTo",
    "toggleClass",
    "toggleVisibility",
    "openModal",
    "closeModal",
    "submitForm",
    "triggerTimeline"
  ]),
  targetId: z.string().min(1).optional(),
  href: z.string().max(2048).optional(),
  timelineId: z.string().min(1).optional(),
  payload: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional()
});

export const OpaquePassthroughSchema = z.object({
  engine: z.string().min(1),
  originalTag: z.string().max(120).optional(),
  rawPayload: z.record(z.string(), z.unknown()).optional(),
  preservedHtml: z.string().max(500_000).optional(),
  preservedCss: z.string().max(200_000).optional(),
  unsupportedReason: z.string().min(1).max(500)
});

export const NodeSourceSchema = z.object({
  engine: z.enum([
    "visualbliss",
    "grapesjs",
    "puck",
    "craftjs",
    "freeform",
    "wordpress",
    "figma",
    "import",
    "ai"
  ]),
  selector: z.string().optional(),
  sourceId: z.string().optional(),
  originMode: z.enum(["observed", "inferred", "authored"]).optional(),
  confidence: z.number().min(0).max(1).optional()
});

// ============================================================================
// Website Nodes (v1 + v2)
// ============================================================================

export const WebsiteNodeTypeSchema = z.enum([
  "root",
  "section",
  "container",
  "text",
  "heading",
  "image",
  "button",
  "link",
  "video",
  "form",
  "input",
  "nav",
  "list",
  "listItem",
  "icon",
  "embed",
  "componentInstance",
  "opaque"
]);

export type WebsiteNodeType = z.infer<typeof WebsiteNodeTypeSchema>;
export type DesignToken = z.infer<typeof DesignTokenSchema>;
export type BreakpointDefinition = z.infer<typeof BreakpointDefinitionSchema>;
export type ResponsiveStyles = z.infer<typeof ResponsiveStylesSchema>;
export type NodeAccessibility = z.infer<typeof NodeAccessibilitySchema>;
export type NodeInteraction = z.infer<typeof NodeInteractionSchema>;
export type OpaquePassthrough = z.infer<typeof OpaquePassthroughSchema>;
export type NodeSource = z.infer<typeof NodeSourceSchema>;

export interface WebsiteNode {
  id: string;
  type: WebsiteNodeType;
  tagName?: string;
  name?: string;
  hidden?: boolean;
  locked?: boolean;
  assetRefId?: string;
  componentRefId?: string;
  variantId?: string;
  props: Record<string, unknown>;
  styles: ResponsiveStyles;
  accessibility?: NodeAccessibility;
  interactions?: NodeInteraction[];
  opaque?: OpaquePassthrough;
  source?: NodeSource;
  children: WebsiteNode[];
}

export const WebsiteNodeSchema: z.ZodType<WebsiteNode> = z.lazy(() =>
  z.object({
    id: z.string().min(1),
    type: WebsiteNodeTypeSchema,
    tagName: z.string().optional(),
    name: z.string().max(120).optional(),
    hidden: z.boolean().optional(),
    locked: z.boolean().optional(),
    assetRefId: z.string().min(1).optional(),
    componentRefId: z.string().min(1).optional(),
    variantId: z.string().min(1).optional(),
    props: z.record(z.string(), z.unknown()).default({}),
    styles: z
      .union([ResponsiveStylesSchema, z.record(z.string(), StyleMapSchema)])
      .transform((value): ResponsiveStyles => {
        if ("base" in value && typeof value.base === "object" && value.base !== null) {
          const base = value.base as Record<string, string>;
          const desktop = "desktop" in value && value.desktop ? (value.desktop as Record<string, string>) : undefined;
          const tablet = "tablet" in value && value.tablet ? (value.tablet as Record<string, string>) : undefined;
          const mobile = "mobile" in value && value.mobile ? (value.mobile as Record<string, string>) : undefined;
          const pseudo = "pseudo" in value && value.pseudo ? (value.pseudo as Record<string, Record<string, string>>) : undefined;
          const mediaQueries = "mediaQueries" in value && Array.isArray(value.mediaQueries)
            ? (value.mediaQueries as Array<{ query: string; styles: Record<string, string> }>)
            : undefined;
          const custom = "custom" in value && value.custom ? (value.custom as Record<string, Record<string, string>>) : undefined;
          return {
            base,
            ...(desktop ? { desktop } : {}),
            ...(tablet ? { tablet } : {}),
            ...(mobile ? { mobile } : {}),
            ...(pseudo ? { pseudo } : {}),
            ...(mediaQueries ? { mediaQueries } : {}),
            ...(custom ? { custom } : {})
          };
        }
        const raw = value as Record<string, Record<string, string>>;
        const { base, desktop, tablet, mobile, ...rest } = raw;
        return {
          base: base ?? {},
          ...(desktop ? { desktop } : {}),
          ...(tablet ? { tablet } : {}),
          ...(mobile ? { mobile } : {}),
          ...(Object.keys(rest).length > 0 ? { custom: rest } : {})
        };
      })
      .default({ base: {} }),
    accessibility: NodeAccessibilitySchema.optional(),
    interactions: z.array(NodeInteractionSchema).optional(),
    opaque: OpaquePassthroughSchema.optional(),
    source: NodeSourceSchema.optional(),
    children: z.array(WebsiteNodeSchema).default([])
  })
);

// ============================================================================
// Assets, Motion, Pages, Layouts, Navigation, Components & Provenance
// ============================================================================

export const AssetReferenceSchema = z.object({
  id: z.string().min(1),
  vaultAssetId: z.string().min(1).optional(),
  kind: z.enum(["image", "video", "font", "svg", "audio", "document", "stylesheet", "script", "other"]),
  mimeType: z.string().min(1),
  filename: z.string().max(260).optional(),
  originalUrl: z.string().max(2048).optional(),
  localPath: z.string().max(512).optional(),
  contentHash: z.string().max(128).optional(),
  byteLength: z.number().int().nonnegative().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  alt: z.string().max(500).optional(),
  provenance: z.object({
    sourceType: z.enum(["upload", "url", "zip", "figma", "wordpress", "ai", "manual"]),
    sourceRef: z.string().max(1024).optional(),
    capturedAt: z.string().optional()
  }).optional()
});

export type AssetReference = z.infer<typeof AssetReferenceSchema>;

export const MotionKeyframeSchema = z.object({
  offset: z.number().min(0).max(1),
  properties: z.record(z.string(), z.union([z.string(), z.number()])),
  easing: z.string().max(120).optional()
});

export const MotionTriggerSchema = z.object({
  type: z.enum(["load", "scroll", "hover", "click", "inView"]),
  start: z.string().max(60).optional(),
  end: z.string().max(60).optional(),
  scrub: z.union([z.boolean(), z.number().min(0).max(10)]).optional(),
  pin: z.boolean().optional(),
  threshold: z.number().min(0).max(1).optional(),
  once: z.boolean().optional()
});

export const MotionTimelineSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  targetNodeId: z.string().min(1),
  targetSelector: z.string().max(240).optional(),
  targetClass: z.string().max(120).optional(),
  targetMode: z.enum(["element", "elements", "selector", "class"]).optional(),
  pageId: z.string().min(1).optional(),
  trigger: MotionTriggerSchema,
  durationMs: z.number().int().min(0).max(60_000).default(600),
  delayMs: z.number().int().min(0).max(30_000).default(0),
  staggerMs: z.number().int().min(0).max(5_000).optional(),
  easing: z.string().min(1).max(120).default("power2.out"),
  iterations: z.number().int().min(-1).max(1000).default(1),
  yoyo: z.boolean().optional(),
  presetId: z.string().max(80).optional(),
  generatedCode: z.string().max(50_000).optional(),
  keyframes: z.array(MotionKeyframeSchema).min(2),
  reducedMotionBehavior: z.enum(["skip", "opacityOnly", "instantEnd"]).default("instantEnd")
});

export const MotionSystemSchema = z.object({
  reducedMotionPolicy: z.enum(["respect", "simplify", "disable"]).default("respect"),
  timelines: z.array(MotionTimelineSchema).default([])
});

export type MotionKeyframe = z.infer<typeof MotionKeyframeSchema>;
export type MotionTrigger = z.infer<typeof MotionTriggerSchema>;
export type MotionTimeline = z.infer<typeof MotionTimelineSchema>;
export type MotionSystem = z.infer<typeof MotionSystemSchema>;

export const PageSeoSchema = z.object({
  title: z.string().max(160).optional(),
  description: z.string().max(500).optional(),
  canonicalUrl: z.string().max(2048).optional(),
  ogTitle: z.string().max(160).optional(),
  ogDescription: z.string().max(500).optional(),
  ogImageAssetId: z.string().min(1).optional(),
  noIndex: z.boolean().optional()
});

export type PageSeo = z.infer<typeof PageSeoSchema>;

export const WebsitePageSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1).max(120).regex(/^[a-z0-9-]+$/),
  route: z.string().min(1).max(240).regex(/^\/[a-z0-9/_-]*$/),
  title: z.string().min(1).max(160),
  isHome: z.boolean().default(false),
  layoutId: z.string().min(1).optional(),
  seo: PageSeoSchema.default({}),
  root: WebsiteNodeSchema,
  createdAt: z.string().optional(),
  updatedAt: z.string().optional()
});

export type WebsitePage = z.infer<typeof WebsitePageSchema>;

export const SharedLayoutSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  header: WebsiteNodeSchema.optional(),
  footer: WebsiteNodeSchema.optional(),
  slots: z.array(z.string().min(1)).default(["main"])
});

export type SharedLayout = z.infer<typeof SharedLayoutSchema>;

export const NavigationItemSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(100),
  pageId: z.string().min(1).optional(),
  href: z.string().max(2048).optional(),
  target: z.enum(["_self", "_blank"]).default("_self"),
  order: z.number().int().nonnegative().default(0)
});

export type NavigationItem = z.infer<typeof NavigationItemSchema>;

export const ComponentVariantSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  propsOverride: z.record(z.string(), z.unknown()).optional(),
  stylesOverride: StyleMapSchema.optional()
});

export const ComponentDefinitionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  category: z.string().min(1).max(80).default("General"),
  description: z.string().max(500).optional(),
  root: WebsiteNodeSchema,
  variants: z.array(ComponentVariantSchema).default([]),
  assetRefIds: z.array(z.string().min(1)).default([])
});

export type ComponentDefinition = z.infer<typeof ComponentDefinitionSchema>;

export const EnabledIntegrationSchema = z.object({
  id: z.string().min(1),
  version: z.string().min(1),
  enabled: z.boolean().default(true),
  config: z.record(z.string(), z.unknown()).default({})
});

export type EnabledIntegration = z.infer<typeof EnabledIntegrationSchema>;

export const ProvenanceMetadataSchema = z.object({
  createdBy: z.enum(["manual", "ai", "url-import", "zip-import", "figma", "wordpress"]).default("manual"),
  sourceUrl: z.string().max(2048).optional(),
  frameworkDetected: z.string().max(80).optional(),
  capturedAt: z.string().optional(),
  migratedFromVersion: z.string().optional(),
  originalRevisionId: z.string().optional(),
  observedVsInferred: z.array(z.object({
    aspect: z.string().min(1),
    mode: z.enum(["observed", "inferred"]),
    confidence: z.number().min(0).max(1),
    note: z.string().optional()
  })).default([]),
  unsupportedFeatures: z.array(z.object({
    feature: z.string().min(1),
    severity: z.enum(["info", "warning", "error"]).default("warning"),
    location: z.string().optional(),
    fallback: z.string().optional()
  })).default([])
});

export type ProvenanceMetadata = z.infer<typeof ProvenanceMetadataSchema>;

export const RevisionSummarySchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  label: z.string().optional(),
  schemaVersion: z.string().optional()
});

// ============================================================================
// Legacy v1 Schema (kept intact for non-destructive migration)
// ============================================================================

export const WebsiteIRV1Schema = z.object({
  schemaVersion: z.literal("1.0"),
  projectId: z.string().min(1),
  title: z.string().min(1),
  locale: z.string().default("en-ZA"),
  tokens: z.array(DesignTokenSchema).default([]),
  root: WebsiteNodeSchema,
  revisions: z.array(RevisionSummarySchema).default([])
});

export type WebsiteIRV1 = z.infer<typeof WebsiteIRV1Schema>;

// ============================================================================
// Canonical v2 Schema
// ============================================================================

export const WebsiteIRV2Schema = z.object({
  schemaVersion: z.literal("2.0"),
  projectId: z.string().min(1),
  title: z.string().min(1),
  locale: z.string().default("en-ZA"),
  activePageId: z.string().min(1).default("page-home"),
  breakpoints: z.array(BreakpointDefinitionSchema).default(() => structuredClone(DEFAULT_BREAKPOINTS)),
  tokens: z.array(DesignTokenSchema).default([]),
  pages: z.array(WebsitePageSchema).min(1),
  sharedLayouts: z.array(SharedLayoutSchema).default([]),
  navigation: z.array(NavigationItemSchema).default([]),
  assets: z.array(AssetReferenceSchema).default([]),
  motion: MotionSystemSchema.default({ reducedMotionPolicy: "respect", timelines: [] }),
  components: z.array(ComponentDefinitionSchema).default([]),
  integrations: z.array(EnabledIntegrationSchema).default([]),
  customCss: z.string().max(1_500_000).optional(),
  provenance: ProvenanceMetadataSchema.optional(),
  root: WebsiteNodeSchema,
  revisions: z.array(RevisionSummarySchema).default([])
});

export type WebsiteIRV2 = z.infer<typeof WebsiteIRV2Schema>;

// ============================================================================
// Non-destructive v1 -> v2 Migration
// ============================================================================

function ensureUniqueNodeIds(node: WebsiteNode, seen: Set<string>, prefix = "node"): WebsiteNode {
  let id = node.id || `${prefix}-${seen.size + 1}`;
  if (seen.has(id)) {
    let counter = 2;
    while (seen.has(`${id}-${counter}`)) counter += 1;
    id = `${id}-${counter}`;
  }
  seen.add(id);
  return {
    ...node,
    id,
    styles: {
      base: node.styles?.base ?? {},
      ...(node.styles?.desktop ? { desktop: node.styles.desktop } : {}),
      ...(node.styles?.tablet ? { tablet: node.styles.tablet } : {}),
      ...(node.styles?.mobile ? { mobile: node.styles.mobile } : {}),
      ...(node.styles?.pseudo ? { pseudo: node.styles.pseudo } : {}),
      ...(node.styles?.mediaQueries ? { mediaQueries: node.styles.mediaQueries } : {}),
      ...(node.styles?.custom ? { custom: node.styles.custom } : {})
    },
    children: (node.children ?? []).map((child) => ensureUniqueNodeIds(child, seen, id))
  };
}

export function migrateIRv1ToV2(v1Input: unknown, options?: { originalRevisionId?: string }): WebsiteIRV2 {
  const v1 = WebsiteIRV1Schema.parse(v1Input);
  const seenNodeIds = new Set<string>();
  const normalizedRoot = ensureUniqueNodeIds(v1.root, seenNodeIds);
  const homePageId = "page-home";
  const now = new Date().toISOString();

  const tokens = v1.tokens.map((token, index) => ({
    ...token,
    id: token.id ?? `tok-${token.category}-${token.name.replace(/[^a-zA-Z0-9_-]/g, "-")}-${index + 1}`,
    cssVar: token.cssVar ?? `--vb-${token.name.replace(/[^a-zA-Z0-9_-]/g, "-")}`,
    mode: token.mode ?? ("authored" as const)
  }));

  const homePage: WebsitePage = {
    id: homePageId,
    slug: "home",
    route: "/",
    title: v1.title,
    isHome: true,
    seo: {
      title: v1.title
    },
    root: normalizedRoot,
    createdAt: now,
    updatedAt: now
  };

  return WebsiteIRV2Schema.parse({
    schemaVersion: "2.0",
    projectId: v1.projectId,
    title: v1.title,
    locale: v1.locale,
    activePageId: homePageId,
    breakpoints: structuredClone(DEFAULT_BREAKPOINTS),
    tokens,
    pages: [homePage],
    sharedLayouts: [],
    navigation: [
      { id: "nav-home", label: "Home", pageId: homePageId, href: "/", target: "_self", order: 0 }
    ],
    assets: [],
    motion: {
      reducedMotionPolicy: "respect",
      timelines: []
    },
    components: [],
    integrations: [],
    provenance: {
      createdBy: "manual",
      migratedFromVersion: "1.0",
      originalRevisionId: options?.originalRevisionId,
      observedVsInferred: [],
      unsupportedFeatures: []
    },
    root: normalizedRoot,
    revisions: v1.revisions.map((rev) => ({
      ...rev,
      schemaVersion: rev.schemaVersion ?? "1.0"
    }))
  });
}

/**
 * Synchronizes `website.root` with the active page (or first page) so callers
 * reading either `website.root` or `website.pages` always see consistent data.
 */
export function syncActivePageRoot(website: WebsiteIRV2): WebsiteIRV2 {
  const activePage = website.pages.find((p) => p.id === website.activePageId) ?? website.pages[0];
  if (!activePage) return website;
  return {
    ...website,
    activePageId: activePage.id,
    root: activePage.root
  };
}

/**
 * Updates the active page's root and keeps `website.root` synchronized.
 */
export function withUpdatedActivePageRoot(website: WebsiteIRV2, newRoot: WebsiteNode): WebsiteIRV2 {
  const activeId = website.pages.some((p) => p.id === website.activePageId)
    ? website.activePageId
    : website.pages[0]?.id ?? "page-home";
  return {
    ...website,
    activePageId: activeId,
    root: newRoot,
    pages: website.pages.map((page) =>
      page.id === activeId
        ? { ...page, root: newRoot, updatedAt: new Date().toISOString() }
        : page
    )
  };
}

export function getActivePage(website: WebsiteIRV2): WebsitePage {
  return website.pages.find((p) => p.id === website.activePageId) ?? website.pages[0];
}

/**
 * Canonical WebsiteIRSchema accepts both v2.0 and legacy v1.0 inputs,
 * transparently upgrading v1.0 inputs to canonical v2.0 without mutating
 * any stored v1 revisions.
 */
export const AnyWebsiteIRSchema = z.discriminatedUnion("schemaVersion", [
  WebsiteIRV1Schema,
  WebsiteIRV2Schema
]);

export const WebsiteIRSchema: z.ZodType<WebsiteIRV2, unknown> = z
  .union([WebsiteIRV2Schema, WebsiteIRV1Schema])
  .transform((parsed): WebsiteIRV2 => {
    if (parsed.schemaVersion === "1.0") {
      return migrateIRv1ToV2(parsed);
    }
    return syncActivePageRoot(parsed);
  });

export type WebsiteIR = WebsiteIRV2;

export function parseWebsiteIR(input: unknown): WebsiteIR {
  return WebsiteIRSchema.parse(input);
}

// ============================================================================
// Integrity & Referential Validation
// ============================================================================

export interface IntegrityIssue {
  code: string;
  path: string;
  message: string;
  severity: "error" | "warning";
}

export interface IntegrityValidationResult {
  valid: boolean;
  errors: IntegrityIssue[];
  warnings: IntegrityIssue[];
}

export function collectAllNodes(root: WebsiteNode): WebsiteNode[] {
  const result: WebsiteNode[] = [];
  function walk(node: WebsiteNode) {
    result.push(node);
    for (const child of node.children) walk(child);
  }
  walk(root);
  return result;
}

export function findNodeById(root: WebsiteNode, id: string): WebsiteNode | undefined {
  if (root.id === id) return root;
  for (const child of root.children) {
    const found = findNodeById(child, id);
    if (found) return found;
  }
  return undefined;
}

export function validateWebsiteIRIntegrity(input: unknown): IntegrityValidationResult {
  const errors: IntegrityIssue[] = [];
  const warnings: IntegrityIssue[] = [];

  const parsed = WebsiteIRSchema.safeParse(input);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push({
        code: "SCHEMA_INVALID",
        path: issue.path.join("."),
        message: issue.message,
        severity: "error"
      });
    }
    return { valid: false, errors, warnings };
  }

  const ir = parsed.data;
  const pageIds = new Set<string>();
  const pageRoutes = new Set<string>();
  const pageSlugs = new Set<string>();
  const layoutIds = new Set<string>();
  const assetIds = new Set<string>();
  const componentIds = new Set<string>();
  const timelineIds = new Set<string>();
  const interactionIds = new Set<string>();
  const navIds = new Set<string>();
  const allNodeIds = new Set<string>();
  const nodeIdsByPage = new Map<string, Set<string>>();

  // Assets
  ir.assets.forEach((asset, index) => {
    if (assetIds.has(asset.id)) {
      errors.push({ code: "DUPLICATE_ASSET_ID", path: `assets[${index}].id`, message: `Duplicate asset reference ID "${asset.id}"`, severity: "error" });
    }
    assetIds.add(asset.id);
  });

  // Shared layouts
  ir.sharedLayouts.forEach((layout, index) => {
    if (layoutIds.has(layout.id)) {
      errors.push({ code: "DUPLICATE_LAYOUT_ID", path: `sharedLayouts[${index}].id`, message: `Duplicate shared layout ID "${layout.id}"`, severity: "error" });
    }
    layoutIds.add(layout.id);
    const layoutNodes = [
      ...(layout.header ? collectAllNodes(layout.header) : []),
      ...(layout.footer ? collectAllNodes(layout.footer) : [])
    ];
    for (const node of layoutNodes) {
      if (allNodeIds.has(node.id)) {
        errors.push({ code: "DUPLICATE_NODE_ID", path: `sharedLayouts[${index}].${node.id}`, message: `Duplicate node ID "${node.id}"`, severity: "error" });
      }
      allNodeIds.add(node.id);
    }
  });

  // Components
  ir.components.forEach((component, index) => {
    if (componentIds.has(component.id)) {
      errors.push({ code: "DUPLICATE_COMPONENT_ID", path: `components[${index}].id`, message: `Duplicate component ID "${component.id}"`, severity: "error" });
    }
    componentIds.add(component.id);
    for (const refId of component.assetRefIds) {
      if (!assetIds.has(refId)) {
        errors.push({ code: "MISSING_ASSET_REF", path: `components[${index}].assetRefIds`, message: `Component "${component.id}" references missing asset "${refId}"`, severity: "error" });
      }
    }
    const localIds = new Set<string>();
    for (const node of collectAllNodes(component.root)) {
      if (localIds.has(node.id)) {
        errors.push({ code: "DUPLICATE_COMPONENT_NODE_ID", path: `components[${index}].root.${node.id}`, message: `Duplicate node ID "${node.id}" inside component "${component.id}"`, severity: "error" });
      }
      localIds.add(node.id);
    }
  });

  // Pages & nodes
  let homeCount = 0;
  ir.pages.forEach((page, index) => {
    if (pageIds.has(page.id)) {
      errors.push({ code: "DUPLICATE_PAGE_ID", path: `pages[${index}].id`, message: `Duplicate page ID "${page.id}"`, severity: "error" });
    }
    pageIds.add(page.id);

    const normalizedRoute = page.route.length > 1 ? page.route.replace(/\/+$/, "") : page.route;
    if (pageRoutes.has(normalizedRoute)) {
      errors.push({ code: "DUPLICATE_PAGE_ROUTE", path: `pages[${index}].route`, message: `Duplicate route "${page.route}"`, severity: "error" });
    }
    pageRoutes.add(normalizedRoute);

    if (pageSlugs.has(page.slug)) {
      errors.push({ code: "DUPLICATE_PAGE_SLUG", path: `pages[${index}].slug`, message: `Duplicate page slug "${page.slug}"`, severity: "error" });
    }
    pageSlugs.add(page.slug);

    if (page.isHome) homeCount += 1;

    if (page.layoutId && !layoutIds.has(page.layoutId)) {
      errors.push({ code: "MISSING_LAYOUT_REF", path: `pages[${index}].layoutId`, message: `Page "${page.id}" references missing layout "${page.layoutId}"`, severity: "error" });
    }
    if (page.seo.ogImageAssetId && !assetIds.has(page.seo.ogImageAssetId)) {
      errors.push({ code: "MISSING_ASSET_REF", path: `pages[${index}].seo.ogImageAssetId`, message: `Page "${page.id}" SEO image references missing asset "${page.seo.ogImageAssetId}"`, severity: "error" });
    }

    const pageNodes = new Set<string>();
    nodeIdsByPage.set(page.id, pageNodes);
    for (const node of collectAllNodes(page.root)) {
      if (allNodeIds.has(node.id)) {
        errors.push({ code: "DUPLICATE_NODE_ID", path: `pages[${index}].root.${node.id}`, message: `Duplicate node ID "${node.id}"`, severity: "error" });
      }
      allNodeIds.add(node.id);
      pageNodes.add(node.id);

      if (node.assetRefId && !assetIds.has(node.assetRefId)) {
        errors.push({ code: "MISSING_ASSET_REF", path: `pages[${index}].root.${node.id}.assetRefId`, message: `Node "${node.id}" references missing asset "${node.assetRefId}"`, severity: "error" });
      }
      if (node.componentRefId && !componentIds.has(node.componentRefId)) {
        errors.push({ code: "MISSING_COMPONENT_REF", path: `pages[${index}].root.${node.id}.componentRefId`, message: `Node "${node.id}" references missing component "${node.componentRefId}"`, severity: "error" });
      }
      if (node.type === "opaque" && !node.opaque) {
        warnings.push({ code: "OPAQUE_WITHOUT_PAYLOAD", path: `pages[${index}].root.${node.id}`, message: `Opaque node "${node.id}" has no opaque metadata payload`, severity: "warning" });
      }
      for (const interaction of node.interactions ?? []) {
        if (interactionIds.has(interaction.id)) {
          errors.push({ code: "DUPLICATE_INTERACTION_ID", path: `pages[${index}].root.${node.id}.interactions.${interaction.id}`, message: `Duplicate interaction ID "${interaction.id}"`, severity: "error" });
        }
        interactionIds.add(interaction.id);
      }
    }
  });

  if (!pageIds.has(ir.activePageId)) {
    errors.push({ code: "MISSING_ACTIVE_PAGE", path: "activePageId", message: `activePageId "${ir.activePageId}" does not match any page`, severity: "error" });
  }
  if (homeCount === 0) {
    warnings.push({ code: "NO_HOME_PAGE", path: "pages", message: "No page is marked isHome=true", severity: "warning" });
  } else if (homeCount > 1) {
    errors.push({ code: "MULTIPLE_HOME_PAGES", path: "pages", message: "More than one page is marked isHome=true", severity: "error" });
  }

  // Motion timelines
  ir.motion.timelines.forEach((timeline, index) => {
    if (timelineIds.has(timeline.id)) {
      errors.push({ code: "DUPLICATE_TIMELINE_ID", path: `motion.timelines[${index}].id`, message: `Duplicate motion timeline ID "${timeline.id}"`, severity: "error" });
    }
    timelineIds.add(timeline.id);
    if (timeline.pageId && !pageIds.has(timeline.pageId)) {
      errors.push({ code: "MISSING_PAGE_REF", path: `motion.timelines[${index}].pageId`, message: `Timeline "${timeline.id}" references missing page "${timeline.pageId}"`, severity: "error" });
    }
    const targetScope = timeline.pageId ? nodeIdsByPage.get(timeline.pageId) : allNodeIds;
    if (!targetScope?.has(timeline.targetNodeId)) {
      errors.push({ code: "MISSING_TARGET_NODE", path: `motion.timelines[${index}].targetNodeId`, message: `Timeline "${timeline.id}" targets missing node "${timeline.targetNodeId}"`, severity: "error" });
    }
  });

  // Interaction targets (checked after all node & timeline IDs are collected)
  ir.pages.forEach((page, index) => {
    for (const node of collectAllNodes(page.root)) {
      for (const interaction of node.interactions ?? []) {
        if (interaction.timelineId && !timelineIds.has(interaction.timelineId)) {
          errors.push({ code: "MISSING_TIMELINE_REF", path: `pages[${index}].root.${node.id}.interactions.${interaction.id}`, message: `Interaction "${interaction.id}" references missing timeline "${interaction.timelineId}"`, severity: "error" });
        }
        if (interaction.action === "scrollTo" && interaction.targetId && !allNodeIds.has(interaction.targetId)) {
          errors.push({ code: "MISSING_INTERACTION_TARGET", path: `pages[${index}].root.${node.id}.interactions.${interaction.id}`, message: `Interaction "${interaction.id}" targets missing node "${interaction.targetId}"`, severity: "error" });
        }
      }
    }
  });

  // Navigation items
  ir.navigation.forEach((item, index) => {
    if (navIds.has(item.id)) {
      errors.push({ code: "DUPLICATE_NAV_ID", path: `navigation[${index}].id`, message: `Duplicate navigation item ID "${item.id}"`, severity: "error" });
    }
    navIds.add(item.id);
    if (item.pageId && !pageIds.has(item.pageId)) {
      errors.push({ code: "MISSING_PAGE_REF", path: `navigation[${index}].pageId`, message: `Navigation item "${item.id}" references missing page "${item.pageId}"`, severity: "error" });
    }
  });

  // Token name uniqueness
  const tokenKeys = new Set<string>();
  ir.tokens.forEach((token, index) => {
    const key = `${token.category}:${token.name}`;
    if (tokenKeys.has(key)) {
      errors.push({ code: "DUPLICATE_TOKEN", path: `tokens[${index}]`, message: `Duplicate token "${token.name}" in category "${token.category}"`, severity: "error" });
    }
    tokenKeys.add(key);
  });

  return { valid: errors.length === 0, errors, warnings };
}

// ============================================================================
// Demo Fixtures (v1 legacy fixture + v2 canonical demo)
// ============================================================================

export const demoWebsiteV1 = (): WebsiteIRV1 => ({
  schemaVersion: "1.0",
  projectId: "demo",
  title: "Aster & Oak",
  locale: "en-ZA",
  tokens: [
    { name: "ink", value: "#18201B", category: "color" },
    { name: "sage", value: "#86A789", category: "color" },
    { name: "cream", value: "#F5F2EA", category: "color" }
  ],
  root: {
    id: "root",
    type: "root",
    tagName: "main",
    props: { lang: "en-ZA" },
    styles: { base: { background: "#F5F2EA", color: "#18201B", minHeight: "100vh" } },
    source: { engine: "visualbliss" },
    children: [
      {
        id: "hero",
        type: "section",
        tagName: "section",
        props: { "aria-label": "Hero" },
        styles: { base: { display: "grid", minHeight: "560px", placeItems: "center", padding: "72px 8%" } },
        source: { engine: "visualbliss", selector: "section.hero" },
        children: [
          {
            id: "heading",
            type: "heading",
            tagName: "h1",
            props: { text: "Build remarkable digital places." },
            styles: { base: { fontSize: "clamp(3rem, 8vw, 7rem)", maxWidth: "900px", lineHeight: "0.95" } },
            children: []
          },
          {
            id: "cta",
            type: "button",
            tagName: "a",
            props: { text: "Start creating", href: "#" },
            styles: { base: { display: "inline-block", marginTop: "32px", padding: "16px 24px", background: "#18201B", color: "white", borderRadius: "999px" } },
            children: []
          }
        ]
      }
    ]
  },
  revisions: []
});

export const createBlankWebsite = (title = "Untitled Website", includeStarterHeading = true): WebsiteIR => {
  const cleanTitle = title.trim() || "Untitled Website";
  const root: WebsiteNode = {
    id: "root",
    type: "root",
    tagName: "main",
    name: "Page Root",
    props: { lang: "en-ZA" },
    styles: {
      base: { background: "#FFFFFF", color: "#18201B", minHeight: "100vh", padding: "48px 8%" }
    },
    source: { engine: "visualbliss", originMode: "authored", confidence: 1 },
    children: includeStarterHeading
      ? [
          {
            id: "hero",
            type: "section",
            tagName: "section",
            name: "Main Section",
            props: { "aria-label": "Main" },
            styles: {
              base: { maxWidth: "1120px", margin: "0 auto", padding: "32px 0" }
            },
            accessibility: { landmark: "region", ariaLabel: "Main" },
            source: { engine: "visualbliss", selector: "section.main", originMode: "authored", confidence: 1 },
            children: [
              {
                id: "heading",
                type: "heading",
                tagName: "h1",
                name: "Page Heading",
                props: { text: cleanTitle },
                styles: {
                  base: { fontSize: "clamp(2rem, 5vw, 4rem)", lineHeight: "1.1" }
                },
                children: []
              }
            ]
          }
        ]
      : []
  };

  return {
    schemaVersion: "2.0",
    projectId: "new",
    title: cleanTitle,
    locale: "en-ZA",
    activePageId: "page-home",
    breakpoints: structuredClone(DEFAULT_BREAKPOINTS),
    tokens: [],
    pages: [
      {
        id: "page-home",
        slug: "home",
        route: "/",
        title: cleanTitle,
        isHome: true,
        seo: {
          title: cleanTitle,
          description: ""
        },
        root
      }
    ],
    sharedLayouts: [],
    navigation: [
      { id: "nav-home", label: "Home", pageId: "page-home", href: "/", target: "_self", order: 0 }
    ],
    assets: [],
    motion: {
      reducedMotionPolicy: "respect",
      timelines: []
    },
    components: [],
    integrations: [],
    provenance: {
      createdBy: "manual",
      observedVsInferred: [],
      unsupportedFeatures: []
    },
    root,
    revisions: []
  };
};

export const demoWebsite = (): WebsiteIR => {
  const root: WebsiteNode = {
    id: "root",
    type: "root",
    tagName: "main",
    name: "Page Root",
    props: { lang: "en-ZA" },
    styles: {
      base: { background: "#F5F2EA", color: "#18201B", minHeight: "100vh" }
    },
    source: { engine: "visualbliss", originMode: "authored", confidence: 1 },
    children: [
      {
        id: "hero",
        type: "section",
        tagName: "section",
        name: "Hero Section",
        props: { "aria-label": "Hero" },
        styles: {
          base: { display: "grid", minHeight: "560px", placeItems: "center", padding: "72px 8%" },
          tablet: { padding: "56px 6%" },
          mobile: { padding: "40px 5%", minHeight: "420px" }
        },
        accessibility: { landmark: "region", ariaLabel: "Hero" },
        source: { engine: "visualbliss", selector: "section.hero", originMode: "authored", confidence: 1 },
        children: [
          {
            id: "heading",
            type: "heading",
            tagName: "h1",
            name: "Hero Heading",
            props: { text: "Build remarkable digital places." },
            styles: {
              base: { fontSize: "clamp(3rem, 8vw, 7rem)", maxWidth: "900px", lineHeight: "0.95" },
              mobile: { fontSize: "2.5rem", lineHeight: "1.05" }
            },
            children: []
          },
          {
            id: "cta",
            type: "button",
            tagName: "a",
            name: "Primary CTA",
            props: { text: "Start creating", href: "#" },
            styles: {
              base: { display: "inline-block", marginTop: "32px", padding: "16px 24px", background: "#18201B", color: "white", borderRadius: "999px" }
            },
            children: []
          }
        ]
      }
    ]
  };

  return {
    schemaVersion: "2.0",
    projectId: "demo",
    title: "Aster & Oak",
    locale: "en-ZA",
    activePageId: "page-home",
    breakpoints: structuredClone(DEFAULT_BREAKPOINTS),
    tokens: [
      { id: "tok-color-ink", name: "ink", value: "#18201B", category: "color", cssVar: "--vb-ink", mode: "authored" },
      { id: "tok-color-sage", name: "sage", value: "#86A789", category: "color", cssVar: "--vb-sage", mode: "authored" },
      { id: "tok-color-cream", name: "cream", value: "#F5F2EA", category: "color", cssVar: "--vb-cream", mode: "authored" }
    ],
    pages: [
      {
        id: "page-home",
        slug: "home",
        route: "/",
        title: "Aster & Oak",
        isHome: true,
        seo: {
          title: "Aster & Oak",
          description: "Build remarkable digital places."
        },
        root
      }
    ],
    sharedLayouts: [],
    navigation: [
      { id: "nav-home", label: "Home", pageId: "page-home", href: "/", target: "_self", order: 0 }
    ],
    assets: [],
    motion: {
      reducedMotionPolicy: "respect",
      timelines: [
        {
          id: "tl-hero-entrance",
          name: "Hero Entrance",
          targetNodeId: "heading",
          pageId: "page-home",
          trigger: { type: "load", once: true },
          durationMs: 700,
          delayMs: 100,
          easing: "power2.out",
          iterations: 1,
          keyframes: [
            { offset: 0, properties: { opacity: 0, transform: "translateY(24px)" } },
            { offset: 1, properties: { opacity: 1, transform: "translateY(0px)" } }
          ],
          reducedMotionBehavior: "instantEnd"
        }
      ]
    },
    components: [],
    integrations: [],
    provenance: {
      createdBy: "manual",
      observedVsInferred: [],
      unsupportedFeatures: []
    },
    root,
    revisions: []
  };
};

function nodeContentFingerprint(node: WebsiteNode): string {
  const cleanProps = { ...node.props };
  delete cleanProps.domId;
  return JSON.stringify({
    type: node.type,
    tagName: node.tagName,
    props: cleanProps,
    children: node.children.map(nodeContentFingerprint)
  });
}

function remapSubtreeIds(
  node: WebsiteNode,
  usedIds: Set<string>,
  idMap: Map<string, string>,
  prefix: string
): WebsiteNode {
  let nextId = node.id;
  if (!nextId || usedIds.has(nextId)) {
    let n = 1;
    const base = (node.id || prefix).replace(/[^a-zA-Z0-9_-]/g, "-");
    while (usedIds.has(`${base}-${n}`)) n += 1;
    nextId = `${base}-${n}`;
  }
  usedIds.add(nextId);
  idMap.set(node.id, nextId);
  return {
    ...node,
    id: nextId,
    children: node.children.map((child) => remapSubtreeIds(child, usedIds, idMap, nextId))
  };
}

/**
 * Appends incoming WebsiteIR content (sections, extra pages, assets, tokens, components,
 * motion timelines and integrations) onto an existing WebsiteIR WITHOUT duplicating existing
 * sections, assets, tokens, components, or creating a duplicate project.
 */
export function mergeWebsiteIRAppend(
  currentInput: WebsiteIR,
  incomingInput: WebsiteIR,
  options?: { stylingOnly?: boolean }
): {
  website: WebsiteIR;
  addedNodes: number;
  skippedDuplicates: number;
  addedPages: number;
  addedAssets: number;
  addedTokens: number;
  addedTimelines: number;
} {
  const current = WebsiteIRSchema.parse(structuredClone(currentInput));
  const incoming = WebsiteIRSchema.parse(structuredClone(incomingInput));
  const stylingOnly = Boolean(options?.stylingOnly);

  const activeIdx = Math.max(0, current.pages.findIndex((p) => p.id === current.activePageId));
  const activePage = current.pages[activeIdx];
  const incomingPrimary = getActivePage(incoming);

  const usedIds = new Set<string>();
  for (const page of current.pages) {
    for (const n of collectAllNodes(page.root)) usedIds.add(n.id);
  }

  const existingFingerprints = new Set<string>(
    activePage.root.children.map(nodeContentFingerprint)
  );
  const idMap = new Map<string, string>();
  let addedNodes = 0;
  let skippedDuplicates = 0;
  let addedPages = 0;

  if (!stylingOnly) {
    for (const child of incomingPrimary.root.children) {
      const fp = nodeContentFingerprint(child);
      if (existingFingerprints.has(fp)) {
        skippedDuplicates += 1;
        continue;
      }
      existingFingerprints.add(fp);
      const remapped = remapSubtreeIds(child, usedIds, idMap, "appended");
      activePage.root.children.push(remapped);
      addedNodes += 1;
    }

    // Append any additional pages from incoming that don't already exist by route
    const existingRoutes = new Set(current.pages.map((p) => p.route));
    const existingPageIds = new Set(current.pages.map((p) => p.id));

    for (const incPage of incoming.pages) {
      if (incPage.id === incomingPrimary.id) continue;
      if (existingRoutes.has(incPage.route)) {
        skippedDuplicates += 1;
        continue;
      }
      let pageId = incPage.id;
      let counter = 1;
      while (existingPageIds.has(pageId)) pageId = `${incPage.id}-${++counter}`;
      existingPageIds.add(pageId);
      existingRoutes.add(incPage.route);
      const remappedRoot = remapSubtreeIds(incPage.root, usedIds, idMap, pageId);
      current.pages.push({
        ...incPage,
        id: pageId,
        isHome: false,
        root: remappedRoot
      });
      addedPages += 1;
    }
  }

  // Deduplicate & merge assets
  const existingAssetKeys = new Set(
    current.assets.map((a) => a.vaultAssetId || a.contentHash || a.originalUrl || a.id)
  );
  const existingAssetIds = new Set(current.assets.map((a) => a.id));
  let addedAssets = 0;
  for (const asset of incoming.assets) {
    const dedupKey = asset.vaultAssetId || asset.contentHash || asset.originalUrl || asset.id;
    if (existingAssetKeys.has(dedupKey)) continue;
    existingAssetKeys.add(dedupKey);
    let assetId = asset.id;
    let c = 1;
    while (existingAssetIds.has(assetId)) assetId = `${asset.id}-${++c}`;
    existingAssetIds.add(assetId);
    current.assets.push({ ...asset, id: assetId });
    addedAssets += 1;
  }

  // Deduplicate & merge design tokens
  const existingTokenKeys = new Set(
    current.tokens.map((t) => `${t.category}:${t.cssVar ?? t.name}:${t.value.toLowerCase()}`)
  );
  const existingTokenIds = new Set(current.tokens.map((t) => t.id));
  let addedTokens = 0;
  for (const tok of incoming.tokens) {
    const key = `${tok.category}:${tok.cssVar ?? tok.name}:${tok.value.toLowerCase()}`;
    if (existingTokenKeys.has(key)) continue;
    existingTokenKeys.add(key);
    let tokId = tok.id;
    let c = 1;
    while (existingTokenIds.has(tokId)) tokId = `${tok.id}-${++c}`;
    existingTokenIds.add(tokId);
    current.tokens.push({ ...tok, id: tokId });
    addedTokens += 1;
  }

  // Deduplicate & merge components
  const existingCompNames = new Set(current.components.map((c) => c.name.toLowerCase()));
  for (const comp of incoming.components) {
    if (existingCompNames.has(comp.name.toLowerCase())) continue;
    existingCompNames.add(comp.name.toLowerCase());
    current.components.push(comp);
  }

  // Deduplicate & merge integrations
  const existingIntIds = new Set(current.integrations.map((i) => i.id));
  for (const integ of incoming.integrations) {
    if (existingIntIds.has(integ.id)) continue;
    existingIntIds.add(integ.id);
    current.integrations.push(integ);
  }

  // Deduplicate & merge motion timelines, retargeting to valid nodes on the active page
  const fallbackTargetNodeId = activePage.root.children[0]?.id ?? activePage.root.id;
  const existingTimelineKeys = new Set(
    current.motion.timelines.map((t) => `${t.name.toLowerCase()}::${t.trigger.type}`)
  );
  const existingTimelineIds = new Set(current.motion.timelines.map((t) => t.id));
  let addedTimelines = 0;
  for (const tl of incoming.motion.timelines) {
    const dedupKey = `${tl.name.toLowerCase()}::${tl.trigger.type}`;
    if (existingTimelineKeys.has(dedupKey)) continue;
    existingTimelineKeys.add(dedupKey);
    let tlId = tl.id;
    let c = 1;
    while (existingTimelineIds.has(tlId)) tlId = `${tl.id}-${++c}`;
    existingTimelineIds.add(tlId);
    const mappedTarget = idMap.get(tl.targetNodeId);
    const targetNodeId = mappedTarget ?? (usedIds.has(tl.targetNodeId) ? tl.targetNodeId : fallbackTargetNodeId);
    current.motion.timelines.push({
      ...tl,
      id: tlId,
      targetNodeId,
      pageId: activePage.id
    });
    addedTimelines += 1;
  }

  // Append customCss if present and not already included
  if (incoming.customCss && (!current.customCss || !current.customCss.includes(incoming.customCss.slice(0, 120)))) {
    current.customCss = [current.customCss, incoming.customCss].filter(Boolean).join("\n").slice(0, 1_500_000);
  }

  current.root = activePage.root;
  return {
    website: WebsiteIRSchema.parse(current),
    addedNodes,
    skippedDuplicates,
    addedPages,
    addedAssets,
    addedTokens,
    addedTimelines
  };
}
