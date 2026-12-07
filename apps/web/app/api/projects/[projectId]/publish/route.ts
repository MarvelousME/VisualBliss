import { NextRequest, NextResponse } from "next/server";
import { WebsiteIRSchema, renderWebsiteMarkup } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../../lib/auth";
import { prisma } from "../../../../../lib/prisma";

type RouteContext = { params: Promise<{ projectId: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !["draft", "publish"].includes(body.status ?? "draft")) {
    return NextResponse.json({ error: "Status must be draft or publish" }, { status: 400 });
  }
  const { projectId } = await context.params;
  const project = await prisma.project.findFirst({
    where: { id: projectId, tenantId: principal.tenantId },
    select: { id: true, name: true, ir: true }
  });
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const parsed = WebsiteIRSchema.safeParse(project.ir);
  if (!parsed.success) return NextResponse.json({ error: "Stored Website IR is invalid" }, { status: 409 });
  const serviceToken = process.env.WORDPRESS_SERVICE_TOKEN;
  if (!serviceToken || Buffer.byteLength(serviceToken) < 32) {
    return NextResponse.json({ error: "WordPress publishing is not configured" }, { status: 503 });
  }

  let endpoint: URL;
  try {
    endpoint = new URL(process.env.WORDPRESS_API_URL ?? "http://wordpress/wp-json/visualbliss/v1/projects/publish");
  } catch {
    return NextResponse.json({ error: "WordPress API URL is invalid" }, { status: 503 });
  }
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.hash) {
    return NextResponse.json({ error: "WordPress API URL is invalid" }, { status: 503 });
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
      headers: {
        authorization: `Bearer ${serviceToken}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        project_id: project.id,
        title: project.name,
        content: renderWebsiteMarkup(parsed.data),
        status: body.status ?? "draft"
      })
    });
  } catch {
    return NextResponse.json({ error: "Unable to reach the configured WordPress service" }, { status: 502 });
  }
  if (!response.ok) {
    return NextResponse.json({ error: `WordPress rejected publishing (HTTP ${response.status})` }, { status: 502 });
  }
  const result = await response.json().catch(() => null) as { id?: unknown; link?: unknown; status?: unknown } | null;
  if (!result || typeof result.id !== "number" || typeof result.link !== "string" || typeof result.status !== "string") {
    return NextResponse.json({ error: "WordPress returned an invalid publishing response" }, { status: 502 });
  }
  try {
    await prisma.auditLog.create({
      data: {
        tenantId: principal.tenantId,
        actorId: principal.subject,
        action: "project.published",
        metadata: { projectId: project.id, wordpressPostId: result.id, status: result.status }
      }
    });
  } catch {
    return NextResponse.json({ error: "WordPress was updated, but the publish audit record could not be saved" }, { status: 500 });
  }
  return NextResponse.json({ wordpress: result });
}
