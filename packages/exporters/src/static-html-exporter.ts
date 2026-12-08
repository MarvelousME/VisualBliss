import {
  collectAllNodes,
  escapeHtml,
  renderPageCss,
  renderPageMarkup,
  type WebsiteIR,
  type WebsiteNode,
  type WebsitePage
} from "@visualbliss/shared";
import { compileMotionCss, compileMotionRuntimeJs } from "@visualbliss/motion";
import { createZipBuffer, sha256Hex, type ZipBundleFile } from "./zip-writer";

export interface ExportOptions {
  assetBinaries?: Record<string, Buffer>;
}

export interface ExportManifest {
  format: "html-zip" | "react" | "nextjs" | "wordpress";
  schemaVersion: string;
  projectId: string;
  title: string;
  generatedAt: string;
  pages: Array<{ id: string; route: string; outputPath: string }>;
  assets: Array<{ id: string; outputPath: string; sha256: string; byteLength: number }>;
  unsupportedFeatures: Array<{ feature: string; severity: string; location?: string; fallback?: string }>;
}

export interface ExportBundleResult {
  zip: Buffer;
  files: ZipBundleFile[];
  manifest: ExportManifest;
  filename: string;
}

export function collectExportUnsupportedFeatures(website: WebsiteIR) {
  const issues: ExportManifest["unsupportedFeatures"] = [
    ...(website.provenance?.unsupportedFeatures ?? [])
  ];
  for (const page of website.pages) {
    for (const node of collectAllNodes(page.root)) {
      if (node.type === "opaque") {
        issues.push({
          feature: `Opaque node "${node.id}" (${node.opaque?.originalTag ?? "custom"})`,
          severity: "warning",
          location: page.route,
          fallback: "Exported as safe placeholder container with data-vb-opaque-engine metadata."
        });
      }
    }
  }
  return issues;
}

export function buildInteractionsRuntimeJs(): string {
  return `(function(){
  function init(){
    document.querySelectorAll("[data-vb-interactions]").forEach(function(el){
      try {
        var list = JSON.parse(el.getAttribute("data-vb-interactions") || "[]");
        list.forEach(function(item){
          var evt = item.event === "hover" ? "mouseenter" : item.event;
          el.addEventListener(evt, function(e){
            if (item.action === "scrollTo" && item.targetId) {
              e.preventDefault();
              var target = document.querySelector('[data-vb-id="' + item.targetId + '"]');
              if (target && target.scrollIntoView) target.scrollIntoView({ behavior: "smooth" });
            } else if (item.action === "toggleVisibility" && item.targetId) {
              var t = document.querySelector('[data-vb-id="' + item.targetId + '"]');
              if (t) t.style.display = t.style.display === "none" ? "" : "none";
            } else if (item.action === "toggleClass" && item.targetId) {
              var tc = document.querySelector('[data-vb-id="' + item.targetId + '"]');
              if (tc) tc.classList.toggle("is-active");
            } else if (item.action === "navigate" && item.href) {
              window.location.href = item.href;
            }
          });
        });
      } catch (_e) {}
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();`;
}

export function safeSlug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "visualbliss-site";
}

export function pageToHtmlFilename(page: WebsitePage): string {
  if (page.isHome || page.route === "/") return "index.html";
  const clean = page.route.replace(/^\/+|\/+$/g, "");
  return `${clean}.html`;
}

export function rewriteLinksForStaticOffline(website: WebsiteIR, markup: string): string {
  let output = markup;
  for (const page of website.pages) {
    const file = pageToHtmlFilename(page);
    output = output.replaceAll(`href="${page.route}"`, `href="./${file}"`);
  }
  return output;
}

export function resolveBundledAssets(
  website: WebsiteIR,
  prefixDir: string,
  assetBinaries: Record<string, Buffer> = {}
): {
  files: ZipBundleFile[];
  manifestAssets: ExportManifest["assets"];
  urlMap: Map<string, string>;
} {
  const files: ZipBundleFile[] = [];
  const manifestAssets: ExportManifest["assets"] = [];
  const urlMap = new Map<string, string>();

  website.assets.forEach((asset, idx) => {
    const bin = assetBinaries[asset.id] ?? (asset.vaultAssetId ? assetBinaries[asset.vaultAssetId] : undefined);
    const ext = asset.filename?.match(/\.[a-z0-9]+$/i)?.[0]
      ?? (asset.mimeType === "image/png" ? ".png" : asset.mimeType === "image/jpeg" ? ".jpg" : asset.mimeType === "image/webp" ? ".webp" : ".bin");
    const safeName = `${safeSlug(asset.filename?.replace(/\.[^.]+$/, "") || `asset-${idx + 1}`)}${ext}`;
    const outPath = `${prefixDir}/${safeName}`;
    urlMap.set(asset.id, `./assets/${safeName}`);
    if (asset.localPath) urlMap.set(asset.localPath, `./assets/${safeName}`);
    if (asset.vaultAssetId) urlMap.set(`/api/assets/${asset.vaultAssetId}`, `./assets/${safeName}`);

    if (bin) {
      files.push({ path: outPath, content: bin });
      manifestAssets.push({
        id: asset.id,
        outputPath: outPath,
        sha256: sha256Hex(bin),
        byteLength: bin.byteLength
      });
    }
  });

  return { files, manifestAssets, urlMap };
}

export function buildAllPagesCss(website: WebsiteIR): string {
  const pageCssBlocks = website.pages.map((p) => renderPageCss(website, p.id)).filter(Boolean);
  const motionCss = compileMotionCss(website.motion);
  return [...pageCssBlocks, motionCss].filter(Boolean).join("\n\n");
}

export function exportStaticHtmlBundle(website: WebsiteIR, options?: ExportOptions): ExportBundleResult {
  const files: ZipBundleFile[] = [];
  const bundled = resolveBundledAssets(website, "assets", options?.assetBinaries);
  files.push(...bundled.files);

  const combinedCss = buildAllPagesCss(website);
  files.push({ path: "assets/styles.css", content: combinedCss || "/* VisualBliss styles */\n" });
  files.push({ path: "assets/motion.js", content: compileMotionRuntimeJs(website.motion) });
  files.push({ path: "assets/interactions.js", content: buildInteractionsRuntimeJs() });

  const manifestPages: ExportManifest["pages"] = [];

  for (const page of website.pages) {
    const outFile = pageToHtmlFilename(page);
    let markup = renderPageMarkup(website, page.id, { inlineBaseStyles: false });
    markup = rewriteLinksForStaticOffline(website, markup);
    for (const [orig, rewritten] of bundled.urlMap.entries()) {
      markup = markup.replaceAll(`src="${orig}"`, `src="${rewritten}"`);
    }

    const seoTitle = page.seo.title || page.title || website.title;
    const metaDesc = page.seo.description
      ? `<meta name="description" content="${escapeHtml(page.seo.description)}">`
      : "";
    const html = [
      `<!doctype html>`,
      `<html lang="${escapeHtml(website.locale)}">`,
      `<head>`,
      `  <meta charset="utf-8">`,
      `  <meta name="viewport" content="width=device-width, initial-scale=1">`,
      `  <meta http-equiv="Content-Security-Policy" content="default-src 'self' file:; img-src 'self' file: https: data:; media-src 'self' file: https:; style-src 'self' file: 'unsafe-inline'; font-src 'self' file: https: data:; script-src 'self' file:">`,
      metaDesc ? `  ${metaDesc}` : "",
      `  <title>${escapeHtml(seoTitle)}</title>`,
      `  <link rel="stylesheet" href="./assets/styles.css">`,
      `</head>`,
      `<body>`,
      markup,
      `<script src="./assets/motion.js" defer></script>`,
      `<script src="./assets/interactions.js" defer></script>`,
      `</body>`,
      `</html>`
    ].filter(Boolean).join("\n");

    files.push({ path: outFile, content: html });
    manifestPages.push({ id: page.id, route: page.route, outputPath: outFile });
  }

  const manifest: ExportManifest = {
    format: "html-zip",
    schemaVersion: website.schemaVersion,
    projectId: website.projectId,
    title: website.title,
    generatedAt: new Date().toISOString(),
    pages: manifestPages,
    assets: bundled.manifestAssets,
    unsupportedFeatures: collectExportUnsupportedFeatures(website)
  };
  files.push({ path: "manifest.json", content: JSON.stringify(manifest, null, 2) + "\n" });

  return {
    zip: createZipBuffer(files),
    files,
    manifest,
    filename: `${safeSlug(website.title)}-static.zip`
  };
}

export function nodeToJsx(node: WebsiteNode, indent = 4): string {
  if (node.hidden) return "";
  const pad = " ".repeat(indent);
  const tagMap: Record<WebsiteNode["type"], string> = {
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

  let tag = tagMap[node.type] ?? "div";
  const reqTag = node.tagName?.toLowerCase();
  if (node.type === "heading" && reqTag && /^h[1-6]$/.test(reqTag)) tag = reqTag;
  if (node.type === "section" && reqTag && ["section", "header", "footer", "article", "aside"].includes(reqTag)) tag = reqTag;
  if (node.type === "button" && reqTag === "a") tag = "a";

  const attrs: string[] = [`data-vb-id=${JSON.stringify(node.id)}`];
  const ariaLabel = node.accessibility?.ariaLabel ?? (typeof node.props["aria-label"] === "string" ? node.props["aria-label"] : undefined);
  if (ariaLabel) attrs.push(`aria-label=${JSON.stringify(ariaLabel)}`);
  if (node.accessibility?.role) attrs.push(`role=${JSON.stringify(node.accessibility.role)}`);
  if (typeof node.accessibility?.tabIndex === "number") attrs.push(`tabIndex={${node.accessibility.tabIndex}}`);

  if (node.type === "link" || (node.type === "button" && tag === "a")) {
    const href = typeof node.props.href === "string" && !/^javascript:/i.test(node.props.href) ? node.props.href : "#";
    attrs.push(`href=${JSON.stringify(href)}`);
  }
  if (node.type === "button" && tag === "button") {
    attrs.push(`type="button"`);
  }
  if (node.type === "image") {
    const src = typeof node.props.src === "string" && !/^javascript:/i.test(node.props.src) ? node.props.src : "";
    const alt = node.accessibility?.alt ?? (typeof node.props.alt === "string" ? node.props.alt : "");
    attrs.push(`src=${JSON.stringify(src)}`);
    attrs.push(`alt=${JSON.stringify(alt)}`);
    return `${pad}<img ${attrs.join(" ")} />`;
  }
  if (node.type === "input") {
    const placeholder = typeof node.props.placeholder === "string" ? node.props.placeholder : "";
    attrs.push(`placeholder=${JSON.stringify(placeholder)}`);
    return `${pad}<input ${attrs.join(" ")} />`;
  }
  if (node.type === "video") {
    const src = typeof node.props.src === "string" ? node.props.src : "";
    attrs.push(`src=${JSON.stringify(src)}`, "controls");
  }
  if (node.type === "opaque") {
    attrs.push(`data-vb-opaque-engine=${JSON.stringify(node.opaque?.engine ?? "unknown")}`);
    const label = typeof node.props.text === "string" ? node.props.text : `Preserved ${node.opaque?.originalTag ?? "node"}`;
    return `${pad}<div ${attrs.join(" ")}>{${JSON.stringify(label)}}</div>`;
  }

  const text = typeof node.props.text === "string" && node.props.text ? `{${JSON.stringify(node.props.text)}}` : "";
  const childrenJsx = node.children.map((c) => nodeToJsx(c, indent + 2)).filter(Boolean);

  if (!childrenJsx.length) {
    return `${pad}<${tag} ${attrs.join(" ")}>${text}</${tag}>`;
  }
  return [
    `${pad}<${tag} ${attrs.join(" ")}>`,
    text ? `${" ".repeat(indent + 2)}${text}` : "",
    ...childrenJsx,
    `${pad}</${tag}>`
  ].filter(Boolean).join("\n");
}
