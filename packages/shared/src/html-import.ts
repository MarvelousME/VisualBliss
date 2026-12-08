import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { WebsiteIRSchema } from "./website-ir";

type HtmlNode = DefaultTreeAdapterTypes.Node;
type HtmlElement = DefaultTreeAdapterTypes.Element;

const excludedTags = new Set(["script", "style", "iframe", "object", "embed", "svg", "canvas", "noscript", "template"]);
const safeStyleProperties = new Set([
  "display", "grid-template-columns", "gap", "padding", "margin", "color", "background-color", "font-size",
  "font-weight", "line-height", "text-align", "width", "max-width", "height", "border-radius", "border"
]);

function isElement(node: HtmlNode): node is HtmlElement {
  return "tagName" in node && "attrs" in node && "childNodes" in node;
}

function getAttribute(element: HtmlElement, name: string): string | undefined {
  return element.attrs.find((attribute) => attribute.name === name)?.value;
}

function textContent(node: HtmlNode): string {
  if ("value" in node) return node.value;
  if (!("childNodes" in node)) return "";
  return node.childNodes.map(textContent).join("").replace(/\s+/g, " ").trim();
}

function safeUrl(value: string, allowExternal: boolean): string | undefined {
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

function safeStyles(element: HtmlElement): Record<string, string> {
  const style = getAttribute(element, "style");
  if (!style) return {};
  const result: Record<string, string> = {};
  for (const declaration of style.split(";")) {
    const colon = declaration.indexOf(":");
    if (colon < 1) continue;
    const property = declaration.slice(0, colon).trim().toLowerCase();
    const value = declaration.slice(colon + 1).trim();
    if (safeStyleProperties.has(property) && value.length <= 100 && /^[#(),.%\w\s/+*-]+$/.test(value)) result[property] = value;
  }
  return result;
}

export function htmlToWebsite(html: string, projectId: string, fallbackTitle = "Imported website") {
  if (html.length > 5 * 1024 * 1024) throw new Error("HTML document exceeds the 5 MB parsing limit");
  const document = parse(html, { scriptingEnabled: false });
  let title = fallbackTitle;
  let id = 0;
  let nodeCount = 0;

  function findTitle(node: HtmlNode): string | undefined {
    if (isElement(node) && node.tagName === "title") return textContent(node);
    if (!("childNodes" in node)) return undefined;
    for (const child of node.childNodes) {
      const found = findTitle(child);
      if (found) return found;
    }
    return undefined;
  }

  function convert(node: HtmlNode, depth: number): Record<string, unknown> | null {
    if (!isElement(node) || excludedTags.has(node.tagName)) return null;
    if (depth > 24 || ++nodeCount > 1000) throw new Error("Imported HTML exceeds structural limits");
    const tag = node.tagName.toLowerCase();
    const content = textContent(node).slice(0, 2000);
    if (["head", "meta", "link", "title", "base"].includes(tag)) return null;

    const type = /^h[1-6]$/.test(tag) ? "heading" : tag === "p" || tag === "span" || tag === "blockquote" ? "text" :
      tag === "img" ? "image" : tag === "button" ? "button" : tag === "a" ? "link" :
      ["main", "section", "article", "header", "footer", "nav"].includes(tag) ? "section" : "container";
    const safeTag = ["main", "section", "article", "header", "footer", "nav", "h1", "h2", "h3", "h4", "h5", "h6", "p", "span", "blockquote", "img", "button", "a", "div", "ul", "ol", "li"].includes(tag)
      ? tag
      : type === "section" ? "section" : type === "heading" ? "h2" : type === "text" ? "p" : "div";
    const props: Record<string, unknown> = {};
    if (["heading", "text", "button", "link"].includes(type)) props.text = content;
    const href = getAttribute(node, "href");
    if (type === "link" && href) props.href = safeUrl(href, true) ?? "#";
    const src = getAttribute(node, "src");
    if (type === "image" && src) props.src = safeUrl(src, false) ?? "";
    const alt = getAttribute(node, "alt");
    if (type === "image" && alt) props.alt = alt.slice(0, 300);
    for (const attribute of ["aria-label", "role", "placeholder", "type"]) {
      const value = getAttribute(node, attribute);
      if (value) props[attribute] = value.slice(0, 120);
    }

    const children = ["heading", "text", "button", "link", "image"].includes(type)
      ? []
      : node.childNodes.map((child) => convert(child, depth + 1)).filter((child): child is Record<string, unknown> => child !== null);
    return {
      id: `import-${++id}`,
      type,
      tagName: safeTag,
      props,
      styles: { base: safeStyles(node) },
      source: { engine: "import", selector: tag },
      children
    };
  }

  const body = document.childNodes.flatMap((node) => {
    if (!isElement(node)) return [];
    if (node.tagName === "html") return node.childNodes.flatMap((child) => isElement(child) && child.tagName === "body" ? child.childNodes : []);
    if (node.tagName === "body") return node.childNodes;
    return [];
  });
  title = findTitle(document)?.trim().slice(0, 100) || title;
  const children = body.flatMap((node) => {
    const converted = convert(node, 0);
    return converted ? [converted] : [];
  });
  if (!children.length) throw new Error("No supported HTML elements were found to import");
  return WebsiteIRSchema.parse({
    schemaVersion: "1.0",
    projectId,
    title,
    locale: "en-ZA",
    tokens: [],
    root: { id: "root", type: "root", tagName: "main", props: {}, styles: {}, children },
    revisions: []
  });
}
