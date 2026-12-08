import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  buildNoSecretEnvironment,
  extractSafeZipInventory,
  importZipArchive,
  runIsolatedFrameworkBuild
} from "../packages/importers/src";

/**
 * Minimal pure-Node ZIP builder (supports custom entry names, Unix modes for symlink tests,
 * deflate compression for expansion-bomb tests, and encrypted flags for adversarial testing).
 */
function buildTestZip(entries: Array<{
  name: string;
  content: Buffer | string;
  compress?: boolean;
  unixMode?: number;
  encrypted?: boolean;
}>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf: Buffer): number => {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };

  for (const entry of entries) {
    const raw = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content, "utf8");
    const method = entry.compress ? 8 : 0;
    const payload = entry.compress ? deflateRawSync(raw, { level: 9 }) : raw;
    const nameBuf = Buffer.from(entry.name, "utf8");
    const crc = crc32(raw);
    const flags = entry.encrypted ? 1 : 0;
    const extAttrs = ((entry.unixMode ?? 0o100644) << 16) >>> 0;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(0x0314, 4); // Unix version made by
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(flags, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(extAttrs, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0y8AAAAASUVORK5CYII=",
  "base64"
);

describe("VB-R03 Multi-framework ZIP import & archive safety", () => {
  it("imports a static multi-page HTML fixture with resolved assets and complete inventory", async () => {
    const zip = buildTestZip([
      { name: "site/index.html", content: `<html><head><title>Studio Home</title></head><body><main><h1>Welcome</h1><img src="images/hero.png" alt="Hero"></main></body></html>` },
      { name: "site/about.html", content: `<html><head><title>About Studio</title></head><body><main><h1>About</h1><p>Crafted well.</p></main></body></html>` },
      { name: "site/styles.css", content: `body { color: #18201b; }` },
      { name: "site/images/hero.png", content: TINY_PNG }
    ]);

    const result = await importZipArchive(zip, "proj-static");
    expect(result.framework).toBe("static");
    expect(result.website.pages.map((p) => p.route)).toEqual(["/", "/about"]);
    expect(result.extractedAssets).toHaveLength(1);
    expect(result.inventory).toHaveLength(4);
    expect(result.website.assets).toHaveLength(1);
    const imgNode = result.website.pages[0].root.children[0].children.find((n) => n.type === "image");
    expect(imgNode?.assetRefId).toBe(result.website.assets[0].id);
  });

  it("imports a React/Vite fixture and reports dynamic client hooks", async () => {
    const zip = buildTestZip([
      { name: "package.json", content: JSON.stringify({ name: "my-react-site", dependencies: { react: "^19.0.0", "react-dom": "^19.0.0" } }) },
      {
        name: "src/App.tsx",
        content: `import { useEffect } from "react";
export default function App() {
  useEffect(() => { fetch("/api/data"); }, []);
  return (<main><section><h1>React Showcase</h1><p>Built with components</p></section></main>);
}`
      },
      {
        name: "src/pages/Pricing.tsx",
        content: `export default function Pricing() { return (<main><h1>Pricing</h1></main>); }`
      }
    ]);

    const result = await importZipArchive(zip, "proj-react");
    expect(result.framework).toBe("react");
    expect(result.requiresIsolatedBuild).toBe(true);
    expect(result.website.pages.map((p) => p.route)).toContain("/");
    expect(result.website.pages.map((p) => p.route)).toContain("/pricing");
    expect(result.unsupportedFeatures.some((f) => f.feature.includes("React effects"))).toBe(true);
  });

  it("imports a Next.js App Router fixture and reports API routes, middleware and Server Actions", async () => {
    const zip = buildTestZip([
      { name: "package.json", content: JSON.stringify({ name: "next-enterprise", dependencies: { next: "16.5.0", react: "19.1.1" } }) },
      { name: "app/page.tsx", content: `export default function Page() { return (<main><h1>Next Home</h1></main>); }` },
      { name: "app/features/page.tsx", content: `export default function Features() { return (<main><h2>Features</h2></main>); }` },
      { name: "app/api/orders/route.ts", content: `export async function GET() { return Response.json({ ok: true }); }` },
      { name: "middleware.ts", content: `export function middleware() {}` },
      { name: "app/actions.ts", content: `"use server"; export async function saveOrder() {}` }
    ]);

    const result = await importZipArchive(zip, "proj-next");
    expect(result.framework).toBe("nextjs");
    expect(result.website.pages.map((p) => p.route)).toEqual(["/", "/features"]);
    expect(result.unsupportedFeatures.some((f) => f.feature.includes("API route"))).toBe(true);
    expect(result.unsupportedFeatures.some((f) => f.feature.includes("middleware"))).toBe(true);
    expect(result.unsupportedFeatures.some((f) => f.feature.includes("Server Actions"))).toBe(true);
  });

  it("imports a WordPress theme fixture without executing PHP and reports server template logic", async () => {
    const zip = buildTestZip([
      { name: "mytheme/style.css", content: `/*\nTheme Name: Botanical Pro\nVersion: 1.0\n*/\nbody { background: #fff; }` },
      { name: "mytheme/functions.php", content: `<?php add_theme_support('title-tag'); ?>` },
      { name: "mytheme/front-page.php", content: `<?php get_header(); ?><main><section><h1>Botanical Theme</h1><p>Static structure</p></section></main><?php get_footer(); ?>` },
      { name: "mytheme/page-contact.php", content: `<?php get_header(); ?><main><h1>Contact</h1></main><?php get_footer(); ?>` }
    ]);

    const result = await importZipArchive(zip, "proj-wp");
    expect(result.framework).toBe("wordpress");
    expect(result.website.title).toBe("Botanical Pro");
    expect(result.website.pages.map((p) => p.route)).toEqual(["/", "/contact"]);
    expect(result.unsupportedFeatures.some((f) => f.feature.includes("PHP"))).toBe(true);
  });

  it("rejects path traversal, symlinks, encrypted entries, duplicates and expansion bombs", async () => {
    // Path traversal
    const traversalZip = buildTestZip([{ name: "../../etc/passwd", content: "root:x:0:0" }]);
    await expect(extractSafeZipInventory(traversalZip)).rejects.toThrow(/unsafe|invalid relative path/i);

    // Symlink
    const symlinkZip = buildTestZip([{ name: "link.html", content: "/etc/passwd", unixMode: 0o120777 }]);
    await expect(extractSafeZipInventory(symlinkZip)).rejects.toThrow(/symbolic link/i);

    // Encrypted entry
    const encryptedZip = buildTestZip([{ name: "index.html", content: "<h1>Hi</h1>", compress: true, encrypted: true }]);
    await expect(extractSafeZipInventory(encryptedZip)).rejects.toThrow(/encrypted/i);

    // Case-insensitive duplicate entry
    const dupZip = buildTestZip([
      { name: "Index.html", content: "<h1>A</h1>" },
      { name: "index.html", content: "<h1>B</h1>" }
    ]);
    await expect(extractSafeZipInventory(dupZip)).rejects.toThrow(/duplicate/i);

    // Compression ratio expansion bomb (256 KB of zeroes compresses to < 300 bytes -> ratio > 800:1)
    const bombZip = buildTestZip([{ name: "bomb.html", content: Buffer.alloc(256 * 1024, 0x41), compress: true }]);
    await expect(extractSafeZipInventory(bombZip)).rejects.toThrow(/expansion bomb|compression ratio/i);
  });

  it("enforces explicit approval and strips host secrets for isolated builds", async () => {
    const zip = buildTestZip([{ name: "index.html", content: "<h1>Hi</h1>" }]);
    const inventory = await extractSafeZipInventory(zip);
    await expect(runIsolatedFrameworkBuild({ inventory, approved: false }))
      .rejects.toThrow(/explicit approval/i);

    const { env, strippedKeys } = buildNoSecretEnvironment({
      PATH: "/usr/bin",
      AUTH_SECRET: "super-secret-value",
      DATABASE_URL: "postgres://secret",
      OPENAI_API_KEY: "sk-secret",
      WORDPRESS_SERVICE_TOKEN: "wp-secret"
    });
    expect(env.AUTH_SECRET).toBeUndefined();
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.WORDPRESS_SERVICE_TOKEN).toBeUndefined();
    expect(env.npm_config_ignore_scripts).toBe("true");
    expect(strippedKeys).toContain("AUTH_SECRET");
    expect(strippedKeys).toContain("OPENAI_API_KEY");
  });
});
