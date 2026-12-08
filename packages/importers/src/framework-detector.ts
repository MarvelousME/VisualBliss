import type { SafeZipInventory, ZipFileEntry } from "./zip-safety";

export type DetectedFramework = "static" | "react" | "nextjs" | "wordpress" | "unknown";

export interface UnsupportedFeatureReport {
  feature: string;
  severity: "info" | "warning" | "error";
  location?: string;
  fallback?: string;
}

export interface DiscoveredRoute {
  route: string;
  slug: string;
  title: string;
  sourceFile: string;
  kind: "html" | "jsx" | "php" | "wxr";
}

export interface FrameworkDetectionResult {
  framework: DetectedFramework;
  confidence: number;
  rootPrefix: string;
  requiresIsolatedBuild: boolean;
  packageName?: string;
  themeName?: string;
  routes: DiscoveredRoute[];
  stylesheets: ZipFileEntry[];
  assets: ZipFileEntry[];
  unsupportedFeatures: UnsupportedFeatureReport[];
}

function detectCommonRootPrefix(entries: ZipFileEntry[]): string {
  if (entries.length === 0) return "";
  const firstSegments = entries.map((e) => e.path.split("/")[0]);
  const candidate = firstSegments[0];
  if (candidate && entries.every((e) => e.path.startsWith(`${candidate}/`))) {
    return `${candidate}/`;
  }
  return "";
}

function stripPrefix(path: string, prefix: string): string {
  return prefix && path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

function toRouteFromRelativeHtml(rel: string): { route: string; slug: string; title: string } {
  const cleaned = rel.replace(/^public\//i, "").replace(/\.html?$/i, "");
  if (/^(?:index|home)$/i.test(cleaned)) {
    return { route: "/", slug: "home", title: "Home" };
  }
  const withoutTrailingIndex = cleaned.replace(/\/index$/i, "");
  const route = `/${withoutTrailingIndex.toLowerCase().replace(/[^a-z0-9/_-]/g, "-")}`;
  const slug = withoutTrailingIndex.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") || "page";
  const title = slug.split("-").map((part) => part ? part[0].toUpperCase() + part.slice(1) : "").join(" ");
  return { route, slug, title };
}

function parsePackageJson(entry?: ZipFileEntry): Record<string, unknown> | null {
  if (!entry) return null;
  try {
    return JSON.parse(entry.data.toString("utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function detectFrameworkAndInventory(inventory: SafeZipInventory): FrameworkDetectionResult {
  const rootPrefix = detectCommonRootPrefix(inventory.entries);
  const relEntries = inventory.entries.map((entry) => ({
    entry,
    rel: stripPrefix(entry.path, rootPrefix)
  }));

  const pkgEntry = relEntries.find((item) => item.rel === "package.json")?.entry;
  const pkg = parsePackageJson(pkgEntry);
  const deps = {
    ...(typeof pkg?.dependencies === "object" && pkg.dependencies !== null ? pkg.dependencies as Record<string, string> : {}),
    ...(typeof pkg?.devDependencies === "object" && pkg.devDependencies !== null ? pkg.devDependencies as Record<string, string> : {})
  };

  const stylesheets = relEntries
    .filter((item) => [".css", ".scss", ".sass", ".less"].includes(item.entry.extension))
    .map((item) => item.entry);

  const assets = relEntries
    .filter((item) => [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg", ".ico", ".woff", ".woff2", ".ttf", ".otf", ".mp4", ".webm", ".mp3"].includes(item.entry.extension))
    .map((item) => item.entry);

  const unsupportedFeatures: UnsupportedFeatureReport[] = [];
  const routes: DiscoveredRoute[] = [];

  // Check WordPress indicators
  const styleCss = relEntries.find((item) => item.rel === "style.css" || item.rel.endsWith("/style.css"));
  const styleCssText = styleCss ? styleCss.entry.data.toString("utf8") : "";
  const wpThemeMatch = styleCssText.match(/Theme Name:\s*(.+)/i);
  const hasWpPhp = relEntries.some((item) =>
    ["functions.php", "index.php", "header.php", "footer.php", "front-page.php"].includes(item.rel)
    || item.rel.startsWith("wp-content/")
  );
  const hasWxr = relEntries.some((item) =>
    item.entry.extension === ".xml" && item.entry.data.toString("utf8", 0, 1024).includes("wordpress.org/export")
  );

  // Check Next.js indicators
  const hasNextDep = Boolean(deps["next"]);
  const hasNextConfig = relEntries.some((item) => /^next\.config\.(?:js|mjs|cjs|ts)$/i.test(item.rel));
  const hasNextAppDir = relEntries.some((item) => /^(?:src\/)?app\/.*page\.(?:tsx|jsx|js|ts)$/i.test(item.rel));
  const hasNextPagesDir = relEntries.some((item) => /^(?:src\/)?pages\/.*\.(?:tsx|jsx|js|ts)$/i.test(item.rel));

  // Check React indicators
  const hasReactDep = Boolean(deps["react"] || deps["react-dom"]);
  const hasJsx = relEntries.some((item) => [".jsx", ".tsx"].includes(item.entry.extension));

  let framework: DetectedFramework = "unknown";
  let confidence = 0.4;
  let requiresIsolatedBuild = false;
  let themeName: string | undefined;

  if (hasNextDep || hasNextConfig || hasNextAppDir) {
    framework = "nextjs";
    confidence = hasNextDep ? 0.98 : 0.85;
    requiresIsolatedBuild = true;

    // Discover App Router & Pages Router routes
    for (const { entry, rel } of relEntries) {
      if (/^(?:src\/)?app\/api\//i.test(rel) || /^(?:src\/)?pages\/api\//i.test(rel)) {
        unsupportedFeatures.push({
          feature: "Next.js server API route",
          severity: "warning",
          location: rel,
          fallback: "API route cannot execute inside static VisualBliss IR; preserved in inventory report."
        });
        continue;
      }
      if (/^(?:src\/)?middleware\.(?:ts|js)$/i.test(rel)) {
        unsupportedFeatures.push({
          feature: "Next.js Edge/Node middleware",
          severity: "warning",
          location: rel,
          fallback: "Server middleware logic is not executed during visual import."
        });
        continue;
      }
      const appPageMatch = rel.match(/^(?:src\/)?app\/(.*\/)?page\.(?:tsx|jsx|js|ts)$/i);
      if (appPageMatch) {
        const segment = (appPageMatch[1] ?? "").replace(/\/$/, "");
        const isDynamic = segment.includes("[");
        if (isDynamic) {
          unsupportedFeatures.push({
            feature: `Dynamic Next.js route segment "${segment}"`,
            severity: "warning",
            location: rel,
            fallback: "Imported as static sample route."
          });
        }
        const cleanSegment = segment.replace(/\[([^\]]+)\]/g, "$1");
        const route = cleanSegment ? `/${cleanSegment.toLowerCase()}` : "/";
        const slug = cleanSegment ? cleanSegment.toLowerCase().replace(/[^a-z0-9-]+/g, "-") : "home";
        routes.push({ route, slug, title: slug === "home" ? "Home" : slug, sourceFile: entry.path, kind: "jsx" });
        continue;
      }
      const pagesMatch = rel.match(/^(?:src\/)?pages\/(.+)\.(?:tsx|jsx|js|ts)$/i);
      if (pagesMatch && !pagesMatch[1].startsWith("_")) {
        const clean = pagesMatch[1] === "index" ? "" : pagesMatch[1].replace(/\/index$/, "");
        const route = clean ? `/${clean.toLowerCase().replace(/[^a-z0-9/_-]/g, "-")}` : "/";
        const slug = clean ? clean.toLowerCase().replace(/[^a-z0-9-]+/g, "-") : "home";
        routes.push({ route, slug, title: slug === "home" ? "Home" : slug, sourceFile: entry.path, kind: "jsx" });
      }

      if (entry.isText) {
        const code = entry.data.toString("utf8");
        if (/"use server"|'use server'/.test(code)) {
          unsupportedFeatures.push({
            feature: "Next.js Server Actions ('use server')",
            severity: "warning",
            location: rel,
            fallback: "Server actions are stripped; form markup is preserved."
          });
        }
        if (/getServerSideProps|cookies\(\)|headers\(\)/.test(code)) {
          unsupportedFeatures.push({
            feature: "Next.js runtime server data fetching",
            severity: "warning",
            location: rel,
            fallback: "Dynamic server props are not executed; static JSX structure is reconstructed."
          });
        }
      }
    }
  } else if (wpThemeMatch || hasWpPhp || hasWxr) {
    framework = "wordpress";
    confidence = wpThemeMatch ? 0.96 : 0.88;
    themeName = wpThemeMatch?.[1]?.trim();

    for (const { entry, rel } of relEntries) {
      if (entry.extension === ".php") {
        const phpCode = entry.data.toString("utf8");
        if (/<\?php/i.test(phpCode)) {
          unsupportedFeatures.push({
            feature: "WordPress PHP server template logic",
            severity: "warning",
            location: rel,
            fallback: "PHP code is never executed; static HTML layout and template structure are extracted."
          });
        }
        const baseName = rel.split("/").at(-1)?.toLowerCase() ?? "";
        if (["front-page.php", "index.php", "home.php"].includes(baseName) || /^page-[a-z0-9_-]+\.php$/i.test(baseName)) {
          const isHome = ["front-page.php", "index.php", "home.php"].includes(baseName);
          const slug = isHome ? "home" : baseName.replace(/^page-|\.php$/gi, "").toLowerCase();
          const route = isHome ? "/" : `/${slug}`;
          if (!routes.some((r) => r.route === route)) {
            routes.push({ route, slug, title: isHome ? (themeName || "Home") : slug, sourceFile: entry.path, kind: "php" });
          }
        }
      } else if (entry.extension === ".xml" && entry.data.toString("utf8", 0, 1024).includes("wordpress.org/export")) {
        routes.push({ route: "/", slug: "home", title: "WordPress Export", sourceFile: entry.path, kind: "wxr" });
      }
    }
  } else if (hasReactDep || hasJsx) {
    framework = "react";
    confidence = hasReactDep ? 0.95 : 0.82;
    requiresIsolatedBuild = true;

    for (const { entry, rel } of relEntries) {
      if ([".jsx", ".tsx"].includes(entry.extension)) {
        const code = entry.data.toString("utf8");
        if (/fetch\s*\(|axios\.|useEffect\s*\(/.test(code)) {
          unsupportedFeatures.push({
            feature: "Client-side React effects / remote data fetching",
            severity: "info",
            location: rel,
            fallback: "Dynamic runtime effects are documented; static JSX structure is reconstructed."
          });
        }
        const base = rel.split("/").at(-1)?.replace(/\.(?:tsx|jsx)$/i, "") ?? "";
        if (/^(?:app|home|index)$/i.test(base)) {
          if (!routes.some((r) => r.route === "/")) {
            routes.push({ route: "/", slug: "home", title: String(pkg?.name ?? "React App"), sourceFile: entry.path, kind: "jsx" });
          }
        } else if (/(?:^|\/)pages\/([a-z0-9_-]+)\.(?:tsx|jsx)$/i.test(rel)) {
          const slug = base.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
          routes.push({ route: `/${slug}`, slug, title: base, sourceFile: entry.path, kind: "jsx" });
        }
      }
    }
    if (routes.length === 0) {
      const htmlEntry = relEntries.find((i) => /\.html?$/i.test(i.rel));
      if (htmlEntry) {
        routes.push({ route: "/", slug: "home", title: String(pkg?.name ?? "React App"), sourceFile: htmlEntry.entry.path, kind: "html" });
      }
    }
  } else {
    const htmlFiles = relEntries.filter((item) => item.entry.extension === ".html" || item.entry.extension === ".htm");
    if (htmlFiles.length > 0) {
      framework = "static";
      confidence = 0.95;
      for (const { entry, rel } of htmlFiles) {
        const mapped = toRouteFromRelativeHtml(rel);
        if (!routes.some((r) => r.route === mapped.route)) {
          routes.push({ ...mapped, sourceFile: entry.path, kind: "html" });
        }
      }
    }
  }

  // Flag any server-side backend scripts present in static/mixed archives
  for (const { rel } of relEntries) {
    if (/\.(?:py|rb|go|java|cs|sh|bat|ps1)$/i.test(rel)) {
      unsupportedFeatures.push({
        feature: `Unsupported server/executable script "${rel}"`,
        severity: "warning",
        location: rel,
        fallback: "Script file was inventoried and never executed."
      });
    }
  }

  return {
    framework,
    confidence,
    rootPrefix,
    requiresIsolatedBuild,
    packageName: typeof pkg?.name === "string" ? pkg.name : undefined,
    themeName,
    routes,
    stylesheets,
    assets,
    unsupportedFeatures
  };
}
