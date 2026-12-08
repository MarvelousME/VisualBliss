import { NextRequest, NextResponse } from "next/server";
import { mapFigmaFileToIR, type FigmaFileDocument } from "@visualbliss/importers";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../../lib/auth";
import { prisma } from "../../../../../lib/prisma";
import { createProject } from "../../../../../lib/project-service";
import { decryptToken } from "../../../../../lib/token-crypto";

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const body = await request.json().catch(() => null);
  const fileKey = typeof body?.fileKey === "string" ? body.fileKey.trim() : "";
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(fileKey)) {
    return NextResponse.json({ error: "Valid Figma fileKey is required" }, { status: 400 });
  }

  const storedToken = await prisma.integrationToken.findUnique({
    where: { tenantId_provider: { tenantId: principal.tenantId, provider: "figma" } }
  });
  if (!storedToken || storedToken.revokedAt || (storedToken.expiresAt && storedToken.expiresAt.getTime() <= Date.now())) {
    return NextResponse.json({ error: "Figma account is not connected or token has expired" }, { status: 401 });
  }

  const accessToken = decryptToken(storedToken.encryptedAccessToken);
  const apiBase = process.env.FIGMA_API_BASE_URL ?? "https://api.figma.com/v1";
  const res = await fetch(`${apiBase}/files/${encodeURIComponent(fileKey)}`, {
    signal: AbortSignal.timeout(20_000),
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!res.ok) {
    return NextResponse.json({ error: `Figma API returned HTTP ${res.status}` }, { status: 502 });
  }

  const figmaDoc = await res.json() as FigmaFileDocument;
  const imported = mapFigmaFileToIR(figmaDoc, "figma-import");
  const saved = await createProject(principal, imported.website, imported.website.title);

  return NextResponse.json({
    id: saved.project.id,
    website: saved.website,
    mappedNodeCount: imported.mappedNodeCount,
    importedAssetsCount: imported.importedAssetsCount,
    lossReport: imported.lossReport
  }, { status: 201 });
}
