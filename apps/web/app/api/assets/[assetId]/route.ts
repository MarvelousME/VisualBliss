import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";

export async function GET(request: NextRequest, context: { params: Promise<{ assetId: string }> }) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { assetId } = await context.params;
  const asset = await prisma.asset.findFirst({ where: { id: assetId, tenantId: principal.tenantId } });
  if (!asset) return NextResponse.json({ error: "Asset not found" }, { status: 404 });
  const storageRoot = process.env.ASSET_STORAGE_ROOT ?? path.join(process.cwd(), "data", "assets");
  const assetPath = path.join(/*turbopackIgnore: true*/ storageRoot, asset.storageKey);
  const rootPath = `${path.resolve(/*turbopackIgnore: true*/ storageRoot)}${path.sep}`;
  if (!path.resolve(/*turbopackIgnore: true*/ assetPath).startsWith(rootPath)) {
    return NextResponse.json({ error: "Asset not found" }, { status: 404 });
  }
  const bytes = await readFile(assetPath);
  return new NextResponse(bytes, {
    headers: {
      "content-type": asset.mimeType,
      "content-length": String(bytes.length),
      "content-disposition": "inline",
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store"
    }
  });
}
