import { NextRequest, NextResponse } from "next/server";
import { WebsiteIRSchema, renderWebsiteHtml, renderWebsiteMarkup } from "@visualbliss/shared";
import { authenticateRequest } from "../../../../lib/auth";

function downloadName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 100) || "website";
}

export async function POST(request: NextRequest, context: { params: Promise<{ format: string }> }) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { format } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  const parsed = WebsiteIRSchema.safeParse(body.website);
  if (!parsed.success) return NextResponse.json({ error: "Invalid Website IR" }, { status: 400 });
  if (!["html", "react", "nextjs", "wordpress"].includes(format)) return NextResponse.json({ error: "Unsupported format" }, { status: 400 });

  if (format === "html") {
    const html = renderWebsiteHtml(parsed.data);
    return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8", "content-disposition": `attachment; filename="${downloadName(parsed.data.projectId)}.html"` } });
  }
  const markup = renderWebsiteMarkup(parsed.data);
  if (format === "react") {
    const source = `export default function Page() {\n  return <div dangerouslySetInnerHTML={{ __html: ${JSON.stringify(markup)} }} />;\n}\n`;
    return new NextResponse(source, { headers: { "content-type": "text/plain", "content-disposition": "attachment; filename=\"Page.tsx\"" } });
  }
  if (format === "nextjs") {
    const source = `export default function Page() {\n  return <div dangerouslySetInnerHTML={{ __html: ${JSON.stringify(markup)} }} />;\n}\n`;
    return new NextResponse(source, { headers: { "content-type": "text/plain", "content-disposition": "attachment; filename=\"page.tsx\"" } });
  }
  return new NextResponse(markup, { headers: { "content-type": "text/html; charset=utf-8", "content-disposition": "attachment; filename=\"wordpress-content.html\"" } });
}
