import {
  WebsiteIRSchema,
  collectAllNodes,
  getActivePage,
  type WebsiteIR,
  type WebsiteNode,
  type WebsitePage
} from "./website-ir";

export function escapeHtml(value: unknown): string {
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
  form: "form",
  input: "input",
  nav: "nav",
  list: "ul",
  listItem: "li",
  icon: "span",
  embed: "div",
  componentInstance: "div",
  opaque: "div"
};

const safeHeadingTags = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
const safeSectionTags = new Set(["section", "header", "footer", "article", "aside"]);
const safeListTags = new Set(["ul", "ol"]);
const safeInputTags = new Set(["input", "textarea", "select"]);

function resolveTag(node: WebsiteNode): string {
  const requested = node.tagName?.toLowerCase();
  if (node.type === "heading" && requested && safeHeadingTags.has(requested)) return requested;
  if (node.type === "section" && requested && safeSectionTags.has(requested)) return requested;
  if (node.type === "list" && requested && safeListTags.has(requested)) return requested;
  if (node.type === "input" && requested && safeInputTags.has(requested)) return requested;
  if (node.type === "button" && requested === "a") return "a";
  return tags[node.type] ?? "div";
}

function safeUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  const url = value.trim();
  if (!url || /[\u0000-\u0020\\]/.test(url)) return "";
  if (/^(?:https?:\/\/|mailto:|tel:)/i.test(url)) return url;
  if (/^(?:\/(?!\/)|#|\.\.?\/)/.test(url)) return url;
  if (/^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*(?:[?#][^\s]*)?$/.test(url)) return url;
  return "";
}

function toKebabCase(property: string): string {
  if (property.startsWith("--")) return property;
  return property.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
}

function isSafeCssDecl(property: string, value: string): boolean {
  return /^(?:--[a-zA-Z0-9_-]+|[a-zA-Z][a-zA-Z0-9-]*)$/.test(property)
    && value.length <= 500
    && !/[\u0000-\u001f]/.test(value)
    && !/\b(?:url|expression|behavior|import)\s*\(/i.test(value)
    && !/javascript:/i.test(value);
}

function styleMapToCss(map: Record<string, string> | undefined): string {
  if (!map) return "";
  return Object.entries(map)
    .filter(([property, value]) => isSafeCssDecl(property, value))
    .map(([property, value]) => `${toKebabCase(property)}:${value}`)
    .join(";");
}

function sanitizeCssSelectorId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function renderStylesheet(website: WebsiteIR, page: WebsitePage): string {
  const rules: string[] = [];

  // Design tokens -> CSS custom properties
  if (website.tokens.length > 0) {
    const vars = website.tokens
      .filter((t) => isSafeCssDecl(t.cssVar ?? `--vb-${t.name}`, t.value))
      .map((t) => `${t.cssVar ?? `--vb-${t.name.replace(/[^a-zA-Z0-9_-]/g, "-")}`}:${t.value}`)
      .join(";");
    if (vars) rules.push(`:root{${vars}}`);
  }

  const layout = page.layoutId ? website.sharedLayouts.find((l) => l.id === page.layoutId) : undefined;
  const nodes: WebsiteNode[] = [
    ...(layout?.header ? collectAllNodes(layout.header) : []),
    ...collectAllNodes(page.root),
    ...(layout?.footer ? collectAllNodes(layout.footer) : [])
  ];

  const baseRules: string[] = [];
  const desktopRules: string[] = [];
  const tabletRules: string[] = [];
  const mobileRules: string[] = [];
  const customMediaRules: string[] = [];

  for (const node of nodes) {
    const sel = `[data-vb-id="${sanitizeCssSelectorId(node.id)}"]`;
    if (node.styles.base) {
      const css = styleMapToCss(node.styles.base);
      if (css) baseRules.push(`${sel}{${css}}`);
    }
    if (node.styles.desktop) {
      const css = styleMapToCss(node.styles.desktop);
      if (css) desktopRules.push(`${sel}{${css}}`);
    }
    if (node.styles.tablet) {
      const css = styleMapToCss(node.styles.tablet);
      if (css) tabletRules.push(`${sel}{${css}}`);
    }
    if (node.styles.mobile) {
      const css = styleMapToCss(node.styles.mobile);
      if (css) mobileRules.push(`${sel}{${css}}`);
    }
    if (node.styles.pseudo) {
      for (const [pseudo, map] of Object.entries(node.styles.pseudo)) {
        if (!/^::?[a-zA-Z-]+$/.test(pseudo)) continue;
        const css = styleMapToCss(map);
        if (css) rules.push(`${sel}${pseudo}{${css}}`);
      }
    }
    if (node.styles.mediaQueries) {
      for (const mq of node.styles.mediaQueries) {
        if (!/^[a-zA-Z0-9\s():.,-]+$/.test(mq.query)) continue;
        const css = styleMapToCss(mq.styles);
        if (css) customMediaRules.push(`@media ${mq.query}{${sel}{${css}}}`);
      }
    }
  }

  if (baseRules.length) rules.unshift(...baseRules);
  if (desktopRules.length) rules.push(`@media (min-width:1025px){${desktopRules.join("")}}`);
  if (tabletRules.length) rules.push(`@media (max-width:1024px){${tabletRules.join("")}}`);
  if (mobileRules.length) rules.push(`@media (max-width:640px){${mobileRules.join("")}}`);
  rules.push(...customMediaRules);

  // Motion keyframes CSS (with prefers-reduced-motion compliance)
  const pageTimelines = website.motion.timelines.filter((tl) => !tl.pageId || tl.pageId === page.id);
  for (const tl of pageTimelines) {
    const kfName = `vb-kf-${sanitizeCssSelectorId(tl.id)}`;
    const frames = [...tl.keyframes]
      .sort((a, b) => a.offset - b.offset)
      .map((kf) => {
        const pct = `${Math.round(kf.offset * 100)}%`;
        const decls = Object.entries(kf.properties)
          .filter(([k, v]) => isSafeCssDecl(k, String(v)))
          .map(([k, v]) => `${toKebabCase(k)}:${String(v)}`)
          .join(";");
        return `${pct}{${decls}}`;
      })
      .join("");
    if (frames) {
      rules.push(`@keyframes ${kfName}{${frames}}`);
      if (tl.trigger.type === "load") {
        const iter = tl.iterations === -1 ? "infinite" : String(tl.iterations);
        rules.push(
          `[data-vb-id="${sanitizeCssSelectorId(tl.targetNodeId)}"]{animation:${kfName} ${tl.durationMs}ms ease ${tl.delayMs}ms ${iter} both}`
        );
      }
    }
  }

  if (website.motion.reducedMotionPolicy !== "disable" && pageTimelines.length > 0) {
    rules.push(`@media (prefers-reduced-motion:reduce){*{animation-duration:0.01ms!important;animation-iteration-count:1!important;transition-duration:0.01ms!important;scroll-behavior:auto!important}}`);
  }

  return rules.join("\n");
}

function renderNode(node: WebsiteNode, website: WebsiteIR, inlineBaseStyles: boolean): string {
  if (node.hidden) return "";

  const tag = resolveTag(node);
  const attributes: string[] = [`data-vb-id="${escapeHtml(sanitizeCssSelectorId(node.id))}"`];
  if (inlineBaseStyles) {
    const styles = styleMapToCss(node.styles.base);
    if (styles) attributes.push(`style="${escapeHtml(styles)}"`);
  }

  const ariaLabel = node.accessibility?.ariaLabel ?? node.props["aria-label"];
  if (typeof ariaLabel === "string" && ariaLabel) attributes.push(`aria-label="${escapeHtml(ariaLabel)}"`);
  const role = node.accessibility?.role ?? node.props.role;
  if (typeof role === "string" && role) attributes.push(`role="${escapeHtml(role)}"`);
  if (node.accessibility?.ariaDescribedBy) {
    attributes.push(`aria-describedby="${escapeHtml(node.accessibility.ariaDescribedBy)}"`);
  }
  if (typeof node.accessibility?.tabIndex === "number") {
    attributes.push(`tabindex="${node.accessibility.tabIndex}"`);
  }

  if (node.type === "opaque") {
    attributes.push(`data-vb-opaque-engine="${escapeHtml(node.opaque?.engine ?? "unknown")}"`);
    const label = node.opaque?.originalTag ? `Preserved ${node.opaque.originalTag}` : "Preserved element";
    return `<div ${attributes.join(" ")}>${escapeHtml(typeof node.props.text === "string" ? node.props.text : label)}</div>`;
  }

  for (const key of ["title", "alt", "name", "placeholder"] as const) {
    const value = key === "alt" ? (node.accessibility?.alt ?? node.props.alt) : node.props[key];
    if (typeof value === "string" && (key !== "alt" || node.type === "image")) {
      attributes.push(`${key}="${escapeHtml(value)}"`);
    }
  }

  if (node.type === "link" || (node.type === "button" && tag === "a")) {
    const href = safeUrl(node.props.href);
    if (href) attributes.push(`href="${escapeHtml(href)}"`);
    const target = node.props.target;
    if (target === "_blank") attributes.push(`target="_blank" rel="noopener noreferrer"`);
  }

  if (node.type === "image" || node.type === "video") {
    let rawSrc = node.props.src;
    if (!rawSrc && node.assetRefId) {
      const asset = website.assets.find((a) => a.id === node.assetRefId);
      rawSrc = asset?.localPath ?? (asset?.vaultAssetId ? `/api/assets/${asset.vaultAssetId}` : asset?.originalUrl);
    }
    const src = safeUrl(rawSrc);
    if (src) attributes.push(`src="${escapeHtml(src)}"`);
  }

  if (node.interactions && node.interactions.length > 0) {
    attributes.push(`data-vb-interactions="${escapeHtml(JSON.stringify(node.interactions))}"`);
  }

  if (node.type === "image") return `<img ${attributes.join(" ")}>`;
  if (node.type === "input" && tag === "input") {
    const inputType = typeof node.props.type === "string" && ["text", "email", "tel", "url", "number", "password", "search", "checkbox", "radio", "date"].includes(node.props.type)
      ? node.props.type
      : "text";
    attributes.push(`type="${inputType}"`);
    return `<input ${attributes.join(" ")}>`;
  }

  const text = typeof node.props.text === "string" ? escapeHtml(node.props.text) : "";
  const children = node.children.map((child) => renderNode(child, website, inlineBaseStyles)).join("");
  const content = node.type === "button" && !children ? text || "Button" : `${text}${children}`;
  if (node.type === "video") attributes.push("controls");
  return `<${tag}${attributes.length ? ` ${attributes.join(" ")}` : ""}>${content}</${tag}>`;
}

export function renderPageMarkup(websiteInput: unknown, pageId?: string, options?: { inlineBaseStyles?: boolean }): string {
  const website = WebsiteIRSchema.parse(websiteInput);
  const page = pageId ? website.pages.find((p) => p.id === pageId) ?? getActivePage(website) : getActivePage(website);
  const layout = page.layoutId ? website.sharedLayouts.find((l) => l.id === page.layoutId) : undefined;
  const inline = options?.inlineBaseStyles ?? true;

  const headerHtml = layout?.header ? renderNode(layout.header, website, inline) : "";
  const mainHtml = renderNode(page.root, website, inline);
  const footerHtml = layout?.footer ? renderNode(layout.footer, website, inline) : "";

  return `${headerHtml}${mainHtml}${footerHtml}`;
}

export function renderWebsiteMarkup(websiteInput: unknown): string {
  return renderPageMarkup(websiteInput);
}

export function renderPageCss(websiteInput: unknown, pageId?: string): string {
  const website = WebsiteIRSchema.parse(websiteInput);
  const page = pageId ? website.pages.find((p) => p.id === pageId) ?? getActivePage(website) : getActivePage(website);
  return renderStylesheet(website, page);
}

export function renderPageHtml(websiteInput: unknown, pageId?: string): string {
  const website = WebsiteIRSchema.parse(websiteInput);
  const page = pageId ? website.pages.find((p) => p.id === pageId) ?? getActivePage(website) : getActivePage(website);
  const css = renderStylesheet(website, page);
  const seoTitle = page.seo.title || page.title || website.title;
  const metaTags: string[] = [
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' https: data:; media-src 'self' https:; style-src 'unsafe-inline'; font-src 'self' https: data:">`
  ];
  if (page.seo.description) metaTags.push(`<meta name="description" content="${escapeHtml(page.seo.description)}">`);
  if (page.seo.ogTitle) metaTags.push(`<meta property="og:title" content="${escapeHtml(page.seo.ogTitle)}">`);
  if (page.seo.ogDescription) metaTags.push(`<meta property="og:description" content="${escapeHtml(page.seo.ogDescription)}">`);
  if (page.seo.canonicalUrl && safeUrl(page.seo.canonicalUrl)) {
    metaTags.push(`<link rel="canonical" href="${escapeHtml(safeUrl(page.seo.canonicalUrl))}">`);
  }
  if (page.seo.noIndex) metaTags.push(`<meta name="robots" content="noindex, nofollow">`);
  const styleBlock = css ? `<style>${css}</style>` : "";

  return `<!doctype html><html lang="${escapeHtml(website.locale)}"><head>${metaTags.join("")}<title>${escapeHtml(seoTitle)}</title>${styleBlock}</head><body>${renderPageMarkup(website, page.id, { inlineBaseStyles: false })}</body></html>`;
}

export function renderWebsiteHtml(websiteInput: unknown): string {
  return renderPageHtml(websiteInput);
}
