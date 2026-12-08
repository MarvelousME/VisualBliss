import {
  WebsiteIRSchema,
  collectAllNodes,
  demoWebsite,
  getActivePage,
  withUpdatedActivePageRoot,
  type OpaquePassthrough,
  type ResponsiveStyles,
  type WebsiteIR,
  type WebsiteNode
} from "./website-ir";

export type EngineName = "grapesjs" | "puck" | "craftjs" | "freeform";

export interface LossReportItem {
  nodeId: string;
  reason: string;
  severity: "info" | "warning";
  preservedAsOpaque: boolean;
}

export interface ConversionReport {
  engine: EngineName;
  convertedNodes: number;
  opaqueNodes: number;
  warnings: string[];
  unsupportedNodes: string[];
  lossItems: LossReportItem[];
}

export interface AdapterResult {
  website: WebsiteIR;
  report: ConversionReport;
}

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function stringValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function makeReport(engine: EngineName): ConversionReport {
  return { engine, convertedNodes: 0, opaqueNodes: 0, warnings: [], unsupportedNodes: [], lossItems: [] };
}

const KNOWN_NODE_TYPES = new Set<WebsiteNode["type"]>([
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

function nodeType(tag: string, rawType = ""): WebsiteNode["type"] | null {
  if (rawType.toLowerCase() === "textnode") return null;
  if (KNOWN_NODE_TYPES.has(rawType as WebsiteNode["type"])) {
    return rawType as WebsiteNode["type"];
  }
  const normalized = tag.toLowerCase();
  if (normalized === "main") return "root";
  if (normalized === "section" || normalized === "header" || normalized === "footer" || normalized === "article") return "section";
  if (normalized === "nav") return "nav";
  if (normalized === "ul" || normalized === "ol") return "list";
  if (normalized === "li") return "listItem";
  if (normalized === "p" || normalized === "span" || normalized === "blockquote" || normalized === "label") return "text";
  if (/^h[1-6]$/.test(normalized)) return "heading";
  if (normalized === "img" || normalized === "picture") return "image";
  if (normalized === "button") return "button";
  if (normalized === "a") return "link";
  if (normalized === "video") return "video";
  if (normalized === "form") return "form";
  if (normalized === "input" || normalized === "textarea" || normalized === "select") return "input";
  if (normalized === "div" || normalized === "aside" || normalized === "figure") return "container";
  return null;
}

function safeProps(attributes: unknown, text: string): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  if (text) props.text = text;
  if (!isObject(attributes)) return props;
  const allowlisted = [
    "href",
    "src",
    "alt",
    "title",
    "aria-label",
    "role",
    "target",
    "rel",
    "type",
    "name",
    "placeholder",
    "value",
    "action",
    "method",
    "class",
    "className"
  ];
  for (const key of allowlisted) {
    const value = attributes[key];
    if (typeof value === "string") props[key] = value;
  }
  return props;
}

function safeStyleMap(value: unknown): Record<string, string> {
  if (!isObject(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, style] of Object.entries(value)) {
    if (/^(?:--[a-zA-Z0-9_-]+|[a-zA-Z][a-zA-Z0-9-]*)$/.test(key) && typeof style === "string") {
      result[key] = style;
    }
  }
  return result;
}

function safeStyles(value: unknown, existing?: ResponsiveStyles): ResponsiveStyles {
  if (isObject(value) && ("base" in value || "tablet" in value || "mobile" in value || "desktop" in value)) {
    const base = safeStyleMap(value.base);
    const desktop = isObject(value.desktop) ? safeStyleMap(value.desktop) : existing?.desktop;
    const tablet = isObject(value.tablet) ? safeStyleMap(value.tablet) : existing?.tablet;
    const mobile = isObject(value.mobile) ? safeStyleMap(value.mobile) : existing?.mobile;
    return {
      base,
      ...(desktop ? { desktop } : {}),
      ...(tablet ? { tablet } : {}),
      ...(mobile ? { mobile } : {}),
      ...(existing?.pseudo ? { pseudo: existing.pseudo } : {}),
      ...(existing?.mediaQueries ? { mediaQueries: existing.mediaQueries } : {})
    };
  }
  const base = safeStyleMap(value);
  return {
    base,
    ...(existing?.desktop ? { desktop: existing.desktop } : {}),
    ...(existing?.tablet ? { tablet: existing.tablet } : {}),
    ...(existing?.mobile ? { mobile: existing.mobile } : {}),
    ...(existing?.pseudo ? { pseudo: existing.pseudo } : {}),
    ...(existing?.mediaQueries ? { mediaQueries: existing.mediaQueries } : {})
  };
}

function childArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (isObject(value) && typeof value.toJSON === "function") {
    const result = (value.toJSON as () => unknown)();
    return Array.isArray(result) ? result : [];
  }
  return [];
}

function parseOpaqueFromAttributes(attributes: unknown): OpaquePassthrough | undefined {
  if (!isObject(attributes)) return undefined;
  const encoded = attributes["data-vb-opaque"];
  if (typeof encoded !== "string" || !encoded) return undefined;
  try {
    const parsed = JSON.parse(encoded) as unknown;
    if (isObject(parsed) && typeof parsed.engine === "string" && typeof parsed.unsupportedReason === "string") {
      return {
        engine: parsed.engine,
        originalTag: typeof parsed.originalTag === "string" ? parsed.originalTag : undefined,
        rawPayload: isObject(parsed.rawPayload) ? parsed.rawPayload : undefined,
        preservedHtml: typeof parsed.preservedHtml === "string" ? parsed.preservedHtml : undefined,
        preservedCss: typeof parsed.preservedCss === "string" ? parsed.preservedCss : undefined,
        unsupportedReason: parsed.unsupportedReason
      };
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function indexExistingNodes(website?: WebsiteIR): Map<string, WebsiteNode> {
  const map = new Map<string, WebsiteNode>();
  if (!website) return map;
  for (const page of website.pages) {
    for (const node of collectAllNodes(page.root)) {
      map.set(node.id, node);
    }
  }
  return map;
}

function makeOpaqueNode(
  id: string,
  engine: EngineName,
  tag: string,
  raw: JsonObject,
  report: ConversionReport,
  reason: string
): WebsiteNode {
  report.unsupportedNodes.push(id);
  report.opaqueNodes += 1;
  report.warnings.push(`Unsupported ${engine} node "${tag}" (${id}) preserved as opaque passthrough.`);
  report.lossItems.push({
    nodeId: id,
    reason,
    severity: "warning",
    preservedAsOpaque: true
  });
  return {
    id,
    type: "opaque",
    tagName: "div",
    name: `Opaque: ${tag}`,
    props: { text: `[Preserved ${engine} element: ${tag}]` },
    styles: safeStyles(raw.style ?? raw.styles),
    opaque: {
      engine,
      originalTag: tag,
      rawPayload: JSON.parse(JSON.stringify(raw)) as Record<string, unknown>,
      unsupportedReason: reason
    },
    source: { engine, sourceId: id },
    children: []
  };
}

function convertTree(
  raw: unknown,
  engine: EngineName,
  report: ConversionReport,
  path: string,
  existingNodes: Map<string, WebsiteNode>,
  usedIds: Set<string>
): WebsiteNode | null {
  if (!isObject(raw)) {
    report.unsupportedNodes.push(path);
    return null;
  }
  const attributes = isObject(raw.attributes) ? raw.attributes : undefined;
  const rawId = stringValue(raw.id, attributes ? stringValue(attributes["data-vb-id"]) : "")
    || `${engine}-${path.replaceAll(".", "-")}`;
  let id = rawId;
  if (usedIds.has(id)) {
    let suffix = 2;
    while (usedIds.has(`${id}-${suffix}`)) suffix += 1;
    id = `${id}-${suffix}`;
  }
  usedIds.add(id);

  // Restore opaque passthrough if round-tripping through an editor placeholder
  const restoredOpaque =
    (isObject(raw.opaque) ? (raw.opaque as unknown as OpaquePassthrough) : undefined)
    ?? parseOpaqueFromAttributes(attributes)
    ?? (existingNodes.get(id)?.type === "opaque" ? existingNodes.get(id)?.opaque : undefined);

  if (restoredOpaque || stringValue(raw.type) === "opaque") {
    const existing = existingNodes.get(id);
    report.convertedNodes += 1;
    report.opaqueNodes += 1;
    return {
      id,
      type: "opaque",
      tagName: "div",
      name: existing?.name ?? `Opaque: ${restoredOpaque?.originalTag ?? "node"}`,
      props: existing?.props ?? safeProps(attributes, stringValue(raw.content)),
      styles: safeStyles(raw.style ?? raw.styles, existing?.styles),
      opaque: restoredOpaque ?? {
        engine,
        originalTag: stringValue(raw.tagName, "unknown"),
        rawPayload: JSON.parse(JSON.stringify(raw)) as Record<string, unknown>,
        unsupportedReason: `Opaque node from ${engine}`
      },
      source: existing?.source ?? { engine, sourceId: id },
      children: []
    };
  }

  const tag = stringValue(raw.tagName, stringValue(raw.type, "div"));
  const type = nodeType(tag, stringValue(raw.type));
  if (!type) {
    return makeOpaqueNode(
      id,
      engine,
      tag,
      raw,
      report,
      `Unsupported ${engine} component or tag "${tag}"`
    );
  }

  const existing = existingNodes.get(id);
  const rawChildren = childArray(raw.components ?? raw.children ?? raw.content);
  const textParts: string[] = [];
  const children: WebsiteNode[] = [];
  rawChildren.forEach((child, index) => {
    if (isObject(child) && stringValue(child.type).toLowerCase() === "textnode") {
      const content = stringValue(child.content);
      if (content) textParts.push(content);
      return;
    }
    const converted = convertTree(child, engine, report, `${path}.${index}`, existingNodes, usedIds);
    if (converted) children.push(converted);
  });

  const text = stringValue(raw.content, textParts.join(""));
  report.convertedNodes += 1;
  return {
    id,
    type,
    tagName: type === "root" ? "main" : tag,
    name: existing?.name ?? (typeof raw.name === "string" ? raw.name : undefined),
    hidden: existing?.hidden,
    locked: existing?.locked,
    assetRefId: (typeof attributes?.["data-vb-asset-ref"] === "string" ? attributes["data-vb-asset-ref"] : undefined) ?? existing?.assetRefId,
    componentRefId: existing?.componentRefId,
    variantId: existing?.variantId,
    props: safeProps(attributes, text),
    styles: safeStyles(raw.style ?? raw.styles, existing?.styles),
    accessibility: existing?.accessibility,
    interactions: existing?.interactions,
    source: {
      engine,
      selector: typeof raw.selector === "string" ? raw.selector : existing?.source?.selector,
      sourceId: id,
      originMode: existing?.source?.originMode ?? "authored"
    },
    children
  };
}

function convertToWebsite(
  engine: EngineName,
  input: unknown,
  projectId: string,
  components: unknown,
  baseWebsite?: WebsiteIR
): AdapterResult {
  const report = makeReport(engine);
  const base = baseWebsite ? WebsiteIRSchema.parse(baseWebsite) : demoWebsite();
  const activePage = getActivePage(base);
  const existingNodes = indexExistingNodes(base);
  const usedIds = new Set<string>([activePage.root.id]);

  // Reserve IDs from other pages so cross-page uniqueness is preserved
  for (const page of base.pages) {
    if (page.id === activePage.id) continue;
    for (const node of collectAllNodes(page.root)) usedIds.add(node.id);
  }

  const rootChildren = childArray(components)
    .map((node, index) => convertTree(node, engine, report, String(index), existingNodes, usedIds))
    .filter((node): node is WebsiteNode => node !== null);

  const rootStyles = isObject(input) && isObject(input.rootStyles)
    ? safeStyles(input.rootStyles, activePage.root.styles)
    : activePage.root.styles;

  const updatedRoot: WebsiteNode = {
    ...activePage.root,
    styles: rootStyles,
    children: rootChildren
  };

  let merged = withUpdatedActivePageRoot(
    {
      ...base,
      projectId,
      title: isObject(input) ? stringValue(input.title, base.title) : base.title
    },
    updatedRoot
  );

  // Clean up any timelines whose targets were removed on the active page
  const validNodeIds = new Set<string>();
  for (const page of merged.pages) {
    for (const node of collectAllNodes(page.root)) validNodeIds.add(node.id);
  }
  merged = {
    ...merged,
    motion: {
      ...merged.motion,
      timelines: merged.motion.timelines.filter((tl) => validNodeIds.has(tl.targetNodeId))
    }
  };

  const parsed = WebsiteIRSchema.parse(merged);
  if (report.unsupportedNodes.length) {
    report.warnings.push(`${report.unsupportedNodes.length} unsupported node(s) were preserved as opaque passthrough during conversion.`);
  }
  return { website: parsed, report };
}

// ============================================================================
// Pre-conversion Loss Analyzer (used before switching editors in VB-R06)
// ============================================================================

export function analyzeEngineSwitchLoss(websiteInput: unknown, targetEngine: EngineName): LossReportItem[] {
  const website = WebsiteIRSchema.parse(websiteInput);
  const activePage = getActivePage(website);
  const losses: LossReportItem[] = [];
  for (const node of collectAllNodes(activePage.root)) {
    if (node.type === "opaque") {
      losses.push({
        nodeId: node.id,
        reason: `Opaque node (${node.opaque?.originalTag ?? "custom"}) from "${node.opaque?.engine ?? "unknown"}" will be kept as a locked passthrough placeholder in ${targetEngine}.`,
        severity: "warning",
        preservedAsOpaque: true
      });
    }
    if ((node.styles.tablet && Object.keys(node.styles.tablet).length > 0) || (node.styles.mobile && Object.keys(node.styles.mobile).length > 0)) {
      if (targetEngine === "puck" || targetEngine === "craftjs") {
        losses.push({
          nodeId: node.id,
          reason: `Responsive overrides on "${node.id}" are preserved in IR metadata; edit them via VisualBliss Inspector.`,
          severity: "info",
          preservedAsOpaque: false
        });
      }
    }
    if (node.interactions && node.interactions.length > 0) {
      losses.push({
        nodeId: node.id,
        reason: `${node.interactions.length} interaction(s) on "${node.id}" are preserved in IR metadata while editing in ${targetEngine}.`,
        severity: "info",
        preservedAsOpaque: false
      });
    }
  }
  return losses;
}

// ============================================================================
// GrapesJS Adapter
// ============================================================================

export function grapesjsToIR(document: unknown, projectId = "imported", baseWebsite?: WebsiteIR): AdapterResult {
  const components = isObject(document) ? document.components : document;
  return convertToWebsite("grapesjs", document, projectId, components, baseWebsite);
}

export function irToGrapesJS(websiteInput: unknown): { components: JsonObject[]; rootStyles: Record<string, string>; report: ConversionReport } {
  const website = WebsiteIRSchema.parse(websiteInput);
  const activePage = getActivePage(website);
  const report = makeReport("grapesjs");

  function convert(node: WebsiteNode): JsonObject {
    report.convertedNodes += 1;
    if (node.type === "opaque") {
      report.opaqueNodes += 1;
      if (node.opaque?.engine === "grapesjs" && node.opaque.rawPayload) {
        return {
          ...node.opaque.rawPayload,
          id: node.id,
          attributes: {
            ...(isObject(node.opaque.rawPayload.attributes) ? node.opaque.rawPayload.attributes : {}),
            "data-vb-id": node.id,
            "data-vb-opaque": JSON.stringify(node.opaque)
          }
        };
      }
      report.lossItems.push({
        nodeId: node.id,
        reason: `Opaque node "${node.id}" preserved via data-vb-opaque attribute`,
        severity: "info",
        preservedAsOpaque: true
      });
      return {
        id: node.id,
        type: "default",
        tagName: "div",
        attributes: {
          "data-vb-id": node.id,
          "data-vb-opaque": JSON.stringify(node.opaque)
        },
        style: node.styles.base ?? {},
        components: [{ type: "textnode", content: `[Opaque: ${node.opaque?.originalTag ?? node.id}]` }]
      };
    }

    const attributes: JsonObject = { "data-vb-id": node.id };
    if (node.assetRefId) attributes["data-vb-asset-ref"] = node.assetRefId;
    for (const key of ["href", "src", "alt", "title", "aria-label", "role", "target", "rel", "type", "name", "placeholder"]) {
      const value = node.props[key];
      if (typeof value === "string") attributes[key] = value;
    }
    const childComponents: JsonObject[] = node.children.map(convert);
    const text = stringValue(node.props.text);
    if (text) childComponents.unshift({ type: "textnode", content: text });
    const style = node.styles.base ?? {};
    return {
      id: node.id,
      type: node.type === "root" || node.type === "container" ? "wrapper" : node.type,
      tagName: node.tagName ?? (node.type === "root" ? "main" : "div"),
      attributes,
      style,
      components: childComponents
    };
  }
  return { components: activePage.root.children.map(convert), rootStyles: activePage.root.styles.base ?? {}, report };
}

// ============================================================================
// Puck Adapter
// ============================================================================

export function puckToIR(document: unknown, projectId = "imported", baseWebsite?: WebsiteIR): AdapterResult {
  const content = isObject(document) ? document.content : document;
  const tagMap: Record<string, string> = {
    Section: "section",
    Container: "div",
    Text: "p",
    Heading: "h2",
    Image: "img",
    Button: "button",
    Link: "a",
    Video: "video",
    Form: "form",
    Input: "input",
    Nav: "nav",
    List: "ul",
    ListItem: "li",
    Opaque: "opaque"
  };

  function normalize(value: unknown): unknown {
    if (!isObject(value)) return value;
    const props = isObject(value.props) ? value.props : {};
    const type = stringValue(value.type);
    if (type === "Opaque" || isObject(props.opaque)) {
      return {
        id: stringValue(props.id, stringValue(value.id)),
        type: "opaque",
        tagName: "div",
        opaque: props.opaque,
        attributes: props,
        style: props.styles,
        content: typeof props.text === "string" ? props.text : undefined,
        components: []
      };
    }
    return {
      id: stringValue(props.id, stringValue(value.id)),
      type: stringValue(props.visualBlissType, tagMap[type] ?? type),
      tagName: stringValue(props.tagName, tagMap[type] ?? type),
      attributes: props,
      style: props.styles,
      content: typeof props.text === "string" ? props.text : undefined,
      components: childArray(value.content).map(normalize)
    };
  }

  const input = isObject(document) && isObject(document.rootProps)
    ? { ...document, rootStyles: document.rootProps.styles }
    : isObject(document) && isObject(document.root) && isObject(document.root.props)
      ? { ...document, title: stringValue(document.root.props.title, stringValue(document.title)), rootStyles: document.root.props.styles }
      : document;
  return convertToWebsite("puck", input, projectId, childArray(content).map(normalize), baseWebsite);
}

export const pucKToIR = puckToIR;

export function irToPuck(websiteInput: unknown): { content: JsonObject[]; rootProps: JsonObject; root: { props: JsonObject }; report: ConversionReport } {
  const website = WebsiteIRSchema.parse(websiteInput);
  const activePage = getActivePage(website);
  const report = makeReport("puck");
  const supportedPuckTypes = new Set([
    "Section", "Container", "Text", "Heading", "Image", "Button", "Link", "Video", "Form", "Input", "Nav", "List", "ListItem", "Opaque"
  ]);

  function convert(node: WebsiteNode): JsonObject {
    report.convertedNodes += 1;
    if (node.type === "opaque") {
      report.opaqueNodes += 1;
      return {
        type: "Opaque",
        props: {
          id: node.id,
          text: stringValue(node.props.text, `[Opaque: ${node.opaque?.originalTag ?? node.id}]`),
          styles: node.styles.base ?? {},
          opaque: node.opaque,
          visualBlissType: "opaque"
        },
        content: []
      };
    }
    const type = node.type === "root"
      ? "Section"
      : node.type === "listItem"
        ? "ListItem"
        : node.type[0].toUpperCase() + node.type.slice(1);
    const mappedType = supportedPuckTypes.has(type) ? type : "Opaque";
    if (mappedType === "Opaque") {
      report.unsupportedNodes.push(node.id);
    }
    return {
      type: mappedType,
      props: {
        id: node.id,
        ...node.props,
        styles: node.styles.base ?? {},
        tagName: node.tagName,
        visualBlissType: node.type,
        ...(node.assetRefId ? { "data-vb-asset-ref": node.assetRefId } : {})
      },
      content: node.children.map(convert)
    };
  }
  const rootProps = { title: website.title, styles: activePage.root.styles.base ?? {} };
  return { content: activePage.root.children.map(convert), rootProps, root: { props: rootProps }, report };
}

// ============================================================================
// Craft.js Adapter
// ============================================================================

function craftType(value: unknown): string {
  if (!isObject(value) || !isObject(value.type)) return "";
  return stringValue(value.type.resolvedName);
}

export function craftjsToIR(document: unknown, projectId = "imported", baseWebsite?: WebsiteIR): AdapterResult {
  const base = baseWebsite ? WebsiteIRSchema.parse(baseWebsite) : demoWebsite();
  if (!isObject(document)) return convertToWebsite("craftjs", document, projectId, [], base);
  const candidateNodes = isObject(document.nodes) ? document.nodes : null;
  if (!candidateNodes) return convertToWebsite("craftjs", document, projectId, [], base);
  const nodes: JsonObject = candidateNodes;
  const rootId = stringValue(document.rootNodeId, "ROOT");
  const report = makeReport("craftjs");
  const existingNodes = indexExistingNodes(base);
  const visited = new Set<string>();
  const typeMap: Record<string, string> = {
    Section: "section",
    Container: "div",
    Text: "p",
    Heading: "h2",
    Image: "img",
    Button: "button",
    Link: "a",
    Video: "video",
    Form: "form",
    Input: "input",
    Nav: "nav",
    List: "ul",
    ListItem: "li",
    Opaque: "opaque"
  };

  function convert(id: string): WebsiteNode | null {
    if (visited.has(id)) {
      report.warnings.push(`Cyclic Craft.js node reference "${id}" was omitted.`);
      return null;
    }
    const raw = nodes[id];
    if (!isObject(raw)) {
      report.unsupportedNodes.push(id);
      return null;
    }
    visited.add(id);
    const props = isObject(raw.props) ? raw.props : {};
    const resolved = craftType(raw);
    const existing = existingNodes.get(id);

    if (resolved === "Opaque" || isObject(props.opaque) || stringValue(props.visualBlissType) === "opaque") {
      report.convertedNodes += 1;
      report.opaqueNodes += 1;
      return {
        id,
        type: "opaque",
        tagName: "div",
        props: safeProps(props, stringValue(props.text)),
        styles: safeStyles(props.style ?? props.styles, existing?.styles),
        opaque: isObject(props.opaque)
          ? (props.opaque as unknown as OpaquePassthrough)
          : existing?.opaque ?? {
              engine: "craftjs",
              originalTag: resolved || "unknown",
              rawPayload: JSON.parse(JSON.stringify(raw)) as Record<string, unknown>,
              unsupportedReason: `Opaque Craft.js node "${resolved || id}"`
            },
        source: { engine: "craftjs", sourceId: id },
        children: []
      };
    }

    const tag = stringValue(props.tagName, typeMap[resolved] ?? "");
    const type = tag ? nodeType(tag, stringValue(props.visualBlissType)) : null;
    if (!type) {
      return makeOpaqueNode(
        id,
        "craftjs",
        resolved || tag || "unknown",
        raw,
        report,
        `Unsupported Craft.js resolvedName "${resolved}"`
      );
    }
    const children = (Array.isArray(raw.nodes) ? raw.nodes : [])
      .filter((child): child is string => typeof child === "string")
      .map(convert)
      .filter((child): child is WebsiteNode => child !== null);
    report.convertedNodes += 1;
    return {
      id,
      type,
      tagName: type === "root" ? "main" : tag,
      name: existing?.name,
      hidden: existing?.hidden,
      locked: existing?.locked,
      assetRefId: (typeof props["data-vb-asset-ref"] === "string" ? props["data-vb-asset-ref"] : undefined) ?? existing?.assetRefId,
      componentRefId: existing?.componentRefId,
      variantId: existing?.variantId,
      props: safeProps(props, stringValue(props.text)),
      styles: safeStyles(props.style ?? props.styles, existing?.styles),
      accessibility: existing?.accessibility,
      interactions: existing?.interactions,
      source: { engine: "craftjs", sourceId: id },
      children
    };
  }

  const root = convert(rootId);
  const activePage = getActivePage(base);
  const mergedRoot: WebsiteNode = {
    ...activePage.root,
    styles: root?.styles ?? activePage.root.styles,
    children: root?.children ?? []
  };
  const updated = withUpdatedActivePageRoot({ ...base, projectId }, mergedRoot);
  const website = WebsiteIRSchema.parse(updated);
  if (report.unsupportedNodes.length) {
    report.warnings.push(`${report.unsupportedNodes.length} unsupported Craft.js node(s) were preserved as opaque passthrough.`);
  }
  return { website, report };
}

export function irToCraftjs(websiteInput: unknown): { nodes: JsonObject; rootNodeId: string; rootStyles: Record<string, string>; report: ConversionReport } {
  const website = WebsiteIRSchema.parse(websiteInput);
  const activePage = getActivePage(website);
  const report = makeReport("craftjs");
  const nodes: JsonObject = {};

  function convert(node: WebsiteNode): string {
    const id = node.id;
    const childIds = node.type === "opaque" ? [] : node.children.map(convert);
    const resolvedName = node.type === "opaque"
      ? "Opaque"
      : node.type === "root"
        ? "Section"
        : node.type === "listItem"
          ? "ListItem"
          : node.type[0].toUpperCase() + node.type.slice(1);
    if (node.type === "opaque") report.opaqueNodes += 1;
    nodes[id] = {
      type: { resolvedName },
      isCanvas: node.type === "root" || node.type === "section" || node.type === "container" || node.type === "nav" || node.type === "list",
      props: {
        ...node.props,
        style: node.styles.base ?? {},
        visualBlissType: node.type,
        tagName: node.tagName,
        ...(node.opaque ? { opaque: node.opaque } : {}),
        ...(node.assetRefId ? { "data-vb-asset-ref": node.assetRefId } : {})
      },
      nodes: childIds,
      linkedNodes: {},
      custom: {},
      hidden: Boolean(node.hidden),
      parent: null
    };
    for (const childId of childIds) {
      const child = nodes[childId];
      if (isObject(child)) child.parent = id;
    }
    report.convertedNodes += 1;
    return id;
  }

  const rootNodeId = convert(activePage.root);
  return { nodes, rootNodeId, rootStyles: activePage.root.styles.base ?? {}, report };
}

// ============================================================================
// Freeform Iframe Adapter (direct IR <-> DOM descriptor contract for VB-R06)
// ============================================================================

export interface FreeformDocument {
  title: string;
  pageId: string;
  nodes: WebsiteNode;
}

export function irToFreeform(websiteInput: unknown): { document: FreeformDocument; report: ConversionReport } {
  const website = WebsiteIRSchema.parse(websiteInput);
  const activePage = getActivePage(website);
  const report = makeReport("freeform");
  const all = collectAllNodes(activePage.root);
  report.convertedNodes = all.length;
  report.opaqueNodes = all.filter((n) => n.type === "opaque").length;
  return {
    document: {
      title: website.title,
      pageId: activePage.id,
      nodes: structuredClone(activePage.root)
    },
    report
  };
}

export function freeformToIR(document: FreeformDocument, baseWebsite: WebsiteIR): AdapterResult {
  const report = makeReport("freeform");
  const all = collectAllNodes(document.nodes);
  report.convertedNodes = all.length;
  report.opaqueNodes = all.filter((n) => n.type === "opaque").length;
  const updated = withUpdatedActivePageRoot(baseWebsite, document.nodes);
  return { website: WebsiteIRSchema.parse(updated), report };
}
