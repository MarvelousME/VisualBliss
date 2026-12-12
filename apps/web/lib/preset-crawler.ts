import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  classifyPresetCategoryAndTargets,
  type ElementPreset,
  type ElementPresetCatalogFile,
  type ElementPresetCatalogMeta
} from "@visualbliss/library";
import type { WebsiteNodeType } from "@visualbliss/shared";
import { fetchPublicUrl, isAllowedByRobots, validateSourceUrl, type SafeCrawlPolicyOptions } from "./safe-crawl";

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function stripTagsAndDecode(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]+>/g, "")).trim();
}

export function extractPresetFromHtmlPage(url: string, pageHtml: string): ElementPreset | null {
  const titleMatch = pageHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = titleMatch ? stripTagsAndDecode(titleMatch[1]) : "";
  if (!rawTitle || /^404\b|page not found/i.test(rawTitle)) return null;

  // Clean trailing site suffixes like " | CSS" or " — FreeFrontend"
  const title = rawTitle
    .replace(/\s*\|\s*(?:CSS|HTML|JS|JavaScript|FreeFrontend|CodePen)[\s|a-zA-Z]*$/i, "")
    .replace(/\s*[—–-]\s*FreeFrontend$/i, "")
    .trim() || rawTitle;

  const descMatch =
    pageHtml.match(/<meta[^>]*name=["']?description["']?[^>]*content=["']([^"']+)["']/i)
    ?? pageHtml.match(/<meta[^>]*content=["']([^"']+)["'][^>]*name=["']?description["']?/i);
  const description = descMatch ? decodeHtmlEntities(descMatch[1]).trim().slice(0, 320) : "";

  // 1. Primary extractor: FreeFrontend tab-panel structure (id=tab-html-..., id=tab-css-..., id=tab-js-...)
  const htmlPanelMatch = pageHtml.match(/id=["']?tab-html-[a-zA-Z0-9_-]+["']?[^>]*>[\s\S]*?<pre[^>]*>([\s\S]*?)<\/pre>/i);
  const cssPanelMatch = pageHtml.match(/id=["']?tab-css-[a-zA-Z0-9_-]+["']?[^>]*>[\s\S]*?<pre[^>]*>([\s\S]*?)<\/pre>/i);
  const jsPanelMatch = pageHtml.match(/id=["']?tab-js-[a-zA-Z0-9_-]+["']?[^>]*>[\s\S]*?<pre[^>]*>([\s\S]*?)<\/pre>/i);

  let html = htmlPanelMatch ? stripTagsAndDecode(htmlPanelMatch[1]) : "";
  let css = cssPanelMatch ? stripTagsAndDecode(cssPanelMatch[1]) : "";
  let js = jsPanelMatch ? stripTagsAndDecode(jsPanelMatch[1]) : "";

  // 2. Generic fallback for any other code snippet website (<code class="language-html|css|js">)
  if (!html && !css && !js) {
    const langHtml = pageHtml.match(/<code[^>]*class=["'][^"']*(?:language-html|lang-html|html)[^"']*["'][^>]*>([\s\S]*?)<\/code>/i);
    const langCss = pageHtml.match(/<code[^>]*class=["'][^"']*(?:language-css|lang-css|language-scss|css)[^"']*["'][^>]*>([\s\S]*?)<\/code>/i);
    const langJs = pageHtml.match(/<code[^>]*class=["'][^"']*(?:language-js|language-javascript|lang-js|javascript)[^"']*["'][^>]*>([\s\S]*?)<\/code>/i);
    if (langHtml) html = stripTagsAndDecode(langHtml[1]);
    if (langCss) css = stripTagsAndDecode(langCss[1]);
    if (langJs) js = stripTagsAndDecode(langJs[1]);
  }

  // Must have meaningful CSS or HTML code to be a valid preset
  if (css.length < 15 && html.length < 15) return null;

  // Extract external dependencies referenced in CSS @import or HTML/JS links (fonts, GSAP, Three.js, etc.)
  const deps = new Set<string>();
  for (const m of `${css}\n${html}\n${js}`.matchAll(/https?:\/\/(?:fonts\.googleapis\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|unpkg\.com|esm\.sh)[^"'\s)]+/gi)) {
    deps.add(m[0]);
  }

  const parsedUrl = new URL(url);
  const slug = parsedUrl.pathname
    .split("/")
    .filter(Boolean)
    .pop()
    ?.replace(/[^a-zA-Z0-9_-]/g, "-")
    .slice(0, 120) || `preset-${Date.now()}`;

  const { category, targetElementTypes, tags } = classifyPresetCategoryAndTargets(title, slug, description, html, css);

  return {
    id: `ff-${slug}`.slice(0, 128),
    slug,
    title: title.slice(0, 140),
    description,
    category,
    tags,
    targetElementTypes,
    sourceUrl: url,
    html: html.slice(0, 40_000),
    css: css.slice(0, 60_000),
    js: js.slice(0, 50_000),
    externalDeps: [...deps].slice(0, 12),
    hasAnimation: /@keyframes|animation\s*:|transition\s*:|gsap\.|requestAnimationFrame/i.test(`${css}\n${js}`),
    hasJs: js.length > 0
  };
}

export async function discoverSitePresetUrls(
  originUrl: URL,
  maxPages: number,
  crawlPolicy?: SafeCrawlPolicyOptions
): Promise<string[]> {
  validateSourceUrl(originUrl, crawlPolicy);
  const discovered: string[] = [];
  const seen = new Set<string>();

  // 1. Try /sitemap.xml first (fast, structured, zero wasted crawl bandwidth)
  try {
    const sitemapUrl = new URL("/sitemap.xml", originUrl);
    const res = await fetchPublicUrl(sitemapUrl, 8 * 1024 * 1024, 3, undefined, undefined, {
      ...crawlPolicy,
      requestTimeoutMs: 25_000
    });
    if (res.status === 200) {
      const xml = res.body.toString("utf8");
      const allLocs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/gi)]
        .map((m) => m[1].trim())
        .filter((u) => {
          try {
            const parsed = new URL(u);
            return parsed.origin === originUrl.origin && !parsed.search;
          } catch {
            return false;
          }
        });

      // Intelligent prioritization: if site has /code/ pages (e.g. freefrontend.com), prioritize all /code/ pages and skip legacy /-/ 404 stubs
      const codeLocs = allLocs.filter((u) => /\/code\/[^/]+/i.test(u));
      const prioritized = codeLocs.length > 0
        ? codeLocs
        : allLocs.filter((u) => !/\/-\/\d{4}\//i.test(u) && !/\/404/i.test(u));

      for (const u of prioritized) {
        if (!seen.has(u) && discovered.length < maxPages) {
          seen.add(u);
          discovered.push(u);
        }
      }
    }
  } catch {
    // Fall back to direct page & link discovery
  }

  // 2. Fallback: crawl starting page and extract same-origin links
  if (discovered.length === 0) {
    discovered.push(originUrl.toString());
    seen.add(originUrl.toString());
    try {
      const res = await fetchPublicUrl(originUrl, 3 * 1024 * 1024, 5, undefined, undefined, {
        ...crawlPolicy,
        requestTimeoutMs: 25_000
      });
      if (res.status === 200) {
        const html = res.body.toString("utf8");
        for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) {
          try {
            const candidate = new URL(m[1], res.url);
            if (candidate.origin !== originUrl.origin || candidate.search) continue;
            if (/\.(?:png|jpe?g|gif|webp|svg|ico|css|js|pdf|zip|woff2?)$/i.test(candidate.pathname)) continue;
            const key = candidate.toString();
            if (!seen.has(key) && discovered.length < maxPages) {
              seen.add(key);
              discovered.push(key);
            }
          } catch {
            // ignore malformed href
          }
        }
      }
    } catch {
      // ignore
    }
  }

  return discovered.slice(0, maxPages);
}

export async function crawlWebsiteForPresets(options: {
  sourceUrl: string;
  maxPages?: number;
  concurrency?: number;
  crawlPolicy?: SafeCrawlPolicyOptions;
  onProgress?: (done: number, total: number, extracted: number) => void;
}): Promise<ElementPresetCatalogFile> {
  const originUrl = new URL(options.sourceUrl);
  validateSourceUrl(originUrl, options.crawlPolicy);

  const allowed = await isAllowedByRobots(originUrl, options.crawlPolicy);
  if (!allowed) {
    throw new Error(`Crawling ${originUrl.origin} is disallowed by robots.txt`);
  }

  const maxPages = Math.max(1, Math.min(1000, options.maxPages ?? 700));
  const concurrency = Math.max(1, Math.min(16, options.concurrency ?? 10));
  const urls = await discoverSitePresetUrls(originUrl, maxPages, options.crawlPolicy);

  const presets: ElementPreset[] = [];
  const seenIds = new Set<string>();
  let skipped404OrEmpty = 0;
  let completed = 0;

  for (let i = 0; i < urls.length; i += concurrency) {
    const batch = urls.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (pageUrl) => {
        try {
          const parsed = new URL(pageUrl);
          validateSourceUrl(parsed, options.crawlPolicy);
          const res = await fetchPublicUrl(parsed, 3 * 1024 * 1024, 3, undefined, undefined, {
            ...options.crawlPolicy,
            requestTimeoutMs: 20_000
          });
          if (res.status !== 200) {
            skipped404OrEmpty += 1;
            return;
          }
          const preset = extractPresetFromHtmlPage(res.url.toString(), res.body.toString("utf8"));
          if (!preset) {
            skipped404OrEmpty += 1;
            return;
          }
          if (!seenIds.has(preset.id)) {
            seenIds.add(preset.id);
            presets.push(preset);
          }
        } catch {
          skipped404OrEmpty += 1;
        } finally {
          completed += 1;
        }
      })
    );
    options.onProgress?.(completed, urls.length, presets.length);
  }

  const categories: Record<string, number> = {};
  for (const p of presets) {
    categories[p.category] = (categories[p.category] ?? 0) + 1;
  }

  const meta: ElementPresetCatalogMeta = {
    sourceOrigin: originUrl.origin,
    crawledAt: new Date().toISOString(),
    totalPagesScanned: urls.length,
    totalPresetsImported: presets.length,
    skipped404OrEmpty,
    categories
  };

  return { meta, presets };
}

// ============================================================================
// Local Catalog Storage & Fast In-Memory Search Cache
// ============================================================================

function resolveDataDir(): string {
  const candidates = [
    path.resolve(process.cwd(), "apps/web/data"),
    path.resolve(process.cwd(), "data")
  ];
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  const fallback = candidates[0];
  mkdirSync(fallback, { recursive: true });
  return fallback;
}

let cachedCatalog: { loadedAt: number; files: ElementPresetCatalogFile[]; allPresets: ElementPreset[] } | null = null;

export function invalidatePresetCatalogCache(): void {
  cachedCatalog = null;
}

export function savePresetCatalogToDisk(filename: string, catalog: ElementPresetCatalogFile): string {
  const dir = resolveDataDir();
  mkdirSync(dir, { recursive: true });
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "-");
  const fullPath = path.join(dir, safeName);
  writeFileSync(fullPath, JSON.stringify(catalog), "utf8");
  invalidatePresetCatalogCache();
  return fullPath;
}

export function loadAllLocalPresetCatalogs(): {
  meta: {
    totalPresets: number;
    sources: ElementPresetCatalogMeta[];
    categories: Record<string, number>;
  };
  presets: ElementPreset[];
} {
  if (cachedCatalog && Date.now() - cachedCatalog.loadedAt < 30_000) {
    const categories: Record<string, number> = {};
    for (const p of cachedCatalog.allPresets) {
      categories[p.category] = (categories[p.category] ?? 0) + 1;
    }
    return {
      meta: {
        totalPresets: cachedCatalog.allPresets.length,
        sources: cachedCatalog.files.map((f) => f.meta),
        categories
      },
      presets: cachedCatalog.allPresets
    };
  }

  const dir = resolveDataDir();
  const files: ElementPresetCatalogFile[] = [];
  const allPresets: ElementPreset[] = [];
  const seenIds = new Set<string>();

  for (const fname of ["freefrontend-presets.json", "custom-crawled-presets.json"]) {
    const full = path.join(dir, fname);
    if (!existsSync(full)) continue;
    try {
      const parsed = JSON.parse(readFileSync(full, "utf8")) as ElementPresetCatalogFile;
      if (parsed && Array.isArray(parsed.presets)) {
        files.push(parsed);
        for (const p of parsed.presets) {
          if (!seenIds.has(p.id)) {
            seenIds.add(p.id);
            allPresets.push(p);
          }
        }
      }
    } catch {
      // ignore corrupted file
    }
  }

  cachedCatalog = { loadedAt: Date.now(), files, allPresets };
  const categories: Record<string, number> = {};
  for (const p of allPresets) {
    categories[p.category] = (categories[p.category] ?? 0) + 1;
  }

  return {
    meta: {
      totalPresets: allPresets.length,
      sources: files.map((f) => f.meta),
      categories
    },
    presets: allPresets
  };
}

export function queryLocalPresets(params: {
  q?: string;
  category?: string;
  elementType?: WebsiteNodeType | "";
  tech?: "all" | "css-only" | "with-js" | "animated";
  limit?: number;
  offset?: number;
}) {
  const { meta, presets } = loadAllLocalPresetCatalogs();
  const q = (params.q ?? "").trim().toLowerCase();
  const category = (params.category ?? "").trim();
  const elementType = params.elementType || "";
  const tech = params.tech ?? "all";

  let filtered = presets;
  if (category && category !== "All" && category !== "Recommended") {
    filtered = filtered.filter((p) => p.category === category);
  }
  if (category === "Recommended" && elementType) {
    filtered = filtered.filter((p) => p.targetElementTypes.includes(elementType));
  }
  if (tech === "css-only") {
    filtered = filtered.filter((p) => !p.hasJs);
  } else if (tech === "with-js") {
    filtered = filtered.filter((p) => p.hasJs);
  } else if (tech === "animated") {
    filtered = filtered.filter((p) => p.hasAnimation);
  }
  if (q) {
    const terms = q.split(/\s+/).filter(Boolean);
    filtered = filtered.filter((p) => {
      const hay = `${p.title} ${p.description} ${p.category} ${p.tags.join(" ")}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }

  // When an elementType is selected and category is All, softly float matching element presets first
  if (elementType && (!category || category === "All") && !q) {
    filtered = [...filtered].sort((a, b) => {
      const aMatch = a.targetElementTypes.includes(elementType) ? 1 : 0;
      const bMatch = b.targetElementTypes.includes(elementType) ? 1 : 0;
      return bMatch - aMatch;
    });
  }

  const total = filtered.length;
  const offset = Math.max(0, params.offset ?? 0);
  const limit = Math.max(1, Math.min(100, params.limit ?? 36));
  const items = filtered.slice(offset, offset + limit);

  return {
    meta,
    total,
    offset,
    limit,
    items
  };
}
