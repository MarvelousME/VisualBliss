import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSessionToken, hasTrustedOrigin, SESSION_COOKIE } from "../../../../lib/auth";
import { verifyPassword } from "../../../../lib/credentials";
import { clearLoginFailures, loginIsBlocked, recordLoginFailure } from "../../../../lib/login-rate-limit";
import { prisma } from "../../../../lib/prisma";

const LoginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(1024)
});

export async function POST(request: NextRequest) {
  if (!hasTrustedOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const parsed = LoginSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid email or password" }, { status: 400 });
  const email = parsed.data.email.toLowerCase();
  if (await loginIsBlocked(email)) return NextResponse.json({ error: "Too many sign-in attempts. Try again in 15 minutes." }, { status: 429 });
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, passwordHash: true, status: true }
  });
  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    if (await recordLoginFailure(email)) {
      return NextResponse.json({ error: "Too many sign-in attempts. Try again in 15 minutes." }, { status: 429 });
    }
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }
  if (user.status === "SUSPENDED") {
    return NextResponse.json({ error: "Your account has been suspended by an administrator." }, { status: 403 });
  }
  await clearLoginFailures(email);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }).catch(() => null);
  const expiresAt = Math.floor(Date.now() / 1000) + 60 * 60 * 12;
  const response = NextResponse.json({ authenticated: true });
  response.cookies.set(SESSION_COOKIE, createSessionToken(user.id, expiresAt), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(expiresAt * 1000)
  });
  return response;
}
