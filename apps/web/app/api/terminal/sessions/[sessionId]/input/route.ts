import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../../../lib/auth";
import { writeTerminalInput } from "../../../../../../lib/terminal-manager";

export const dynamic = "force-dynamic";

const TerminalInputSchema = z.object({
  input: z.string().max(16_384).optional(),
  signal: z.enum(["SIGINT", "RESTART"]).optional(),
  cols: z.number().int().min(40).max(300).optional(),
  rows: z.number().int().min(10).max(120).optional()
});

export async function POST(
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

  const rawBody = await request.json().catch(() => null);
  const parsed = TerminalInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid terminal input payload", details: parsed.error.flatten() }, { status: 400 });
  }

  const { sessionId } = await context.params;
  try {
    const session = writeTerminalInput(sessionId, `${principal.tenantId}:${principal.subject}`, parsed.data);
    return NextResponse.json({ session });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to send terminal input";
    const status = /not found/i.test(message) ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
