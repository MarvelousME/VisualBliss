import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  addPageToWebsite,
  applyIRPatches,
  createDefaultSharedLayout,
  demoWebsite
} from "../packages/shared/src";
import {
  exportNextJsProjectBundle,
  exportReactProjectBundle,
  exportStaticHtmlBundle,
  exportWordPressThemeBundle
} from "../packages/exporters/src";
import { extractSafeZipInventory } from "../packages/importers/src";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0y8AAAAASUVORK5CYII=",
  "base64"
);

function buildRichExportFixture() {
  let site = demoWebsite();
  site = addPageToWebsite(site, {
    title: "About",
    route: "/about",
    seo: { title: "About Aster & Oak", description: "Crafted sites" },
    select: false
  }).website;
  const layout = createDefaultSharedLayout(site, "Primary Layout");
  site = applyIRPatches(site, [
    { op: "upsertLayout", layout },
    ...site.pages.map((p) => ({ op: "updatePageMeta" as const, pageId: p.id, layoutId: layout.id })),
    {
      op: "upsertAsset",
      asset: {
        id: "asset-logo",
        kind: "image",
        mimeType: "image/png",
        filename: "logo.png",
        localPath: "assets/logo.png",
        alt: "Brand mark"
      }
    },
    {
      op: "insertNode",
      pageId: "page-home",
      parentId: "hero",
      node: {
        id: "hero-img",
        type: "image",
        tagName: "img",
        assetRefId: "asset-logo",
        props: { src: "assets/logo.png", alt: "Brand mark" },
        styles: { base: { width: "48px", height: "48px" } },
        children: []
      }
    },
    {
      op: "insertNode",
      pageId: "page-home",
      parentId: "hero",
      node: {
        id: "opaque-embed-1",
        type: "opaque",
        tagName: "div",
        props: { text: "[Preserved Embed]" },
        styles: { base: {} },
        opaque: { engine: "grapesjs", originalTag: "custom-chart", unsupportedReason: "Custom chart element" },
        children: []
      }
    }
  ]).website;
  return site;
}

describe("VB-R09 Complete export compilers (HTML ZIP, React, Next.js, WordPress Theme)", () => {
  it("exports an offline multi-page static HTML ZIP with assets, styles, scripts, manifest and verified Chromium rendering", async () => {
    const site = buildRichExportFixture();
    const bundle = exportStaticHtmlBundle(site, { assetBinaries: { "asset-logo": TINY_PNG } });

    // Unpack with strict ZIP safety validator
    const unpacked = await extractSafeZipInventory(bundle.zip);
    const paths = unpacked.entries.map((e) => e.path);
    expect(paths).toContain("index.html");
    expect(paths).toContain("about.html");
    expect(paths).toContain("assets/styles.css");
    expect(paths).toContain("assets/motion.js");
    expect(paths).toContain("assets/interactions.js");
    expect(paths).toContain("assets/logo.png");
    expect(paths).toContain("manifest.json");
    expect(bundle.manifest.unsupportedFeatures.some((f) => f.feature.includes("opaque-embed-1"))).toBe(true);

    // Unpack to disk and verify offline opening + link navigation + asset loading in Chromium
    const dir = await mkdtemp(path.join(tmpdir(), "vb-offline-html-"));
    try {
      for (const entry of unpacked.entries) {
        const dest = path.join(dir, entry.path);
        await mkdir(path.dirname(dest), { recursive: true });
        await writeFile(dest, entry.data);
      }

      const { chromium } = await import("@playwright/test");
      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
        await page.goto(pathToFileURL(path.join(dir, "index.html")).toString());
        expect(await page.title()).toContain("Aster & Oak");

        // Verify bundled offline PNG image loaded cleanly
        const naturalWidth = await page.locator('[data-vb-id="hero-img"]').evaluate((img) => (img as HTMLImageElement).naturalWidth);
        expect(naturalWidth).toBe(1);

        // Navigate offline link to About page
        await page.locator('header a', { hasText: "About" }).click();
        await page.waitForLoadState("load");
        expect(await page.title()).toContain("About Aster & Oak");
      } finally {
        await browser.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it("exports native React + Vite TypeScript components without dangerouslySetInnerHTML and compiles cleanly", async () => {
    const site = buildRichExportFixture();
    const bundle = exportReactProjectBundle(site, { assetBinaries: { "asset-logo": TINY_PNG } });
    const unpacked = await extractSafeZipInventory(bundle.zip);
    const byPath = new Map(unpacked.entries.map((e) => [e.path, e.data.toString("utf8")]));

    expect(byPath.has("package.json")).toBe(true);
    expect(byPath.has("src/App.tsx")).toBe(true);
    expect(byPath.has("src/pages/HomePage.tsx")).toBe(true);
    expect(byPath.has("src/pages/AboutPage.tsx")).toBe(true);
    expect(byPath.has("src/motion/initMotion.ts")).toBe(true);
    expect(byPath.has("public/assets/logo.png")).toBe(true);
    expect(byPath.has("visualbliss-export-manifest.json")).toBe(true);

    // True native JSX — NO dangerouslySetInnerHTML!
    const homeTsx = byPath.get("src/pages/HomePage.tsx")!;
    expect(homeTsx).not.toContain("dangerouslySetInnerHTML");
    expect(homeTsx).toContain("<h1");
    expect(homeTsx).toContain("Build remarkable digital places.");

    // Verify all emitted TSX/TS files parse & transpile cleanly with zero TypeScript syntax diagnostics
    for (const [filePath, source] of byPath.entries()) {
      if (!filePath.endsWith(".tsx") && !filePath.endsWith(".ts")) continue;
      const res = ts.transpileModule(source, {
        fileName: filePath,
        reportDiagnostics: true,
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
      });
      expect(res.diagnostics ?? []).toHaveLength(0);
    }
  });

  it("exports native Next.js App Router project with per-route pages, Metadata and clean TSX syntax", async () => {
    const site = buildRichExportFixture();
    const bundle = exportNextJsProjectBundle(site, { assetBinaries: { "asset-logo": TINY_PNG } });
    const unpacked = await extractSafeZipInventory(bundle.zip);
    const byPath = new Map(unpacked.entries.map((e) => [e.path, e.data.toString("utf8")]));

    expect(byPath.has("app/layout.tsx")).toBe(true);
    expect(byPath.has("app/page.tsx")).toBe(true);
    expect(byPath.has("app/about/page.tsx")).toBe(true);
    expect(byPath.has("app/globals.css")).toBe(true);
    expect(byPath.has("next.config.mjs")).toBe(true);
    expect(byPath.get("app/about/page.tsx")).toContain("export const metadata: Metadata");
    expect(byPath.get("app/about/page.tsx")).not.toContain("dangerouslySetInnerHTML");

    for (const [filePath, source] of byPath.entries()) {
      if (!filePath.endsWith(".tsx") && !filePath.endsWith(".ts")) continue;
      const res = ts.transpileModule(source, {
        fileName: filePath,
        reportDiagnostics: true,
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
      });
      expect(res.diagnostics ?? []).toHaveLength(0);
    }
  });

  it("exports an installable WordPress theme ZIP with valid Theme Header, templates, assets and manifest", async () => {
    const site = buildRichExportFixture();
    const bundle = exportWordPressThemeBundle(site, { assetBinaries: { "asset-logo": TINY_PNG } });
    const unpacked = await extractSafeZipInventory(bundle.zip);
    const byPath = new Map(unpacked.entries.map((e) => [e.path, e.data.toString("utf8")]));

    const slug = "aster-oak";
    expect(byPath.get(`${slug}/style.css`)).toContain("Theme Name: Aster & Oak");
    expect(byPath.get(`${slug}/style.css`)).toContain("Requires PHP: 8.3");
    expect(byPath.get(`${slug}/functions.php`)).toContain("wp_enqueue_style");
    expect(byPath.get(`${slug}/functions.php`)).toContain("wp_enqueue_script");
    expect(byPath.has(`${slug}/header.php`)).toBe(true);
    expect(byPath.has(`${slug}/footer.php`)).toBe(true);
    expect(byPath.has(`${slug}/front-page.php`)).toBe(true);
    expect(byPath.has(`${slug}/index.php`)).toBe(true);
    expect(byPath.has(`${slug}/page-about.php`)).toBe(true);
    expect(byPath.has(`${slug}/assets/motion.js`)).toBe(true);
    expect(byPath.has(`${slug}/assets/logo.png`)).toBe(true);
    expect(byPath.has(`${slug}/visualbliss-export-manifest.json`)).toBe(true);
  });
});
