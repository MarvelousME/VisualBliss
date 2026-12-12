import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";
import {
  createTerminalSession,
  defaultShellForPlatform,
  listAvailableShells,
  listTerminalSessions,
  resolveWorkspaceRoot
} from "../../../../lib/terminal-manager";

export const dynamic = "force-dynamic";

const CreateSessionSchema = z.object({
  shell: z.enum(["powershell", "cmd", "bash"]).optional(),
  cwd: z.string().max(400).optional(),
  title: z.string().max(60).optional(),
  cols: z.number().int().min(40).max(300).optional(),
  rows: z.number().int().min(10).max(120).optional()
});

function ownerKeyFor(tenantId: string, subject: string): string {
  return `${tenantId}:${subject}`;
}

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasRole(principal, "ADMIN")) {
    return NextResponse.json({ error: "Administrator role is required to use the integrated terminal." }, { status: 403 });
  }

  return NextResponse.json({
    sessions: listTerminalSessions(ownerKeyFor(principal.tenantId, principal.subject)),
    shells: listAvailableShells(),
    defaultShell: defaultShellForPlatform(),
    workspaceRoot: resolveWorkspaceRoot(),
    platform: process.platform
  });
}

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasRole(principal, "ADMIN")) {
    return NextResponse.json({ error: "Administrator role is required to start a terminal session." }, { status: 403 });
  }
  if (!sameOriginForCookieMutation(request, principal)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const rawBody = await request.json().catch(() => ({}));
  const parsed = CreateSessionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid terminal session options", details: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const session = createTerminalSession({
      ownerKey: ownerKeyFor(principal.tenantId, principal.subject),
      shell: parsed.data.shell,
      cwd: parsed.data.cwd,
      title: parsed.data.title,
      cols: parsed.data.cols,
      rows: parsed.data.rows
    });

    await prisma.auditLog.create({
      data: {
        tenantId: principal.tenantId,
        actorId: principal.subject,
        action: "terminal.session.created",
        metadata: { sessionId: session.id, shell: session.shell, cwd: session.relativeCwd, pid: session.pid }
      }
    }).catch(() => undefined);

    return NextResponse.json({ session }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to start terminal session" },
      { status: 400 }
    );
  }
}
