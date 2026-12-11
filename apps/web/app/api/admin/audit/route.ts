import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, hasRole } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "ADMIN")) return NextResponse.json({ error: "Administrator role required" }, { status: 403 });

  const action = request.nextUrl.searchParams.get("action")?.trim() ?? "";
  const limit = Math.max(10, Math.min(200, Number(request.nextUrl.searchParams.get("limit") ?? 100)));

  const [logs, privacyRequests, captureJobs] = await Promise.all([
    prisma.auditLog.findMany({
      where: {
        tenantId: principal.tenantId,
        ...(action ? { action: { contains: action, mode: "insensitive" } } : {})
      },
      orderBy: { createdAt: "desc" },
      take: limit
    }),
    prisma.privacyRequest.findMany({
      where: { tenantId: principal.tenantId },
      orderBy: { createdAt: "desc" },
      take: 25
    }),
    prisma.captureJob.findMany({
      where: { tenantId: principal.tenantId },
      select: { id: true, url: true, mode: true, status: true, error: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 25
    })
  ]);

  return NextResponse.json({ logs, privacyRequests, captureJobs });
}
