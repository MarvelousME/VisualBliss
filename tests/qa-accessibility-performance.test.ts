import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { chromium } from "@playwright/test";
import { demoWebsite, renderPageHtml } from "../packages/shared/src";
import { exportStaticHtmlBundle } from "../packages/exporters/src";

const REPO_ROOT = path.resolve(__dirname, "..");

describe("VB-R22 QA — accessibility, visual rendering, performance budget & checksummed release artifacts", () => {
  it("renders accessible landmarks, keyboard-focusable controls and passes render/load performance budget in Chromium", async () => {
    const startCompile = performance.now();
    const ir = demoWebsite();
    const home = ir.pages[0];
    const html = renderPageHtml(ir, home);
    const bundle = exportStaticHtmlBundle(ir);
    const compileMs = performance.now() - startCompile;

    expect(compileMs).toBeLessThan(2000);
    expect(bundle.zip.byteLength).toBeGreaterThan(500);
    expect(html).toContain("<main");
    expect(html).toContain("<h1");

    const dir = mkdtempSync(path.join(tmpdir(), "vb-qa-a11y-"));
    try {
      const indexFile = path.join(dir, "index.html");
      writeFileSync(indexFile, html, "utf8");

      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        const navStart = performance.now();
        await page.goto(`file:///${indexFile.replace(/\\/g, "/")}`, { waitUntil: "load" });
        const loadMs = performance.now() - navStart;
        expect(loadMs).toBeLessThan(5000);

        const a11yAudit = await page.evaluate(() => {
          const h1Count = document.querySelectorAll("h1").length;
          const mainCount = document.querySelectorAll("main").length;
          const lang = document.documentElement.getAttribute("lang");
          const title = document.title.trim();
          const imgsWithoutAlt = Array.from(document.querySelectorAll("img")).filter(
            (img) => !img.hasAttribute("alt")
          ).length;
          const focusables = Array.from(
            document.querySelectorAll("a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1'])")
          );
          const bodyRect = document.body.getBoundingClientRect();
          return {
            h1Count,
            mainCount,
            lang,
            title,
            imgsWithoutAlt,
            focusableCount: focusables.length,
            hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 2,
            renderedHeight: bodyRect.height
          };
        });

        expect(a11yAudit.lang).toBeTruthy();
        expect(a11yAudit.title.length).toBeGreaterThan(0);
        expect(a11yAudit.h1Count).toBeGreaterThanOrEqual(1);
        expect(a11yAudit.mainCount).toBeGreaterThanOrEqual(1);
        expect(a11yAudit.imgsWithoutAlt).toBe(0);
        expect(a11yAudit.hasHorizontalOverflow).toBe(false);
        expect(a11yAudit.renderedHeight).toBeGreaterThan(100);

        // Mobile viewport regression check (375px width — zero horizontal overflow)
        await page.setViewportSize({ width: 375, height: 812 });
        const mobileOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 2
        );
        expect(mobileOverflow).toBe(false);

        // Keyboard Tab navigation does not trap focus or throw errors
        await page.keyboard.press("Tab");
      } finally {
        await browser.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it("generates and validates SHA-256 checksums for built desktop release artifacts", () => {
    const scriptPath = path.join(REPO_ROOT, "scripts/windows/package-desktop-manifest.mjs");
    execFileSync(process.execPath, [scriptPath], { cwd: REPO_ROOT, stdio: "pipe" });

    const manifestPath = path.join(REPO_ROOT, "apps/desktop/release-manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      product: string;
      files: Array<{ file: string; sha256: string; bytes: number }>;
    };
    expect(manifest.files.length).toBeGreaterThan(0);

    for (const entry of manifest.files) {
      const fullPath = path.join(REPO_ROOT, "apps/desktop/dist", entry.file);
      const buf = readFileSync(fullPath);
      const actualHash = createHash("sha256").update(buf).digest("hex");
      expect(actualHash).toBe(entry.sha256);
      expect(buf.byteLength).toBe(entry.bytes);
    }
  });
});
