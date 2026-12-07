import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../lib/auth";
import { prisma } from "../../../lib/prisma";
import { readRequestBodyWithinLimit } from "../../../lib/read-limited-body";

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
  if (!(file instanceof Blob) || file.size === 0 || file.size > 25 * 1024 * 1024) return NextResponse.json({ error: "Asset must be 1 byte to 25 MB" }, { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const hash = createHash("sha256").update(bytes).digest("hex");
  const mimeType = file.type.toLowerCase();
  const signatures: Record<string, (data: Buffer) => boolean> = {
    "image/png": (data) => data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    "image/jpeg": (data) => data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff,
    "image/gif": (data) => data.subarray(0, 3).toString("ascii") === "GIF",
    "image/webp": (data) => data.subarray(0, 4).toString("ascii") === "RIFF" && data.subarray(8, 12).toString("ascii") === "WEBP"
  };
  if (!signatures[mimeType]?.(bytes)) return NextResponse.json({ error: "Only PNG, JPEG, GIF, and WebP assets are supported" }, { status: 415 });

  const storageKey = `${principal.tenantId}/${hash}`;
  const storageRoot = process.env.ASSET_STORAGE_ROOT ?? path.join(process.cwd(), "data", "assets");
  const absolutePath = path.join(storageRoot, storageKey);
  await mkdir(path.dirname(absolutePath), { recursive: true });
  try {
    await writeFile(absolutePath, bytes, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "EEXIST")) throw error;
  }
  const asset = await prisma.asset.upsert({
    where: { tenantId_contentHash: { tenantId: principal.tenantId, contentHash: hash } },
    create: { tenantId: principal.tenantId, contentHash: hash, mimeType, byteLength: bytes.length, storageKey },
    update: {}
  });
  await prisma.auditLog.create({
    data: { tenantId: principal.tenantId, actorId: principal.subject, action: "asset.created", metadata: { assetId: asset.id, contentHash: hash } }
  });
  return NextResponse.json({ id: asset.id, contentHash: hash, byteLength: bytes.length, mimeType }, { status: 201 });
}
