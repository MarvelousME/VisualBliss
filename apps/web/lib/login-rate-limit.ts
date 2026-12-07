import { createHmac } from "node:crypto";
import { prisma } from "./prisma";

function emailKey(email: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error("AUTH_SECRET must contain at least 32 bytes");
  return createHmac("sha256", secret).update(email.toLowerCase()).digest("hex");
}

export async function loginIsBlocked(email: string): Promise<boolean> {
  const attempt = await prisma.loginAttempt.findUnique({ where: { key: emailKey(email) }, select: { blockedUntil: true } });
  return Boolean(attempt?.blockedUntil && attempt.blockedUntil.getTime() > Date.now());
}

export async function recordLoginFailure(email: string): Promise<boolean> {
  const key = emailKey(email);
  const now = new Date();
  const windowStart = new Date(now.getTime() - 15 * 60 * 1000);
  const blockedUntil = new Date(now.getTime() + 15 * 60 * 1000);
  const rows = await prisma.$queryRaw<Array<{ blockedUntil: Date | null }>>`
    INSERT INTO "LoginAttempt" ("key", "attempts", "windowStartedAt", "blockedUntil", "updatedAt")
    VALUES (${key}, 1, ${now}, NULL, ${now})
    ON CONFLICT ("key") DO UPDATE SET
      "attempts" = CASE WHEN "LoginAttempt"."windowStartedAt" < ${windowStart} THEN 1 ELSE "LoginAttempt"."attempts" + 1 END,
      "windowStartedAt" = CASE WHEN "LoginAttempt"."windowStartedAt" < ${windowStart} THEN ${now} ELSE "LoginAttempt"."windowStartedAt" END,
      "blockedUntil" = CASE
        WHEN "LoginAttempt"."blockedUntil" > ${now} THEN "LoginAttempt"."blockedUntil"
        WHEN (CASE WHEN "LoginAttempt"."windowStartedAt" < ${windowStart} THEN 1 ELSE "LoginAttempt"."attempts" + 1 END) >= 5 THEN ${blockedUntil}
        ELSE NULL
      END,
      "updatedAt" = ${now}
    RETURNING "blockedUntil"
  `;
  return Boolean(rows[0]?.blockedUntil && rows[0].blockedUntil.getTime() > now.getTime());
}

export async function clearLoginFailures(email: string): Promise<void> {
  await prisma.loginAttempt.deleteMany({ where: { key: emailKey(email) } });
}
