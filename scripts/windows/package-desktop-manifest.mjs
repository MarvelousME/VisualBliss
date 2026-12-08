import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const candidateRoot = path.resolve(process.cwd(), "apps/desktop/dist");
const distDir = existsSync(candidateRoot) ? candidateRoot : path.resolve(process.cwd(), "dist");
const manifestOut = path.resolve(path.dirname(distDir), "release-manifest.json");

const entries = await readdir(distDir);
const files = [];
for (const entry of entries.sort()) {
  if (entry === "desktop-package-manifest.json" || entry === "release-manifest.json") continue;
  const full = path.join(distDir, entry);
  const info = await stat(full);
  if (!info.isFile()) continue;
  const bytes = await readFile(full);
  files.push({
    file: entry,
    bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex")
  });
}

const manifest = {
  product: "VisualBliss Studio Desktop",
  version: "1.0.0",
  platform: "win32",
  dockerRequired: false,
  generatedAt: new Date().toISOString(),
  files
};

await writeFile(manifestOut, JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log("Generated desktop release manifest:", manifestOut, `(${files.length} artifacts)`);
