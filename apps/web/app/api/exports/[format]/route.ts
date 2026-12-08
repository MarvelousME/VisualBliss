import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  exportNextJsProjectBundle,
  exportReactProjectBundle,
  exportStaticHtmlBundle,
  exportWordPressThemeBundle
} from "@visualbliss/exporters";
import { WebsiteIRSchema, renderWebsiteHtml, type WebsiteIR } from "@visualbliss/shared";
import { authenticateRequest } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";

function downloadName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 100) || "website";
}

async function loadTenantAssetBinaries(tenantId: string, website: WebsiteIR): Promise<Record<string, Buffer>> {
  const vaultIds = website.assets
    .map((a) => a.vaultAssetId)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  if (!vaultIds.length) return {};

  const assets = await prisma.asset.findMany({
    where: { tenantId, id: { in: vaultIds } },
    select: { id: true, storageKey: true }
  });
  const storageRoot = process.env.ASSET_STORAGE_ROOT ?? path.join(process.cwd(), "data", "assets");
  const rootResolved = `${path.resolve(/*turbopackIgnore: true*/ storageRoot)}${path.sep}`;
  const result: Record<string, Buffer> = {};

  for (const asset of assets) {
    const abs = path.resolve(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ storageRoot, asset.storageKey));
    if (!abs.startsWith(rootResolved)) continue;
    try {
      result[asset.id] = await readFile(abs);
    } catch {
      // Missing binary on disk; manifest will omit it cleanly
    }
  }
  return result;
}

export async function POST(request: NextRequest, context: { params: Promise<{ format: string }> }) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { format } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  const parsed = WebsiteIRSchema.safeParse(body.website);
  if (!parsed.success) return NextResponse.json({ error: "Invalid Website IR" }, { status: 400 });

  if (!["html", "html-zip", "react", "nextjs", "wordpress"].includes(format)) {
    return NextResponse.json({ error: "Unsupported format" }, { status: 400 });
  }

  // Keep standalone single-file HTML export backwards-compatible when format === "html" and bundle !== "zip"
  if (format === "html" && request.nextUrl.searchParams.get("bundle") !== "zip") {
    const html = renderWebsiteHtml(parsed.data);
    return new NextResponse(html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-disposition": `attachment; filename="${downloadName(parsed.data.projectId)}.html"`
      }
    });
  }

  const assetBinaries = await loadTenantAssetBinaries(principal.tenantId, parsed.data);
  const bundle =
    format === "html" || format === "html-zip"
      ? exportStaticHtmlBundle(parsed.data, { assetBinaries })
      : format === "react"
        ? exportReactProjectBundle(parsed.data, { assetBinaries })
        : format === "nextjs"
          ? exportNextJsProjectBundle(parsed.data, { assetBinaries })
          : exportWordPressThemeBundle(parsed.data, { assetBinaries });

  return new NextResponse(new Uint8Array(bundle.zip), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${downloadName(bundle.filename)}"`,
      "x-visualbliss-export-format": bundle.manifest.format,
      "x-visualbliss-unsupported-count": String(bundle.manifest.unsupportedFeatures.length),
      "cache-control": "private, no-store"
    }
  });
}
