import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";
import { signOAuthState } from "../../../../lib/token-crypto";

const REQUIRED_SCOPES = ["file_content:read", "file_metadata:read"];

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const configured = Boolean(process.env.FIGMA_CLIENT_ID && process.env.FIGMA_CLIENT_SECRET && process.env.FIGMA_REDIRECT_URI);
  const token = await prisma.integrationToken.findUnique({
    where: { tenantId_provider: { tenantId: principal.tenantId, provider: "figma" } },
    select: { scopes: true, expiresAt: true, revokedAt: true, updatedAt: true }
  });

  const connected = Boolean(
    token && !token.revokedAt && (!token.expiresAt || token.expiresAt.getTime() > Date.now())
  );

  return NextResponse.json({
    provider: "figma",
    configured,
    connected,
    scopes: token?.scopes ?? [],
    expiresAt: token?.expiresAt ?? null
  });
}

/**
 * Initiates scoped Figma OAuth 2.0 authorization with signed CSRF state.
 */
export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const clientId = process.env.FIGMA_CLIENT_ID;
  const redirectUri = process.env.FIGMA_REDIRECT_URI;
  if (!clientId || !process.env.FIGMA_CLIENT_SECRET || !redirectUri) {
    return NextResponse.json({ error: "Figma OAuth credentials are not configured" }, { status: 503 });
  }

  const state = signOAuthState({
    tenantId: principal.tenantId,
    subject: principal.subject,
    provider: "figma",
    nonce: randomBytes(16).toString("hex"),
    exp: Math.floor(Date.now() / 1000) + 600
  });

  const authorizeUrl = new URL("https://www.figma.com/oauth");
  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("scope", REQUIRED_SCOPES.join(" "));
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("response_type", "code");

  return NextResponse.json({ authorizeUrl: authorizeUrl.toString(), scopes: REQUIRED_SCOPES });
}

/**
 * Revokes and removes the tenant's Figma OAuth token.
 */
export async function DELETE(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  await prisma.integrationToken.deleteMany({
    where: { tenantId: principal.tenantId, provider: "figma" }
  });

  await prisma.auditLog.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      action: "integration.figma.revoked",
      metadata: { provider: "figma" }
    }
  });

  return NextResponse.json({ revoked: true });
}
