import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const distDir = path.resolve(process.cwd(), "dist");
const entries = await readdir(distDir);
const files = [];
for (const entry of entries) {
  const full = path.join(distDir, entry);
  const bytes = await readFile(full);
  files.push({
    file: entry,
    bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex")
  });
}
const manifest = {
  app: "VisualBliss Studio Desktop",
  version: "1.0.0",
  platform: "win32",
  dockerRequired: false,
  generatedAt: new Date().toISOString(),
  files
};
await writeFile(path.join(distDir, "desktop-package-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log("Generated desktop package manifest:", files.length, "artifacts");
