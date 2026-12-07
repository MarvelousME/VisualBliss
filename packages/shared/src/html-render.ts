import { WebsiteIRSchema, type WebsiteNode } from "./website-ir";

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character] ?? character);
}

const tags: Record<WebsiteNode["type"], string> = {
  root: "main",
  section: "section",
  container: "div",
  text: "p",
  heading: "h2",
  image: "img",
  button: "button",
  link: "a",
  video: "video",
  form: "form"
};

function safeUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  const url = value.trim();
  if (!url || /[\u0000-\u0020\\]/.test(url)) return "";
  if (/^(?:https?:\/\/|mailto:|tel:)/i.test(url)) return url;
  if (/^(?:\/(?!\/)|#|\.\.?\/)/.test(url)) return url;
  return "";
}

function styleText(node: WebsiteNode): string {
  return Object.entries(node.styles.base ?? {})
    .filter(([property, value]) => /^[a-zA-Z][a-zA-Z0-9-]*$/.test(property)
      && !/[\u0000-\u001f]/.test(value)
      && !/\b(?:url|expression|behavior|import)\s*\(/i.test(value))
    .map(([property, value]) => `${property}:${value}`)
    .join(";");
}

function renderNode(node: WebsiteNode): string {
  const tag = tags[node.type];
  const attributes: string[] = [];
  const styles = styleText(node);
  if (styles) attributes.push(`style="${escapeHtml(styles)}"`);
  const ariaLabel = node.props["aria-label"];
  if (typeof ariaLabel === "string") attributes.push(`aria-label="${escapeHtml(ariaLabel)}"`);
  for (const key of ["title", "alt", "name", "placeholder"] as const) {
    const value = node.props[key];
    if (typeof value === "string" && (key !== "alt" || node.type === "image")) {
      attributes.push(`${key}="${escapeHtml(value)}"`);
    }
  }
  if (node.type === "link" || (node.type === "button" && node.tagName === "a")) {
    const href = safeUrl(node.props.href);
    if (href) attributes.push(`href="${escapeHtml(href)}"`);
  }
  if (node.type === "image" || node.type === "video") {
    const src = safeUrl(node.props.src);
    if (src) attributes.push(`src="${escapeHtml(src)}"`);
  }
  if (node.type === "image") return `<img ${attributes.join(" ")}>`;
  const text = typeof node.props.text === "string" ? escapeHtml(node.props.text) : "";
  const children = node.children.map(renderNode).join("");
  const content = node.type === "button" && !children ? text || "Button" : `${text}${children}`;
  if (node.type === "video") attributes.push("controls");
  return `<${tag}${attributes.length ? ` ${attributes.join(" ")}` : ""}>${content}</${tag}>`;
}

export function renderWebsiteMarkup(websiteInput: unknown): string {
  const website = WebsiteIRSchema.parse(websiteInput);
  return renderNode(website.root);
}

export function renderWebsiteHtml(websiteInput: unknown): string {
  const website = WebsiteIRSchema.parse(websiteInput);
  return `<!doctype html><html lang="${escapeHtml(website.locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; media-src https:; style-src 'unsafe-inline'; font-src https: data:"><title>${escapeHtml(website.title)}</title></head><body>${renderNode(website.root)}</body></html>`;
}
