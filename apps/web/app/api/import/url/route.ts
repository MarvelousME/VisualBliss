import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { prisma } from "../../../../lib/prisma";
import { fetchPublicUrl, isAllowedByRobots, validateSourceUrl, type SafeCrawlPolicyOptions } from "../../../../lib/safe-crawl";
import { getTenantSettings } from "../../../../lib/tenant-settings";
import { importWebsiteFromUrl } from "../../../../lib/url-import-pipeline";

export const maxDuration = 300;

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const jobs = await prisma.captureJob.findMany({
    where: { tenantId: principal.tenantId },
    select: {
      id: true,
      url: true,
      mode: true,
      status: true,
      progress: true,
      projectId: true,
      error: true,
      createdAt: true,
      updatedAt: true
    },
    orderBy: { createdAt: "desc" },
    take: 50
  });
  return NextResponse.json({ jobs });
}

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const tenantSettings = await getTenantSettings(principal.tenantId).catch(() => null);
  const allowLoopback = Boolean(
    tenantSettings?.securityConfig.allowLocalLoopbackImports
    || process.env.VISUALBLISS_ALLOW_LOOPBACK_IMPORTS === "true"
  );
  const allowedLocalPorts = (tenantSettings?.securityConfig.allowedLocalImportPorts?.trim()
    || process.env.VISUALBLISS_ALLOWED_LOCAL_PORTS?.trim()
    || undefined);
  const crawlPolicy: SafeCrawlPolicyOptions | undefined = allowLoopback
    ? { allowLoopback: true, allowedLocalPorts }
    : undefined;

  const body = await request.json().catch(() => null);
  let url: URL;
  try {
    url = new URL(String(body?.url ?? ""));
    validateSourceUrl(url, crawlPolicy);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Invalid URL" }, { status: 400 });
  }

  const mode = body?.mode === "http" ? "http" : "playwright";
  const importScope = body?.importScope === "styling-and-animations" ? "styling-and-animations" : "full";
  const authorized = body?.authorized === true;
  const appendToProjectId = typeof body?.appendToProjectId === "string" && body.appendToProjectId.trim()
    ? body.appendToProjectId.trim()
    : undefined;
  if (mode === "playwright" && !authorized) {
    return NextResponse.json(
      { error: "Explicit authorization confirmation (authorized: true) is required before crawling a website" },
      { status: 400 }
    );
  }

  const budget = {
    maxPages: Math.max(1, Math.min(15, Number(body?.budget?.maxPages ?? 5))),
    maxDepth: Math.max(0, Math.min(3, Number(body?.budget?.maxDepth ?? 2))),
    maxBytesPerPage: Math.max(64 * 1024, Math.min(5 * 1024 * 1024, Number(body?.budget?.maxBytesPerPage ?? 2 * 1024 * 1024))),
    maxTotalBytes: Math.max(256 * 1024, Math.min(25 * 1024 * 1024, Number(body?.budget?.maxTotalBytes ?? 15 * 1024 * 1024))),
    pageTimeoutMs: Math.max(2_000, Math.min(300_000, Number(body?.budget?.pageTimeoutMs ?? 300_000))),
    jobTimeoutMs: Math.max(5_000, Math.min(300_000, Number(body?.budget?.jobTimeoutMs ?? 300_000)))
  };

  if (mode === "playwright") {
    const workerUrl = process.env.SCRAPER_WORKER_URL;
    const workerToken = process.env.SCRAPER_WORKER_TOKEN;
    if (!workerUrl || !workerToken || workerToken.length < 32) {
      return NextResponse.json(
        { error: "Isolated Playwright capture worker is not configured (SCRAPER_WORKER_URL / SCRAPER_WORKER_TOKEN)" },
        { status: 503 }
      );
    }

    const jobId = randomUUID();
    const initialProgress = {
      phase: "validating",
      pagesCaptured: 0,
      maxPages: budget.maxPages,
      currentUrl: url.toString(),
      bytesTransferred: 0,
      message: "Queued for isolated Playwright capture"
    };

    await prisma.captureJob.create({
      data: {
        id: jobId,
        tenantId: principal.tenantId,
        actorId: principal.subject,
        url: url.toString(),
        mode: importScope === "styling-and-animations" ? "playwright-styling" : "playwright",
        status: "queued",
        authorized: true,
        projectId: appendToProjectId ?? null,
        budget: toJson({
          ...budget,
          importScope,
          allowLoopback,
          ...(allowedLocalPorts ? { allowedLocalPorts } : {})
        }),
        progress: toJson(initialProgress)
      }
    });

    try {
      const dispatch = await fetch(new URL("/jobs", workerUrl), {
        method: "POST",
        signal: AbortSignal.timeout(30_000),
        headers: {
          authorization: `Bearer ${workerToken}`,
          "content-type": "application/json"
        },
        body: JSON.stringify({
          jobId,
          tenantId: principal.tenantId,
          url: url.toString(),
          authorized: true,
          budget,
          captureScreenshots: Boolean(body?.captureScreenshots),
          ...(allowLoopback ? { allowLoopback: true, ...(allowedLocalPorts ? { allowedLocalPorts } : {}) } : {})
        })
      });
      if (!dispatch.ok) {
        const failure = await dispatch.json().catch(() => ({ error: `Worker returned HTTP ${dispatch.status}` }));
        await prisma.captureJob.update({
          where: { id: jobId },
          data: { status: "failed", error: String(failure.error ?? "Worker rejected job") }
        });
        return NextResponse.json({ error: String(failure.error ?? "Capture worker rejected job") }, { status: 502 });
      }

      await prisma.auditLog.create({
        data: {
          tenantId: principal.tenantId,
          actorId: principal.subject,
          action: "import.url.queued",
          metadata: { jobId, url: url.toString(), budget }
        }
      });

      return NextResponse.json({ jobId, status: "queued", progress: initialProgress }, { status: 202 });
    } catch {
      await prisma.captureJob.update({
        where: { id: jobId },
        data: { status: "failed", error: "Unable to reach isolated scraper worker" }
      });
      return NextResponse.json({ error: "Unable to reach isolated scraper worker" }, { status: 502 });
    }
  }

  // Deep HTTP URL import: copies HTML, external/inline CSS, external/inline JS, images, fonts, media, icons & Design System
  try {
    const response = await fetchPublicUrl(
      url,
      budget.maxBytesPerPage,
      5,
      async (target) => {
        if (!await isAllowedByRobots(target, crawlPolicy)) throw new Error("The requested page is disallowed by robots.txt");
      },
      undefined,
      crawlPolicy
    );
    if (response.status < 200 || response.status >= 300) {
      return NextResponse.json({ error: `Source website returned HTTP ${response.status}` }, { status: 502 });
    }
    const contentType = String(response.headers["content-type"] ?? "").toLowerCase();
    if (!contentType.includes("text/html") && !contentType.startsWith("text/plain")) {
      return NextResponse.json({ error: "Only HTML pages can be imported from a URL" }, { status: 415 });
    }
    const imported = await importWebsiteFromUrl(principal, {
      pageUrl: response.url,
      html: response.body.toString("utf8"),
      importScope,
      fallbackTitle: response.url.hostname,
      appendToProjectId,
      crawlPolicy,
      maxAssets: tenantSettings?.securityConfig.maxAssetsPerImport,
      maxTotalBytes: tenantSettings ? tenantSettings.securityConfig.maxImportTotalMb * 1024 * 1024 : undefined
    });
    return NextResponse.json(
      {
        id: imported.projectId,
        website: imported.website,
        sourceUrl: response.url.toString(),
        summary: imported.summary
      },
      { status: 201 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Source website import failed";
    console.warn("Website import was rejected", message);
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
