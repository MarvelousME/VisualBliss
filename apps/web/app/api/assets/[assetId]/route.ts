import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { getAssetStorage } from "../../../../lib/asset-storage";
import { prisma } from "../../../../lib/prisma";

type RouteContext = { params: Promise<{ assetId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { assetId } = await context.params;
  const asset = await prisma.asset.findFirst({ where: { id: assetId, tenantId: principal.tenantId } });
  if (!asset) return NextResponse.json({ error: "Asset not found" }, { status: 404 });

  try {
    const bytes = await getAssetStorage().get(asset.storageKey);
    const activeMime = /^(?:image\/svg\+xml|text\/html|application\/(?:x-)?javascript|text\/javascript)/i.test(asset.mimeType);
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "content-type": asset.mimeType,
        "content-length": String(bytes.length),
        "content-disposition": "inline",
        "x-content-type-options": "nosniff",
        "cache-control": "private, no-store",
        ...(activeMime ? { "content-security-policy": "sandbox; default-src 'none'" } : {})
      }
    });
  } catch {
    return NextResponse.json({ error: "Asset not found" }, { status: 404 });
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const { assetId } = await context.params;
  const asset = await prisma.asset.findFirst({ where: { id: assetId, tenantId: principal.tenantId } });
  if (!asset) return NextResponse.json({ error: "Asset not found" }, { status: 404 });

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });

  const updated = await prisma.asset.update({
    where: { id: assetId },
    data: {
      ...(typeof body.alt === "string" ? { alt: body.alt.trim().slice(0, 300) || null } : {}),
      ...(Array.isArray(body.tags)
        ? { tags: body.tags.filter((t: unknown): t is string => typeof t === "string").map((t: string) => t.trim().toLowerCase()).slice(0, 20) }
        : {})
    }
  });
  return NextResponse.json({ asset: updated });
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const { assetId } = await context.params;
  const asset = await prisma.asset.findFirst({
    where: { id: assetId, tenantId: principal.tenantId },
    include: { projectLinks: { select: { projectId: true } } }
  });
  if (!asset) return NextResponse.json({ error: "Asset not found" }, { status: 404 });

  if (asset.projectLinks.length > 0) {
    return NextResponse.json(
      {
        error: "Asset is currently referenced by one or more projects and cannot be deleted",
        referencedProjectIds: asset.projectLinks.map((l) => l.projectId)
      },
      { status: 409 }
    );
  }

  await prisma.asset.delete({ where: { id: assetId } });
  await getAssetStorage().delete(asset.storageKey);
  await prisma.auditLog.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      action: "asset.deleted",
      metadata: { assetId, contentHash: asset.contentHash }
    }
  });

  return NextResponse.json({ deleted: true, id: assetId });
}
