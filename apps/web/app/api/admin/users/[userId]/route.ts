import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../../lib/auth";
import { hashPassword } from "../../../../../lib/credentials";
import { prisma } from "../../../../../lib/prisma";

type RouteContext = { params: Promise<{ userId: string }> };

const UpdateUserSchema = z.object({
  displayName: z.string().max(120).nullable().optional(),
  role: z.enum(["ADMIN", "EDITOR", "VIEWER"]).optional(),
  status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  password: z.string().min(12, "Password must be at least 12 characters").max(256).optional()
});

export async function PATCH(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "ADMIN")) return NextResponse.json({ error: "Administrator role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const { userId } = await context.params;
  const target = await prisma.user.findFirst({
    where: { id: userId, tenantId: principal.tenantId },
    select: { id: true, email: true, role: true, status: true }
  });
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const parsed = UpdateUserSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid user update", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const demotingAdmin = target.role === "ADMIN" && parsed.data.role && parsed.data.role !== "ADMIN";
  const suspendingAdmin = target.role === "ADMIN" && parsed.data.status === "SUSPENDED";
  if (demotingAdmin || suspendingAdmin) {
    const activeAdmins = await prisma.user.count({
      where: { tenantId: principal.tenantId, role: "ADMIN", status: "ACTIVE" }
    });
    if (activeAdmins <= 1) {
      return NextResponse.json(
        { error: "Cannot demote or suspend the last active tenant administrator." },
        { status: 409 }
      );
    }
  }

  const updated = await prisma.user.update({
    where: { id: target.id },
    data: {
      ...(parsed.data.displayName !== undefined ? { displayName: parsed.data.displayName?.trim() || null } : {}),
      ...(parsed.data.role ? { role: parsed.data.role } : {}),
      ...(parsed.data.status ? { status: parsed.data.status } : {}),
      ...(parsed.data.password ? { passwordHash: hashPassword(parsed.data.password) } : {})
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
      action: "admin.user.updated",
      metadata: {
        targetUserId: updated.id,
        email: updated.email,
        role: updated.role,
        status: updated.status,
        passwordReset: Boolean(parsed.data.password)
      }
    }
  });

  return NextResponse.json({ user: updated });
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "ADMIN")) return NextResponse.json({ error: "Administrator role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const { userId } = await context.params;
  if (userId === principal.subject) {
    return NextResponse.json({ error: "Administrators cannot delete their own active account." }, { status: 409 });
  }

  const target = await prisma.user.findFirst({
    where: { id: userId, tenantId: principal.tenantId },
    select: { id: true, email: true, role: true, status: true }
  });
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });

  if (target.role === "ADMIN" && target.status === "ACTIVE") {
    const activeAdmins = await prisma.user.count({
      where: { tenantId: principal.tenantId, role: "ADMIN", status: "ACTIVE" }
    });
    if (activeAdmins <= 1) {
      return NextResponse.json({ error: "Cannot delete the last active tenant administrator." }, { status: 409 });
    }
  }

  await prisma.user.delete({ where: { id: target.id } });
  await prisma.auditLog.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      action: "admin.user.deleted",
      metadata: { targetUserId: target.id, email: target.email, role: target.role }
    }
  });

  return NextResponse.json({ deleted: true, id: target.id });
}
