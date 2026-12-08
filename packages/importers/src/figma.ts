import {
  DEFAULT_BREAKPOINTS,
  WebsiteIRSchema,
  validateWebsiteIRIntegrity,
  type AssetReference,
  type DesignToken,
  type WebsiteIR,
  type WebsiteNode
} from "@visualbliss/shared";

export interface FigmaColor {
  r: number;
  g: number;
  b: number;
  a?: number;
}

export interface FigmaPaint {
  type: "SOLID" | "IMAGE" | "GRADIENT_LINEAR" | "GRADIENT_RADIAL" | string;
  visible?: boolean;
  color?: FigmaColor;
  imageRef?: string;
}

export interface FigmaTypeStyle {
  fontFamily?: string;
  fontWeight?: number;
  fontSize?: number;
  lineHeightPx?: number;
  letterSpacing?: number;
  textAlignHorizontal?: "LEFT" | "CENTER" | "RIGHT" | "JUSTIFIED";
}

export interface FigmaNode {
  id: string;
  name: string;
  type: string;
  visible?: boolean;
  characters?: string;
  fills?: FigmaPaint[];
  style?: FigmaTypeStyle;
  cornerRadius?: number;
  layoutMode?: "HORIZONTAL" | "VERTICAL" | "NONE";
  itemSpacing?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number };
  children?: FigmaNode[];
}

export interface FigmaFileDocument {
  name: string;
  lastModified?: string;
  version?: string;
  document: FigmaNode;
  imageUrls?: Record<string, string>;
}

export interface FigmaLossItem {
  nodeId: string;
  figmaType: string;
  reason: string;
  preservedAsOpaque: boolean;
}

export interface FigmaImportResult {
  website: WebsiteIR;
  lossReport: FigmaLossItem[];
  mappedNodeCount: number;
  importedAssetsCount: number;
}

function rgbaToHex(c: FigmaColor): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n * 255))).toString(16).padStart(2, "0");
  return `#${toHex(c.r)}${toHex(c.g)}${toHex(c.b)}`;
}

function solidFillHex(fills?: FigmaPaint[]): string | undefined {
  const solid = fills?.find((f) => f.type === "SOLID" && f.visible !== false && f.color);
  return solid?.color ? rgbaToHex(solid.color) : undefined;
}

function imageFillRef(fills?: FigmaPaint[]): string | undefined {
  return fills?.find((f) => f.type === "IMAGE" && f.visible !== false && f.imageRef)?.imageRef;
}

const SUPPORTED_CONTAINER_TYPES = new Set(["FRAME", "GROUP", "SECTION", "COMPONENT", "INSTANCE", "COMPONENT_SET", "CANVAS"]);

export function mapFigmaFileToIR(file: FigmaFileDocument, projectId = "figma-import"): FigmaImportResult {
  const lossReport: FigmaLossItem[] = [];
  const assets: AssetReference[] = [];
  const assetIdByImageRef = new Map<string, string>();
  const colorSet = new Map<string, string>();
  const usedIds = new Set<string>(["root"]);
  let mappedNodeCount = 0;

  function safeId(raw: string): string {
    const clean = `fig-${raw.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
    let id = clean;
    let suffix = 2;
    while (usedIds.has(id)) id = `${clean}-${suffix++}`;
    usedIds.add(id);
    return id;
  }

  function registerAsset(imageRef: string, alt: string): string {
    const existing = assetIdByImageRef.get(imageRef);
    if (existing) return existing;
    const id = `asset-figma-${assets.length + 1}`;
    assetIdByImageRef.set(imageRef, id);
    assets.push({
      id,
      kind: "image",
      mimeType: "image/png",
      filename: `${imageRef.replace(/[^a-zA-Z0-9_-]/g, "-")}.png`,
      originalUrl: file.imageUrls?.[imageRef],
      alt,
      provenance: {
        sourceType: "figma",
        sourceRef: imageRef,
        capturedAt: new Date().toISOString()
      }
    });
    return id;
  }

  function convertNode(fNode: FigmaNode, depth: number): WebsiteNode | null {
    if (fNode.visible === false) return null;
    const id = safeId(fNode.id);

    // Gradient fills warning
    if (fNode.fills?.some((f) => f.type.startsWith("GRADIENT_"))) {
      lossReport.push({
        nodeId: id,
        figmaType: fNode.type,
        reason: `Complex gradient fill on "${fNode.name}" simplified to base solid color fallback.`,
        preservedAsOpaque: false
      });
    }

    const baseStyles: Record<string, string> = {};
    if (fNode.layoutMode === "HORIZONTAL" || fNode.layoutMode === "VERTICAL") {
      baseStyles.display = "flex";
      baseStyles["flex-direction"] = fNode.layoutMode === "HORIZONTAL" ? "row" : "column";
      if (typeof fNode.itemSpacing === "number") baseStyles.gap = `${Math.round(fNode.itemSpacing)}px`;
    }
    if (
      fNode.paddingTop !== undefined ||
      fNode.paddingRight !== undefined ||
      fNode.paddingBottom !== undefined ||
      fNode.paddingLeft !== undefined
    ) {
      baseStyles.padding = `${Math.round(fNode.paddingTop ?? 0)}px ${Math.round(fNode.paddingRight ?? 0)}px ${Math.round(fNode.paddingBottom ?? 0)}px ${Math.round(fNode.paddingLeft ?? 0)}px`;
    }
    if (typeof fNode.cornerRadius === "number" && fNode.cornerRadius > 0) {
      baseStyles["border-radius"] = `${Math.round(fNode.cornerRadius)}px`;
    }
    if (fNode.absoluteBoundingBox && depth > 0) {
      baseStyles["max-width"] = `${Math.round(fNode.absoluteBoundingBox.width)}px`;
    }

    const bgColor = solidFillHex(fNode.fills);
    if (bgColor) colorSet.set(bgColor, `figma-${colorSet.size + 1}`);

    // TEXT node
    if (fNode.type === "TEXT") {
      mappedNodeCount += 1;
      const fontSize = fNode.style?.fontSize ?? 16;
      const isHeading = fontSize >= 24 || /^h[1-6]\b|heading|title/i.test(fNode.name);
      if (bgColor) baseStyles.color = bgColor;
      if (fNode.style?.fontFamily) baseStyles["font-family"] = fNode.style.fontFamily;
      if (fNode.style?.fontSize) baseStyles["font-size"] = `${Math.round(fNode.style.fontSize)}px`;
      if (fNode.style?.fontWeight) baseStyles["font-weight"] = String(fNode.style.fontWeight);
      if (fNode.style?.lineHeightPx) baseStyles["line-height"] = `${Math.round(fNode.style.lineHeightPx)}px`;
      if (fNode.style?.textAlignHorizontal) baseStyles["text-align"] = fNode.style.textAlignHorizontal.toLowerCase();

      return {
        id,
        type: isHeading ? "heading" : "text",
        tagName: isHeading ? (fontSize >= 40 ? "h1" : "h2") : "p",
        name: fNode.name.slice(0, 120),
        props: { text: (fNode.characters ?? "").slice(0, 2000) },
        styles: { base: baseStyles },
        source: { engine: "figma", sourceId: fNode.id, originMode: "observed", confidence: 0.95 },
        children: []
      };
    }

    // IMAGE fill on rectangle/frame
    const imgRef = imageFillRef(fNode.fills);
    if (imgRef && (!fNode.children || fNode.children.length === 0)) {
      mappedNodeCount += 1;
      const assetRefId = registerAsset(imgRef, fNode.name);
      return {
        id,
        type: "image",
        tagName: "img",
        name: fNode.name.slice(0, 120),
        assetRefId,
        props: { src: file.imageUrls?.[imgRef] ?? "", alt: fNode.name.slice(0, 200) },
        styles: { base: baseStyles },
        source: { engine: "figma", sourceId: fNode.id, originMode: "observed", confidence: 0.95 },
        children: []
      };
    }

    // Supported container/frame/rectangle nodes
    if (SUPPORTED_CONTAINER_TYPES.has(fNode.type) || fNode.type === "RECTANGLE") {
      mappedNodeCount += 1;
      if (bgColor) baseStyles["background-color"] = bgColor;
      const children = (fNode.children ?? [])
        .map((c) => convertNode(c, depth + 1))
        .filter((c): c is WebsiteNode => c !== null);

      const isButton = /button|cta/i.test(fNode.name) && children.length <= 1;
      if (isButton) {
        const label = children[0]?.props.text ?? fNode.name;
        return {
          id,
          type: "button",
          tagName: "button",
          name: fNode.name.slice(0, 120),
          props: { text: String(label) },
          styles: { base: baseStyles },
          source: { engine: "figma", sourceId: fNode.id, originMode: "inferred", confidence: 0.85 },
          children: []
        };
      }

      return {
        id,
        type: depth === 0 ? "section" : "container",
        tagName: depth === 0 ? "section" : "div",
        name: fNode.name.slice(0, 120),
        props: {},
        styles: { base: baseStyles },
        source: { engine: "figma", sourceId: fNode.id, originMode: "observed", confidence: 0.92 },
        children
      };
    }

    // Unsupported Figma construct (VECTOR, BOOLEAN_OPERATION, STAR, ELLIPSE, SLICE, etc.) -> opaque passthrough + loss report!
    const reason = `Unsupported Figma node type "${fNode.type}" ("${fNode.name}") preserved as opaque passthrough.`;
    lossReport.push({
      nodeId: id,
      figmaType: fNode.type,
      reason,
      preservedAsOpaque: true
    });
    return {
      id,
      type: "opaque",
      tagName: "div",
      name: `Figma ${fNode.type}: ${fNode.name}`.slice(0, 120),
      props: { text: `[Figma ${fNode.type}: ${fNode.name}]` },
      styles: { base: baseStyles },
      opaque: {
        engine: "figma",
        originalTag: fNode.type,
        rawPayload: { id: fNode.id, name: fNode.name, type: fNode.type, bounds: fNode.absoluteBoundingBox },
        unsupportedReason: reason
      },
      source: { engine: "figma", sourceId: fNode.id, originMode: "observed", confidence: 1 },
      children: []
    };
  }

  const canvases = file.document.children ?? [];
  const topNodes = canvases.length > 0 ? (canvases[0].children ?? canvases) : [file.document];
  const rootChildren = topNodes
    .map((n) => convertNode(n, 0))
    .filter((n): n is WebsiteNode => n !== null);

  const tokens: DesignToken[] = [...colorSet.entries()].map(([hex, name], idx) => ({
    id: `tok-figma-color-${idx + 1}`,
    name,
    value: hex,
    category: "color",
    cssVar: `--vb-${name}`,
    mode: "observed",
    confidence: 1
  }));

  const root: WebsiteNode = {
    id: "root",
    type: "root",
    tagName: "main",
    name: file.name,
    props: {},
    styles: { base: { minHeight: "100vh" } },
    source: { engine: "figma", sourceId: file.document.id, originMode: "observed", confidence: 1 },
    children: rootChildren
  };

  const website = WebsiteIRSchema.parse({
    schemaVersion: "2.0",
    projectId,
    title: file.name || "Figma Import",
    locale: "en-ZA",
    activePageId: "page-home",
    breakpoints: structuredClone(DEFAULT_BREAKPOINTS),
    tokens,
    pages: [
      {
        id: "page-home",
        slug: "home",
        route: "/",
        title: file.name || "Figma Import",
        isHome: true,
        seo: { title: file.name || "Figma Import" },
        root
      }
    ],
    sharedLayouts: [],
    navigation: [{ id: "nav-home", label: "Home", pageId: "page-home", href: "/", target: "_self", order: 0 }],
    assets,
    motion: { reducedMotionPolicy: "respect", timelines: [] },
    components: [],
    integrations: [],
    provenance: {
      createdBy: "figma",
      capturedAt: new Date().toISOString(),
      observedVsInferred: [
        { aspect: "figma-design-nodes", mode: "observed", confidence: 0.94, note: `Mapped ${mappedNodeCount} Figma node(s) and ${assets.length} image asset(s)` }
      ],
      unsupportedFeatures: lossReport.map((item) => ({
        feature: `Figma ${item.figmaType} (${item.nodeId})`,
        severity: item.preservedAsOpaque ? "warning" : "info",
        location: item.nodeId,
        fallback: item.reason
      }))
    },
    root,
    revisions: []
  });

  const integrity = validateWebsiteIRIntegrity(website);
  if (!integrity.valid) {
    throw new Error(`Figma import failed IR validation: ${integrity.errors.map((e) => e.message).join("; ")}`);
  }

  return {
    website,
    lossReport,
    mappedNodeCount,
    importedAssetsCount: assets.length
  };
}
