import { createHash } from "node:crypto";
import path from "node:path";
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { Prisma } from "@prisma/client";
import {
  sanitizeImportedCss,
  type AssetReference,
  type WebsiteIR,
  type WebsiteNode
} from "@visualbliss/shared";
import {
  compileDesignIntelligence,
  type ObservedViewportStyle
} from "@visualbliss/design-intelligence";
import type { Principal } from "./auth";
import { getAssetStorage, type AssetStorageAdapter } from "./asset-storage";
import { prisma } from "./prisma";
import { appendToProject, createProject } from "./project-service";
import { fetchPublicUrl, validateSourceUrl } from "./safe-crawl";

type HtmlNode = DefaultTreeAdapterTypes.Node;
type HtmlElement = DefaultTreeAdapterTypes.Element;

export interface UrlAssetFetchResult {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
  url: URL;
}

export type UrlAssetFetcher = (url: URL, maxBytes?: number) => Promise<UrlAssetFetchResult>;

export interface DeepUrlImportInput {
  pageUrl: URL;
  html: string;
  extraStylesheets?: string[];
  observedViewports?: Partial<Record<"desktop" | "tablet" | "mobile", ObservedViewportStyle[]>>;
  fallbackTitle?: string;
  appendToProjectId?: string;
  maxAssets?: number;
  maxAssetBytes?: number;
  maxTotalBytes?: number;
  fetcher?: UrlAssetFetcher;
  storage?: AssetStorageAdapter;
}

export interface DeepUrlImportSummary {
  totalAssetsCopied: number;
  byKind: Record<string, number>;
  stylesheetsCount: number;
  inlineStylesCount: number;
  scriptsCount: number;
  inlineScriptsCount: number;
  designTokensCount: number;
  componentsCount: number;
  failedAssets: Array<{ url: string; reason: string }>;
}

export interface DeepUrlImportResult {
  projectId: string;
  website: WebsiteIR;
  summary: DeepUrlImportSummary;
}

function isElement(node: HtmlNode): node is HtmlElement {
  return "tagName" in node && "attrs" in node && "childNodes" in node;
}

function getAttr(el: HtmlElement, name: string): string | undefined {
  return el.attrs.find((a) => a.name.toLowerCase() === name.toLowerCase())?.value;
}

function fullText(node: HtmlNode): string {
  if ("value" in node) return node.value;
  if (!("childNodes" in node)) return "";
  return node.childNodes.map(fullText).join("");
}

function serializeSvg(el: HtmlElement): string {
  const attrs = el.attrs.map((a) => `${a.name}="${a.value.replace(/"/g, "&quot;")}"`).join(" ");
  const inner = el.childNodes
    .map((child) => {
      if ("value" in child) return child.value;
      if (isElement(child)) return serializeSvg(child);
      return "";
    })
    .join("");
  return `<${el.tagName}${attrs ? ` ${attrs}` : ""}>${inner}</${el.tagName}>`;
}

function inferMimeFromUrl(urlStr: string, fallback = "application/octet-stream"): string {
  const clean = urlStr.split(/[?#]/)[0].toLowerCase();
  const ext = path.extname(clean);
  const map: Record<string, string> = {
    ".css": "text/css",
    ".js": "application/javascript",
    ".mjs": "application/javascript",
    ".cjs": "application/javascript",
    ".json": "application/json",
    ".webmanifest": "application/manifest+json",
    ".xml": "application/xml",
    ".txt": "text/plain",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".eot": "application/vnd.ms-fontobject",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".ogv": "video/ogg",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".pdf": "application/pdf"
  };
  return map[ext] ?? fallback;
}

function classifyAssetKind(mimeType: string, filename: string): AssetReference["kind"] {
  const mime = mimeType.toLowerCase();
  const ext = path.extname(filename.toLowerCase());
  if (mime.includes("text/css") || ext === ".css") return "stylesheet";
  if (mime.includes("javascript") || mime.includes("ecmascript") || ext === ".js" || ext === ".mjs") return "script";
  if (mime === "image/svg+xml" || ext === ".svg") return "svg";
  if (mime.startsWith("image/") || [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico"].includes(ext)) return "image";
  if (mime.startsWith("font/") || mime.includes("fontobject") || [".woff2", ".woff", ".ttf", ".otf", ".eot"].includes(ext)) return "font";
  if (mime.startsWith("video/") || [".mp4", ".webm", ".ogv"].includes(ext)) return "video";
  if (mime.startsWith("audio/") || [".mp3", ".wav", ".ogg"].includes(ext)) return "audio";
  if (mime === "application/pdf" || mime.includes("json") || mime.includes("xml") || mime.startsWith("text/")) return "document";
  return "other";
}

function safeFilenameFromUrl(url: URL, mimeType: string, index: number): string {
  const rawBase = path.basename(url.pathname) || `asset-${index}`;
  const cleaned = rawBase.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 140);
  if (cleaned && path.extname(cleaned)) return cleaned;
  const extByMime: Record<string, string> = {
    "text/css": ".css",
    "application/javascript": ".js",
    "text/javascript": ".js",
    "application/json": ".json",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/svg+xml": ".svg",
    "image/x-icon": ".ico",
    "font/woff2": ".woff2",
    "font/woff": ".woff",
    "font/ttf": ".ttf",
    "video/mp4": ".mp4",
    "application/pdf": ".pdf"
  };
  const ext = extByMime[mimeType.split(";")[0].trim().toLowerCase()] ?? "";
  return `${cleaned || `asset-${index}`}${ext}`;
}

function resolveCandidateUrl(raw: string | undefined, base: URL): URL | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("#") || /^(?:data|javascript|mailto|tel|vbscript|blob):/i.test(trimmed)) {
    return null;
  }
  try {
    const resolved = new URL(trimmed, base);
    if (!["http:", "https:"].includes(resolved.protocol)) return null;
    return resolved;
  } catch {
    return null;
  }
}

function parseSrcsetUrls(srcset: string | undefined): string[] {
  if (!srcset) return [];
  return srcset
    .split(",")
    .map((entry) => entry.trim().split(/\s+/)[0])
    .filter(Boolean);
}

function extractCssUrls(css: string): { imports: string[]; urls: string[] } {
  const imports: string[] = [];
  const urls: string[] = [];

  for (const match of css.matchAll(/@import\s+(?:url\(\s*(['"]?)([^'")]+)\1\s*\)|(['"])([^'"]+)\3)/gi)) {
    const target = (match[2] ?? match[4] ?? "").trim();
    if (target) imports.push(target);
  }
  for (const match of css.matchAll(/\burl\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) {
    const target = (match[2] ?? "").trim();
    if (target) urls.push(target);
  }
  return { imports, urls };
}

function rewriteCssAssetUrls(css: string, baseUrl: URL, urlToVaultPath: Map<string, string>): string {
  return css.replace(/\burl\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (full, quote: string, target: string) => {
    const resolved = resolveCandidateUrl(target, baseUrl);
    if (!resolved) return full;
    const mapped = urlToVaultPath.get(resolved.toString());
    if (!mapped) return full;
    const q = quote || "\"";
    return `url(${q}${mapped}${q})`;
  });
}

function rewriteHtmlUrls(html: string, baseUrl: URL, urlToVaultPath: Map<string, string>): string {
  // Rewrite src, href (for assets), poster, data-src, data-lazy-src attributes and inline style url(...)
  let output = html.replace(
    /\b(src|data-src|data-lazy-src|poster)\s*=\s*(["'])([^"']+)\2/gi,
    (full, attr: string, quote: string, val: string) => {
      const resolved = resolveCandidateUrl(val, baseUrl);
      if (!resolved) return full;
      const mapped = urlToVaultPath.get(resolved.toString());
      return mapped ? `${attr}=${quote}${mapped}${quote}` : full;
    }
  );

  output = output.replace(
    /\bsrcset\s*=\s*(["'])([^"']+)\1/gi,
    (_full, quote: string, val: string) => {
      const rewritten = val
        .split(",")
        .map((part) => {
          const tokens = part.trim().split(/\s+/);
          if (!tokens[0]) return part;
          const resolved = resolveCandidateUrl(tokens[0], baseUrl);
          const mapped = resolved ? urlToVaultPath.get(resolved.toString()) : undefined;
          return mapped ? [mapped, ...tokens.slice(1)].join(" ") : part.trim();
        })
        .join(", ");
      return `srcset=${quote}${rewritten}${quote}`;
    }
  );

  output = output.replace(
    /\bstyle\s*=\s*(["'])([^"']+)\1/gi,
    (_full, quote: string, val: string) => {
      const rewritten = rewriteCssAssetUrls(val, baseUrl, urlToVaultPath);
      return `style=${quote}${rewritten}${quote}`;
    }
  );

  return output;
}

function attachAssetRefIdsToNodes(node: WebsiteNode, vaultPathToRefId: Map<string, string>): void {
  if (typeof node.props.src === "string") {
    const refId = vaultPathToRefId.get(node.props.src);
    if (refId) node.assetRefId = refId;
  }
  for (const child of node.children) {
    attachAssetRefIdsToNodes(child, vaultPathToRefId);
  }
}

export async function importWebsiteFromUrl(
  principal: Principal,
  input: DeepUrlImportInput
): Promise<DeepUrlImportResult> {
  const maxAssets = input.maxAssets ?? 250;
  const maxAssetBytes = input.maxAssetBytes ?? 10 * 1024 * 1024;
  const maxTotalBytes = input.maxTotalBytes ?? 100 * 1024 * 1024;
  const fetcher: UrlAssetFetcher = input.fetcher ?? ((u, limit) => fetchPublicUrl(u, limit ?? maxAssetBytes, 5));
  const storage = input.storage ?? getAssetStorage();
  const capturedAt = new Date().toISOString();

  const document = parse(input.html, { scriptingEnabled: false });

  // 1. Discover ALL resources & inline code blocks from HTML DOM in exact document cascade order
  const orderedCssEntries: Array<{ kind: "external"; url: URL } | { kind: "inline"; css: string }> = [];
  const externalScriptUrls: URL[] = [];
  const otherResourceUrls: Array<{ url: URL; alt?: string; preferredKind?: AssetReference["kind"] }> = [];
  const inlineScripts: Array<{ content: string; mimeType: string; ext: string }> = [];
  const inlineSvgs: string[] = [];

  const seenExternalUrls = new Set<string>();
  const addOtherUrl = (raw: string | undefined, alt?: string, preferredKind?: AssetReference["kind"]) => {
    const resolved = resolveCandidateUrl(raw, input.pageUrl);
    if (!resolved) return;
    const key = resolved.toString();
    if (seenExternalUrls.has(key)) return;
    seenExternalUrls.add(key);
    otherResourceUrls.push({ url: resolved, alt, preferredKind });
  };

  function walkDom(node: HtmlNode) {
    if (isElement(node)) {
      const tag = node.tagName.toLowerCase();
      if (tag === "link") {
        const rel = (getAttr(node, "rel") ?? "").toLowerCase();
        const href = getAttr(node, "href");
        const resolved = resolveCandidateUrl(href, input.pageUrl);
        if (resolved) {
          if (rel.includes("stylesheet") || (rel.includes("preload") && getAttr(node, "as")?.toLowerCase() === "style")) {
            if (!seenExternalUrls.has(resolved.toString())) {
              seenExternalUrls.add(resolved.toString());
              orderedCssEntries.push({ kind: "external", url: resolved });
            }
          } else if (rel.includes("preload") && getAttr(node, "as")?.toLowerCase() === "script") {
            if (!seenExternalUrls.has(resolved.toString())) {
              seenExternalUrls.add(resolved.toString());
              externalScriptUrls.push(resolved);
            }
          } else if (
            rel.includes("icon")
            || rel.includes("manifest")
            || rel.includes("preload")
            || rel.includes("apple-touch-icon")
          ) {
            addOtherUrl(href);
          }
        }
      } else if (tag === "style") {
        const cssText = fullText(node).trim();
        if (cssText) orderedCssEntries.push({ kind: "inline", css: cssText });
      } else if (tag === "script") {
        const src = getAttr(node, "src");
        if (src) {
          const resolved = resolveCandidateUrl(src, input.pageUrl);
          if (resolved && !seenExternalUrls.has(resolved.toString())) {
            seenExternalUrls.add(resolved.toString());
            externalScriptUrls.push(resolved);
          }
        } else {
          const body = fullText(node).trim();
          if (body) {
            const typeAttr = (getAttr(node, "type") ?? "").toLowerCase();
            const isJson = typeAttr.includes("json");
            inlineScripts.push({
              content: body,
              mimeType: isJson ? "application/json" : "application/javascript",
              ext: isJson ? ".json" : ".js"
            });
          }
        }
      } else if (tag === "img") {
        const alt = getAttr(node, "alt");
        addOtherUrl(getAttr(node, "src"), alt, "image");
        addOtherUrl(getAttr(node, "data-src"), alt, "image");
        addOtherUrl(getAttr(node, "data-lazy-src"), alt, "image");
        for (const s of parseSrcsetUrls(getAttr(node, "srcset"))) addOtherUrl(s, alt, "image");
      } else if (tag === "source") {
        addOtherUrl(getAttr(node, "src"));
        for (const s of parseSrcsetUrls(getAttr(node, "srcset"))) addOtherUrl(s);
      } else if (tag === "video" || tag === "audio") {
        addOtherUrl(getAttr(node, "src"), undefined, tag);
        addOtherUrl(getAttr(node, "poster"), undefined, "image");
      } else if (tag === "meta") {
        const prop = (getAttr(node, "property") ?? getAttr(node, "name") ?? "").toLowerCase();
        if (prop === "og:image" || prop === "twitter:image") {
          addOtherUrl(getAttr(node, "content"), undefined, "image");
        }
      } else if (tag === "a") {
        const href = getAttr(node, "href");
        if (href && /\.(?:pdf|json|xml|svg|csv|txt)(?:[?#]|$)/i.test(href)) {
          addOtherUrl(href, undefined, "document");
        }
      } else if (tag === "svg") {
        const svgMarkup = serializeSvg(node);
        if (svgMarkup.length > 0 && svgMarkup.length <= 512 * 1024 && inlineSvgs.length < 40) {
          inlineSvgs.push(svgMarkup);
        }
      }

      // Discover url(...) inside inline style="..." attributes
      const inlineStyleAttr = getAttr(node, "style");
      if (inlineStyleAttr && inlineStyleAttr.includes("url(")) {
        const { urls } = extractCssUrls(inlineStyleAttr);
        for (const u of urls) addOtherUrl(u);
      }
    }

    if ("childNodes" in node) {
      for (const child of node.childNodes) walkDom(child);
    }
  }
  walkDom(document);

  // Also include extra stylesheets captured by Playwright worker (deduplicated against inline styles)
  const existingInlineSet = new Set(
    orderedCssEntries.filter((e): e is { kind: "inline"; css: string } => e.kind === "inline").map((e) => e.css)
  );
  for (const extra of input.extraStylesheets ?? []) {
    const trimmed = extra.trim();
    if (trimmed && !existingInlineSet.has(trimmed)) {
      orderedCssEntries.push({ kind: "inline", css: trimmed });
    }
  }

  // 2. Helper to store any file (binary or text) into tenant Asset Vault
  const storedAssetIds = new Set<string>();
  const assetRefs: AssetReference[] = [];
  const urlToVaultPath = new Map<string, string>();
  const vaultPathToRefId = new Map<string, string>();
  const failedAssets: Array<{ url: string; reason: string }> = [];
  let totalBytesStored = 0;
  let assetCounter = 0;

  async function persistVaultAsset(params: {
    bytes: Buffer;
    filename: string;
    mimeType: string;
    kind: AssetReference["kind"];
    originalUrl?: string;
    alt?: string;
    tags: string[];
  }): Promise<{ vaultAssetId: string; vaultPath: string; refId: string } | null> {
    if (params.bytes.byteLength === 0 || params.bytes.byteLength > maxAssetBytes) return null;
    if (totalBytesStored + params.bytes.byteLength > maxTotalBytes) return null;
    totalBytesStored += params.bytes.byteLength;

    const hash = createHash("sha256").update(params.bytes).digest("hex");
    const storageKey = `${principal.tenantId}/${hash}`;
    await storage.put(storageKey, params.bytes);

    const provenance: Prisma.InputJsonValue = {
      sourceType: "url",
      sourceUrl: params.originalUrl ?? input.pageUrl.toString(),
      capturedAt
    };

    const asset = await prisma.asset.upsert({
      where: { tenantId_contentHash: { tenantId: principal.tenantId, contentHash: hash } },
      create: {
        tenantId: principal.tenantId,
        contentHash: hash,
        mimeType: params.mimeType,
        byteLength: params.bytes.byteLength,
        storageKey,
        filename: params.filename.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 180) || "asset",
        alt: params.alt?.slice(0, 300) || null,
        tags: [...new Set(params.tags)].slice(0, 20),
        provenance
      },
      update: {}
    });

    storedAssetIds.add(asset.id);
    const vaultPath = `/api/assets/${asset.id}`;
    const refId = `asset-url-${++assetCounter}`;

    if (params.originalUrl) {
      urlToVaultPath.set(params.originalUrl, vaultPath);
    }
    if (!vaultPathToRefId.has(vaultPath)) {
      vaultPathToRefId.set(vaultPath, refId);
      assetRefs.push({
        id: refId,
        vaultAssetId: asset.id,
        kind: params.kind,
        mimeType: params.mimeType,
        filename: asset.filename,
        originalUrl: params.originalUrl,
        localPath: vaultPath,
        contentHash: hash,
        byteLength: params.bytes.byteLength,
        alt: params.alt?.slice(0, 500),
        provenance: {
          sourceType: "url",
          sourceRef: params.originalUrl ?? input.pageUrl.toString(),
          capturedAt
        }
      });
    }

    return { vaultAssetId: asset.id, vaultPath, refId };
  }

  async function safeFetchRemote(url: URL): Promise<UrlAssetFetchResult | null> {
    try {
      validateSourceUrl(url);
      const response = await fetcher(url, maxAssetBytes);
      if (response.status < 200 || response.status >= 300) {
        failedAssets.push({ url: url.toString(), reason: `HTTP ${response.status}` });
        return null;
      }
      return response;
    } catch (err) {
      failedAssets.push({
        url: url.toString(),
        reason: err instanceof Error ? err.message : "Asset fetch blocked or failed"
      });
      return null;
    }
  }

  // 3. Fetch external & inline stylesheets in EXACT document cascade order (up to 80 sheets, @import depth <= 2)
  const fetchedStylesheets: Array<{ baseUrl: URL; css: string; sourceUrl?: string; filename: string; isInline: boolean }> = [];
  const fetchedCssUrlSet = new Set<string>();
  let inlineStyleIndex = 0;

  async function fetchStylesheetRecursive(cssUrl: URL, depth: number) {
    const key = cssUrl.toString();
    if (depth > 2 || fetchedCssUrlSet.has(key) || fetchedStylesheets.length >= 80) return;
    fetchedCssUrlSet.add(key);

    const res = await safeFetchRemote(cssUrl);
    if (!res) return;
    const cssText = res.body.toString("utf8");
    const { imports, urls } = extractCssUrls(cssText);

    // Queue nested @import stylesheets first so cascade order is preserved
    for (const imp of imports) {
      const impUrl = resolveCandidateUrl(imp, res.url);
      if (impUrl) await fetchStylesheetRecursive(impUrl, depth + 1);
    }

    // Queue all CSS url(...) assets (fonts, background images, icons)
    for (const u of urls) {
      const assetUrl = resolveCandidateUrl(u, res.url);
      if (assetUrl && !seenExternalUrls.has(assetUrl.toString())) {
        seenExternalUrls.add(assetUrl.toString());
        otherResourceUrls.push({ url: assetUrl });
      }
    }

    fetchedStylesheets.push({
      baseUrl: res.url,
      css: cssText,
      sourceUrl: key,
      filename: safeFilenameFromUrl(res.url, "text/css", fetchedStylesheets.length + 1),
      isInline: false
    });
  }

  for (const entry of orderedCssEntries) {
    if (fetchedStylesheets.length >= 80) break;
    if (entry.kind === "external") {
      await fetchStylesheetRecursive(entry.url, 0);
    } else {
      const { imports, urls } = extractCssUrls(entry.css);
      for (const imp of imports) {
        const impUrl = resolveCandidateUrl(imp, input.pageUrl);
        if (impUrl) await fetchStylesheetRecursive(impUrl, 1);
      }
      for (const u of urls) {
        const assetUrl = resolveCandidateUrl(u, input.pageUrl);
        if (assetUrl && !seenExternalUrls.has(assetUrl.toString())) {
          seenExternalUrls.add(assetUrl.toString());
          otherResourceUrls.push({ url: assetUrl });
        }
      }
      fetchedStylesheets.push({
        baseUrl: input.pageUrl,
        css: entry.css,
        filename: `inline-style-${++inlineStyleIndex}.css`,
        isInline: true
      });
    }
  }

  // 4. Fetch ALL media, fonts, icons, documents, manifests and external scripts (concurrent batches of 6)
  const downloadQueue: Array<{ url: URL; alt?: string; preferredKind?: AssetReference["kind"]; isScript?: boolean }> = [
    ...otherResourceUrls,
    ...externalScriptUrls.map((url) => ({ url, preferredKind: "script" as const, isScript: true }))
  ].slice(0, maxAssets);

  const BATCH_SIZE = 6;
  for (let i = 0; i < downloadQueue.length; i += BATCH_SIZE) {
    const batch = downloadQueue.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (item, batchIdx) => {
        const res = await safeFetchRemote(item.url);
        if (!res) return;
        const headerMime = String(res.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
        const mimeType = headerMime && headerMime !== "application/octet-stream"
          ? headerMime
          : inferMimeFromUrl(res.url.toString(), item.isScript ? "application/javascript" : "application/octet-stream");
        const filename = safeFilenameFromUrl(res.url, mimeType, i + batchIdx + 1);
        const kind = item.preferredKind ?? classifyAssetKind(mimeType, filename);

        await persistVaultAsset({
          bytes: res.body,
          filename,
          mimeType,
          kind,
          originalUrl: item.url.toString(),
          alt: item.alt,
          tags: ["url-import", kind]
        });
      })
    );
  }

  // 5. Persist sanitized & URL-rewritten external & inline CSS stylesheets into Asset Vault (in exact cascade order!)
  const rewrittenStylesheets: string[] = [];
  let stylesheetsCount = 0;
  let inlineStylesCount = 0;

  for (const sheet of fetchedStylesheets) {
    const rewrittenCss = sanitizeImportedCss(rewriteCssAssetUrls(sheet.css, sheet.baseUrl, urlToVaultPath));
    rewrittenStylesheets.push(rewrittenCss);
    if (sheet.isInline) inlineStylesCount += 1;
    else stylesheetsCount += 1;

    await persistVaultAsset({
      bytes: Buffer.from(rewrittenCss, "utf8"),
      filename: sheet.filename,
      mimeType: "text/css",
      kind: "stylesheet",
      originalUrl: sheet.sourceUrl,
      tags: ["url-import", "stylesheet", ...(sheet.isInline ? ["inline-css"] : ["external-css"])]
    });
  }

  // 6. Persist inline <script> blocks & inline <svg> assets into Asset Vault
  let inlineScriptsCount = 0;
  for (let i = 0; i < inlineScripts.length; i += 1) {
    const script = inlineScripts[i];
    inlineScriptsCount += 1;
    await persistVaultAsset({
      bytes: Buffer.from(script.content, "utf8"),
      filename: `inline-script-${i + 1}${script.ext}`,
      mimeType: script.mimeType,
      kind: script.ext === ".json" ? "document" : "script",
      tags: ["url-import", script.ext === ".json" ? "json-data" : "inline-js"]
    });
  }

  for (let i = 0; i < inlineSvgs.length; i += 1) {
    await persistVaultAsset({
      bytes: Buffer.from(inlineSvgs[i], "utf8"),
      filename: `inline-graphic-${i + 1}.svg`,
      mimeType: "image/svg+xml",
      kind: "svg",
      tags: ["url-import", "svg", "inline-svg"]
    });
  }

  // 7. Rewrite HTML asset URLs -> local /api/assets/<id> and compile full Design System via Design Intelligence
  // Keep explicit inline styles only on nodes because all complete CSS stylesheets are linked in exact order via <link rel="stylesheet" href="/api/assets/...">!
  const rewrittenHtml = rewriteHtmlUrls(input.html, input.pageUrl, urlToVaultPath);
  const compiled = compileDesignIntelligence({
    projectId: "import",
    html: rewrittenHtml,
    stylesheets: rewrittenStylesheets,
    fallbackTitle: input.fallbackTitle ?? input.pageUrl.hostname,
    sourceUrl: input.pageUrl.toString(),
    preserveOnlyInlineStyles: true,
    observedViewports: input.observedViewports
  });

  // Attach vault assetRefIds onto compiled DOM nodes
  for (const page of compiled.website.pages) {
    attachAssetRefIdsToNodes(page.root, vaultPathToRefId);
  }
  attachAssetRefIdsToNodes(compiled.website.root, vaultPathToRefId);

  // Stylesheets are linked directly from Asset Vault (<link rel="stylesheet" href="/api/assets/...">) with ZERO 1.5 MB truncation!
  const websiteWithAssets: WebsiteIR = {
    ...compiled.website,
    assets: assetRefs,
    provenance: {
      createdBy: "url-import",
      sourceUrl: input.pageUrl.toString(),
      capturedAt,
      observedVsInferred: compiled.website.provenance?.observedVsInferred ?? [],
      unsupportedFeatures: [
        ...(compiled.website.provenance?.unsupportedFeatures ?? []),
        ...failedAssets.slice(0, 20).map((f) => ({
          feature: `External asset could not be fetched (${f.reason})`,
          severity: "info" as const,
          location: f.url,
          fallback: "Retained original metadata in provenance"
        }))
      ]
    }
  };

  // 8. Save project (or append in-place when Resume Wizard supplies appendToProjectId — zero duplicate projects!)
  let saved: { project: { id: string; name: string }; website: WebsiteIR };
  if (input.appendToProjectId) {
    const appended = await appendToProject(
      principal,
      input.appendToProjectId,
      websiteWithAssets,
      `Resume Wizard URL append (${input.pageUrl.hostname})`
    );
    saved = appended ?? (await createProject(principal, websiteWithAssets, websiteWithAssets.title));
  } else {
    saved = await createProject(principal, websiteWithAssets, websiteWithAssets.title);
  }

  if (storedAssetIds.size > 0) {
    await prisma.projectAssetLink.createMany({
      data: [...storedAssetIds].map((assetId) => ({
        tenantId: principal.tenantId,
        projectId: saved.project.id,
        assetId
      })),
      skipDuplicates: true
    });
  }

  const byKind: Record<string, number> = {};
  for (const ref of assetRefs) {
    byKind[ref.kind] = (byKind[ref.kind] ?? 0) + 1;
  }

  return {
    projectId: saved.project.id,
    website: saved.website,
    summary: {
      totalAssetsCopied: assetRefs.length,
      byKind,
      stylesheetsCount,
      inlineStylesCount,
      scriptsCount: externalScriptUrls.length,
      inlineScriptsCount,
      designTokensCount: saved.website.tokens.length,
      componentsCount: saved.website.components.length,
      failedAssets
    }
  };
}
