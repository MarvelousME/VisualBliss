import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../lib/auth";
import { getAssetStorage, validateSupportedMediaSignature } from "../../../lib/asset-storage";
import { prisma } from "../../../lib/prisma";
import { readRequestBodyWithinLimit } from "../../../lib/read-limited-body";

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  const mime = request.nextUrl.searchParams.get("mime")?.trim() ?? "";
  const projectId = request.nextUrl.searchParams.get("projectId")?.trim() ?? "";

  const assets = await prisma.asset.findMany({
    where: {
      tenantId: principal.tenantId,
      ...(q
        ? {
            OR: [
              { filename: { contains: q, mode: "insensitive" } },
              { alt: { contains: q, mode: "insensitive" } },
              { tags: { has: q.toLowerCase() } }
            ]
          }
        : {}),
      ...(mime ? { mimeType: { startsWith: mime } } : {}),
      ...(projectId ? { projectLinks: { some: { projectId, tenantId: principal.tenantId } } } : {})
    },
    include: {
      _count: { select: { projectLinks: true } }
    },
    orderBy: { createdAt: "desc" },
    take: 200
  });

  return NextResponse.json({
    assets: assets.map((a) => ({
      id: a.id,
      filename: a.filename,
      mimeType: a.mimeType,
      byteLength: a.byteLength,
      contentHash: a.contentHash,
      alt: a.alt,
      tags: a.tags,
      provenance: a.provenance,
      referenceCount: a._count.projectLinks,
      createdAt: a.createdAt
    }))
  });
}

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  const maxRequestBytes = 27 * 1024 * 1024;
  if (contentLength > maxRequestBytes) return NextResponse.json({ error: "Upload request exceeds 27 MB" }, { status: 413 });
  const body = await readRequestBodyWithinLimit(request, maxRequestBytes);
  if (!body) return NextResponse.json({ error: "Upload request exceeds 27 MB" }, { status: 413 });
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
    return NextResponse.json({ error: "Invalid multipart upload" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof Blob) || file.size === 0 || file.size > 25 * 1024 * 1024) {
    return NextResponse.json({ error: "Asset must be 1 byte to 25 MB" }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const hash = createHash("sha256").update(bytes).digest("hex");
  const mimeType = file.type.toLowerCase();
  if (!validateSupportedMediaSignature(mimeType, bytes)) {
    return NextResponse.json(
      { error: "Only PNG, JPEG, GIF, WebP, WOFF2, MP4, and PDF assets with valid signatures are supported" },
      { status: 415 }
    );
  }

  const rawFilename = file instanceof File && file.name ? file.name : String(form.get("filename") ?? "asset");
  const filename = rawFilename.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 180) || "asset";
  const alt = typeof form.get("alt") === "string" ? String(form.get("alt")).trim().slice(0, 300) || null : null;
  const projectId = typeof form.get("projectId") === "string" ? String(form.get("projectId")).trim() : "";
  const rawTags = typeof form.get("tags") === "string" ? String(form.get("tags")) : "";
  const tags = rawTags
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length > 0 && t.length <= 40)
    .slice(0, 20);

  const storageKey = `${principal.tenantId}/${hash}`;
  const storage = getAssetStorage();
  await storage.put(storageKey, bytes);

  const provenance: Prisma.InputJsonValue = {
    sourceType: "upload",
    uploadedBy: principal.subject,
    uploadedAt: new Date().toISOString()
  };

  const existing = await prisma.asset.findUnique({
    where: { tenantId_contentHash: { tenantId: principal.tenantId, contentHash: hash } },
    select: { id: true }
  });

  const asset = await prisma.asset.upsert({
    where: { tenantId_contentHash: { tenantId: principal.tenantId, contentHash: hash } },
    create: {
      tenantId: principal.tenantId,
      contentHash: hash,
      mimeType,
      byteLength: bytes.length,
      storageKey,
      filename,
      alt,
      tags,
      provenance
    },
    update: {}
  });

  if (projectId) {
    const ownedProject = await prisma.project.findFirst({
      where: { id: projectId, tenantId: principal.tenantId },
      select: { id: true }
    });
    if (ownedProject) {
      await prisma.projectAssetLink.upsert({
        where: { projectId_assetId: { projectId, assetId: asset.id } },
        create: { tenantId: principal.tenantId, projectId, assetId: asset.id },
        update: {}
      });
    }
  }

  await prisma.auditLog.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      action: existing ? "asset.deduplicated" : "asset.created",
      metadata: { assetId: asset.id, contentHash: hash, filename, mimeType }
    }
  });

  return NextResponse.json({
    id: asset.id,
    filename: asset.filename,
    contentHash: hash,
    byteLength: bytes.length,
    mimeType,
    deduplicated: Boolean(existing)
  }, { status: 201 });
}
