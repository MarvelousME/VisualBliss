import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { prisma } from "./prisma";

export const SESSION_COOKIE = "vb_session";
export type Role = "ADMIN" | "EDITOR" | "VIEWER";

export interface Principal {
  subject: string;
  tenantId: string;
  role: Role;
  service: boolean;
}

interface SessionClaims {
  sub: string;
  exp: number;
}

function authSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error("AUTH_SECRET must contain at least 32 bytes");
  return secret;
}

function signature(value: string): string {
  return createHmac("sha256", authSecret()).update(value).digest("base64url");
}

export function createSessionToken(subject: string, expiresAt: number): string {
  const claims: SessionClaims = { sub: subject, exp: expiresAt };
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${payload}.${signature(payload)}`;
}

export function verifySessionToken(token: string): SessionClaims | null {
  const [payload, receivedSignature, extra] = token.split(".");
  if (!payload || !receivedSignature || extra) return null;
  let expectedSignature: string;
  try {
    expectedSignature = signature(payload);
  } catch {
    return null;
  }
  const received = Buffer.from(receivedSignature);
  const expected = Buffer.from(expectedSignature);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SessionClaims;
    if (typeof claims.sub !== "string" || !claims.sub || !Number.isInteger(claims.exp) || claims.exp <= Math.floor(Date.now() / 1000)) return null;
    return claims;
  } catch {
    return null;
  }
}

function equalSecret(actual: string, expected: string): boolean {
  const actualBytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

export async function authenticateRequest(request: NextRequest): Promise<Principal | null> {
  const authorization = request.headers.get("authorization");
  const serviceToken = process.env.WORDPRESS_SERVICE_TOKEN;
  if (authorization?.startsWith("Bearer ") && serviceToken && equalSecret(authorization.slice(7), serviceToken)) {
    const tenant = await prisma.tenant.findUnique({ where: { slug: "wordpress" }, select: { id: true } });
    if (!tenant) return null;
    return { subject: "wordpress-service", tenantId: tenant.id, role: "EDITOR", service: true };
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  let claims: SessionClaims | null;
  try {
    claims = verifySessionToken(token);
  } catch {
    return null;
  }
  if (!claims) return null;
  const user = await prisma.user.findUnique({
    where: { id: claims.sub },
    select: { id: true, tenantId: true, role: true, status: true }
  });
  if (!user || !["ADMIN", "EDITOR", "VIEWER"].includes(user.role) || user.status === "SUSPENDED") return null;
  return { subject: user.id, tenantId: user.tenantId, role: user.role as Role, service: false };
}

export function hasRole(principal: Principal, minimum: Role): boolean {
  const rank: Record<Role, number> = { VIEWER: 0, EDITOR: 1, ADMIN: 2 };
  return rank[principal.role] >= rank[minimum];
}

export function matchesTrustedOrigin(origin: string | null, trustedOrigin: string): boolean {
  if (!origin) return false;
  let candidate: URL;
  let trusted: URL;
  try {
    candidate = new URL(origin);
    trusted = new URL(trustedOrigin);
  } catch {
    return false;
  }
  if (candidate.origin !== origin || trusted.origin !== trustedOrigin) return false;
  if (candidate.origin === trusted.origin) return true;

  const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
  return candidate.protocol === trusted.protocol
    && candidate.port === trusted.port
    && loopbackHosts.has(candidate.hostname)
    && loopbackHosts.has(trusted.hostname);
}

export function hasTrustedOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  return matchesTrustedOrigin(origin, process.env.VISUALBLISS_APP_ORIGIN ?? request.nextUrl.origin);
}

export function sameOriginForCookieMutation(request: NextRequest, principal: Principal): boolean {
  if (principal.service) return true;
  return hasTrustedOrigin(request);
}
