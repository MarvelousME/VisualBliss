import { NextRequest, NextResponse } from "next/server";
import { createZipBuffer, type ZipBundleFile } from "@visualbliss/exporters";
import { authenticateRequest } from "../../../../lib/auth";
import { getAssetStorage } from "../../../../lib/asset-storage";
import { prisma } from "../../../../lib/prisma";

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const body = await request.json().catch(() => ({})) as { assetIds?: unknown };
  const requestedIds = Array.isArray(body?.assetIds)
    ? body.assetIds.filter((id): id is string => typeof id === "string" && id.length > 0)
    : undefined;

  const assets = await prisma.asset.findMany({
    where: {
      tenantId: principal.tenantId,
      ...(requestedIds && requestedIds.length > 0 ? { id: { in: requestedIds } } : {})
    },
    orderBy: { createdAt: "desc" },
    take: 250
  });

  if (assets.length === 0) {
    return NextResponse.json({ error: "No matching assets found to export" }, { status: 404 });
  }

  const storage = getAssetStorage();
  const files: ZipBundleFile[] = [];
  const usedNames = new Set<string>();
  const manifestItems: Array<{ id: string; filename: string; mimeType: string; byteLength: number; contentHash: string }> = [];

  for (const asset of assets) {
    let data: Buffer;
    try {
      data = await storage.get(asset.storageKey);
    } catch {
      continue;
    }
    let safeName = asset.filename.replace(/[^a-zA-Z0-9._-]/g, "-") || `${asset.id}.bin`;
    if (usedNames.has(safeName.toLowerCase())) {
      safeName = `${asset.id.slice(0, 8)}-${safeName}`;
    }
    usedNames.add(safeName.toLowerCase());
    files.push({ path: `assets/${safeName}`, content: data });
    manifestItems.push({
      id: asset.id,
      filename: `assets/${safeName}`,
      mimeType: asset.mimeType,
      byteLength: asset.byteLength,
      contentHash: asset.contentHash
    });
  }

  files.push({
    path: "asset-vault-manifest.json",
    content: JSON.stringify({
      exportedAt: new Date().toISOString(),
      count: manifestItems.length,
      assets: manifestItems
    }, null, 2) + "\n"
  });

  const zip = createZipBuffer(files);
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="visualbliss-assets.zip"`,
      "cache-control": "private, no-store"
    }
  });
}
