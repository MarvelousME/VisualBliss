import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../../lib/auth";
import { prisma } from "../../../../../lib/prisma";
import { closeTerminalSession, getTerminalSession } from "../../../../../lib/terminal-manager";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  const principal = await authenticateRequest(request);
  if (!principal) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasRole(principal, "ADMIN")) {
    return NextResponse.json({ error: "Administrator role is required" }, { status: 403 });
  }

  const { sessionId } = await context.params;
  const session = getTerminalSession(sessionId, `${principal.tenantId}:${principal.subject}`);
  if (!session) {
    return NextResponse.json({ error: "Terminal session not found" }, { status: 404 });
  }
  return NextResponse.json({ session });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  const principal = await authenticateRequest(request);
  if (!principal) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasRole(principal, "ADMIN")) {
    return NextResponse.json({ error: "Administrator role is required" }, { status: 403 });
  }
  if (!sameOriginForCookieMutation(request, principal)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const { sessionId } = await context.params;
  const closed = closeTerminalSession(sessionId, `${principal.tenantId}:${principal.subject}`);
  if (!closed) {
    return NextResponse.json({ error: "Terminal session not found" }, { status: 404 });
  }

  await prisma.auditLog.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      action: "terminal.session.closed",
      metadata: { sessionId }
    }
  }).catch(() => undefined);

  return NextResponse.json({ ok: true, sessionId });
}
