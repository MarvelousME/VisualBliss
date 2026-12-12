import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { importZipArchive } from "@visualbliss/importers";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";
import { appendToProject, createProject } from "../../../../lib/project-service";
import { readRequestBodyWithinLimit } from "../../../../lib/read-limited-body";

const archiveLimit = 100 * 1024 * 1024;

const supportedVaultSignatures: Record<string, (data: Buffer) => boolean> = {
  "image/png": (data) => data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  "image/jpeg": (data) => data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff,
  "image/gif": (data) => data.length >= 3 && data.subarray(0, 3).toString("ascii") === "GIF",
  "image/webp": (data) => data.length >= 12 && data.subarray(0, 4).toString("ascii") === "RIFF" && data.subarray(8, 12).toString("ascii") === "WEBP"
};

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  const maxRequestBytes = archiveLimit + 1024 * 1024;
  if (contentLength > maxRequestBytes) return NextResponse.json({ error: "ZIP upload exceeds 100 MB" }, { status: 413 });
  const body = await readRequestBodyWithinLimit(request, maxRequestBytes);
  if (!body) return NextResponse.json({ error: "ZIP upload exceeds 100 MB" }, { status: 413 });
  const requestBody = new Uint8Array(body.byteLength);
  requestBody.set(body);

  let form: FormData;
  try {
    form = await new Request(request.url, {
      method: "POST",
      headers: { "content-type": request.headers.get("content-type") ?? "" },
      body: requestBody
    }).formData();
  } catch {
    return NextResponse.json({ error: "Invalid multipart ZIP upload" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof Blob) || file.size === 0 || file.size > archiveLimit) {
    return NextResponse.json({ error: "ZIP must be 1 byte to 100 MB" }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  try {
    const imported = await importZipArchive(bytes, "import");

    // Persist supported binary image assets into the tenant-scoped Asset Vault
    const storageRoot = process.env.ASSET_STORAGE_ROOT ?? path.join(process.cwd(), "data", "assets");
    for (const item of imported.extractedAssets) {
      const validator = supportedVaultSignatures[item.ref.mimeType];
      if (!validator || !validator(item.data) || !item.ref.contentHash) continue;
      const storageKey = `${principal.tenantId}/${item.ref.contentHash}`;
      const absolutePath = path.join(storageRoot, storageKey);
      await mkdir(path.dirname(absolutePath), { recursive: true });
      try {
        await writeFile(absolutePath, item.data, { flag: "wx", mode: 0o600 });
      } catch (err) {
        if (!(err && typeof err === "object" && "code" in err && err.code === "EEXIST")) throw err;
      }
      const dbAsset = await prisma.asset.upsert({
        where: { tenantId_contentHash: { tenantId: principal.tenantId, contentHash: item.ref.contentHash } },
        create: {
          tenantId: principal.tenantId,
          contentHash: item.ref.contentHash,
          mimeType: item.ref.mimeType,
          byteLength: item.data.length,
          storageKey
        },
        update: {}
      });
      item.ref.vaultAssetId = dbAsset.id;
    }

    const appendToProjectId = typeof form.get("appendToProjectId") === "string"
      ? String(form.get("appendToProjectId")).trim() || undefined
      : undefined;
    const saved = appendToProjectId
      ? (await appendToProject(principal, appendToProjectId, imported.website, "Resume Wizard ZIP append"))
        ?? (await createProject(principal, imported.website, imported.website.title))
      : await createProject(principal, imported.website, imported.website.title);
    return NextResponse.json({
      id: saved.project.id,
      website: saved.website,
      framework: imported.framework,
      confidence: imported.confidence,
      entries: imported.entriesCount,
      inventory: imported.inventory,
      unsupportedFeatures: imported.unsupportedFeatures,
      requiresIsolatedBuild: imported.requiresIsolatedBuild
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "ZIP could not be safely imported";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
