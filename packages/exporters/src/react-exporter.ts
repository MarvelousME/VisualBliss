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

function toPascalName(value: string, fallback: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9]+/g, " ").trim();
  if (!cleaned) return fallback;
  const pascal = cleaned.split(/\s+/).map((w) => w[0].toUpperCase() + w.slice(1)).join("");
  return /^[A-Z]/.test(pascal) ? pascal : `${fallback}${pascal}`;
}

function renderReactPageComponent(website: WebsiteIR, page: WebsitePage, componentName: string): string {
  const layout = page.layoutId ? website.sharedLayouts.find((l) => l.id === page.layoutId) : undefined;
  const headerJsx = layout?.header ? nodeToJsx(layout.header, 6) : "";
  const bodyJsx = nodeToJsx(page.root, 6);
  const footerJsx = layout?.footer ? nodeToJsx(layout.footer, 6) : "";

  return `import React from "react";

export function ${componentName}() {
  return (
    <>
${[headerJsx, bodyJsx, footerJsx].filter(Boolean).join("\n")}
    </>
  );
}

export default ${componentName};
`;
}

export function exportReactProjectBundle(website: WebsiteIR, options?: ExportOptions): ExportBundleResult {
  const files: ZipBundleFile[] = [];
  const bundled = resolveBundledAssets(website, "public/assets", options?.assetBinaries);
  files.push(...bundled.files);

  const pageEntries = website.pages.map((page, idx) => {
    const componentName = `${toPascalName(page.slug, `Page${idx + 1}`)}Page`;
    const filePath = `src/pages/${componentName}.tsx`;
    files.push({ path: filePath, content: renderReactPageComponent(website, page, componentName) });
    return { page, componentName, filePath };
  });

  // Reusable component definitions
  website.components.forEach((comp, idx) => {
    const compName = toPascalName(comp.name, `Component${idx + 1}`);
    files.push({
      path: `src/components/${compName}.tsx`,
      content: `import React from "react";\n\nexport function ${compName}() {\n  return (\n${nodeToJsx(comp.root, 4)}\n  );\n}\n`
    });
  });

  const imports = pageEntries.map((p) => `import { ${p.componentName} } from "./pages/${p.componentName}";`).join("\n");
  const routeCases = pageEntries
    .map((p) => `    if (path === ${JSON.stringify(p.page.route)}) return <${p.componentName} />;`)
    .join("\n");
  const defaultComp = pageEntries[0]?.componentName ?? "HomePage";

  const appTsx = `import React, { useEffect, useState } from "react";
${imports}
import "./styles/visualbliss.css";

export default function App() {
  const [path, setPath] = useState<string>(() => (typeof window !== "undefined" ? window.location.pathname : "/"));

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function renderRoute() {
${routeCases}
    return <${defaultComp} />;
  }

  return <div className="visualbliss-app">{renderRoute()}</div>;
}
`;

  const mainTsx = `import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
`;

  const indexHtml = `<!doctype html>
<html lang="${website.locale}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${website.title}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;

  const pkgJson = {
    name: safeSlug(website.title),
    private: true,
    version: "1.0.0",
    type: "module",
    scripts: {
      dev: "vite",
      build: "tsc --noEmit && vite build",
      preview: "vite preview"
    },
    dependencies: {
      react: "^19.1.1",
      "react-dom": "^19.1.1",
      ...(website.motion.timelines.length > 0 ? { gsap: "^3.12.5" } : {})
    },
    devDependencies: {
      "@types/react": "^19.1.12",
      "@types/react-dom": "^19.1.9",
      "@vitejs/plugin-react": "^4.3.4",
      typescript: "^5.9.2",
      vite: "^6.2.0"
    }
  };

  const tsConfig = {
    compilerOptions: {
      target: "ES2022",
      lib: ["ES2022", "DOM", "DOM.Iterable"],
      module: "ESNext",
      moduleResolution: "Bundler",
      jsx: "react-jsx",
      strict: true,
      noEmit: true,
      skipLibCheck: true
    },
    include: ["src"]
  };

  const viteConfig = `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()]
});
`;

  files.push(
    { path: "package.json", content: JSON.stringify(pkgJson, null, 2) + "\n" },
    { path: "tsconfig.json", content: JSON.stringify(tsConfig, null, 2) + "\n" },
    { path: "vite.config.ts", content: viteConfig },
    { path: "index.html", content: indexHtml },
    { path: "src/main.tsx", content: mainTsx },
    { path: "src/App.tsx", content: appTsx },
    { path: "src/styles/visualbliss.css", content: buildAllPagesCss(website) || "/* VisualBliss styles */\n" },
    { path: "src/motion/initMotion.ts", content: compileMotionGsapModule(website.motion) }
  );

  const manifest: ExportManifest = {
    format: "react",
    schemaVersion: website.schemaVersion,
    projectId: website.projectId,
    title: website.title,
    generatedAt: new Date().toISOString(),
    pages: pageEntries.map((p) => ({ id: p.page.id, route: p.page.route, outputPath: p.filePath })),
    assets: bundled.manifestAssets,
    unsupportedFeatures: collectExportUnsupportedFeatures(website)
  };
  files.push({ path: "visualbliss-export-manifest.json", content: JSON.stringify(manifest, null, 2) + "\n" });

  return {
    zip: createZipBuffer(files),
    files,
    manifest,
    filename: `${safeSlug(website.title)}-react.zip`
  };
}
