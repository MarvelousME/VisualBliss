import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { hashPassword } from "../../../../lib/credentials";
import { prisma } from "../../../../lib/prisma";
import { PLAN_SEAT_LIMITS } from "../../../../lib/tenant-settings";

const CreateUserSchema = z.object({
  email: z.string().email().max(254),
  displayName: z.string().max(120).optional(),
  password: z.string().min(12, "Password must be at least 12 characters").max(256),
  role: z.enum(["ADMIN", "EDITOR", "VIEWER"]).default("EDITOR"),
  status: z.enum(["ACTIVE", "SUSPENDED"]).default("ACTIVE")
});

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "ADMIN")) return NextResponse.json({ error: "Administrator role required" }, { status: 403 });

  const q = request.nextUrl.searchParams.get("q")?.trim().toLowerCase() ?? "";
  const [users, subscription] = await Promise.all([
    prisma.user.findMany({
      where: {
        tenantId: principal.tenantId,
        ...(q
          ? {
              OR: [
                { email: { contains: q, mode: "insensitive" } },
                { displayName: { contains: q, mode: "insensitive" } }
              ]
            }
          : {})
      },
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        status: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true
      },
      orderBy: [{ role: "asc" }, { createdAt: "asc" }]
    }),
    prisma.subscription.findUnique({
      where: { tenantId: principal.tenantId },
      select: { planCode: true, status: true }
    })
  ]);

  const planCode = subscription?.planCode ?? "FREE";
  const seatLimit = PLAN_SEAT_LIMITS[planCode] ?? 5;
  const summary = {
    total: users.length,
    active: users.filter((u) => u.status === "ACTIVE").length,
    suspended: users.filter((u) => u.status === "SUSPENDED").length,
    admins: users.filter((u) => u.role === "ADMIN").length,
    editors: users.filter((u) => u.role === "EDITOR").length,
    viewers: users.filter((u) => u.role === "VIEWER").length,
    planCode,
    seatLimit
  };

  return NextResponse.json({ users, summary });
}

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "ADMIN")) return NextResponse.json({ error: "Administrator role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const parsed = CreateUserSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid user payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const email = parsed.data.email.trim().toLowerCase();
  const [existing, currentCount, subscription, settings] = await Promise.all([
    prisma.user.findUnique({ where: { email }, select: { id: true } }),
    prisma.user.count({ where: { tenantId: principal.tenantId } }),
    prisma.subscription.findUnique({ where: { tenantId: principal.tenantId }, select: { planCode: true } }),
    prisma.tenantSettings.findUnique({ where: { tenantId: principal.tenantId }, select: { securityConfig: true } })
  ]);

  if (existing) {
    return NextResponse.json({ error: "A user with this email already exists" }, { status: 409 });
  }

  const planCode = subscription?.planCode ?? "FREE";
  const seatLimit = PLAN_SEAT_LIMITS[planCode] ?? 5;
  if (currentCount >= seatLimit) {
    return NextResponse.json(
      { error: `Seat quota reached (${currentCount}/${seatLimit} on ${planCode} plan). Upgrade plan in Billing to add more users.` },
      { status: 402 }
    );
  }

  const allowedDomains = Array.isArray((settings?.securityConfig as Record<string, unknown> | null)?.allowedEmailDomains)
    ? ((settings?.securityConfig as Record<string, unknown>).allowedEmailDomains as string[]).map((d) => d.toLowerCase().trim()).filter(Boolean)
    : [];
  if (allowedDomains.length > 0) {
    const domain = email.split("@")[1] ?? "";
    if (!allowedDomains.includes(domain)) {
      return NextResponse.json(
        { error: `Email domain "@${domain}" is not in the tenant's allowed domains list.` },
        { status: 400 }
      );
    }
  }

  const created = await prisma.user.create({
    data: {
      tenantId: principal.tenantId,
      email,
      displayName: parsed.data.displayName?.trim() || null,
      passwordHash: hashPassword(parsed.data.password),
      role: parsed.data.role,
      status: parsed.data.status
    },
    select: {
      id: true,
      email: true,
      displayName: true,
      role: true,
      status: true,
      lastLoginAt: true,
      createdAt: true,
      updatedAt: true
    }
  });

  await prisma.auditLog.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      action: "admin.user.created",
      metadata: { targetUserId: created.id, email: created.email, role: created.role, status: created.status }
    }
  });

  return NextResponse.json({ user: created }, { status: 201 });
}
