import { demoWebsite, WebsiteIRSchema, type WebsiteIR, type WebsiteNode } from "./website-ir";

export type EngineName = "grapesjs" | "puck" | "craftjs";

export interface ConversionReport {
  engine: EngineName;
  convertedNodes: number;
  warnings: string[];
  unsupportedNodes: string[];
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
  return { engine, convertedNodes: 0, warnings: [], unsupportedNodes: [] };
}

function nodeType(tag: string, rawType = ""): WebsiteNode["type"] | null {
  if (rawType.toLowerCase() === "textnode") return null;
  if (["root", "section", "container", "text", "heading", "image", "button", "link", "video", "form"].includes(rawType)) {
    return rawType as WebsiteNode["type"];
  }
  const normalized = tag.toLowerCase();
  if (normalized === "main") return "root";
  if (normalized === "section" || normalized === "header" || normalized === "footer" || normalized === "article") return "section";
  if (normalized === "p" || normalized === "span" || normalized === "blockquote" || normalized === "li") return "text";
  if (/^h[1-6]$/.test(normalized)) return "heading";
  if (normalized === "img") return "image";
  if (normalized === "button") return "button";
  if (normalized === "a") return "link";
  if (normalized === "video") return "video";
  if (normalized === "form") return "form";
  if (normalized === "div" || normalized === "nav" || normalized === "ul" || normalized === "ol") return "container";
  return null;
}

function safeProps(attributes: unknown, text: string): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  if (text) props.text = text;
  if (!isObject(attributes)) return props;
  for (const key of ["href", "src", "alt", "title", "aria-label", "target", "rel", "type", "name", "placeholder"]) {
    const value = attributes[key];
    if (typeof value === "string") props[key] = value;
  }
  return props;
}

function safeStyles(value: unknown): WebsiteNode["styles"] {
  if (!isObject(value)) return { base: {} };
  const base: Record<string, string> = {};
  for (const [key, style] of Object.entries(value)) {
    if (/^[a-zA-Z][a-zA-Z0-9-]*$/.test(key) && typeof style === "string") base[key] = style;
  }
  return { base };
}

function childArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (isObject(value) && typeof value.toJSON === "function") {
    const result = (value.toJSON as () => unknown)();
    return Array.isArray(result) ? result : [];
  }
  return [];
}

function convertTree(
  raw: unknown,
  engine: EngineName,
  report: ConversionReport,
  path: string
): WebsiteNode | null {
  if (!isObject(raw)) {
    report.unsupportedNodes.push(path);
    return null;
  }
  const tag = stringValue(raw.tagName, stringValue(raw.type, "div"));
  const type = nodeType(tag, stringValue(raw.type));
  if (!type) {
    report.unsupportedNodes.push(stringValue(raw.id, path));
    report.warnings.push(`Unsupported ${engine} node "${tag}" was omitted.`);
    return null;
  }

  const rawChildren = childArray(raw.components ?? raw.children ?? raw.content);
  const textParts: string[] = [];
  const children: WebsiteNode[] = [];
  rawChildren.forEach((child, index) => {
    if (isObject(child) && stringValue(child.type).toLowerCase() === "textnode") {
      const content = stringValue(child.content);
      if (content) textParts.push(content);
      return;
    }
    const converted = convertTree(child, engine, report, `${path}.${index}`);
    if (converted) children.push(converted);
  });

  const attributes = raw.attributes;
  const text = stringValue(raw.content, textParts.join(""));
  const id = stringValue(raw.id, `${engine}-${path.replaceAll(".", "-")}`);
  report.convertedNodes += 1;
  return {
    id,
    type,
    tagName: type === "root" ? "main" : tag,
    props: safeProps(attributes, text),
    styles: safeStyles(raw.style ?? raw.styles),
    source: { engine, selector: typeof raw.selector === "string" ? raw.selector : undefined, sourceId: id },
    children
  };
}

function convertToWebsite(
  engine: EngineName,
  input: unknown,
  projectId: string,
  components: unknown
): AdapterResult {
  const report = makeReport(engine);
  const website = demoWebsite();
  const rootChildren = childArray(components)
    .map((node, index) => convertTree(node, engine, report, String(index)))
    .filter((node): node is WebsiteNode => node !== null);
  const parsed = WebsiteIRSchema.parse({
    ...website,
    projectId,
    title: isObject(input) ? stringValue(input.title, website.title) : website.title,
    root: {
      ...website.root,
      styles: isObject(input) && isObject(input.rootStyles) ? safeStyles(input.rootStyles) : website.root.styles,
      children: rootChildren
    }
  });
  if (report.unsupportedNodes.length) {
    report.warnings.push(`${report.unsupportedNodes.length} unsupported node(s) were omitted during conversion.`);
  }
  return { website: parsed, report };
}

export function grapesjsToIR(document: unknown, projectId = "imported"): AdapterResult {
  const components = isObject(document) ? document.components : document;
  return convertToWebsite("grapesjs", document, projectId, components);
}

export function irToGrapesJS(websiteInput: unknown): { components: JsonObject[]; rootStyles: Record<string, string>; report: ConversionReport } {
  const website = WebsiteIRSchema.parse(websiteInput);
  const report = makeReport("grapesjs");
  function convert(node: WebsiteNode): JsonObject {
    report.convertedNodes += 1;
    const attributes: JsonObject = {};
    for (const key of ["href", "src", "alt", "title", "aria-label", "target", "rel", "type", "name", "placeholder"]) {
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
  return { components: website.root.children.map(convert), rootStyles: website.root.styles.base ?? {}, report };
}

export function puckToIR(document: unknown, projectId = "imported"): AdapterResult {
  const content = isObject(document) ? document.content : document;
  const tagMap: Record<string, string> = {
    Section: "section", Container: "div", Text: "p", Heading: "h2",
    Image: "img", Button: "button", Link: "a", Video: "video", Form: "form"
  };
  function normalize(value: unknown): unknown {
    if (!isObject(value)) return value;
    const props = isObject(value.props) ? value.props : {};
    const type = stringValue(value.type);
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
    : document;
  return convertToWebsite("puck", input, projectId, childArray(content).map(normalize));
}

export const pucKToIR = puckToIR;

export function irToPuck(websiteInput: unknown): { content: JsonObject[]; rootProps: JsonObject; report: ConversionReport } {
  const website = WebsiteIRSchema.parse(websiteInput);
  const report = makeReport("puck");
  function convert(node: WebsiteNode): JsonObject {
    report.convertedNodes += 1;
    const type = node.type === "root" ? "Section" : node.type[0].toUpperCase() + node.type.slice(1);
    if (!["Section", "Container", "Text", "Heading", "Image", "Button", "Link", "Video", "Form"].includes(type)) {
      report.unsupportedNodes.push(node.id);
    }
    return {
      type,
      props: {
        id: node.id,
        ...node.props,
        styles: node.styles.base ?? {},
        tagName: node.tagName,
        visualBlissType: node.type
      },
      content: node.children.map(convert)
    };
  }
  return { content: website.root.children.map(convert), rootProps: { styles: website.root.styles.base ?? {} }, report };
}

function craftType(value: unknown): string {
  if (!isObject(value) || !isObject(value.type)) return "";
  return stringValue(value.type.resolvedName);
}

export function craftjsToIR(document: unknown, projectId = "imported"): AdapterResult {
  if (!isObject(document)) return convertToWebsite("craftjs", document, projectId, []);
  const candidateNodes = isObject(document.nodes) ? document.nodes : null;
  if (!candidateNodes) return convertToWebsite("craftjs", document, projectId, []);
  const nodes: JsonObject = candidateNodes;
  const rootId = stringValue(document.rootNodeId, "ROOT");
  const report = makeReport("craftjs");
  const visited = new Set<string>();
  const typeMap: Record<string, string> = {
    Section: "section", Container: "div", Text: "p", Heading: "h2",
    Image: "img", Button: "button", Link: "a", Video: "video", Form: "form"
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
    const tag = stringValue(props.tagName, typeMap[resolved] ?? "");
    const type = tag ? nodeType(tag, stringValue(props.visualBlissType)) : null;
    if (!type) {
      report.unsupportedNodes.push(id);
      return null;
    }
    const children = (Array.isArray(raw.nodes) ? raw.nodes : [])
      .filter((child): child is string => typeof child === "string")
      .map(convert)
      .filter((child): child is WebsiteNode => child !== null);
    report.convertedNodes += 1;
    return {
      id,
      type,
      tagName: tag,
      props: safeProps(props, stringValue(props.text)),
      styles: safeStyles(props.style ?? props.styles),
      source: { engine: "craftjs", sourceId: id },
      children
    };
  }
  const root = convert(rootId);
  const website = WebsiteIRSchema.parse({
    ...demoWebsite(),
    projectId,
    root: {
      ...demoWebsite().root,
      styles: root?.styles ?? demoWebsite().root.styles,
      children: root?.children ?? []
    }
  });
  if (report.unsupportedNodes.length) report.warnings.push(`${report.unsupportedNodes.length} unsupported Craft.js node(s) were omitted.`);
  return { website, report };
}

export function irToCraftjs(websiteInput: unknown): { nodes: JsonObject; rootNodeId: string; rootStyles: Record<string, string>; report: ConversionReport } {
  const website = WebsiteIRSchema.parse(websiteInput);
  const report = makeReport("craftjs");
  const nodes: JsonObject = {};
  function convert(node: WebsiteNode): string {
    const id = node.id;
    const childIds = node.children.map(convert);
    const resolvedName = node.type === "root" ? "Section" : node.type[0].toUpperCase() + node.type.slice(1);
    nodes[id] = {
      type: { resolvedName },
      isCanvas: node.type === "root" || node.type === "section" || node.type === "container",
      props: { ...node.props, style: node.styles.base ?? {}, visualBlissType: node.type, tagName: node.tagName },
      nodes: childIds,
      linkedNodes: {},
      custom: {},
      hidden: false,
      parent: null
    };
    for (const childId of childIds) {
      const child = nodes[childId];
      if (isObject(child)) child.parent = id;
    }
    report.convertedNodes += 1;
    return id;
  }
  const rootNodeId = convert(website.root);
  return { nodes, rootNodeId, rootStyles: website.root.styles.base ?? {}, report };
}
