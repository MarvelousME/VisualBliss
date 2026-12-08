import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, sameOriginForCookieMutation } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";

/**
 * POPIA Section 24 — Authorized correction of personal information.
 */
export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  if (principal.service) return NextResponse.json({ error: "Service tokens cannot perform personal data correction" }, { status: 403 });

  const body = await request.json().catch(() => null);
  const nextEmail = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!nextEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail) || nextEmail.length > 200) {
    return NextResponse.json({ error: "A valid email address is required for correction" }, { status: 400 });
  }

  const existingCollision = await prisma.user.findUnique({ where: { email: nextEmail }, select: { id: true } });
  if (existingCollision && existingCollision.id !== principal.subject) {
    return NextResponse.json({ error: "Email address is already in use" }, { status: 409 });
  }

  const updated = await prisma.user.update({
    where: { id: principal.subject },
    data: { email: nextEmail },
    select: { id: true, email: true, role: true, updatedAt: true }
  });

  const privacyReq = await prisma.privacyRequest.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      requestType: "CORRECTION",
      status: "COMPLETED",
      summary: { correctedFields: ["email"] },
      completedAt: new Date()
    }
  });

  await prisma.auditLog.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      action: "privacy.popia.corrected",
      metadata: { privacyRequestId: privacyReq.id, correctedFields: ["email"] }
    }
  });

  return NextResponse.json({ privacyRequestId: privacyReq.id, user: updated });
}
