import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";
import { getTenantSettings } from "../../../../lib/tenant-settings";

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const user = principal.service
    ? null
    : await prisma.user.findUnique({
        where: { id: principal.subject },
        select: { id: true, email: true, displayName: true, role: true, status: true }
      });

  const settings = await getTenantSettings(principal.tenantId).catch(() => null);

  return NextResponse.json({
    authenticated: true,
    role: principal.role,
    user: user ?? {
      id: principal.subject,
      email: "service@visualbliss.local",
      displayName: "Service Principal",
      role: principal.role,
      status: "ACTIVE"
    },
    brandConfig: settings?.brandConfig ?? null,
    enabledEditors: settings?.securityConfig.enabledEditors ?? ["preview", "freeform", "grapesjs", "puck", "craftjs"],
    defaultEditor: settings?.securityConfig.defaultEditor ?? "preview"
  });
}
