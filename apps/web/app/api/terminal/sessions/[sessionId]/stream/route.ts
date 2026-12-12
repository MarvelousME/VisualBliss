import { NextRequest } from "next/server";
import { authenticateRequest, hasRole } from "../../../../../../lib/auth";
import { subscribeTerminalSession } from "../../../../../../lib/terminal-manager";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ sessionId: string }> }
) {
  const principal = await authenticateRequest(request);
  if (!principal) {
    return new Response(JSON.stringify({ error: "Authentication required" }), {
      status: 401,
      headers: { "content-type": "application/json" }
    });
  }
  if (!hasRole(principal, "ADMIN")) {
    return new Response(JSON.stringify({ error: "Administrator role is required" }), {
      status: 403,
      headers: { "content-type": "application/json" }
    });
  }

  const { sessionId } = await context.params;
  const ownerKey = `${principal.tenantId}:${principal.subject}`;
  const encoder = new TextEncoder();
  let closed = false;
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, payload: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`));
        } catch {
          closed = true;
        }
      };

      const sub = subscribeTerminalSession(sessionId, ownerKey, (evt) => {
        send(evt.type, evt);
      });

      if (!sub) {
        send("error", { message: "Terminal session not found" });
        closed = true;
        controller.close();
        return;
      }

      unsubscribe = sub.unsubscribe;
      send("connected", {
        session: sub.summary,
        scrollback: sub.scrollback
      });

      heartbeat = setInterval(() => {
        send("ping", { t: Date.now() });
      }, 20_000);

      request.signal.addEventListener("abort", () => {
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        if (unsubscribe) unsubscribe();
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
    cancel() {
      closed = true;
      if (heartbeat) clearInterval(heartbeat);
      if (unsubscribe) unsubscribe();
    }
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no"
    }
  });
}
