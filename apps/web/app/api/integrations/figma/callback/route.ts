import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "../../../../../lib/auth";
import { prisma } from "../../../../../lib/prisma";
import { encryptToken, verifyOAuthState } from "../../../../../lib/token-crypto";

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const code = request.nextUrl.searchParams.get("code");
  const stateParam = request.nextUrl.searchParams.get("state");
  if (!code || !stateParam) {
    return NextResponse.json({ error: "Missing OAuth code or state" }, { status: 400 });
  }

  const state = verifyOAuthState(stateParam);
  if (!state || state.provider !== "figma" || state.tenantId !== principal.tenantId) {
    return NextResponse.json({ error: "Invalid or expired OAuth state" }, { status: 403 });
  }

  const clientId = process.env.FIGMA_CLIENT_ID;
  const clientSecret = process.env.FIGMA_CLIENT_SECRET;
  const redirectUri = process.env.FIGMA_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) {
    return NextResponse.json({ error: "Figma OAuth credentials are not configured" }, { status: 503 });
  }

  const tokenEndpoint = process.env.FIGMA_TOKEN_URL ?? "https://api.figma.com/v1/oauth/token";
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    code,
    grant_type: "authorization_code"
  });

  const tokenRes = await fetch(tokenEndpoint, {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body
  });
  if (!tokenRes.ok) {
    return NextResponse.json({ error: `Figma token exchange failed (HTTP ${tokenRes.status})` }, { status: 502 });
  }

  const tokenData = await tokenRes.json() as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!tokenData.access_token) {
    return NextResponse.json({ error: "Figma returned no access token" }, { status: 502 });
  }

  const expiresAt = typeof tokenData.expires_in === "number"
    ? new Date(Date.now() + tokenData.expires_in * 1000)
    : null;

  await prisma.integrationToken.upsert({
    where: { tenantId_provider: { tenantId: principal.tenantId, provider: "figma" } },
    create: {
      tenantId: principal.tenantId,
      provider: "figma",
      scopes: ["file_content:read", "file_metadata:read"],
      encryptedAccessToken: encryptToken(tokenData.access_token),
      encryptedRefreshToken: tokenData.refresh_token ? encryptToken(tokenData.refresh_token) : null,
      expiresAt,
      revokedAt: null
    },
    update: {
      encryptedAccessToken: encryptToken(tokenData.access_token),
      encryptedRefreshToken: tokenData.refresh_token ? encryptToken(tokenData.refresh_token) : null,
      expiresAt,
      revokedAt: null
    }
  });

  await prisma.auditLog.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      action: "integration.figma.connected",
      metadata: { expiresAt }
    }
  });

  return NextResponse.json({ connected: true, provider: "figma", expiresAt });
}
