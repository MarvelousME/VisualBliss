import { createHash } from "node:crypto";
import path from "node:path";
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { Prisma } from "@prisma/client";
import {
  DEFAULT_BREAKPOINTS,
  MotionTimelineSchema,
  WebsiteIRSchema,
  sanitizeImportedCss,
  type AssetReference,
  type DesignToken,
  type EnabledIntegration,
  type MotionKeyframe,
  type MotionTimeline,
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
import { fetchPublicUrl, validateSourceUrl, type SafeCrawlPolicyOptions } from "./safe-crawl";

type HtmlNode = DefaultTreeAdapterTypes.Node;
type HtmlElement = DefaultTreeAdapterTypes.Element;

export type UrlImportScope = "full" | "styling-and-animations";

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
  importScope?: UrlImportScope;
  extraStylesheets?: string[];
  observedViewports?: Partial<Record<"desktop" | "tablet" | "mobile", ObservedViewportStyle[]>>;
  fallbackTitle?: string;
  appendToProjectId?: string;
  maxAssets?: number;
  maxAssetBytes?: number;
  maxTotalBytes?: number;
  crawlPolicy?: SafeCrawlPolicyOptions;
  fetcher?: UrlAssetFetcher;
  storage?: AssetStorageAdapter;
}

export interface DeepUrlImportSummary {
  importScope: UrlImportScope;
  totalAssetsCopied: number;
  byKind: Record<string, number>;
  stylesheetsCount: number;
  inlineStylesCount: number;
  inlineStyleAttributesCount: number;
  scriptsCount: number;
  inlineScriptsCount: number;
  codeSnippetsCount: number;
  animationsExtracted: number;
  designTokensCount: number;
  componentsCount: number;
  fileExtensionsFound: string[];
  failedAssets: Array<{ url: string; reason: string }>;
}

export interface DeepUrlImportResult {
  projectId: string;
  website: WebsiteIR;
  summary: DeepUrlImportSummary;
}

const KNOWN_FILE_EXT_TO_MIME: Record<string, string> = {
  ".css": "text/css",
  ".scss": "text/x-scss",
  ".less": "text/x-less",
  ".js": "application/javascript",
  ".mjs": "application/javascript",
  ".cjs": "application/javascript",
  ".ts": "text/typescript",
  ".map": "application/json",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".xml": "application/xml",
  ".yaml": "application/yaml",
  ".yml": "application/yaml",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".bmp": "image/bmp",
  ".cur": "image/x-icon",
  ".tiff": "image/tiff",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".eot": "application/vnd.ms-fontobject",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ogv": "video/ogg",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac",
  ".lottie": "application/json",
  ".riv": "application/octet-stream",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".usdz": "model/vnd.usdz+zip",
  ".hdr": "image/vnd.radiance",
  ".obj": "text/plain",
  ".mtl": "text/plain",
  ".pdf": "application/pdf",
  ".zip": "application/zip"
};

const NON_DOWNLOADABLE_PAGE_EXTS = new Set([".html", ".htm", ".php", ".asp", ".aspx", ".jsp", ".cgi"]);
const NON_RESOURCE_LINK_RELS = new Set([
  "preconnect",
  "dns-prefetch",
  "canonical",
  "prev",
  "next",
  "shortlink",
  "pingback",
  "edituri",
  "author",
  "help",
  "license",
  "search",
  "nofollow",
  "noopener",
  "noreferrer"
]);

const JS_ASSET_REF_REGEX = /(["'`])((?:https?:\/\/|\/|\.\.?\/)[^"'`\s\\<>]{2,320}\.(?:css|scss|js|mjs|cjs|json|webmanifest|lottie|riv|wasm|woff2|woff|ttf|otf|eot|svg|png|jpg|jpeg|webp|avif|gif|ico|mp4|webm|mp3|wav|ogg|glb|gltf|pdf|xml|map)(?:[?#][^"'`\s\\<>]{0,160})?)\1/gi;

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

function extractPathnameExt(urlStr: string): string {
  const clean = urlStr.split(/[?#]/)[0].toLowerCase();
  return path.extname(clean);
}

function inferMimeFromUrl(urlStr: string, fallback = "application/octet-stream"): string {
  const ext = extractPathnameExt(urlStr);
  return KNOWN_FILE_EXT_TO_MIME[ext] ?? fallback;
}

function classifyAssetKind(mimeType: string, filename: string): AssetReference["kind"] {
  const mime = mimeType.toLowerCase();
  const ext = path.extname(filename.toLowerCase());
  if (mime.includes("text/css") || [".css", ".scss", ".less"].includes(ext)) return "stylesheet";
  if (mime.includes("javascript") || mime.includes("ecmascript") || [".js", ".mjs", ".cjs", ".ts"].includes(ext)) return "script";
  if (mime === "image/svg+xml" || ext === ".svg") return "svg";
  if (mime.startsWith("image/") || [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".bmp", ".cur", ".tiff"].includes(ext)) return "image";
  if (mime.startsWith("font/") || mime.includes("fontobject") || [".woff2", ".woff", ".ttf", ".otf", ".eot"].includes(ext)) return "font";
  if (mime.startsWith("video/") || [".mp4", ".webm", ".ogv", ".mov"].includes(ext)) return "video";
  if (mime.startsWith("audio/") || [".mp3", ".wav", ".ogg", ".m4a", ".flac"].includes(ext)) return "audio";
  if (
    mime === "application/pdf"
    || mime.includes("json")
    || mime.includes("xml")
    || mime.includes("yaml")
    || mime.startsWith("text/")
    || [".pdf", ".json", ".webmanifest", ".xml", ".txt", ".csv", ".map", ".lottie"].includes(ext)
  ) {
    return "document";
  }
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
    "application/manifest+json": ".webmanifest",
    "application/xml": ".xml",
    "text/xml": ".xml",
    "application/wasm": ".wasm",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/avif": ".avif",
    "image/gif": ".gif",
    "image/svg+xml": ".svg",
    "image/x-icon": ".ico",
    "font/woff2": ".woff2",
    "font/woff": ".woff",
    "font/ttf": ".ttf",
    "font/otf": ".otf",
    "video/mp4": ".mp4",
    "video/webm": ".webm",
    "audio/mpeg": ".mp3",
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

function hasDownloadableFileExtension(url: URL): boolean {
  const ext = extractPathnameExt(url.pathname);
  if (!ext || ext.length > 14 || NON_DOWNLOADABLE_PAGE_EXTS.has(ext)) return false;
  return ext in KNOWN_FILE_EXT_TO_MIME || /^\.[a-z0-9]{2,6}$/i.test(ext);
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
    const target = (match[2] ?? match[2] ?? "").trim();
    if (target) urls.push(target);
  }
  return { imports, urls };
}

function extractJsReferencedUrls(jsText: string, baseUrl: URL, maxRefs = 60): URL[] {
  const discovered: URL[] = [];
  const seen = new Set<string>();
  const sample = jsText.slice(0, 600_000);
  JS_ASSET_REF_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = JS_ASSET_REF_REGEX.exec(sample)) !== null && discovered.length < maxRefs) {
    const candidate = match[2];
    if (!candidate || candidate.includes("${") || candidate.includes("{{")) continue;
    const resolved = resolveCandidateUrl(candidate, baseUrl);
    if (!resolved) continue;
    const key = resolved.toString();
    if (seen.has(key)) continue;
    seen.add(key);
    discovered.push(resolved);
  }
  return discovered;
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

// ============================================================================
// CSS & JS Animation + Code Snippet Extraction
// ============================================================================

interface ExtractedKeyframeBlock {
  name: string;
  rawBlock: string;
  keyframes: MotionKeyframe[];
}

function parseCssTimeMs(token: string, fallback: number): number {
  const m = token.trim().match(/^(-?\d*\.?\d+)(ms|s)$/i);
  if (!m) return fallback;
  const num = Number(m[1]);
  if (!Number.isFinite(num)) return fallback;
  const ms = m[2].toLowerCase() === "s" ? num * 1000 : num;
  return Math.max(0, Math.min(60_000, Math.round(ms)));
}

function parseCssKeyframesBlocks(css: string): ExtractedKeyframeBlock[] {
  const blocks: ExtractedKeyframeBlock[] = [];
  const seenNames = new Set<string>();
  const regex = /@(?:-webkit-|-moz-|-o-)?keyframes\s+(['"]?)([a-zA-Z0-9_-]+)\1\s*\{/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(css)) !== null && blocks.length < 40) {
    const name = match[2];
    const startIdx = match.index;
    const openBraceIdx = regex.lastIndex - 1;
    let depth = 1;
    let cursor = openBraceIdx + 1;
    while (cursor < css.length && depth > 0) {
      if (css[cursor] === "{") depth += 1;
      else if (css[cursor] === "}") depth -= 1;
      cursor += 1;
    }
    if (depth !== 0) continue;

    const rawBlock = css.slice(startIdx, cursor).trim();
    const inner = css.slice(openBraceIdx + 1, cursor - 1);
    if (seenNames.has(name.toLowerCase())) continue;

    const frameMap = new Map<number, Record<string, string | number>>();
    const stopRegex = /([^{}]+?)\s*\{([^{}]*)\}/g;
    let stopMatch: RegExpExecArray | null;
    while ((stopMatch = stopRegex.exec(inner)) !== null) {
      const selectors = stopMatch[1].split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
      const declBody = stopMatch[2];
      const props: Record<string, string | number> = {};
      for (const decl of declBody.split(";")) {
        const colon = decl.indexOf(":");
        if (colon === -1) continue;
        const prop = decl.slice(0, colon).trim().toLowerCase();
        const val = decl.slice(colon + 1).trim().replace(/!important$/i, "").trim();
        if (!prop || !val || val.length > 200) continue;
        props[prop] = prop === "opacity" && !Number.isNaN(Number(val)) ? Number(val) : val;
      }
      if (Object.keys(props).length === 0) continue;

      for (const sel of selectors) {
        let offset: number | null = null;
        if (sel === "from") offset = 0;
        else if (sel === "to") offset = 1;
        else if (sel.endsWith("%")) {
          const pct = Number.parseFloat(sel.slice(0, -1));
          if (Number.isFinite(pct) && pct >= 0 && pct <= 100) offset = Number((pct / 100).toFixed(4));
        }
        if (offset === null) continue;
        frameMap.set(offset, { ...(frameMap.get(offset) ?? {}), ...props });
      }
    }

    const keyframes: MotionKeyframe[] = [...frameMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([offset, properties]) => ({ offset, properties }));

    if (keyframes.length >= 2) {
      seenNames.add(name.toLowerCase());
      blocks.push({ name, rawBlock, keyframes });
    }
  }

  return blocks;
}

function extractCssAnimationUsages(css: string): Map<string, { durationMs: number; delayMs: number; easing: string; iterations: number; trigger: MotionTimeline["trigger"]["type"] }> {
  const usageMap = new Map<string, { durationMs: number; delayMs: number; easing: string; iterations: number; trigger: MotionTimeline["trigger"]["type"] }>();
  const ruleRegex = /([^{}@]+)\{([^{}]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = ruleRegex.exec(css)) !== null) {
    const selector = m[1].trim();
    const body = m[2];
    if (!/\banimation(?:-name)?\s*:/i.test(body)) continue;

    const trigger: MotionTimeline["trigger"]["type"] = selector.includes(":hover")
      ? "hover"
      : /(?:scroll|in-view|reveal|aos|visible|active)/i.test(selector)
        ? "inView"
        : "load";

    const animShorthand = body.match(/\banimation\s*:\s*([^;]+)/i)?.[1];
    const animNameExplicit = body.match(/\banimation-name\s*:\s*([^;]+)/i)?.[1]?.split(",")[0]?.trim();
    const animDurExplicit = body.match(/\banimation-duration\s*:\s*([^;]+)/i)?.[1]?.split(",")[0]?.trim();
    const animDelayExplicit = body.match(/\banimation-delay\s*:\s*([^;]+)/i)?.[1]?.split(",")[0]?.trim();
    const animEaseExplicit = body.match(/\banimation-timing-function\s*:\s*([^;]+)/i)?.[1]?.split(",")[0]?.trim();
    const animIterExplicit = body.match(/\banimation-iteration-count\s*:\s*([^;]+)/i)?.[1]?.split(",")[0]?.trim();

    let name = animNameExplicit ?? "";
    let durationMs = animDurExplicit ? parseCssTimeMs(animDurExplicit, 600) : 600;
    let delayMs = animDelayExplicit ? parseCssTimeMs(animDelayExplicit, 0) : 0;
    let easing = animEaseExplicit ?? "ease-out";
    let iterations = animIterExplicit === "infinite" ? -1 : Number.parseInt(animIterExplicit ?? "1", 10) || 1;

    if (animShorthand && !name) {
      const first = animShorthand.split(",")[0].trim();
      const tokens = first.split(/\s+/);
      const times: string[] = [];
      const keywords = new Set(["none", "infinite", "normal", "reverse", "alternate", "alternate-reverse", "forwards", "backwards", "both", "running", "paused", "linear", "ease", "ease-in", "ease-out", "ease-in-out", "step-start", "step-end"]);
      for (const tok of tokens) {
        if (/^-?\d*\.?\d+(?:ms|s)$/i.test(tok)) {
          times.push(tok);
        } else if (tok.toLowerCase() === "infinite") {
          iterations = -1;
        } else if (/^(?:ease|ease-in|ease-out|ease-in-out|linear|cubic-bezier\([^)]+\))$/i.test(tok)) {
          easing = tok;
        } else if (!keywords.has(tok.toLowerCase()) && /^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(tok)) {
          name = tok;
        }
      }
      if (times[0]) durationMs = parseCssTimeMs(times[0], 600);
      if (times[1]) delayMs = Math.min(30_000, parseCssTimeMs(times[1], 0));
    }

    if (name && !usageMap.has(name.toLowerCase())) {
      usageMap.set(name.toLowerCase(), {
        durationMs,
        delayMs: Math.min(30_000, delayMs),
        easing: easing.slice(0, 120),
        iterations: Math.max(-1, Math.min(1000, iterations)),
        trigger
      });
    }
  }
  return usageMap;
}

function extractCssAnimationSnippetText(stylesheets: string[]): string {
  const parts: string[] = [];
  for (const css of stylesheets) {
    for (const kf of parseCssKeyframesBlocks(css)) {
      parts.push(kf.rawBlock);
    }
    const ruleRegex = /([^{}@]+)\{([^{}]+)\}/g;
    let m: RegExpExecArray | null;
    while ((m = ruleRegex.exec(css)) !== null) {
      const body = m[2];
      if (/\b(?:animation|transition|transform|will-change)\s*:/i.test(body)) {
        parts.push(`${m[1].trim()} { ${body.trim()} }`);
      }
      if (parts.length >= 200) break;
    }
  }
  return [...new Set(parts)].join("\n\n");
}

function extractDesignSystemSnippetCss(tokens: DesignToken[], stylesheets: string[]): string {
  const lines: string[] = ["/* Extracted Design System Custom Properties & Font Declarations */"];
  const rootVars = tokens.filter((t) => t.cssVar);
  if (rootVars.length > 0) {
    lines.push(":root {");
    const seen = new Set<string>();
    for (const tok of rootVars) {
      if (!tok.cssVar || seen.has(tok.cssVar)) continue;
      seen.add(tok.cssVar);
      lines.push(`  ${tok.cssVar}: ${tok.value}; /* ${tok.category} */`);
    }
    lines.push("}");
  }
  const fontFaces: string[] = [];
  for (const css of stylesheets) {
    for (const m of css.matchAll(/@font-face\s*\{[^{}]*\}/gi)) {
      fontFaces.push(m[0].trim());
    }
  }
  if (fontFaces.length > 0) {
    lines.push("", ...[...new Set(fontFaces)].slice(0, 40));
  }
  return lines.join("\n").trim();
}

function extractJsAnimationSnippets(scripts: Array<{ label: string; content: string }>): {
  snippetCode: string;
  detectedLibraries: Set<string>;
  synthesizedTimelines: MotionTimeline[];
} {
  const snippetSections: string[] = [];
  const detectedLibraries = new Set<string>();
  const synthesizedTimelines: MotionTimeline[] = [];

  const patterns: Array<{ lib: string; label: string; regex: RegExp; trigger: MotionTimeline["trigger"]["type"] }> = [
    { lib: "gsap", label: "GSAP Animation", regex: /gsap\.(?:to|from|fromTo|timeline)\s*\([\s\S]{0,420}?\)/gi, trigger: "scroll" },
    { lib: "gsap", label: "GSAP ScrollTrigger", regex: /ScrollTrigger\.(?:create|batch|register)\s*\([\s\S]{0,420}?\)/gi, trigger: "scroll" },
    { lib: "aos", label: "AOS Scroll Reveal", regex: /AOS\.init\s*\([\s\S]{0,240}?\)/gi, trigger: "inView" },
    { lib: "animejs", label: "Anime.js Timeline", regex: /\banime(?:\.timeline)?\s*\([\s\S]{0,360}?\)/gi, trigger: "load" },
    { lib: "lottie", label: "Lottie Animation", regex: /lottie\.loadAnimation\s*\([\s\S]{0,360}?\)/gi, trigger: "load" },
    { lib: "waapi", label: "Web Animations API", regex: /[a-zA-Z0-9_$.]+\.animate\s*\(\s*\[[\s\S]{0,360}?\)/gi, trigger: "load" },
    { lib: "threejs", label: "Three.js Scene", regex: /new\s+THREE\.(?:Scene|WebGLRenderer|PerspectiveCamera)\s*\([\s\S]{0,220}?\)/gi, trigger: "load" },
    { lib: "intersection", label: "IntersectionObserver Reveal", regex: /new\s+IntersectionObserver\s*\([\s\S]{0,360}?\)/gi, trigger: "inView" }
  ];

  const addedSynth = new Set<string>();
  for (const script of scripts) {
    const sample = script.content.slice(0, 400_000);
    for (const pat of patterns) {
      pat.regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      let count = 0;
      while ((match = pat.regex.exec(sample)) !== null && count < 8) {
        count += 1;
        detectedLibraries.add(pat.lib);
        snippetSections.push(`// [${pat.label}] from ${script.label}\n${match[0].trim()};`);

        const synthKey = `${pat.lib}:${pat.trigger}`;
        if (!addedSynth.has(synthKey) && synthesizedTimelines.length < 6) {
          addedSynth.add(synthKey);
          const parsed = MotionTimelineSchema.safeParse({
            id: `tl-js-${pat.lib}-${synthesizedTimelines.length + 1}`,
            name: `${pat.label} (Imported)`,
            targetNodeId: "root",
            trigger: pat.trigger === "scroll"
              ? { type: "scroll", start: "top 85%", end: "bottom 20%", scrub: true }
              : { type: pat.trigger, threshold: 0.2, once: true },
            durationMs: 700,
            delayMs: 0,
            easing: "power2.out",
            iterations: 1,
            keyframes: [
              { offset: 0, properties: { opacity: 0, transform: "translateY(24px)" } },
              { offset: 1, properties: { opacity: 1, transform: "translateY(0px)" } }
            ],
            reducedMotionBehavior: "instantEnd"
          });
          if (parsed.success) synthesizedTimelines.push(parsed.data);
        }
      }
    }
  }

  return {
    snippetCode: snippetSections.length > 0
      ? `/* Extracted JS Animation & Motion Snippets (${snippetSections.length} matches) */\n\n${snippetSections.join("\n\n")}\n`
      : "",
    detectedLibraries,
    synthesizedTimelines
  };
}

function extractAnimationsToTimelines(params: {
  stylesheets: string[];
  jsSynthesized: MotionTimeline[];
  aosTypes: string[];
  targetNodeId: string;
  pageId: string;
}): MotionTimeline[] {
  const timelines: MotionTimeline[] = [];
  const seenNames = new Set<string>();

  const combinedCss = params.stylesheets.join("\n");
  const usages = extractCssAnimationUsages(combinedCss);
  const keyframeBlocks = parseCssKeyframesBlocks(combinedCss);

  for (const block of keyframeBlocks) {
    if (timelines.length >= 30) break;
    const key = block.name.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);

    const usage = usages.get(key);
    const parsed = MotionTimelineSchema.safeParse({
      id: `tl-css-${block.name.replace(/[^a-zA-Z0-9_-]/g, "-")}-${timelines.length + 1}`,
      name: `@keyframes ${block.name}`,
      targetNodeId: params.targetNodeId,
      pageId: params.pageId,
      trigger: { type: usage?.trigger ?? "load", once: true },
      durationMs: usage?.durationMs ?? 700,
      delayMs: usage?.delayMs ?? 0,
      easing: usage?.easing ?? "ease-out",
      iterations: usage?.iterations ?? 1,
      keyframes: block.keyframes,
      reducedMotionBehavior: "instantEnd"
    });
    if (parsed.success) timelines.push(parsed.data);
  }

  // Synthesize timelines for data-aos attributes found in HTML
  for (const aos of [...new Set(params.aosTypes)].slice(0, 8)) {
    const clean = aos.trim().toLowerCase();
    if (!clean || seenNames.has(`aos-${clean}`)) continue;
    seenNames.add(`aos-${clean}`);
    const fromProps: Record<string, string | number> = { opacity: 0 };
    if (clean.includes("up")) fromProps.transform = "translateY(28px)";
    else if (clean.includes("down")) fromProps.transform = "translateY(-28px)";
    else if (clean.includes("left")) fromProps.transform = "translateX(28px)";
    else if (clean.includes("right")) fromProps.transform = "translateX(-28px)";
    else if (clean.includes("zoom")) fromProps.transform = "scale(0.92)";

    const parsed = MotionTimelineSchema.safeParse({
      id: `tl-aos-${clean.replace(/[^a-z0-9-]/g, "-")}-${timelines.length + 1}`,
      name: `AOS ${clean}`,
      targetNodeId: params.targetNodeId,
      pageId: params.pageId,
      trigger: { type: "inView", threshold: 0.2, once: true },
      durationMs: 650,
      delayMs: 0,
      easing: "ease-out",
      iterations: 1,
      keyframes: [
        { offset: 0, properties: fromProps },
        { offset: 1, properties: { opacity: 1, transform: "none" } }
      ],
      reducedMotionBehavior: "instantEnd"
    });
    if (parsed.success) timelines.push(parsed.data);
  }

  for (const jsTl of params.jsSynthesized) {
    if (seenNames.has(jsTl.name.toLowerCase())) continue;
    seenNames.add(jsTl.name.toLowerCase());
    timelines.push({ ...jsTl, targetNodeId: params.targetNodeId, pageId: params.pageId });
  }

  return timelines;
}

function detectFrameworkIntegrations(
  urls: string[],
  stylesheets: string[],
  jsLibraries: Set<string>
): EnabledIntegration[] {
  const haystack = `${urls.join(" ")} ${stylesheets.map((s) => s.slice(0, 4000)).join(" ")}`.toLowerCase();
  const integrations: EnabledIntegration[] = [];
  const add = (id: string, version: string) => {
    if (!integrations.some((i) => i.id === id)) {
      integrations.push({ id, version, enabled: true, config: { source: "url-styling-import" } });
    }
  };
  if (jsLibraries.has("gsap") || haystack.includes("gsap") || haystack.includes("scrolltrigger")) {
    add("gsap", "3.12");
  }
  if (haystack.includes("tailwindcss") || haystack.includes("--tw-")) {
    add("tailwindcss", "3.4");
  }
  if (haystack.includes("bootstrap") || haystack.includes("--bs-")) {
    add("bootstrap", "5.3");
  }
  if (jsLibraries.has("threejs") || haystack.includes("three.min.js") || haystack.includes("three.module.js")) {
    add("threejs", "0.170");
  }
  if (haystack.includes("framer-motion")) {
    add("framer-motion", "11.0");
  }
  return integrations;
}

function buildStylingShowcaseWebsite(params: {
  sourceUrl: string;
  title: string;
  tokens: DesignToken[];
  assets: AssetReference[];
  timelines: MotionTimeline[];
  integrations: EnabledIntegration[];
  capturedAt: string;
  failedAssets: Array<{ url: string; reason: string }>;
}): WebsiteIR {
  const colors = params.tokens.filter((t) => t.category === "color").slice(0, 12);
  const fonts = params.tokens.filter((t) => t.category === "typography").slice(0, 6);
  const primaryColor = colors[0]?.value ?? "#18201b";
  const surfaceColor = colors.find((c) => c.name.toLowerCase().includes("bg") || c.name.toLowerCase().includes("surface"))?.value ?? "#f7f5f0";
  const primaryFont = fonts[0]?.value ?? "system-ui, -apple-system, sans-serif";

  const stylesheetCount = params.assets.filter((a) => a.kind === "stylesheet").length;
  const scriptCount = params.assets.filter((a) => a.kind === "script").length;
  const fontCount = params.assets.filter((a) => a.kind === "font").length;

  const swatchNodes: WebsiteNode[] = colors.map((tok, i): WebsiteNode => ({
    id: `style-swatch-${i + 1}`,
    type: "container",
    tagName: "div",
    name: `Color ${tok.name}`,
    props: {},
    styles: {
      base: {
        display: "flex",
        "flex-direction": "column",
        gap: "6px",
        padding: "12px",
        "border-radius": "10px",
        border: "1px solid rgba(0,0,0,0.12)",
        background: "#ffffff"
      }
    },
    children: [
      {
        id: `style-swatch-chip-${i + 1}`,
        type: "container",
        tagName: "div",
        props: {},
        styles: { base: { height: "44px", "border-radius": "6px", background: tok.value, border: "1px solid rgba(0,0,0,0.08)" } },
        children: []
      } as WebsiteNode,
      {
        id: `style-swatch-label-${i + 1}`,
        type: "text",
        tagName: "span",
        props: { text: `${tok.cssVar ?? tok.name}: ${tok.value}` },
        styles: { base: { "font-size": "11px", "font-family": "monospace", color: "#222" } },
        children: []
      } as WebsiteNode
    ]
  }));

  const heroSection: WebsiteNode = {
    id: "style-kit-hero",
    type: "section",
    tagName: "section",
    name: "Design System & Animations Kit",
    props: { className: "vb-style-kit-hero" },
    styles: {
      base: {
        padding: "56px 32px",
        background: surfaceColor,
        color: "#161a17",
        "font-family": primaryFont
      }
    },
    children: [
      {
        id: "style-kit-title",
        type: "heading",
        tagName: "h1",
        props: { text: `${params.title} — Styling & Animations Kit` },
        styles: { base: { margin: "0 0 12px 0", "font-size": "40px", "line-height": "1.1", color: primaryColor } },
        children: []
      },
      {
        id: "style-kit-summary",
        type: "text",
        tagName: "p",
        props: {
          text: `Imported from ${params.sourceUrl} · ${params.tokens.length} design tokens · ${stylesheetCount} stylesheets & CSS snippets · ${scriptCount} JS scripts & snippets · ${fontCount} fonts · ${params.timelines.length} Motion Studio animations · ${params.assets.length} total assets in Vault.`
        },
        styles: { base: { margin: "0 0 24px 0", "font-size": "15px", "max-width": "780px", color: "#3d443e" } },
        children: []
      },
      {
        id: "style-kit-swatches",
        type: "container",
        tagName: "div",
        name: "Extracted Color Tokens",
        props: {},
        styles: {
          base: {
            display: "grid",
            "grid-template-columns": "repeat(auto-fill, minmax(170px, 1fr))",
            gap: "12px"
          }
        },
        children: swatchNodes
      }
    ]
  };

  const root: WebsiteNode = {
    id: "root",
    type: "root",
    tagName: "main",
    props: {},
    styles: { base: { "min-height": "100vh", margin: "0" } },
    children: [heroSection]
  };

  const retargetedTimelines = params.timelines.map((tl) => ({
    ...tl,
    targetNodeId: "style-kit-hero",
    pageId: "page-home"
  }));

  return WebsiteIRSchema.parse({
    schemaVersion: "2.0",
    projectId: "styling-import",
    title: `${params.title} (Styling & Animations)`,
    locale: "en-ZA",
    breakpoints: DEFAULT_BREAKPOINTS,
    tokens: params.tokens,
    assets: params.assets,
    components: [],
    sharedLayouts: [],
    navigation: [{ id: "nav-home", label: "Design Kit", pageId: "page-home", href: "/", target: "_self", order: 0 }],
    pages: [
      {
        id: "page-home",
        slug: "home",
        route: "/",
        title: `${params.title} — Styling & Animations`,
        isHome: true,
        seo: { title: `${params.title} — Styling & Animations` },
        root
      }
    ],
    activePageId: "page-home",
    root,
    motion: {
      reducedMotionPolicy: "respect",
      timelines: retargetedTimelines
    },
    integrations: params.integrations,
    revisions: [],
    provenance: {
      createdBy: "url-import",
      sourceUrl: params.sourceUrl,
      capturedAt: params.capturedAt,
      observedVsInferred: [
        { aspect: "design-system-and-animations", mode: "observed", confidence: 0.95, note: "Imported via Import Styling & Animations wizard branch" }
      ],
      unsupportedFeatures: params.failedAssets.slice(0, 20).map((f) => ({
        feature: `External asset could not be fetched (${f.reason})`,
        severity: "info" as const,
        location: f.url,
        fallback: "Retained original metadata in provenance"
      }))
    }
  });
}

// ============================================================================
// Main URL Import Pipeline (Full Site & Styling + Animations)
// ============================================================================

export async function importWebsiteFromUrl(
  principal: Principal,
  input: DeepUrlImportInput
): Promise<DeepUrlImportResult> {
  const importScope: UrlImportScope = input.importScope ?? "full";
  const isStylingOnly = importScope === "styling-and-animations";
  const maxAssets = input.maxAssets ?? (isStylingOnly ? 300 : 250);
  const maxAssetBytes = input.maxAssetBytes ?? 10 * 1024 * 1024;
  const maxTotalBytes = input.maxTotalBytes ?? 100 * 1024 * 1024;
  const crawlPolicy = input.crawlPolicy;
  const assetFetchPolicy: SafeCrawlPolicyOptions = crawlPolicy
    ? { ...crawlPolicy, requestTimeoutMs: crawlPolicy.requestTimeoutMs ?? 30_000 }
    : { requestTimeoutMs: 30_000 };
  const fetcher: UrlAssetFetcher = input.fetcher ?? ((u, limit) => fetchPublicUrl(u, limit ?? maxAssetBytes, 5, undefined, undefined, assetFetchPolicy));
  const storage = input.storage ?? getAssetStorage();
  const capturedAt = new Date().toISOString();
  const baseTag = isStylingOnly ? "styling-import" : "url-import";

  const document = parse(input.html, { scriptingEnabled: false });

  // Respect <base href="..."> if present so relative assets resolve accurately on subdirectory URLs
  let resolveBaseUrl = input.pageUrl;
  function findBaseHref(node: HtmlNode): string | undefined {
    if (isElement(node) && node.tagName.toLowerCase() === "base") {
      return getAttr(node, "href");
    }
    if ("childNodes" in node) {
      for (const child of node.childNodes) {
        const found = findBaseHref(child);
        if (found) return found;
      }
    }
    return undefined;
  }
  const baseHref = findBaseHref(document);
  if (baseHref) {
    const parsedBase = resolveCandidateUrl(baseHref, input.pageUrl);
    if (parsedBase) resolveBaseUrl = parsedBase;
  }

  // 1. Discover ALL resources, <link>, <script>, inline code, inline style attributes & *.* references in exact document order
  const orderedCssEntries: Array<{ kind: "external"; url: URL } | { kind: "inline"; css: string }> = [];
  const externalScriptUrls: URL[] = [];
  const otherResourceUrls: Array<{ url: URL; alt?: string; preferredKind?: AssetReference["kind"] }> = [];
  const inlineScripts: Array<{ content: string; mimeType: string; ext: string }> = [];
  const inlineSvgs: string[] = [];
  const inlineStyleAttrSnippets: Array<{ selector: string; style: string }> = [];
  const inlineEventSnippets: Array<{ selector: string; event: string; code: string }> = [];
  const detectedAosTypes: string[] = [];

  const seenExternalUrls = new Set<string>();
  const addOtherUrl = (raw: string | undefined, alt?: string, preferredKind?: AssetReference["kind"]) => {
    const resolved = resolveCandidateUrl(raw, resolveBaseUrl);
    if (!resolved) return;
    const key = resolved.toString();
    if (seenExternalUrls.has(key)) return;
    seenExternalUrls.add(key);
    otherResourceUrls.push({ url: resolved, alt, preferredKind });
  };

  function elementSelectorLabel(el: HtmlElement): string {
    const id = getAttr(el, "id");
    const cls = (getAttr(el, "class") ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2).join(".");
    return `${el.tagName}${id ? `#${id}` : ""}${cls ? `.${cls}` : ""}`;
  }

  function walkDom(node: HtmlNode) {
    if (isElement(node)) {
      const tag = node.tagName.toLowerCase();
      if (tag === "link") {
        const relTokens = (getAttr(node, "rel") ?? "").toLowerCase().split(/\s+/).filter(Boolean);
        const asAttr = (getAttr(node, "as") ?? "").toLowerCase();
        const href = getAttr(node, "href");
        const resolved = resolveCandidateUrl(href, resolveBaseUrl);
        if (resolved) {
          const ext = extractPathnameExt(resolved.pathname);
          const isStylesheet = relTokens.includes("stylesheet")
            || ((relTokens.includes("preload") || relTokens.includes("prefetch")) && asAttr === "style")
            || ext === ".css";
          const isScript = ((relTokens.includes("preload") || relTokens.includes("modulepreload") || relTokens.includes("prefetch")) && asAttr === "script")
            || [".js", ".mjs", ".cjs"].includes(ext);

          if (isStylesheet) {
            if (!seenExternalUrls.has(resolved.toString())) {
              seenExternalUrls.add(resolved.toString());
              orderedCssEntries.push({ kind: "external", url: resolved });
            }
          } else if (isScript) {
            if (!seenExternalUrls.has(resolved.toString())) {
              seenExternalUrls.add(resolved.toString());
              externalScriptUrls.push(resolved);
            }
          } else {
            const isExplicitResourceRel = relTokens.some((r) =>
              ["icon", "shortcut", "apple-touch-icon", "mask-icon", "manifest", "preload", "prefetch", "modulepreload", "fluid-icon"].includes(r)
            );
            const isNonResourceNavRel = relTokens.length > 0 && relTokens.every((r) => NON_RESOURCE_LINK_RELS.has(r));
            if (isExplicitResourceRel || (!isNonResourceNavRel && hasDownloadableFileExtension(resolved))) {
              addOtherUrl(href);
            }
          }
        }
      } else if (tag === "style") {
        const cssText = fullText(node).trim();
        if (cssText) orderedCssEntries.push({ kind: "inline", css: cssText });
      } else if (tag === "script") {
        const src = getAttr(node, "src") ?? getAttr(node, "data-src");
        if (src) {
          const resolved = resolveCandidateUrl(src, resolveBaseUrl);
          if (resolved && !seenExternalUrls.has(resolved.toString())) {
            seenExternalUrls.add(resolved.toString());
            externalScriptUrls.push(resolved);
          }
        } else {
          const body = fullText(node).trim();
          if (body) {
            const typeAttr = (getAttr(node, "type") ?? "").toLowerCase();
            const isJson = typeAttr.includes("json") || typeAttr === "importmap";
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
      } else if (tag === "object") {
        addOtherUrl(getAttr(node, "data"));
      } else if (tag === "embed" || tag === "track" || tag === "lottie-player" || tag === "dotlottie-player" || tag === "model-viewer") {
        addOtherUrl(getAttr(node, "src"));
        addOtherUrl(getAttr(node, "poster"), undefined, "image");
        addOtherUrl(getAttr(node, "environment-image"), undefined, "image");
      } else if (tag === "meta") {
        const prop = (getAttr(node, "property") ?? getAttr(node, "name") ?? "").toLowerCase();
        if (prop === "og:image" || prop === "twitter:image" || prop === "msapplication-tileimage") {
          addOtherUrl(getAttr(node, "content"), undefined, "image");
        }
      } else if (tag === "a") {
        const href = getAttr(node, "href");
        const resolved = resolveCandidateUrl(href, resolveBaseUrl);
        if (resolved && hasDownloadableFileExtension(resolved)) {
          addOtherUrl(href);
        }
      } else if (tag === "svg") {
        const svgMarkup = serializeSvg(node);
        if (svgMarkup.length > 0 && svgMarkup.length <= 512 * 1024 && inlineSvgs.length < 40) {
          inlineSvgs.push(svgMarkup);
        }
      }

      // Inspect attributes for inline styles, inline event handlers, AOS animations & data-* file references
      const selectorLabel = elementSelectorLabel(node);
      for (const attr of node.attrs) {
        const attrName = attr.name.toLowerCase();
        const attrVal = attr.value.trim();
        if (!attrVal) continue;

        if (attrName === "style") {
          if (inlineStyleAttrSnippets.length < 300) {
            inlineStyleAttrSnippets.push({ selector: selectorLabel, style: attrVal });
          }
          if (attrVal.includes("url(")) {
            const { urls } = extractCssUrls(attrVal);
            for (const u of urls) addOtherUrl(u);
          }
        } else if (attrName === "data-aos") {
          detectedAosTypes.push(attrVal);
        } else if (attrName.startsWith("on") && attrName.length > 3 && inlineEventSnippets.length < 100) {
          inlineEventSnippets.push({ selector: selectorLabel, event: attrName, code: attrVal });
        } else if (attrName.startsWith("data-") && attrName !== "data-aos" && attrVal.length < 500) {
          const resolved = resolveCandidateUrl(attrVal, resolveBaseUrl);
          if (resolved && hasDownloadableFileExtension(resolved)) {
            addOtherUrl(attrVal);
          }
        }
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
  const fetchedJsContents: Array<{ label: string; content: string; baseUrl: URL }> = [];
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
      validateSourceUrl(url, crawlPolicy);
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

  // 3. Fetch external & inline stylesheets in EXACT document cascade order (up to 100 sheets, @import depth <= 2)
  const fetchedStylesheets: Array<{ baseUrl: URL; css: string; sourceUrl?: string; filename: string; isInline: boolean }> = [];
  const fetchedCssUrlSet = new Set<string>();
  let inlineStyleIndex = 0;

  async function fetchStylesheetRecursive(cssUrl: URL, depth: number) {
    const key = cssUrl.toString();
    if (depth > 2 || fetchedCssUrlSet.has(key) || fetchedStylesheets.length >= 100) return;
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

    // Queue all CSS url(...) assets (fonts, background images, icons, masks, cursors)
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
    if (fetchedStylesheets.length >= 100) break;
    if (entry.kind === "external") {
      await fetchStylesheetRecursive(entry.url, 0);
    } else {
      const { imports, urls } = extractCssUrls(entry.css);
      for (const imp of imports) {
        const impUrl = resolveCandidateUrl(imp, resolveBaseUrl);
        if (impUrl) await fetchStylesheetRecursive(impUrl, 1);
      }
      for (const u of urls) {
        const assetUrl = resolveCandidateUrl(u, resolveBaseUrl);
        if (assetUrl && !seenExternalUrls.has(assetUrl.toString())) {
          seenExternalUrls.add(assetUrl.toString());
          otherResourceUrls.push({ url: assetUrl });
        }
      }
      fetchedStylesheets.push({
        baseUrl: resolveBaseUrl,
        css: entry.css,
        filename: `inline-style-${++inlineStyleIndex}.css`,
        isInline: true
      });
    }
  }

  // 4. Fetch ALL external scripts, media, fonts, icons, documents, manifests & *.* linked resources (concurrent batches of 6)
  const downloadQueue: Array<{ url: URL; alt?: string; preferredKind?: AssetReference["kind"]; isScript?: boolean }> = [
    ...externalScriptUrls.map((url) => ({ url, preferredKind: "script" as const, isScript: true })),
    ...otherResourceUrls
  ].slice(0, maxAssets);

  const secondaryJsDiscoveredUrls: URL[] = [];
  const BATCH_SIZE = 12;

  async function downloadBatch(items: Array<{ url: URL; alt?: string; preferredKind?: AssetReference["kind"]; isScript?: boolean }>, offset: number) {
    for (let i = 0; i < items.length; i += BATCH_SIZE) {
      const batch = items.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (item, batchIdx) => {
          const res = await safeFetchRemote(item.url);
          if (!res) return;
          const headerMime = String(res.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
          const mimeType = headerMime && headerMime !== "application/octet-stream"
            ? headerMime
            : inferMimeFromUrl(res.url.toString(), item.isScript ? "application/javascript" : "application/octet-stream");
          const filename = safeFilenameFromUrl(res.url, mimeType, offset + i + batchIdx + 1);
          const kind = item.preferredKind ?? classifyAssetKind(mimeType, filename);

          if (kind === "script" || mimeType.includes("javascript")) {
            const jsText = res.body.toString("utf8");
            fetchedJsContents.push({ label: filename, content: jsText, baseUrl: res.url });
            for (const refUrl of extractJsReferencedUrls(jsText, res.url)) {
              const key = refUrl.toString();
              if (!seenExternalUrls.has(key) && secondaryJsDiscoveredUrls.length < 60) {
                seenExternalUrls.add(key);
                secondaryJsDiscoveredUrls.push(refUrl);
              }
            }
          }

          await persistVaultAsset({
            bytes: res.body,
            filename,
            mimeType,
            kind,
            originalUrl: item.url.toString(),
            alt: item.alt,
            tags: [baseTag, "url-import", kind]
          });
        })
      );
    }
  }

  await downloadBatch(downloadQueue, 0);

  // Also scan inline <script> blocks for referenced *.* asset URLs (e.g. Lottie JSON, GLB, WASM, CSS, JS, images, fonts)
  for (let i = 0; i < inlineScripts.length; i += 1) {
    const inlineScript = inlineScripts[i];
    if (inlineScript.ext === ".js") {
      fetchedJsContents.push({ label: `inline-script-${i + 1}.js`, content: inlineScript.content, baseUrl: resolveBaseUrl });
    }
    for (const refUrl of extractJsReferencedUrls(inlineScript.content, resolveBaseUrl)) {
      const key = refUrl.toString();
      if (!seenExternalUrls.has(key) && secondaryJsDiscoveredUrls.length < 60) {
        seenExternalUrls.add(key);
        secondaryJsDiscoveredUrls.push(refUrl);
      }
    }
  }

  // Download any *.* files discovered inside external or inline JS scripts (within remaining maxAssets budget)
  const remainingBudget = Math.max(0, maxAssets - downloadQueue.length);
  if (secondaryJsDiscoveredUrls.length > 0 && remainingBudget > 0) {
    const extraCssUrls = secondaryJsDiscoveredUrls.filter((u) => extractPathnameExt(u.pathname) === ".css");
    const extraOtherUrls = secondaryJsDiscoveredUrls.filter((u) => extractPathnameExt(u.pathname) !== ".css");
    for (const cssUrl of extraCssUrls.slice(0, 15)) {
      await fetchStylesheetRecursive(cssUrl, 1);
    }
    await downloadBatch(
      extraOtherUrls.slice(0, remainingBudget).map((url) => ({ url })),
      downloadQueue.length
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
      tags: [baseTag, "url-import", "stylesheet", ...(sheet.isInline ? ["inline-css"] : ["external-css"])]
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
      tags: [baseTag, "url-import", script.ext === ".json" ? "json-data" : "inline-js"]
    });
  }

  for (let i = 0; i < inlineSvgs.length; i += 1) {
    await persistVaultAsset({
      bytes: Buffer.from(inlineSvgs[i], "utf8"),
      filename: `inline-graphic-${i + 1}.svg`,
      mimeType: "image/svg+xml",
      kind: "svg",
      tags: [baseTag, "url-import", "svg", "inline-svg"]
    });
  }

  // 7. Rewrite HTML asset URLs -> local /api/assets/<id> and compile full Design System via Design Intelligence
  const rewrittenHtml = rewriteHtmlUrls(input.html, resolveBaseUrl, urlToVaultPath);
  const compiled = compileDesignIntelligence({
    projectId: "import",
    html: rewrittenHtml,
    stylesheets: rewrittenStylesheets,
    fallbackTitle: input.fallbackTitle ?? input.pageUrl.hostname,
    sourceUrl: input.pageUrl.toString(),
    preserveOnlyInlineStyles: true,
    observedViewports: input.observedViewports
  });

  // 8. Persist structured code snippets (inline style attributes, design tokens, CSS animations, JS animations, inline handlers)
  let codeSnippetsCount = 0;

  if (inlineStyleAttrSnippets.length > 0) {
    const inlineAttrsCss = [
      `/* Extracted Inline style="..." Attributes (${inlineStyleAttrSnippets.length} elements) */`,
      ...inlineStyleAttrSnippets.map((entry, idx) =>
        `/* #${idx + 1} */ ${entry.selector} { ${rewriteCssAssetUrls(entry.style, input.pageUrl, urlToVaultPath)} }`
      )
    ].join("\n");
    const savedSnippet = await persistVaultAsset({
      bytes: Buffer.from(sanitizeImportedCss(inlineAttrsCss), "utf8"),
      filename: "inline-style-attributes-snippet.css",
      mimeType: "text/css",
      kind: "document",
      tags: [baseTag, "code-snippet", "inline-css", "styling-import"]
    });
    if (savedSnippet) codeSnippetsCount += 1;
  }

  const designSystemSnippet = extractDesignSystemSnippetCss(compiled.website.tokens, rewrittenStylesheets);
  if (designSystemSnippet.length > 70) {
    const savedSnippet = await persistVaultAsset({
      bytes: Buffer.from(designSystemSnippet, "utf8"),
      filename: "design-system-tokens-snippet.css",
      mimeType: "text/css",
      kind: "document",
      tags: [baseTag, "code-snippet", "design-system", "styling-import"]
    });
    if (savedSnippet) codeSnippetsCount += 1;
  }

  const cssAnimationsSnippet = extractCssAnimationSnippetText(rewrittenStylesheets);
  if (cssAnimationsSnippet.length > 0) {
    const savedSnippet = await persistVaultAsset({
      bytes: Buffer.from(sanitizeImportedCss(cssAnimationsSnippet), "utf8"),
      filename: "extracted-animations-snippet.css",
      mimeType: "text/css",
      kind: "document",
      tags: [baseTag, "code-snippet", "animations", "styling-import"]
    });
    if (savedSnippet) codeSnippetsCount += 1;
  }

  const jsAnimationExtract = extractJsAnimationSnippets(fetchedJsContents);
  if (jsAnimationExtract.snippetCode.length > 0) {
    const savedSnippet = await persistVaultAsset({
      bytes: Buffer.from(jsAnimationExtract.snippetCode, "utf8"),
      filename: "extracted-js-animation-snippets.js",
      mimeType: "application/javascript",
      kind: "script",
      tags: [baseTag, "code-snippet", "animations", "js-snippet", "styling-import"]
    });
    if (savedSnippet) codeSnippetsCount += 1;
  }

  if (inlineEventSnippets.length > 0) {
    const handlersCode = [
      `/* Extracted Inline Event Handler Snippets (${inlineEventSnippets.length} handlers — read-only archive) */`,
      ...inlineEventSnippets.map((h) => `// ${h.selector} [${h.event}]\n// ${h.code.replace(/\r?\n/g, " ")}`)
    ].join("\n\n");
    const savedSnippet = await persistVaultAsset({
      bytes: Buffer.from(handlersCode, "utf8"),
      filename: "inline-event-handlers-snippet.js",
      mimeType: "application/javascript",
      kind: "script",
      tags: [baseTag, "code-snippet", "inline-js", "styling-import"]
    });
    if (savedSnippet) codeSnippetsCount += 1;
  }

  // 9. Extract CSS @keyframes, AOS, and JS animations into canonical Motion Studio timelines & detect framework integrations
  const primaryPage = compiled.website.pages[0];
  const primaryTargetNodeId = primaryPage?.root.children[0]?.id ?? compiled.website.root.id;
  const extractedTimelines = extractAnimationsToTimelines({
    stylesheets: rewrittenStylesheets,
    jsSynthesized: jsAnimationExtract.synthesizedTimelines,
    aosTypes: detectedAosTypes,
    targetNodeId: primaryTargetNodeId,
    pageId: primaryPage?.id ?? compiled.website.activePageId
  });

  const detectedIntegrations = detectFrameworkIntegrations(
    [
      ...fetchedStylesheets.map((s) => s.sourceUrl ?? ""),
      ...externalScriptUrls.map((u) => u.toString())
    ],
    rewrittenStylesheets,
    jsAnimationExtract.detectedLibraries
  );

  // Attach vault assetRefIds onto compiled DOM nodes
  for (const page of compiled.website.pages) {
    attachAssetRefIdsToNodes(page.root, vaultPathToRefId);
  }
  attachAssetRefIdsToNodes(compiled.website.root, vaultPathToRefId);

  const mergedIntegrations = [...compiled.website.integrations];
  for (const integ of detectedIntegrations) {
    if (!mergedIntegrations.some((i) => i.id === integ.id)) {
      mergedIntegrations.push(integ);
    }
  }

  const websiteWithAssets: WebsiteIR = isStylingOnly && !input.appendToProjectId
    ? buildStylingShowcaseWebsite({
        sourceUrl: input.pageUrl.toString(),
        title: compiled.website.title || input.fallbackTitle || input.pageUrl.hostname,
        tokens: compiled.website.tokens,
        assets: assetRefs,
        timelines: extractedTimelines,
        integrations: mergedIntegrations,
        capturedAt,
        failedAssets
      })
    : {
        ...compiled.website,
        assets: assetRefs,
        motion: {
          ...compiled.website.motion,
          timelines: [...compiled.website.motion.timelines, ...extractedTimelines]
        },
        integrations: mergedIntegrations,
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

  // 10. Save project (or merge styling/content in-place when appendToProjectId is provided — zero duplicate projects!)
  let saved: { project: { id: string; name: string }; website: WebsiteIR };
  if (input.appendToProjectId) {
    const label = isStylingOnly
      ? `Import Styling & Animations (${input.pageUrl.hostname})`
      : `Resume Wizard URL append (${input.pageUrl.hostname})`;
    const appended = await appendToProject(
      principal,
      input.appendToProjectId,
      websiteWithAssets,
      label,
      { stylingOnly: isStylingOnly }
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
  const extSet = new Set<string>();
  for (const ref of assetRefs) {
    byKind[ref.kind] = (byKind[ref.kind] ?? 0) + 1;
    const ext = path.extname((ref.filename ?? "").toLowerCase());
    if (ext) extSet.add(ext);
  }

  return {
    projectId: saved.project.id,
    website: saved.website,
    summary: {
      importScope,
      totalAssetsCopied: assetRefs.length,
      byKind,
      stylesheetsCount,
      inlineStylesCount,
      inlineStyleAttributesCount: inlineStyleAttrSnippets.length,
      scriptsCount: externalScriptUrls.length,
      inlineScriptsCount,
      codeSnippetsCount,
      animationsExtracted: extractedTimelines.length,
      designTokensCount: saved.website.tokens.length,
      componentsCount: saved.website.components.length,
      fileExtensionsFound: [...extSet].sort(),
      failedAssets
    }
  };
}
