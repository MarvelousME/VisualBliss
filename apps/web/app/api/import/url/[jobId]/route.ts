import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { htmlToWebsite } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../../lib/auth";
import { prisma } from "../../../../../lib/prisma";
import { createProject } from "../../../../../lib/project-service";

type RouteContext = { params: Promise<{ jobId: string }> };

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export async function GET(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { jobId } = await context.params;
  const job = await prisma.captureJob.findFirst({
    where: { id: jobId, tenantId: principal.tenantId }
  });
  if (!job) return NextResponse.json({ error: "Capture job not found" }, { status: 404 });

  // Sync live status from isolated scraper worker if still in progress
  const workerUrl = process.env.SCRAPER_WORKER_URL;
  const workerToken = process.env.SCRAPER_WORKER_TOKEN;
  if ((job.status === "queued" || job.status === "running") && workerUrl && workerToken) {
    try {
      const res = await fetch(new URL(`/jobs/${jobId}`, workerUrl), {
        signal: AbortSignal.timeout(8_000),
        headers: {
          authorization: `Bearer ${workerToken}`,
          "x-worker-tenant-id": principal.tenantId
        }
      });
      if (res.ok) {
        const data = await res.json() as {
          job?: {
            status: string;
            progress: Record<string, unknown>;
            result?: { pages?: Array<{ html: string; title: string; pathname: string }> };
            error?: string;
          };
        };
        if (data.job) {
          let projectId = job.projectId;
          if (data.job.status === "completed" && !projectId && data.job.result?.pages?.[0]) {
            const firstPage = data.job.result.pages[0];
            const website = htmlToWebsite(firstPage.html, "import", firstPage.title);
            const saved = await createProject(principal, website, website.title);
            projectId = saved.project.id;
          }
          const updated = await prisma.captureJob.update({
            where: { id: jobId },
            data: {
              status: data.job.status,
              progress: toJson(data.job.progress ?? job.progress),
              snapshots: data.job.result ? toJson(data.job.result) : undefined,
              projectId,
              error: data.job.error ?? null
            }
          });
          return NextResponse.json({ job: updated });
        }
      }
    } catch {
      // Return last known persisted DB state if worker poll transiently fails
    }
  }

  return NextResponse.json({ job });
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const { jobId } = await context.params;
  const job = await prisma.captureJob.findFirst({
    where: { id: jobId, tenantId: principal.tenantId }
  });
  if (!job) return NextResponse.json({ error: "Capture job not found" }, { status: 404 });

  const workerUrl = process.env.SCRAPER_WORKER_URL;
  const workerToken = process.env.SCRAPER_WORKER_TOKEN;
  if (workerUrl && workerToken) {
    await fetch(new URL(`/jobs/${jobId}`, workerUrl), {
      method: "DELETE",
      signal: AbortSignal.timeout(8_000),
      headers: {
        authorization: `Bearer ${workerToken}`,
        "x-worker-tenant-id": principal.tenantId
      }
    }).catch(() => null);
  }

  const updated = await prisma.captureJob.update({
    where: { id: jobId },
    data: {
      status: "cancelled",
      progress: toJson({
        ...(typeof job.progress === "object" && job.progress !== null ? job.progress : {}),
        phase: "cancelled",
        message: "Cancelled by user"
      })
    }
  });

  await prisma.auditLog.create({
    data: {
      tenantId: principal.tenantId,
      actorId: principal.subject,
      action: "import.url.cancelled",
      metadata: { jobId }
    }
  });

  return NextResponse.json({ job: updated });
}
