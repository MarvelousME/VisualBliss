import {
  DEFAULT_BREAKPOINTS,
  WebsiteIRSchema,
  collectAllNodes,
  htmlToWebsite,
  validateWebsiteIRIntegrity,
  type AssetReference,
  type WebsiteIR,
  type WebsiteNode,
  type WebsitePage
} from "@visualbliss/shared";
import { detectFrameworkAndInventory, type DetectedFramework, type UnsupportedFeatureReport } from "./framework-detector";
import { extractSafeZipInventory, type ZipFileEntry, type ZipSafetyLimits } from "./zip-safety";

export interface ZipImportResult {
  website: WebsiteIR;
  framework: DetectedFramework;
  confidence: number;
  entriesCount: number;
  inventory: Array<{ path: string; mimeType: string; byteLength: number; contentHash: string }>;
  extractedAssets: Array<{ ref: AssetReference; data: Buffer }>;
  stylesheets: Array<{ path: string; css: string }>;
  unsupportedFeatures: UnsupportedFeatureReport[];
  requiresIsolatedBuild: boolean;
}

/**
 * Extracts static HTML-like markup from a React/Next JSX/TSX source file without executing any JS.
 */
function extractMarkupFromJsx(source: string, fallbackTitle: string): string {
  // Look for JSX returned by component: return ( ... ) or return <...>
  const returnMatch = source.match(/return\s*\(\s*([\s\S]*?)\s*\)\s*;?/);
  const rawJsx = returnMatch?.[1] ?? source.match(/return\s+(<[\s\S]*?>[\s\S]*<\/[A-Za-z0-9]+>)/)?.[1] ?? "";
  if (!rawJsx.trim()) {
    return `<!doctype html><html><head><title>${fallbackTitle}</title></head><body><main><section><h1>${fallbackTitle}</h1><p>Imported component shell</p></section></main></body></html>`;
  }
  const cleaned = rawJsx
    // Strip JSX comments {/* ... */}
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    // Convert className="..." -> class="..."
    .replace(/\bclassName=/g, "class=")
    // Convert simple JSX string expressions {"text"} -> text
    .replace(/\{\s*["'`]([^"'`{}]+)["'`]\s*\}/g, "$1")
    // Replace remaining dynamic expressions {foo.bar} with safe readable placeholder
    .replace(/\{([^{}]+)\}/g, "")
    // Replace React fragments <>...</> with <div>...</div>
    .replace(/<>/g, "<div>")
    .replace(/<\/>/g, "</div>");

  return `<!doctype html><html><head><title>${fallbackTitle}</title></head><body>${cleaned}</body></html>`;
}

/**
 * Extracts static HTML structure from WordPress PHP templates without executing PHP.
 */
function extractMarkupFromPhp(source: string, fallbackTitle: string): string {
  const withoutPhp = source
    .replace(/<\?php[\s\S]*?\?>/gi, "")
    .replace(/<\?=[\s\S]*?\?>/gi, "")
    .replace(/<\?[\s\S]*?\?>/gi, "")
    .trim();
  if (!withoutPhp || !/<[a-z][\s\S]*>/i.test(withoutPhp)) {
    return `<!doctype html><html><head><title>${fallbackTitle}</title></head><body><main><section><h1>${fallbackTitle}</h1><p>Imported WordPress template</p></section></main></body></html>`;
  }
  return `<!doctype html><html><head><title>${fallbackTitle}</title></head><body>${withoutPhp}</body></html>`;
}

function assetKindFromMime(mime: string): AssetReference["kind"] {
  if (mime === "image/svg+xml") return "svg";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("font/")) return "font";
  if (mime.startsWith("audio/")) return "audio";
  if (mime === "application/pdf") return "document";
  return "other";
}

function prefixNodeIds(node: WebsiteNode, prefix: string): WebsiteNode {
  return {
    ...node,
    id: `${prefix}-${node.id}`,
    children: node.children.map((child) => prefixNodeIds(child, prefix))
  };
}

function resolveRelativeAssetPath(pageFilePath: string, src: string): string {
  const cleanSrc = src.split(/[?#]/)[0].trim();
  if (cleanSrc.startsWith("/")) return cleanSrc.slice(1).toLowerCase();
  const baseDir = pageFilePath.includes("/") ? pageFilePath.slice(0, pageFilePath.lastIndexOf("/") + 1) : "";
  const joined = `${baseDir}${cleanSrc}`;
  const parts: string[] = [];
  for (const seg of joined.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/").toLowerCase();
}

export async function importZipArchive(
  archiveBytes: Buffer,
  projectId = "import",
  limits?: Partial<ZipSafetyLimits>
): Promise<ZipImportResult> {
  const inventory = await extractSafeZipInventory(archiveBytes, limits);
  const detected = detectFrameworkAndInventory(inventory);

  if (detected.routes.length === 0) {
    throw new Error("ZIP archive does not contain any supported HTML, React, Next.js or WordPress pages");
  }

  const entryByPath = new Map<string, ZipFileEntry>(inventory.entries.map((e) => [e.path, e]));

  // Build AssetReferences for all discovered media/font assets
  const extractedAssets: Array<{ ref: AssetReference; data: Buffer }> = [];
  const assetByRelPath = new Map<string, AssetReference>();
  const assetByBasename = new Map<string, AssetReference>();

  detected.assets.forEach((assetEntry, idx) => {
    const relPath = detected.rootPrefix && assetEntry.path.startsWith(detected.rootPrefix)
      ? assetEntry.path.slice(detected.rootPrefix.length)
      : assetEntry.path;
    const ref: AssetReference = {
      id: `asset-zip-${idx + 1}`,
      kind: assetKindFromMime(assetEntry.mimeType),
      mimeType: assetEntry.mimeType,
      filename: assetEntry.path.split("/").at(-1),
      localPath: relPath,
      contentHash: assetEntry.contentHash,
      byteLength: assetEntry.byteLength,
      provenance: {
        sourceType: "zip",
        sourceRef: assetEntry.path,
        capturedAt: new Date().toISOString()
      }
    };
    extractedAssets.push({ ref, data: assetEntry.data });
    assetByRelPath.set(relPath.toLowerCase(), ref);
    assetByRelPath.set(assetEntry.path.toLowerCase(), ref);
    const basename = (relPath.split("/").at(-1) ?? "").toLowerCase();
    if (basename && !assetByBasename.has(basename)) {
      assetByBasename.set(basename, ref);
    }
  });

  // Ensure home route comes first
  const sortedRoutes = [...detected.routes].sort((a, b) => (a.route === "/" ? -1 : b.route === "/" ? 1 : a.route.localeCompare(b.route)));
  const pages: WebsitePage[] = [];
  const usedRoutes = new Set<string>();
  const usedSlugs = new Set<string>();

  for (let i = 0; i < sortedRoutes.length; i++) {
    const routeDef = sortedRoutes[i];
    const sourceEntry = entryByPath.get(routeDef.sourceFile);
    if (!sourceEntry) continue;

    const rawText = sourceEntry.data.toString("utf8");
    let html: string;
    if (routeDef.kind === "html") {
      html = rawText;
    } else if (routeDef.kind === "jsx") {
      html = extractMarkupFromJsx(rawText, routeDef.title);
    } else if (routeDef.kind === "php") {
      html = extractMarkupFromPhp(rawText, routeDef.title);
    } else {
      html = `<!doctype html><html><head><title>${routeDef.title}</title></head><body><main><section><h1>${routeDef.title}</h1></section></main></body></html>`;
    }

    let parsedSite: WebsiteIR;
    try {
      parsedSite = htmlToWebsite(html, projectId, routeDef.title);
    } catch {
      parsedSite = htmlToWebsite(
        `<!doctype html><html><head><title>${routeDef.title}</title></head><body><main><section><h1>${routeDef.title}</h1></section></main></body></html>`,
        projectId,
        routeDef.title
      );
    }

    let slug = routeDef.slug || `page-${i + 1}`;
    while (usedSlugs.has(slug)) slug = `${slug}-${i + 1}`;
    usedSlugs.add(slug);

    let route = routeDef.route || `/${slug}`;
    while (usedRoutes.has(route)) route = `${route}-${i + 1}`;
    usedRoutes.add(route);

    const pageId = `page-${slug}`;
    const prefixedRoot = prefixNodeIds(parsedSite.root, `p${i + 1}`);

    // Link image/video nodes to imported AssetReferences
    const relSourceFile = detected.rootPrefix && routeDef.sourceFile.startsWith(detected.rootPrefix)
      ? routeDef.sourceFile.slice(detected.rootPrefix.length)
      : routeDef.sourceFile;

    for (const node of collectAllNodes(prefixedRoot)) {
      if ((node.type === "image" || node.type === "video") && typeof node.props.src === "string" && node.props.src) {
        const resolvedRel = resolveRelativeAssetPath(relSourceFile, node.props.src);
        const basename = resolvedRel.split("/").at(-1) ?? "";
        const match = assetByRelPath.get(resolvedRel) ?? assetByBasename.get(basename);
        if (match) {
          node.assetRefId = match.id;
        }
      }
    }

    pages.push({
      id: pageId,
      slug,
      route,
      title: parsedSite.title || routeDef.title,
      isHome: i === 0,
      seo: { title: parsedSite.title || routeDef.title },
      root: prefixedRoot,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  }

  if (pages.length === 0) {
    throw new Error("No importable pages could be reconstructed from the ZIP archive");
  }

  const title = detected.themeName || detected.packageName || pages[0].title || "Imported Website";
  const website = WebsiteIRSchema.parse({
    schemaVersion: "2.0",
    projectId,
    title,
    locale: "en-ZA",
    activePageId: pages[0].id,
    breakpoints: structuredClone(DEFAULT_BREAKPOINTS),
    tokens: [],
    pages,
    sharedLayouts: [],
    navigation: pages.map((page, idx) => ({
      id: `nav-${page.slug}`,
      label: page.title.slice(0, 80),
      pageId: page.id,
      href: page.route,
      target: "_self" as const,
      order: idx
    })),
    assets: extractedAssets.map((a) => a.ref),
    motion: { reducedMotionPolicy: "respect", timelines: [] },
    components: [],
    integrations: [],
    provenance: {
      createdBy: "zip-import",
      frameworkDetected: detected.framework,
      capturedAt: new Date().toISOString(),
      observedVsInferred: [
        { aspect: "framework", mode: "observed", confidence: detected.confidence, note: `Detected ${detected.framework}` },
        { aspect: "routes", mode: "observed", confidence: 0.9, note: `Discovered ${pages.length} page(s)` }
      ],
      unsupportedFeatures: detected.unsupportedFeatures
    },
    root: pages[0].root,
    revisions: []
  });

  const integrity = validateWebsiteIRIntegrity(website);
  if (!integrity.valid) {
    throw new Error(`Imported ZIP produced invalid IR: ${integrity.errors.map((e) => e.message).join("; ")}`);
  }

  return {
    website,
    framework: detected.framework,
    confidence: detected.confidence,
    entriesCount: inventory.totalEntries,
    inventory: inventory.entries.map((e) => ({
      path: e.path,
      mimeType: e.mimeType,
      byteLength: e.byteLength,
      contentHash: e.contentHash
    })),
    extractedAssets,
    stylesheets: detected.stylesheets.map((s) => ({ path: s.path, css: s.data.toString("utf8") })),
    unsupportedFeatures: detected.unsupportedFeatures,
    requiresIsolatedBuild: detected.requiresIsolatedBuild
  };
}
