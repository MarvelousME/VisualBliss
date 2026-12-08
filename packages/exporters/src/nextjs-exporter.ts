import type { WebsiteIR, WebsitePage } from "@visualbliss/shared";
import { compileMotionGsapModule } from "@visualbliss/motion";
import {
  buildAllPagesCss,
  collectExportUnsupportedFeatures,
  nodeToJsx,
  resolveBundledAssets,
  safeSlug,
  type ExportBundleResult,
  type ExportManifest,
  type ExportOptions
} from "./static-html-exporter";
import { createZipBuffer, type ZipBundleFile } from "./zip-writer";

function routeToNextAppPath(page: WebsitePage): string {
  if (page.isHome || page.route === "/") return "app/page.tsx";
  const clean = page.route.replace(/^\/+|\/+$/g, "");
  return `app/${clean}/page.tsx`;
}

function renderNextPage(website: WebsiteIR, page: WebsitePage): string {
  const layout = page.layoutId ? website.sharedLayouts.find((l) => l.id === page.layoutId) : undefined;
  const headerJsx = layout?.header ? nodeToJsx(layout.header, 6) : "";
  const bodyJsx = nodeToJsx(page.root, 6);
  const footerJsx = layout?.footer ? nodeToJsx(layout.footer, 6) : "";

  const metaObj: Record<string, unknown> = {
    title: page.seo.title || page.title || website.title
  };
  if (page.seo.description) metaObj.description = page.seo.description;
  if (page.seo.noIndex) metaObj.robots = { index: false, follow: false };

  return `import type { Metadata } from "next";

export const metadata: Metadata = ${JSON.stringify(metaObj, null, 2)};

export default function Page() {
  return (
    <>
${[headerJsx, bodyJsx, footerJsx].filter(Boolean).join("\n")}
    </>
  );
}
`;
}

export function exportNextJsProjectBundle(website: WebsiteIR, options?: ExportOptions): ExportBundleResult {
  const files: ZipBundleFile[] = [];
  const bundled = resolveBundledAssets(website, "public/assets", options?.assetBinaries);
  files.push(...bundled.files);

  const manifestPages: ExportManifest["pages"] = [];
  for (const page of website.pages) {
    const outPath = routeToNextAppPath(page);
    files.push({ path: outPath, content: renderNextPage(website, page) });
    manifestPages.push({ id: page.id, route: page.route, outputPath: outPath });
  }

  const rootLayout = `import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: ${JSON.stringify(website.title)},
  description: ${JSON.stringify(website.pages[0]?.seo.description ?? website.title)}
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang=${JSON.stringify(website.locale)}>
      <body>{children}</body>
    </html>
  );
}
`;

  const pkgJson = {
    name: safeSlug(website.title),
    version: "1.0.0",
    private: true,
    scripts: {
      dev: "next dev",
      build: "next build",
      start: "next start"
    },
    dependencies: {
      next: "^16.5.0",
      react: "^19.1.1",
      "react-dom": "^19.1.1",
      ...(website.motion.timelines.length > 0 ? { gsap: "^3.12.5" } : {})
    },
    devDependencies: {
      "@types/node": "^24.3.0",
      "@types/react": "^19.1.12",
      "@types/react-dom": "^19.1.9",
      typescript: "^5.9.2"
    }
  };

  const tsConfig = {
    compilerOptions: {
      target: "ES2022",
      lib: ["dom", "dom.iterable", "es2022"],
      allowJs: false,
      skipLibCheck: true,
      strict: true,
      noEmit: true,
      esModuleInterop: true,
      module: "esnext",
      moduleResolution: "bundler",
      resolveJsonModule: true,
      isolatedModules: true,
      jsx: "preserve",
      incremental: true,
      plugins: [{ name: "next" }]
    },
    include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
    exclude: ["node_modules"]
  };

  const nextConfig = `/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false
};
export default nextConfig;
`;

  files.push(
    { path: "package.json", content: JSON.stringify(pkgJson, null, 2) + "\n" },
    { path: "tsconfig.json", content: JSON.stringify(tsConfig, null, 2) + "\n" },
    { path: "next.config.mjs", content: nextConfig },
    { path: "app/layout.tsx", content: rootLayout },
    { path: "app/globals.css", content: buildAllPagesCss(website) || "/* VisualBliss Next.js styles */\n" },
    { path: "lib/motion.ts", content: compileMotionGsapModule(website.motion) }
  );

  const manifest: ExportManifest = {
    format: "nextjs",
    schemaVersion: website.schemaVersion,
    projectId: website.projectId,
    title: website.title,
    generatedAt: new Date().toISOString(),
    pages: manifestPages,
    assets: bundled.manifestAssets,
    unsupportedFeatures: collectExportUnsupportedFeatures(website)
  };
  files.push({ path: "visualbliss-export-manifest.json", content: JSON.stringify(manifest, null, 2) + "\n" });

  return {
    zip: createZipBuffer(files),
    files,
    manifest,
    filename: `${safeSlug(website.title)}-nextjs.zip`
  };
}
