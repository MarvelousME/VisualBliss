import { describe, expect, it, vi } from "vitest";
import { createBlankWebsite, mergeWebsiteIRAppend, renderPageHtml, type WebsiteIR } from "../packages/shared/src";

const persistedAssets = new Map<string, { id: string; filename: string; mimeType: string; storageKey: string; tags: string[] }>();
const linkedAssets: Array<{ projectId: string; assetId: string }> = [];
const storedBuffers = new Map<string, Buffer>();
let assetSeq = 0;

vi.mock("../apps/web/lib/prisma", () => ({
  prisma: {
    asset: {
      upsert: vi.fn(async ({ create }: { create: { contentHash: string; filename: string; mimeType: string; storageKey: string; tags: string[] } }) => {
        const existing = persistedAssets.get(create.contentHash);
        if (existing) return existing;
        const record = {
          id: `vault-asset-${++assetSeq}`,
          filename: create.filename,
          mimeType: create.mimeType,
          storageKey: create.storageKey,
          tags: create.tags
        };
        persistedAssets.set(create.contentHash, record);
        return record;
      })
    },
    projectAssetLink: {
      createMany: vi.fn(async ({ data }: { data: Array<{ projectId: string; assetId: string }> }) => {
        linkedAssets.push(...data);
        return { count: data.length };
      })
    }
  }
}));

const existingProjects = new Map<string, { id: string; name: string; website: WebsiteIR }>();

vi.mock("../apps/web/lib/project-service", () => ({
  createProject: vi.fn(async (_principal: unknown, website: Record<string, unknown>) => ({
    project: { id: "proj-url-imported-1", name: String(website.title ?? "Imported") },
    website: { ...website, projectId: "proj-url-imported-1" }
  })),
  appendToProject: vi.fn(async (_principal: unknown, projectId: string, incoming: WebsiteIR, _label?: string, options?: { stylingOnly?: boolean }) => {
    const existing = existingProjects.get(projectId);
    if (!existing) return null;
    const merged = mergeWebsiteIRAppend(existing.website, incoming, options);
    existing.website = merged.website;
    return {
      project: { id: existing.id, name: existing.name },
      website: merged.website,
      mergeStats: merged
    };
  })
}));

import { importWebsiteFromUrl, type UrlAssetFetcher } from "../apps/web/lib/url-import-pipeline";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0y8AAAAASUVORK5CYII=",
  "base64"
);
const TINY_WOFF2 = Buffer.from("wOF20000fontbytes");
const TINY_PDF = Buffer.from("%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF");
const TINY_ICO = Buffer.from([0, 0, 1, 0, 1, 0, 1, 1, 0, 0, 1, 0, 32, 0]);

describe("Deep URL import pipeline — copies CSS, inline styles, JS, media, fonts, all file types & design system", () => {
  it("copies all external & inline CSS, JS, images, fonts, SVGs, icons, manifests, PDFs and extracts Design System tokens", async () => {
    persistedAssets.clear();
    linkedAssets.length = 0;
    storedBuffers.clear();
    assetSeq = 0;

    const remoteFiles: Record<string, { contentType: string; body: Buffer }> = {
      "https://example.org/styles/theme.css": {
        contentType: "text/css",
        body: Buffer.from(`
          @import "./reset.css";
          @font-face {
            font-family: "BrandSans";
            src: url("../fonts/brand.woff2") format("woff2");
          }
          :root {
            --brand-primary: #1F5B4C;
            --brand-surface: #F7F4EC;
          }
          .hero-banner {
            background-color: var(--brand-surface);
            background-image: url("../images/hero-bg.png");
            font-family: "BrandSans", sans-serif;
            padding: 64px 32px;
          }
        `)
      },
      "https://example.org/styles/reset.css": {
        contentType: "text/css",
        body: Buffer.from("body { margin: 0; box-sizing: border-box; }")
      },
      "https://example.org/fonts/brand.woff2": {
        contentType: "font/woff2",
        body: TINY_WOFF2
      },
      "https://example.org/images/hero-bg.png": {
        contentType: "image/png",
        body: Buffer.concat([TINY_PNG, Buffer.from("hero")])
      },
      "https://example.org/images/badge.svg": {
        contentType: "image/svg+xml",
        body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="7"/></svg>')
      },
      "https://example.org/images/inline-bg.png": {
        contentType: "image/png",
        body: Buffer.concat([TINY_PNG, Buffer.from("inline")])
      },
      "https://example.org/images/photo.png": {
        contentType: "image/png",
        body: Buffer.concat([TINY_PNG, Buffer.from("photo")])
      },
      "https://example.org/js/app.js": {
        contentType: "application/javascript",
        body: Buffer.from("console.log('interactive widget initialized');")
      },
      "https://example.org/favicon.ico": {
        contentType: "image/x-icon",
        body: TINY_ICO
      },
      "https://example.org/site.webmanifest": {
        contentType: "application/manifest+json",
        body: Buffer.from(JSON.stringify({ name: "Example Brand", short_name: "ExBrand" }))
      },
      "https://example.org/docs/brochure.pdf": {
        contentType: "application/pdf",
        body: TINY_PDF
      }
    };

    const mockFetcher: UrlAssetFetcher = async (url) => {
      const hit = remoteFiles[url.toString()];
      if (!hit) {
        return { status: 404, headers: {}, body: Buffer.alloc(0), url };
      }
      return {
        status: 200,
        headers: { "content-type": hit.contentType },
        body: hit.body,
        url
      };
    };

    const html = `<!doctype html>
      <html lang="en">
        <head>
          <title>Karoo Modern Studio</title>
          <link rel="stylesheet" href="/styles/theme.css">
          <link rel="icon" href="/favicon.ico">
          <link rel="manifest" href="/site.webmanifest">
          <style>
            .badge { background-image: url("/images/badge.svg"); color: #1F5B4C; }
          </style>
          <script src="/js/app.js" defer></script>
          <script type="application/ld+json">{"@type":"Organization","name":"Karoo Modern Studio"}</script>
        </head>
        <body>
          <section class="hero-banner" style="border-radius: 16px; background-image: url('/images/inline-bg.png')">
            <h1>Karoo Modern Studio</h1>
            <img src="/images/photo.png" alt="Studio showcase">
            <a href="/docs/brochure.pdf">Download Brochure</a>
            <svg width="24" height="24"><rect width="24" height="24"/></svg>
          </section>
          <script>window.__BOOT__ = { ready: true };</script>
        </body>
      </html>`;

    const result = await importWebsiteFromUrl(
      { subject: "user-1", tenantId: "tenant-1", role: "EDITOR", service: false },
      {
        pageUrl: new URL("https://example.org/"),
        html,
        fetcher: mockFetcher,
        storage: {
          async put(key, data) { storedBuffers.set(key, data); },
          async get(key) { return storedBuffers.get(key) ?? Buffer.alloc(0); },
          async delete(key) { storedBuffers.delete(key); }
        }
      }
    );

    expect(result.projectId).toBe("proj-url-imported-1");
    expect(result.website.title).toBe("Karoo Modern Studio");

    // Verify ALL file kinds were copied into Asset Vault and linked to the project
    const kinds = new Set(result.website.assets.map((a) => a.kind));
    expect(kinds.has("stylesheet")).toBe(true); // theme.css, reset.css, inline-style-1.css
    expect(kinds.has("script")).toBe(true);     // app.js, inline-script-2.js
    expect(kinds.has("image")).toBe(true);      // hero-bg.png, inline-bg.png, photo.png, favicon.ico
    expect(kinds.has("font")).toBe(true);       // brand.woff2
    expect(kinds.has("svg")).toBe(true);        // badge.svg, inline-graphic-1.svg
    expect(kinds.has("document")).toBe(true);   // site.webmanifest, brochure.pdf, json-ld

    expect(result.summary.stylesheetsCount).toBe(2); // theme.css + @import reset.css
    expect(result.summary.inlineStylesCount).toBe(1);
    expect(result.summary.scriptsCount).toBe(1);
    expect(result.summary.inlineScriptsCount).toBe(2); // json-ld + inline boot script
    expect(result.summary.totalAssetsCopied).toBeGreaterThanOrEqual(13);
    expect(linkedAssets.length).toBeGreaterThanOrEqual(13);
    expect(storedBuffers.size).toBeGreaterThanOrEqual(13);

    // Verify Design System tokens & CSS variables extracted
    expect(result.website.tokens.length).toBeGreaterThan(0);
    expect(result.website.tokens.some((t) => t.cssVar === "--brand-primary" || t.value.toUpperCase() === "#1F5B4C")).toBe(true);

    // Verify imported CSS stored in Asset Vault had all url(...) rewritten to local /api/assets/<id> vault URLs
    const allStoredCss = [...storedBuffers.values()].map((b) => b.toString("utf8")).join("\n");
    expect(allStoredCss).toContain("@font-face");
    expect(allStoredCss).toContain("/api/assets/vault-asset-");
    expect(allStoredCss).not.toContain("../fonts/brand.woff2");
    expect(allStoredCss).not.toContain("../images/hero-bg.png");

    // Verify rendered HTML links ALL copied stylesheets directly without truncation, preserves classes, inline styles, real SVG & assets
    const rendered = renderPageHtml(result.website);
    expect(rendered).toContain('<link rel="stylesheet" href="/api/assets/vault-asset-');
    expect(rendered).toContain("/api/assets/vault-asset-");
    expect(rendered).toContain("hero-banner");
    expect(rendered).toContain("border-radius:16px");
    expect(rendered).toContain("<svg ");
    expect(rendered).not.toContain("[Preserved <svg> graphic]");
    expect(rendered).not.toContain("<script>");
  });

  it("Import Styling & Animations extracts Design System, CSS, JS, inline code, snippets, @keyframes/AOS/GSAP animations & all *.* linked files", async () => {
    persistedAssets.clear();
    linkedAssets.length = 0;
    storedBuffers.clear();
    existingProjects.clear();
    assetSeq = 0;

    const remoteFiles: Record<string, { contentType: string; body: Buffer }> = {
      "https://motion.example.org/assets/design.css": {
        contentType: "text/css",
        body: Buffer.from(`
          :root {
            --surface-dark: #0E1116;
            --accent-lime: #B8CF66;
          }
          @keyframes heroFadeUp {
            from { opacity: 0; transform: translateY(32px); }
            to { opacity: 1; transform: translateY(0); }
          }
          @keyframes pulseGlow {
            0%, 100% { opacity: 0.7; }
            50% { opacity: 1; }
          }
          .hero { animation: heroFadeUp 800ms ease-out 100ms 1 forwards; }
          .glow:hover { animation: pulseGlow 1.2s ease-in-out infinite; }
        `)
      },
      "https://motion.example.org/js/motion.mjs": {
        contentType: "application/javascript",
        body: Buffer.from(`
          const lottiePath = "/anim/loader.lottie";
          const modelPath = "/models/hero.glb";
          gsap.to(".hero-card", { y: 0, opacity: 1, duration: 0.8 });
          ScrollTrigger.create({ trigger: ".hero-card", start: "top 80%" });
        `)
      },
      "https://motion.example.org/anim/loader.lottie": {
        contentType: "application/json",
        body: Buffer.from(JSON.stringify({ v: "5.9.0", fr: 60, layers: [] }))
      },
      "https://motion.example.org/models/hero.glb": {
        contentType: "model/gltf-binary",
        body: Buffer.from("glTF\x02\x00\x00\x00mockglb")
      },
      "https://motion.example.org/fonts/display.woff2": {
        contentType: "font/woff2",
        body: TINY_WOFF2
      },
      "https://motion.example.org/data/theme.json": {
        contentType: "application/json",
        body: Buffer.from(JSON.stringify({ mode: "dark", radius: 12 }))
      },
      "https://motion.example.org/runtime/engine.wasm": {
        contentType: "application/wasm",
        body: Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])
      }
    };

    const mockFetcher: UrlAssetFetcher = async (url) => {
      const hit = remoteFiles[url.toString()];
      if (!hit) return { status: 404, headers: {}, body: Buffer.alloc(0), url };
      return { status: 200, headers: { "content-type": hit.contentType }, body: hit.body, url };
    };

    const html = `<!doctype html>
      <html>
        <head>
          <title>Motion Showcase</title>
          <link rel="stylesheet" href="/assets/design.css">
          <link rel="preload" as="font" href="/fonts/display.woff2">
          <link rel="modulepreload" as="script" href="/js/motion.mjs">
          <link rel="alternate" type="application/json" href="/data/theme.json">
          <style>.inline-rule { transition: transform 300ms ease; }</style>
        </head>
        <body>
          <section class="hero" data-aos="fade-up" data-wasm="/runtime/engine.wasm" style="letter-spacing: -0.02em; background: #0E1116" onclick="trackHero()">
            <h1>Animated Experience</h1>
          </section>
          <script>lottie.loadAnimation({ path: "/anim/loader.lottie", loop: true });</script>
        </body>
      </html>`;

    // 1. Standalone Import Styling & Animations creates a Design System & Animation Kit project
    const standalone = await importWebsiteFromUrl(
      { subject: "user-1", tenantId: "tenant-1", role: "EDITOR", service: false },
      {
        pageUrl: new URL("https://motion.example.org/"),
        html,
        importScope: "styling-and-animations",
        fetcher: mockFetcher,
        storage: {
          async put(key, data) { storedBuffers.set(key, data); },
          async get(key) { return storedBuffers.get(key) ?? Buffer.alloc(0); },
          async delete(key) { storedBuffers.delete(key); }
        }
      }
    );

    expect(standalone.summary.importScope).toBe("styling-and-animations");
    expect(standalone.summary.stylesheetsCount).toBe(1);
    expect(standalone.summary.inlineStylesCount).toBe(1);
    expect(standalone.summary.inlineStyleAttributesCount).toBe(1);
    expect(standalone.summary.scriptsCount).toBe(1);
    expect(standalone.summary.inlineScriptsCount).toBe(1);
    expect(standalone.summary.codeSnippetsCount).toBeGreaterThanOrEqual(4);
    expect(standalone.summary.animationsExtracted).toBeGreaterThanOrEqual(4); // heroFadeUp, pulseGlow, AOS fade-up, GSAP/Lottie

    // Verify all *.* linked/referenced extensions were captured (.css, .mjs, .woff2, .json, .lottie, .glb, .wasm, .js)
    const filenames = standalone.website.assets.map((a) => a.filename ?? "");
    expect(filenames).toContain("design.css");
    expect(filenames).toContain("motion.mjs");
    expect(filenames).toContain("display.woff2");
    expect(filenames).toContain("theme.json");
    expect(filenames).toContain("loader.lottie");
    expect(filenames).toContain("hero.glb");
    expect(filenames).toContain("engine.wasm");
    expect(filenames).toContain("inline-style-attributes-snippet.css");
    expect(filenames).toContain("design-system-tokens-snippet.css");
    expect(filenames).toContain("extracted-animations-snippet.css");
    expect(filenames).toContain("extracted-js-animation-snippets.js");
    expect(filenames).toContain("inline-event-handlers-snippet.js");

    // Verify extracted Motion Studio timelines & GSAP integration auto-detection
    expect(standalone.website.motion.timelines.some((t) => t.name === "@keyframes heroFadeUp")).toBe(true);
    expect(standalone.website.motion.timelines.some((t) => t.name === "@keyframes pulseGlow" && t.trigger.type === "hover")).toBe(true);
    expect(standalone.website.motion.timelines.some((t) => t.name === "AOS fade-up")).toBe(true);
    expect(standalone.website.integrations.some((i) => i.id === "gsap")).toBe(true);

    // 2. Non-destructive Resume Wizard styling import onto an existing project preserves existing DOM nodes
    const existingSite = createBlankWebsite("My Existing Storefront", true);
    const originalChildCount = existingSite.root.children.length;
    existingProjects.set("proj-existing-99", {
      id: "proj-existing-99",
      name: "My Existing Storefront",
      website: existingSite
    });

    const applied = await importWebsiteFromUrl(
      { subject: "user-1", tenantId: "tenant-1", role: "EDITOR", service: false },
      {
        pageUrl: new URL("https://motion.example.org/"),
        html,
        importScope: "styling-and-animations",
        appendToProjectId: "proj-existing-99",
        fetcher: mockFetcher,
        storage: {
          async put(key, data) { storedBuffers.set(key, data); },
          async get(key) { return storedBuffers.get(key) ?? Buffer.alloc(0); },
          async delete(key) { storedBuffers.delete(key); }
        }
      }
    );

    expect(applied.projectId).toBe("proj-existing-99");
    expect(applied.website.title).toBe("My Existing Storefront");
    expect(applied.website.root.children.length).toBe(originalChildCount);
    expect(applied.website.assets.length).toBeGreaterThanOrEqual(10);
    expect(applied.website.motion.timelines.length).toBeGreaterThanOrEqual(4);
    expect(applied.website.tokens.some((t) => t.cssVar === "--accent-lime" || t.value.toUpperCase() === "#B8CF66")).toBe(true);
  });
});
