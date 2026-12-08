import { createHash } from "node:crypto";
import * as yauzl from "yauzl";

export interface ZipSafetyLimits {
  maxArchiveBytes: number;
  maxEntryBytes: number;
  maxTotalExpandedBytes: number;
  maxEntries: number;
  maxCompressionRatio: number;
  ratioCheckMinBytes: number;
}

export const DEFAULT_ZIP_LIMITS: ZipSafetyLimits = {
  maxArchiveBytes: 100 * 1024 * 1024,
  maxEntryBytes: 10 * 1024 * 1024,
  maxTotalExpandedBytes: 100 * 1024 * 1024,
  maxEntries: 1000,
  maxCompressionRatio: 100,
  ratioCheckMinBytes: 64 * 1024
};

export interface ZipFileEntry {
  path: string;
  normalizedPath: string;
  extension: string;
  byteLength: number;
  compressedSize: number;
  contentHash: string;
  mimeType: string;
  isText: boolean;
  data: Buffer;
}

export interface SafeZipInventory {
  entries: ZipFileEntry[];
  totalEntries: number;
  totalExpandedBytes: number;
}

const TEXT_EXTENSIONS = new Set([
  ".html", ".htm", ".css", ".scss", ".sass", ".less",
  ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx",
  ".json", ".xml", ".svg", ".php", ".md", ".txt", ".yml", ".yaml"
]);

export function guessMimeType(filePath: string): string {
  const ext = filePath.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";
  const map: Record<string, string> = {
    ".html": "text/html",
    ".htm": "text/html",
    ".css": "text/css",
    ".js": "application/javascript",
    ".jsx": "text/javascript",
    ".ts": "text/typescript",
    ".tsx": "text/typescript",
    ".json": "application/json",
    ".php": "application/x-httpd-php",
    ".xml": "application/xml",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mp3": "audio/mpeg",
    ".pdf": "application/pdf"
  };
  return map[ext] ?? "application/octet-stream";
}

export function isSafeEntryName(name: string): boolean {
  if (!name || name.includes("\0") || name.includes("\\") || name.startsWith("/") || /^[a-z]:/i.test(name)) {
    return false;
  }
  return name.split("/").every((segment) => segment !== "..");
}

export async function extractSafeZipInventory(
  archiveBytes: Buffer,
  limits: Partial<ZipSafetyLimits> = {}
): Promise<SafeZipInventory> {
  const cfg = { ...DEFAULT_ZIP_LIMITS, ...limits };
  if (archiveBytes.length === 0 || archiveBytes.length > cfg.maxArchiveBytes) {
    throw new Error("ZIP archive size is outside allowed bounds");
  }

  const zip = await yauzl.fromBufferPromise(archiveBytes, {
    autoClose: false,
    lazyEntries: true,
    validateEntrySizes: true,
    strictFileNames: true
  });

  const seenNames = new Set<string>();
  const entries: ZipFileEntry[] = [];
  let totalExpandedBytes = 0;
  let totalEntries = 0;

  try {
    if (zip.entryCount > cfg.maxEntries) {
      throw new Error(`ZIP contains too many entries (${zip.entryCount} > ${cfg.maxEntries})`);
    }

    for await (const entry of zip.eachEntry()) {
      totalEntries += 1;
      if (totalEntries > cfg.maxEntries) {
        throw new Error("ZIP entry count limit exceeded");
      }

      const name = entry.fileName;
      const normalizedPath = name.normalize("NFC").toLocaleLowerCase("en-US");
      const unixMode = (entry.externalFileAttributes >>> 16) & 0o170000;

      if (!isSafeEntryName(name) || yauzl.validateFileName(name)) {
        throw new Error(`Unsafe ZIP entry path rejected: "${name}"`);
      }
      if (unixMode === 0o120000) {
        throw new Error(`Symbolic link entry rejected: "${name}"`);
      }
      if (seenNames.has(normalizedPath)) {
        throw new Error(`Duplicate ZIP entry rejected: "${name}"`);
      }
      seenNames.add(normalizedPath);

      if ((entry.generalPurposeBitFlag & 1) !== 0 || !entry.canDecodeFileData()) {
        throw new Error(`Encrypted or unsupported ZIP entry rejected: "${name}"`);
      }

      // Skip directory entries cleanly after validating path & symlink
      if (name.endsWith("/")) continue;

      if (entry.uncompressedSize > cfg.maxEntryBytes || entry.uncompressedSize > cfg.maxTotalExpandedBytes) {
        throw new Error(`ZIP entry "${name}" exceeds extraction size limits`);
      }
      if (
        entry.uncompressedSize > cfg.ratioCheckMinBytes &&
        (entry.compressedSize === 0 || entry.uncompressedSize / entry.compressedSize > cfg.maxCompressionRatio)
      ) {
        throw new Error(`ZIP expansion bomb detected on "${name}" (compression ratio exceeded)`);
      }

      const stream = await zip.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      let entryBytes = 0;

      for await (const chunk of stream) {
        const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        entryBytes += data.length;
        totalExpandedBytes += data.length;

        if (entryBytes > cfg.maxEntryBytes || totalExpandedBytes > cfg.maxTotalExpandedBytes) {
          stream.destroy(new Error("ZIP expanded data limit exceeded"));
          throw new Error("ZIP expanded data limit exceeded");
        }
        if (
          entryBytes > cfg.ratioCheckMinBytes &&
          (entry.compressedSize === 0 || entryBytes / entry.compressedSize > cfg.maxCompressionRatio)
        ) {
          stream.destroy(new Error("ZIP expansion bomb detected while streaming"));
          throw new Error("ZIP expansion bomb detected while streaming");
        }
        chunks.push(data);
      }

      const data = Buffer.concat(chunks);
      const extension = name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";
      const hash = createHash("sha256").update(data).digest("hex");

      entries.push({
        path: name,
        normalizedPath,
        extension,
        byteLength: data.length,
        compressedSize: entry.compressedSize,
        contentHash: hash,
        mimeType: guessMimeType(name),
        isText: TEXT_EXTENSIONS.has(extension),
        data
      });
    }
  } finally {
    zip.close();
  }

  return { entries, totalEntries, totalExpandedBytes };
}
