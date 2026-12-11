import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

let mockPrincipal: { subject: string; tenantId: string; role: "ADMIN" | "EDITOR" | "VIEWER"; service: boolean } | null = null;

vi.mock("../apps/web/lib/auth", () => ({
  authenticateRequest: vi.fn(async () => mockPrincipal)
}));

vi.mock("../apps/web/lib/prisma", () => ({
  prisma: {
    auditLog: {
      findMany: vi.fn(async () => [
        {
          id: "aud-1",
          tenantId: "t-1",
          actorId: "u-1",
          action: "project.created",
          metadata: { name: "Flagship Site" },
          createdAt: new Date("2026-12-11T10:00:00Z")
        }
      ])
    }
  }
}));

import { GET as streamNotifications } from "../apps/web/app/api/notifications/stream/route";
import { classifyNotificationSeverity } from "../apps/web/components/ui/NotificationProvider";

describe("Fancy Tooltips, Realtime SSE Notifications & Alert Engine", () => {
  it("classifies notification severities accurately for NotifyJS-style toasts", () => {
    expect(classifyNotificationSeverity("Project saved")).toBe("success");
    expect(classifyNotificationSeverity("Imported https://example.com")).toBe("success");
    expect(classifyNotificationSeverity("Generation failed")).toBe("error");
    expect(classifyNotificationSeverity("Operation cancelled")).toBe("warning");
    expect(classifyNotificationSeverity("Engineering website...")).toBe("info");
  });

  it("rejects unauthenticated SSE stream requests with 401 and streams connected tenant events when authenticated", async () => {
    mockPrincipal = null;
    const unauth = await streamNotifications(new NextRequest("http://localhost:2051/api/notifications/stream"));
    expect(unauth.status).toBe(401);

    mockPrincipal = { subject: "u-1", tenantId: "t-1", role: "ADMIN", service: false };
    const controller = new AbortController();
    const res = await streamNotifications(
      new NextRequest("http://localhost:2051/api/notifications/stream", { signal: controller.signal })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    const reader = res.body!.getReader();
    const chunk = await reader.read();
    controller.abort();
    const text = new TextDecoder().decode(chunk.value);
    expect(text).toContain("event: connected");
    expect(text).toContain("Flagship Site");
  });
});
