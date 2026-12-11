import { NextRequest } from "next/server";
import { authenticateRequest } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";

export const dynamic = "force-dynamic";

function classifyAction(action: string): { severity: "success" | "info" | "warning" | "error"; title: string } {
  const lower = action.toLowerCase();
  if (lower.includes("fail") || lower.includes("error") || lower.includes("reject")) {
    return { severity: "error", title: action };
  }
  if (lower.includes("delete") || lower.includes("cancel") || lower.includes("suspend") || lower.includes("revoke")) {
    return { severity: "warning", title: action };
  }
  if (lower.includes("create") || lower.includes("publish") || lower.includes("complete") || lower.includes("updated") || lower.includes("sync")) {
    return { severity: "success", title: action };
  }
  return { severity: "info", title: action };
}

function summarizeAuditEvent(action: string, metadata: unknown): string {
  const meta = metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>) : {};
  if (action === "admin.user.created") return `User ${String(meta.email ?? "")} provisioned as ${String(meta.role ?? "EDITOR")}.`;
  if (action === "admin.user.updated") return `Updated account ${String(meta.email ?? "")} (${String(meta.role ?? "")} / ${String(meta.status ?? "")}).`;
  if (action === "admin.user.deleted") return `Removed user ${String(meta.email ?? "")} from tenant directory.`;
  if (action === "admin.settings.updated") {
    const sections = Array.isArray(meta.sections) ? meta.sections.join(", ") : "configuration";
    return `Updated tenant settings (${sections}).`;
  }
  if (action === "import.url.queued") return `Queued Playwright capture for ${String(meta.url ?? "remote URL")}.`;
  if (action === "import.url.cancelled") return `Cancelled URL capture job ${String(meta.jobId ?? "")}.`;
  if (action === "asset.created") return `Stored asset "${String(meta.filename ?? "file")}" in Asset Vault.`;
  if (action === "asset.deleted") return `Removed asset ${String(meta.assetId ?? "")} from Asset Vault.`;
  if (action.startsWith("project.")) return `Project event: ${action.replace("project.", "")}${meta.name ? ` (${String(meta.name)})` : ""}.`;
  if (action.startsWith("wordpress.")) return `WordPress event: ${action.replace("wordpress.", "")}.`;
  return `Tenant event recorded: ${action}`;
}

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) {
    return new Response(JSON.stringify({ error: "Authentication required" }), {
      status: 401,
      headers: { "content-type": "application/json" }
    });
  }

  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, payload: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`));
        } catch {
          closed = true;
        }
      };

      const seenIds = new Set<string>();
      // Seed recent tenant events (last 8) on connect so bell drawer is immediately populated
      const initial = await prisma.auditLog
        .findMany({
          where: { tenantId: principal.tenantId },
          orderBy: { createdAt: "desc" },
          take: 8
        })
        .catch(() => []);

      for (const row of initial) seenIds.add(row.id);

      send("connected", {
        tenantId: principal.tenantId,
        serverTime: new Date().toISOString(),
        recent: initial.map((row) => {
          const info = classifyAction(row.action);
          return {
            id: row.id,
            action: row.action,
            title: info.title,
            message: summarizeAuditEvent(row.action, row.metadata),
            severity: info.severity,
            createdAt: row.createdAt.toISOString()
          };
        })
      });

      let lastSeenAt = initial[0]?.createdAt ?? new Date();

      const pollTimer = setInterval(async () => {
        if (closed) return;
        try {
          const fresh = await prisma.auditLog.findMany({
            where: {
              tenantId: principal.tenantId,
              createdAt: { gte: lastSeenAt }
            },
            orderBy: { createdAt: "asc" },
            take: 20
          });
          for (const row of fresh) {
            if (seenIds.has(row.id)) continue;
            seenIds.add(row.id);
            if (row.createdAt > lastSeenAt) lastSeenAt = row.createdAt;
            const info = classifyAction(row.action);
            send("notification", {
              id: row.id,
              action: row.action,
              title: info.title,
              message: summarizeAuditEvent(row.action, row.metadata),
              severity: info.severity,
              createdAt: row.createdAt.toISOString()
            });
          }
        } catch {
          // Transient DB hiccup should not tear down the stream
        }
      }, 2500);

      const heartbeatTimer = setInterval(() => {
        if (closed) return;
        send("ping", { ts: Date.now() });
      }, 20_000);

      request.signal.addEventListener("abort", () => {
        closed = true;
        clearInterval(pollTimer);
        clearInterval(heartbeatTimer);
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
    cancel() {
      closed = true;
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
