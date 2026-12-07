import { NextRequest, NextResponse } from "next/server";
import { htmlToWebsite } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { createProject } from "../../../../lib/project-service";
import { fetchPublicUrl, isAllowedByRobots } from "../../../../lib/safe-crawl";

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const body = await request.json().catch(() => null);
  let url: URL;
  try {
    url = new URL(String(body?.url ?? ""));
  } catch {
    return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
  }
  try {
    const response = await fetchPublicUrl(url, 2 * 1024 * 1024, 5, async (target) => {
      if (!await isAllowedByRobots(target)) throw new Error("The requested page is disallowed by robots.txt");
    });
    if (response.status < 200 || response.status >= 300) {
      return NextResponse.json({ error: `Source website returned HTTP ${response.status}` }, { status: 502 });
    }
    const contentType = String(response.headers["content-type"] ?? "").toLowerCase();
    if (!contentType.includes("text/html") && !contentType.startsWith("text/plain")) {
      return NextResponse.json({ error: "Only HTML pages can be imported from a URL" }, { status: 415 });
    }
    const website = htmlToWebsite(response.body.toString("utf8"), "import", response.url.hostname);
    const saved = await createProject(principal, website, website.title);
    return NextResponse.json({ id: saved.project.id, website: saved.website, sourceUrl: response.url.toString() }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Source website import failed";
    console.warn("Website import was rejected", message);
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
