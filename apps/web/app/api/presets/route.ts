import { NextRequest, NextResponse } from "next/server";
import type { WebsiteNodeType } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../lib/auth";
import {
  crawlWebsiteForPresets,
  queryLocalPresets,
  savePresetCatalogToDisk
} from "../../../lib/preset-crawler";
import { validateSourceUrl, type SafeCrawlPolicyOptions } from "../../../lib/safe-crawl";
import { getTenantSettings } from "../../../lib/tenant-settings";

export const maxDuration = 300;

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const sp = request.nextUrl.searchParams;
  const q = sp.get("q") ?? "";
  const category = sp.get("category") ?? "All";
  const elementType = (sp.get("elementType") ?? "") as WebsiteNodeType | "";
  const techRaw = sp.get("tech") ?? "all";
  const tech = techRaw === "css-only" || techRaw === "with-js" || techRaw === "animated" ? techRaw : "all";
  const limit = Number(sp.get("limit") ?? 36);
  const offset = Number(sp.get("offset") ?? 0);

  const result = queryLocalPresets({ q, category, elementType, tech, limit, offset });
  return NextResponse.json(result);
}

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const body = await request.json().catch(() => null) as {
    url?: string;
    authorized?: boolean;
    maxPages?: number;
  } | null;

  if (!body?.authorized) {
    return NextResponse.json({ error: "Confirm you are authorized to crawl and import presets from this site" }, { status: 400 });
  }

  const tenantSettings = await getTenantSettings(principal.tenantId).catch(() => null);
  const allowLoopback = Boolean(
    tenantSettings?.securityConfig.allowLocalLoopbackImports
    || process.env.VISUALBLISS_ALLOW_LOOPBACK_IMPORTS === "true"
  );
  const crawlPolicy: SafeCrawlPolicyOptions | undefined = allowLoopback
    ? {
        allowLoopback: true,
        allowedLocalPorts: tenantSettings?.securityConfig.allowedLocalImportPorts || process.env.VISUALBLISS_ALLOWED_LOCAL_PORTS || undefined
      }
    : undefined;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(String(body.url ?? ""));
    validateSourceUrl(parsedUrl, crawlPolicy);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Invalid source URL" }, { status: 400 });
  }

  try {
    const catalog = await crawlWebsiteForPresets({
      sourceUrl: parsedUrl.toString(),
      maxPages: Math.max(1, Math.min(800, Number(body.maxPages ?? 120))),
      concurrency: 10,
      crawlPolicy
    });

    const filename = parsedUrl.hostname.includes("freefrontend.com")
      ? "freefrontend-presets.json"
      : "custom-crawled-presets.json";
    savePresetCatalogToDisk(filename, catalog);

    return NextResponse.json({
      meta: catalog.meta,
      importedCount: catalog.presets.length
    }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Preset crawl failed" },
      { status: 422 }
    );
  }
}
