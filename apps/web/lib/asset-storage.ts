import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

export interface AssetStorageAdapter {
  put(storageKey: string, data: Buffer): Promise<void>;
  get(storageKey: string): Promise<Buffer>;
  delete(storageKey: string): Promise<void>;
}

const SUPPORTED_SIGNATURES: Record<string, (data: Buffer) => boolean> = {
  "image/png": (d) => d.length >= 8 && d.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  "image/jpeg": (d) => d.length >= 3 && d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff,
  "image/gif": (d) => d.length >= 6 && (d.subarray(0, 6).toString("ascii") === "GIF87a" || d.subarray(0, 6).toString("ascii") === "GIF89a"),
  "image/webp": (d) => d.length >= 12 && d.subarray(0, 4).toString("ascii") === "RIFF" && d.subarray(8, 12).toString("ascii") === "WEBP",
  "font/woff2": (d) => d.length >= 4 && d.subarray(0, 4).toString("ascii") === "wOF2",
  "video/mp4": (d) => d.length >= 12 && d.subarray(4, 8).toString("ascii") === "ftyp",
  "application/pdf": (d) => d.length >= 5 && d.subarray(0, 5).toString("ascii") === "%PDF-"
};

export function validateSupportedMediaSignature(mimeType: string, bytes: Buffer): boolean {
  const normalized = mimeType.toLowerCase().trim();
  const checker = SUPPORTED_SIGNATURES[normalized];
  if (!checker) return false;
  return checker(bytes);
}

export const SUPPORTED_MEDIA_TYPES = Object.keys(SUPPORTED_SIGNATURES);

export class LocalDiskAssetStorage implements AssetStorageAdapter {
  private readonly root: string;

  constructor(rootDir = process.env.ASSET_STORAGE_ROOT ?? path.join(process.cwd(), "data", "assets")) {
    this.root = path.resolve(/*turbopackIgnore: true*/ rootDir);
  }

  private resolveSafePath(storageKey: string): string {
    if (!storageKey || storageKey.includes("\0") || storageKey.includes("\\") || storageKey.startsWith("/")) {
      throw new Error("Invalid asset storage key");
    }
    const resolved = path.resolve(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ this.root, storageKey));
    if (!resolved.startsWith(`${this.root}${path.sep}`)) {
      throw new Error("Asset storage path traversal blocked");
    }
    return resolved;
  }

  async put(storageKey: string, data: Buffer): Promise<void> {
    const abs = this.resolveSafePath(storageKey);
    await mkdir(path.dirname(abs), { recursive: true });
    try {
      await writeFile(abs, data, { flag: "wx", mode: 0o600 });
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "EEXIST")) {
        throw error;
      }
    }
  }

  async get(storageKey: string): Promise<Buffer> {
    const abs = this.resolveSafePath(storageKey);
    return readFile(abs);
  }

  async delete(storageKey: string): Promise<void> {
    const abs = this.resolveSafePath(storageKey);
    try {
      await unlink(abs);
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT")) {
        throw error;
      }
    }
  }
}

export function getAssetStorage(): AssetStorageAdapter {
  return new LocalDiskAssetStorage();
}
