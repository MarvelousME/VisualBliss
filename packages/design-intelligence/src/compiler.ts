import { parse, type DefaultTreeAdapterTypes } from "parse5";
import {
  DEFAULT_BREAKPOINTS,
  WebsiteIRSchema,
  sanitizeSvgMarkup,
  validateWebsiteIRIntegrity,
  type ResponsiveStyles,
  type WebsiteIR,
  type WebsiteNode
} from "@visualbliss/shared";
import {
  classifyMediaChain,
  compareSpecificity,
  matchesSelector,
  parseCssAst,
  parseSelector,
  resolveCssVariables,
  type CssParseResult,
  type ElementDescriptor
} from "./css-ast";
import { detectReusableComponents } from "./components";
import { extractDesignTokens } from "./tokens";

type HtmlNode = DefaultTreeAdapterTypes.Node;
type HtmlElement = DefaultTreeAdapterTypes.Element;

const EXCLUDED_TAGS = new Set(["script", "style", "iframe", "object", "embed", "noscript", "template", "head", "meta", "link", "title", "base"]);

const SAFE_CSS_PROPERTIES = new Set([
  "display", "position", "top", "right", "bottom", "left", "inset",
  "flex-direction", "justify-content", "align-items", "align-self", "justify-self",
  "flex-wrap", "flex", "flex-grow", "flex-shrink", "flex-basis", "order",
  "grid-template-columns", "grid-template-rows", "grid-column", "grid-row", "gap", "row-gap", "column-gap", "place-items",
  "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
  "color", "background", "background-color", "background-image", "background-size", "background-position", "background-repeat", "background-clip", "opacity",
  "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-align", "text-decoration", "text-transform", "text-shadow", "white-space", "word-break",
  "width", "min-width", "max-width", "height", "min-height", "max-height", "aspect-ratio", "box-sizing",
  "border", "border-top", "border-right", "border-bottom", "border-left", "border-width", "border-style", "border-color", "border-radius", "outline", "box-shadow",
  "object-fit", "object-position", "transform", "transition", "filter", "backdrop-filter",
  "z-index", "overflow", "overflow-x", "overflow-y", "cursor", "list-style", "fill", "stroke", "content"
]);

export interface ObservedViewportStyle {
  selector: string;
  tagName: string;
  id?: string;
  className?: string;
  computed: Record<string, string>;
}

export interface DesignCompileInput {
  projectId: string;
  html: string;
  stylesheets?: string[];
  fallbackTitle?: string;
  sourceUrl?: string;
  /**
   * When true (used when complete linked stylesheets are preserved in Asset Vault),
   * full CSS AST is still parsed for Design System tokens & components, while individual
   * IR nodes keep only their explicit inline `style="..."` declarations so `[data-vb-id]`
   * rules never overwrite the real linked theme stylesheets.
   */
  preserveOnlyInlineStyles?: boolean;
  observedViewports?: Partial<Record<"desktop" | "tablet" | "mobile", ObservedViewportStyle[]>>;
}

export interface DesignCompileResult {
  website: WebsiteIR;
  cssAst: CssParseResult;
  tokenSummary: { observed: number; inferred: number };
  componentsDetected: number;
  unsupportedFeatures: Array<{ feature: string; severity: "info" | "warning" | "error"; location?: string; fallback?: string }>;
}

function serializeRawElement(el: HtmlElement): string {
  const attrs = el.attrs
    .map((a) => `${a.name}="${a.value.replace(/"/g, "&quot;")}"`)
    .join(" ");
  const inner = el.childNodes
    .map((child) => {
      if ("value" in child) return child.value;
      if (isElement(child)) return serializeRawElement(child);
      return "";
    })
    .join("");
  return `<${el.tagName}${attrs ? ` ${attrs}` : ""}>${inner}</${el.tagName}>`;
}

function collectDataAttributes(el: HtmlElement): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  let count = 0;
  for (const a of el.attrs) {
    const name = a.name.toLowerCase();
    if (name.startsWith("data-") && name.length <= 60 && a.value.length <= 300) {
      out[name] = a.value;
      count += 1;
    }
  }
  return count > 0 ? out : undefined;
}

function isElement(node: HtmlNode): node is HtmlElement {
  return "tagName" in node && "attrs" in node && "childNodes" in node;
}

function getAttr(el: HtmlElement, name: string): string | undefined {
  return el.attrs.find((a) => a.name.toLowerCase() === name.toLowerCase())?.value;
}

function directTextContent(el: HtmlElement): string {
  return el.childNodes
    .map((child) => ("value" in child ? child.value : ""))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function fullTextContent(node: HtmlNode): string {
  if ("value" in node) return node.value;
  if (!("childNodes" in node)) return "";
  return node.childNodes.map(fullTextContent).join("").replace(/\s+/g, " ").trim();
}

function isSafeValue(value: string): boolean {
  return value.length <= 300
    && !/[\u0000-\u001f]/.test(value)
    && !/\b(?:expression|behavior|import)\s*\(/i.test(value)
    && !/javascript:/i.test(value);
}

function camelToKebab(prop: string): string {
  return prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

function parseInlineStyle(raw: string | undefined, rootVars: Record<string, string>): Record<string, string> {
  if (!raw) return {};
  const result: Record<string, string> = {};
  for (const decl of raw.split(";")) {
    const colon = decl.indexOf(":");
    if (colon < 1) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const val = resolveCssVariables(decl.slice(colon + 1).trim(), rootVars);
    if (SAFE_CSS_PROPERTIES.has(prop) && isSafeValue(val)) result[prop] = val;
  }
  return result;
}

function safeUrl(value: string | undefined, allowExternal: boolean): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed || /^(?:javascript|data|vbscript|file):/i.test(trimmed)) return undefined;
  if (/^(?:#|\/(?!\/)|\.\.?\/)/.test(trimmed)) return trimmed;
  if (/^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*(?:[?#][^\s]*)?$/.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    if (allowExternal && ["http:", "https:", "mailto:", "tel:"].includes(url.protocol)) return trimmed;
  } catch {
    return undefined;
  }
  return undefined;
}

export function compileDesignIntelligence(input: DesignCompileInput): DesignCompileResult {
  if (input.html.length > 5 * 1024 * 1024) {
    throw new Error("HTML input exceeds the 5 MB limit");
  }
  const document = parse(input.html, { scriptingEnabled: false });

  // Extract inline <style> tags and <title>
  const inlineStylesheets: string[] = [];
  let pageTitle = input.fallbackTitle ?? "Compiled Website";

  function scanHead(node: HtmlNode) {
    if (isElement(node)) {
      if (node.tagName === "style") {
        inlineStylesheets.push(fullTextContent(node));
      } else if (node.tagName === "title") {
        const t = fullTextContent(node).trim();
        if (t) pageTitle = t.slice(0, 120);
      }
    }
    if ("childNodes" in node) {
      for (const child of node.childNodes) scanHead(child);
    }
  }
  scanHead(document);

  const combinedCss = [...inlineStylesheets, ...(input.stylesheets ?? [])].join("\n");
  const cssAst = parseCssAst(combinedCss);
  const unsupportedFeatures = [...cssAst.unsupported];

  // Pre-parse selectors for fast cascade matching
  const indexedRules = cssAst.rules.flatMap((rule) =>
    rule.selectors.map((sel) => ({
      rule,
      parsed: parseSelector(sel),
      media: classifyMediaChain(rule.mediaChain)
    }))
  );

  // Index observed Playwright styles by id and selector
  const observedIndex = {
    desktop: input.observedViewports?.desktop ?? [],
    tablet: input.observedViewports?.tablet ?? [],
    mobile: input.observedViewports?.mobile ?? []
  };

  function findObservedStyle(
    viewport: "desktop" | "tablet" | "mobile",
    desc: ElementDescriptor
  ): Record<string, string> | undefined {
    const list = observedIndex[viewport];
    if (!list.length) return undefined;
    const match = list.find((item) => {
      if (desc.id && item.id === desc.id) return true;
      if (desc.classes.length && item.tagName === desc.tagName && item.className) {
        const itemClasses = item.className.split(/\s+/);
        return desc.classes.every((c) => itemClasses.includes(c));
      }
      return false;
    });
    if (!match) return undefined;
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(match.computed)) {
      const kebab = camelToKebab(k);
      if (SAFE_CSS_PROPERTIES.has(kebab) && isSafeValue(v)) clean[kebab] = v;
    }
    return clean;
  }

  function resolveElementStyles(el: HtmlElement, desc: ElementDescriptor): { styles: ResponsiveStyles; hasObserved: boolean } {
    if (input.preserveOnlyInlineStyles) {
      const inlineOnly = parseInlineStyle(getAttr(el, "style"), cssAst.rootVariables);
      return {
        hasObserved: false,
        styles: { base: inlineOnly }
      };
    }

    type Candidate = { value: string; important: boolean; specificity: [number, number, number]; order: number };
    const buckets: Record<"base" | "desktop" | "tablet" | "mobile", Map<string, Candidate>> = {
      base: new Map(),
      desktop: new Map(),
      tablet: new Map(),
      mobile: new Map()
    };
    const pseudoBuckets = new Map<string, Map<string, Candidate>>();
    const customMediaBuckets = new Map<string, Map<string, Candidate>>();

    const applyCandidate = (map: Map<string, Candidate>, prop: string, cand: Candidate) => {
      const prev = map.get(prop);
      if (!prev) {
        map.set(prop, cand);
        return;
      }
      if (cand.important !== prev.important) {
        if (cand.important) map.set(prop, cand);
        return;
      }
      const specCmp = compareSpecificity(cand.specificity, prev.specificity);
      if (specCmp > 0 || (specCmp === 0 && cand.order >= prev.order)) {
        map.set(prop, cand);
      }
    };

    for (const entry of indexedRules) {
      if (!matchesSelector(desc, entry.parsed.baseSelector)) continue;
      for (const decl of entry.rule.declarations) {
        if (!SAFE_CSS_PROPERTIES.has(decl.property)) continue;
        const resolvedVal = resolveCssVariables(decl.value, cssAst.rootVariables);
        if (!isSafeValue(resolvedVal)) continue;

        const cand: Candidate = {
          value: resolvedVal,
          important: decl.important,
          specificity: entry.parsed.specificity,
          order: entry.rule.order
        };

        if (entry.parsed.pseudo) {
          let pMap = pseudoBuckets.get(entry.parsed.pseudo);
          if (!pMap) {
            pMap = new Map();
            pseudoBuckets.set(entry.parsed.pseudo, pMap);
          }
          applyCandidate(pMap, decl.property, cand);
        } else if (entry.media.target === "custom" && entry.media.combinedQuery) {
          let mMap = customMediaBuckets.get(entry.media.combinedQuery);
          if (!mMap) {
            mMap = new Map();
            customMediaBuckets.set(entry.media.combinedQuery, mMap);
          }
          applyCandidate(mMap, decl.property, cand);
        } else if (entry.media.target !== "custom") {
          applyCandidate(buckets[entry.media.target], decl.property, cand);
        }
      }
    }

    const toRecord = (map: Map<string, Candidate>): Record<string, string> => {
      const rec: Record<string, string> = {};
      for (const [k, v] of map.entries()) rec[k] = v.value;
      return rec;
    };

    const base = {
      ...toRecord(buckets.base),
      ...parseInlineStyle(getAttr(el, "style"), cssAst.rootVariables)
    };
    const desktop = toRecord(buckets.desktop);
    const tablet = toRecord(buckets.tablet);
    const mobile = toRecord(buckets.mobile);

    // Overlay observed computed styles from Playwright when available
    let hasObserved = false;
    const obsDesktop = findObservedStyle("desktop", desc);
    if (obsDesktop) {
      hasObserved = true;
      for (const [k, v] of Object.entries(obsDesktop)) {
        if (!(k in base)) base[k] = v;
      }
    }
    const obsTablet = findObservedStyle("tablet", desc);
    if (obsTablet) {
      hasObserved = true;
      for (const [k, v] of Object.entries(obsTablet)) {
        if (base[k] !== v && !(k in tablet)) tablet[k] = v;
      }
    }
    const obsMobile = findObservedStyle("mobile", desc);
    if (obsMobile) {
      hasObserved = true;
      for (const [k, v] of Object.entries(obsMobile)) {
        if (base[k] !== v && !(k in mobile)) mobile[k] = v;
      }
    }

    const pseudo: Record<string, Record<string, string>> = {};
    for (const [pKey, pMap] of pseudoBuckets.entries()) {
      const rec = toRecord(pMap);
      if (Object.keys(rec).length > 0) pseudo[pKey] = rec;
    }

    const mediaQueries: Array<{ query: string; styles: Record<string, string> }> = [];
    for (const [qKey, mMap] of customMediaBuckets.entries()) {
      const rec = toRecord(mMap);
      if (Object.keys(rec).length > 0) mediaQueries.push({ query: qKey, styles: rec });
    }

    return {
      hasObserved,
      styles: {
        base,
        ...(Object.keys(desktop).length > 0 ? { desktop } : {}),
        ...(Object.keys(tablet).length > 0 ? { tablet } : {}),
        ...(Object.keys(mobile).length > 0 ? { mobile } : {}),
        ...(Object.keys(pseudo).length > 0 ? { pseudo } : {}),
        ...(mediaQueries.length > 0 ? { mediaQueries } : {})
      }
    };
  }

  let idCounter = 0;
  let nodeCount = 0;
  let observedNodesCount = 0;
  let inferredNodesCount = 0;
  const usedIds = new Set<string>(["root"]);

  function nextId(preferred?: string): string {
    const clean = preferred?.replace(/[^a-zA-Z0-9_-]/g, "-");
    if (clean && !usedIds.has(clean)) {
      usedIds.add(clean);
      return clean;
    }
    let candidate = `di-${++idCounter}`;
    while (usedIds.has(candidate)) candidate = `di-${++idCounter}`;
    usedIds.add(candidate);
    return candidate;
  }

  function compileElement(node: HtmlNode, ancestors: ElementDescriptor[], depth: number): WebsiteNode | null {
    if (!isElement(node)) return null;
    const tag = node.tagName.toLowerCase();
    if (EXCLUDED_TAGS.has(tag)) return null;
    if (depth > 40 || ++nodeCount > 4000) {
      unsupportedFeatures.push({
        feature: "DOM depth/node budget exceeded during compilation",
        severity: "warning",
        location: tag
      });
      return null;
    }

    if (tag === "svg") {
      const id = nextId(getAttr(node, "id"));
      const svgMarkup = sanitizeSvgMarkup(serializeRawElement(node));
      return {
        id,
        type: "icon",
        tagName: "svg",
        name: "Inline SVG",
        props: {
          ...(getAttr(node, "id") ? { domId: getAttr(node, "id") } : {}),
          ...(getAttr(node, "class") ? { className: getAttr(node, "class") } : {}),
          ...(svgMarkup ? { svgMarkup } : {})
        },
        styles: { base: {} },
        source: { engine: "import", selector: "svg", originMode: "observed", confidence: 1 },
        children: []
      };
    }

    if (tag === "canvas") {
      const id = nextId(getAttr(node, "id"));
      unsupportedFeatures.push({
        feature: `Non-HTML vector/graphics element <${tag}>`,
        severity: "info",
        location: `#${id}`,
        fallback: "Preserved as opaque passthrough node."
      });
      return {
        id,
        type: "opaque",
        tagName: "div",
        name: `Preserved <${tag}>`,
        props: { text: `[Preserved <${tag}> graphic]` },
        styles: { base: {} },
        opaque: {
          engine: "import",
          originalTag: tag,
          unsupportedReason: `Preserved <${tag}> graphics element`
        },
        source: { engine: "import", selector: tag, originMode: "observed", confidence: 1 },
        children: []
      };
    }

    const attrs: Record<string, string> = {};
    for (const a of node.attrs) attrs[a.name.toLowerCase()] = a.value;
    const classes = (attrs.class ?? "").split(/\s+/).filter(Boolean);
    const descriptor: ElementDescriptor = {
      tagName: tag,
      id: attrs.id,
      classes,
      attributes: attrs,
      ancestors
    };

    const { styles, hasObserved } = resolveElementStyles(node, descriptor);
    if (hasObserved) observedNodesCount += 1;
    else inferredNodesCount += 1;

    const type: WebsiteNode["type"] = /^h[1-6]$/.test(tag)
      ? "heading"
      : ["p", "span", "strong", "em", "small", "b", "i", "u", "code", "pre", "blockquote", "label", "time", "mark", "sup", "sub", "abbr", "cite"].includes(tag)
        ? "text"
        : tag === "img"
          ? "image"
          : tag === "button"
            ? "button"
            : tag === "a"
              ? "link"
              : tag === "nav"
                ? "nav"
                : tag === "ul" || tag === "ol"
                  ? "list"
                  : tag === "li"
                    ? "listItem"
                    : tag === "form"
                      ? "form"
                      : tag === "input" || tag === "textarea" || tag === "select" || tag === "option"
                        ? "input"
                        : tag === "video"
                          ? "video"
                          : ["main", "section", "article", "header", "footer", "aside"].includes(tag)
                            ? "section"
                            : "container";

    const props: Record<string, unknown> = {};
    if (attrs.id) props.domId = attrs.id.slice(0, 120);
    if (classes.length > 0) props.className = classes.join(" ").slice(0, 400);
    const dataAttrs = collectDataAttributes(node);
    if (dataAttrs) props.dataAttrs = dataAttrs;
    if (attrs.title) props.title = attrs.title.slice(0, 200);
    if (attrs.target) props.target = attrs.target;

    const hasElementChildren = node.childNodes.some((child) => isElement(child) && !EXCLUDED_TAGS.has(child.tagName.toLowerCase()));
    const isVoidTag = type === "image" || (type === "input" && tag === "input") || tag === "br" || tag === "hr";

    if (type === "link" && attrs.href) props.href = safeUrl(attrs.href, true) ?? "#";
    if (type === "image") {
      const rawImgSrc = attrs.src || attrs["data-src"] || attrs["data-lazy-src"];
      if (rawImgSrc) props.src = safeUrl(rawImgSrc, true) ?? "";
      if (attrs.width && /^\d{1,5}$/.test(attrs.width)) props.width = attrs.width;
      if (attrs.height && /^\d{1,5}$/.test(attrs.height)) props.height = attrs.height;
    }
    if (type === "image" && attrs.alt) props.alt = attrs.alt.slice(0, 300);
    if (type === "video" && attrs.src) props.src = safeUrl(attrs.src, true) ?? "";
    if (attrs.placeholder) props.placeholder = attrs.placeholder.slice(0, 120);
    if (attrs.type && type === "input") props.type = attrs.type.slice(0, 40);

    let children: WebsiteNode[] = [];
    if (!isVoidTag) {
      if (!hasElementChildren) {
        const text = fullTextContent(node).slice(0, 2000);
        if (text) props.text = text;
      } else {
        // Preserve mixed text + element children in exact DOM order (e.g. <a><img/> Label</a>, <button><svg/> Menu</button>)
        const compiled: WebsiteNode[] = [];
        let onlyLeadingText = true;
        for (const child of node.childNodes) {
          if (isElement(child)) {
            onlyLeadingText = false;
            const cNode = compileElement(child, [...ancestors, descriptor], depth + 1);
            if (cNode) compiled.push(cNode);
          } else if ("value" in child) {
            const snippet = child.value.replace(/\s+/g, " ");
            if (snippet.trim()) {
              if (onlyLeadingText && compiled.length === 0 && !props.text) {
                props.text = snippet.replace(/^\s+/, "").slice(0, 1000);
              } else {
                compiled.push({
                  id: nextId(),
                  type: "text",
                  tagName: "span",
                  props: { text: snippet.slice(0, 1000) },
                  styles: { base: {} },
                  children: []
                });
              }
            }
          }
        }
        children = compiled;
      }
    }

    const id = nextId(attrs.id);
    return {
      id,
      type,
      tagName: tag,
      props,
      styles,
      accessibility: (attrs["aria-label"] || attrs.role || attrs.alt)
        ? {
            ...(attrs["aria-label"] ? { ariaLabel: attrs["aria-label"].slice(0, 300) } : {}),
            ...(attrs.role ? { role: attrs.role.slice(0, 80) } : {}),
            ...(attrs.alt ? { alt: attrs.alt.slice(0, 500) } : {})
          }
        : undefined,
      source: {
        engine: "import",
        selector: attrs.id ? `#${attrs.id}` : classes.length ? `${tag}.${classes[0]}` : tag,
        sourceId: attrs.id ?? id,
        originMode: hasObserved ? "observed" : "inferred",
        confidence: hasObserved ? 0.98 : 0.78
      },
      children
    };
  }

  const htmlElement = document.childNodes.find((n): n is HtmlElement => isElement(n) && n.tagName === "html");
  const bodyNodes = document.childNodes.flatMap((node) => {
    if (!isElement(node)) return [];
    if (node.tagName === "html") {
      return node.childNodes.flatMap((child) => (isElement(child) && child.tagName === "body" ? child.childNodes : []));
    }
    if (node.tagName === "body") return node.childNodes;
    return [];
  });

  const bodyElement = document.childNodes
    .flatMap((n) => (isElement(n) && n.tagName === "html" ? n.childNodes : [n]))
    .find((n): n is HtmlElement => isElement(n) && n.tagName === "body");

  const bodyDesc: ElementDescriptor = {
    tagName: "body",
    id: bodyElement ? getAttr(bodyElement, "id") : undefined,
    classes: bodyElement ? (getAttr(bodyElement, "class") ?? "").split(/\s+/).filter(Boolean) : [],
    attributes: {},
    ancestors: []
  };
  const bodyStyles = bodyElement ? resolveElementStyles(bodyElement, bodyDesc).styles : { base: {} };

  const compiledChildren = bodyNodes
    .map((child) => compileElement(child, [bodyDesc], 0))
    .filter((child): child is WebsiteNode => child !== null);

  if (!compiledChildren.length) {
    throw new Error("Design intelligence compiler found no supported DOM elements");
  }

  const rootProps: Record<string, unknown> = {
    ...(input.preserveOnlyInlineStyles ? { isDocumentBody: true } : {}),
    ...(htmlElement && getAttr(htmlElement, "class") ? { htmlClass: getAttr(htmlElement, "class") } : {}),
    ...(htmlElement ? (() => { const d = collectDataAttributes(htmlElement); return d ? { htmlDataAttrs: d } : {}; })() : {}),
    ...(bodyElement && getAttr(bodyElement, "class") ? { bodyClass: getAttr(bodyElement, "class"), className: getAttr(bodyElement, "class") } : {}),
    ...(bodyElement && getAttr(bodyElement, "id") ? { bodyId: getAttr(bodyElement, "id") } : {}),
    ...(bodyElement ? (() => { const d = collectDataAttributes(bodyElement); return d ? { dataAttrs: d } : {}; })() : {})
  };

  const root: WebsiteNode = {
    id: "root",
    type: "root",
    tagName: "main",
    props: rootProps,
    styles: bodyStyles,
    source: { engine: "import", selector: "body", originMode: observedNodesCount > 0 ? "observed" : "inferred" },
    children: compiledChildren
  };

  const tokenResult = extractDesignTokens(cssAst.rootVariables, [root], cssAst.rules);
  const components = detectReusableComponents([root]);

  const observedVsInferred: Array<{ aspect: string; mode: "observed" | "inferred"; confidence: number; note?: string }> = [
    {
      aspect: "design-tokens",
      mode: tokenResult.observedCount > 0 ? "observed" : "inferred",
      confidence: tokenResult.observedCount > 0 ? 1.0 : 0.75,
      note: `${tokenResult.observedCount} observed :root CSS variable(s), ${tokenResult.inferredCount} inferred style token(s)`
    },
    {
      aspect: "styles",
      mode: observedNodesCount > 0 ? "observed" : "inferred",
      confidence: observedNodesCount > 0 ? 0.96 : 0.8,
      note: `${observedNodesCount} node(s) backed by observed browser computed styles, ${inferredNodesCount} via static CSS cascade`
    }
  ];
  if (components.length > 0) {
    observedVsInferred.push({
      aspect: "reusable-components",
      mode: "inferred",
      confidence: 0.82,
      note: `Detected ${components.length} repeating component pattern(s)`
    });
  }

  const website = WebsiteIRSchema.parse({
    schemaVersion: "2.0",
    projectId: input.projectId,
    title: pageTitle,
    locale: "en-ZA",
    activePageId: "page-home",
    breakpoints: structuredClone(DEFAULT_BREAKPOINTS),
    tokens: tokenResult.tokens,
    pages: [
      {
        id: "page-home",
        slug: "home",
        route: "/",
        title: pageTitle,
        isHome: true,
        seo: { title: pageTitle },
        root
      }
    ],
    sharedLayouts: [],
    navigation: [{ id: "nav-home", label: "Home", pageId: "page-home", href: "/", target: "_self", order: 0 }],
    assets: [],
    motion: { reducedMotionPolicy: "respect", timelines: [] },
    components,
    integrations: [],
    provenance: {
      createdBy: input.sourceUrl ? "url-import" : "zip-import",
      sourceUrl: input.sourceUrl,
      capturedAt: new Date().toISOString(),
      observedVsInferred,
      unsupportedFeatures
    },
    root,
    revisions: []
  });

  const integrity = validateWebsiteIRIntegrity(website);
  if (!integrity.valid) {
    throw new Error(`Compiled IR failed integrity validation: ${integrity.errors.map((e) => e.message).join("; ")}`);
  }

  return {
    website,
    cssAst,
    tokenSummary: { observed: tokenResult.observedCount, inferred: tokenResult.inferredCount },
    componentsDetected: components.length,
    unsupportedFeatures
  };
}
