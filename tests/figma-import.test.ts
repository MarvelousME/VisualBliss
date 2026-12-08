import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { mapFigmaFileToIR, type FigmaFileDocument } from "../packages/importers/src";
import { decryptToken, encryptToken, signOAuthState, verifyOAuthState } from "../apps/web/lib/token-crypto";

const mocks = vi.hoisted(() => ({
  authenticateRequest: vi.fn(),
  hasRole: vi.fn(),
  sameOriginForCookieMutation: vi.fn(),
  tokenFindUnique: vi.fn(),
  tokenUpsert: vi.fn(),
  tokenDeleteMany: vi.fn(),
  auditCreate: vi.fn(),
  createProject: vi.fn()
}));

vi.mock("../apps/web/lib/auth", () => ({
  authenticateRequest: mocks.authenticateRequest,
  hasRole: mocks.hasRole,
  sameOriginForCookieMutation: mocks.sameOriginForCookieMutation
}));

vi.mock("../apps/web/lib/prisma", () => ({
  prisma: {
    integrationToken: {
      findUnique: mocks.tokenFindUnique,
      upsert: mocks.tokenUpsert,
      deleteMany: mocks.tokenDeleteMany
    },
    auditLog: { create: mocks.auditCreate }
  }
}));

vi.mock("../apps/web/lib/project-service", () => ({
  createProject: mocks.createProject
}));

import { DELETE as revokeFigma, POST as startFigmaOAuth } from "../apps/web/app/api/integrations/figma/route";
import { GET as figmaCallback } from "../apps/web/app/api/integrations/figma/callback/route";
import { POST as importFigma } from "../apps/web/app/api/integrations/figma/import/route";

const MOCK_FIGMA_FILE: FigmaFileDocument = {
  name: "Karoo Brand System",
  imageUrls: { "img-ref-1": "https://figma-cdn.example/hero.png" },
  document: {
    id: "0:0",
    name: "Document",
    type: "DOCUMENT",
    children: [
      {
        id: "0:1",
        name: "Landing Page",
        type: "CANVAS",
        children: [
          {
            id: "1:1",
            name: "Hero Frame",
            type: "FRAME",
            layoutMode: "VERTICAL",
            itemSpacing: 20,
            paddingTop: 64,
            paddingRight: 48,
            paddingBottom: 64,
            paddingLeft: 48,
            fills: [{ type: "SOLID", color: { r: 0.96, g: 0.95, b: 0.92 } }],
            children: [
              {
                id: "1:2",
                name: "Hero Title",
                type: "TEXT",
                characters: "Crafted for the Karoo",
                fills: [{ type: "SOLID", color: { r: 0.09, g: 0.13, b: 0.11 } }],
                style: { fontFamily: "Georgia", fontSize: 56, fontWeight: 700, lineHeightPx: 60 }
              },
              {
                id: "1:3",
                name: "Hero Image",
                type: "RECTANGLE",
                cornerRadius: 16,
                fills: [{ type: "IMAGE", imageRef: "img-ref-1" }]
              },
              {
                id: "1:4",
                name: "Primary CTA Button",
                type: "FRAME",
                cornerRadius: 999,
                fills: [{ type: "SOLID", color: { r: 0.09, g: 0.13, b: 0.11 } }],
                children: [{ id: "1:5", name: "Label", type: "TEXT", characters: "Start now" }]
              },
              {
                id: "1:6",
                name: "Decorative Star",
                type: "STAR",
                fills: [{ type: "GRADIENT_LINEAR" }]
              }
            ]
          }
        ]
      }
    ]
  }
};

describe("VB-R15 Figma scoped OAuth, token lifecycle & design-node mapping", () => {
  const origSecret = process.env.AUTH_SECRET;
  const origClientId = process.env.FIGMA_CLIENT_ID;
  const origClientSecret = process.env.FIGMA_CLIENT_SECRET;
  const origRedirect = process.env.FIGMA_REDIRECT_URI;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.AUTH_SECRET = "test-secret-with-more-than-32-bytes-for-figma-oauth";
    process.env.FIGMA_CLIENT_ID = "mock-figma-client";
    process.env.FIGMA_CLIENT_SECRET = "mock-figma-secret";
    process.env.FIGMA_REDIRECT_URI = "http://localhost:2051/api/integrations/figma/callback";
    mocks.authenticateRequest.mockResolvedValue({
      subject: "user-1",
      tenantId: "tenant-a",
      role: "EDITOR",
      service: false
    });
    mocks.hasRole.mockReturnValue(true);
    mocks.sameOriginForCookieMutation.mockReturnValue(true);
    mocks.auditCreate.mockResolvedValue({});
  });

  afterAll(() => {
    if (origSecret === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = origSecret;
    if (origClientId === undefined) delete process.env.FIGMA_CLIENT_ID; else process.env.FIGMA_CLIENT_ID = origClientId;
    if (origClientSecret === undefined) delete process.env.FIGMA_CLIENT_SECRET; else process.env.FIGMA_CLIENT_SECRET = origClientSecret;
    if (origRedirect === undefined) delete process.env.FIGMA_REDIRECT_URI; else process.env.FIGMA_REDIRECT_URI = origRedirect;
  });

  it("maps Figma frames, Auto Layout, text styles, buttons, image assets and reports unsupported nodes as opaque", () => {
    const imported = mapFigmaFileToIR(MOCK_FIGMA_FILE, "proj-figma");
    expect(imported.website.title).toBe("Karoo Brand System");
    expect(imported.mappedNodeCount).toBeGreaterThanOrEqual(4);
    expect(imported.importedAssetsCount).toBe(1);
    expect(imported.website.tokens.length).toBeGreaterThanOrEqual(2);

    const heroSection = imported.website.root.children[0];
    expect(heroSection.styles.base.display).toBe("flex");
    expect(heroSection.styles.base["flex-direction"]).toBe("column");
    expect(heroSection.styles.base.gap).toBe("20px");

    // Unsupported STAR + gradient reported in lossReport & preserved as opaque
    expect(imported.lossReport.some((l) => l.figmaType === "STAR" && l.preservedAsOpaque)).toBe(true);
    expect(heroSection.children.some((c) => c.type === "opaque" && c.opaque?.originalTag === "STAR")).toBe(true);
    expect(heroSection.children.some((c) => c.type === "image" && c.assetRefId === imported.website.assets[0].id)).toBe(true);
    expect(heroSection.children.some((c) => c.type === "button" && c.props.text === "Start now")).toBe(true);
  });

  it("encrypts tokens with AES-256-GCM, verifies signed OAuth state, exchanges/imports via mock Figma API and revokes tokens", async () => {
    const encrypted = encryptToken("figd_secret_token");
    expect(encrypted).not.toContain("figd_secret_token");
    expect(decryptToken(encrypted)).toBe("figd_secret_token");

    const state = signOAuthState({ tenantId: "tenant-a", subject: "user-1", provider: "figma", nonce: "abc", exp: Math.floor(Date.now() / 1000) + 300 });
    expect(verifyOAuthState(state)?.tenantId).toBe("tenant-a");
    expect(verifyOAuthState(`${state}tampered`)).toBeNull();

    // 1. Initiate OAuth
    const startRes = await startFigmaOAuth(new NextRequest("http://localhost/api/integrations/figma", {
      method: "POST",
      headers: { origin: "http://localhost" }
    }));
    expect(startRes.status).toBe(200);
    const { authorizeUrl } = await startRes.json();
    expect(authorizeUrl).toContain("https://www.figma.com/oauth");
    const issuedState = new URL(authorizeUrl).searchParams.get("state")!;

    // 2. Mock OAuth callback token exchange
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "mock-access-123", refresh_token: "mock-refresh-456", expires_in: 3600 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(MOCK_FIGMA_FILE), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      mocks.tokenUpsert.mockResolvedValueOnce({});
      const cbRes = await figmaCallback(new NextRequest(`http://localhost/api/integrations/figma/callback?code=auth-code-1&state=${encodeURIComponent(issuedState)}`));
      expect(cbRes.status).toBe(200);
      expect(mocks.tokenUpsert).toHaveBeenCalledOnce();

      // 3. Import design file using encrypted stored token
      mocks.tokenFindUnique.mockResolvedValueOnce({
        encryptedAccessToken: encryptToken("mock-access-123"),
        revokedAt: null,
        expiresAt: new Date(Date.now() + 3600_000)
      });
      mocks.createProject.mockImplementationOnce(async (_p: unknown, website: unknown) => ({ project: { id: "proj-fig-1" }, website }));
      const impRes = await importFigma(new NextRequest("http://localhost/api/integrations/figma/import", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost" },
        body: JSON.stringify({ fileKey: "AbCdEf123456" })
      }));
      expect(impRes.status).toBe(201);
      const impBody = await impRes.json();
      expect(impBody.lossReport.length).toBeGreaterThan(0);

      // 4. Revoke token & confirm subsequent import fails with 401
      mocks.tokenDeleteMany.mockResolvedValueOnce({ count: 1 });
      const revRes = await revokeFigma(new NextRequest("http://localhost/api/integrations/figma", {
        method: "DELETE",
        headers: { origin: "http://localhost" }
      }));
      expect(revRes.status).toBe(200);

      mocks.tokenFindUnique.mockResolvedValueOnce(null);
      const afterRevoke = await importFigma(new NextRequest("http://localhost/api/integrations/figma/import", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost" },
        body: JSON.stringify({ fileKey: "AbCdEf123456" })
      }));
      expect(afterRevoke.status).toBe(401);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
