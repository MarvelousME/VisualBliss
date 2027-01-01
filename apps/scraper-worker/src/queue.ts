import { randomUUID } from "node:crypto";
import { runPlaywrightCapture, type CaptureProgressEvent, type CaptureRequest, type CaptureResult } from "./capture";

export type CaptureJobStatus = "queued" | "running" | "completed" | "cancelled" | "failed";

export interface CaptureJobRecord {
  id: string;
  tenantId: string;
  url: string;
  status: CaptureJobStatus;
  progress: CaptureProgressEvent;
  result?: CaptureResult;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CaptureQueueOptions {
  concurrency?: number;
  runner?: (req: CaptureRequest) => Promise<CaptureResult>;
  onUpdate?: (job: CaptureJobRecord) => void | Promise<void>;
}

export class CaptureJobQueue {
  private readonly jobs = new Map<string, CaptureJobRecord>();
  private readonly controllers = new Map<string, AbortController>();
  private readonly pending: Array<{ jobId: string; req: Omit<CaptureRequest, "signal" | "onProgress"> }> = [];
  private activeCount = 0;
  private readonly concurrency: number;
  private readonly runner: (req: CaptureRequest) => Promise<CaptureResult>;
  private readonly onUpdate?: (job: CaptureJobRecord) => void | Promise<void>;

  constructor(options?: CaptureQueueOptions) {
    this.concurrency = Math.max(1, options?.concurrency ?? 2);
    this.runner = options?.runner ?? runPlaywrightCapture;
    this.onUpdate = options?.onUpdate;
  }

  enqueue(tenantId: string, req: Omit<CaptureRequest, "signal" | "onProgress">, jobId: string = randomUUID()): CaptureJobRecord {
    if(this.jobs.has(jobId)) throw new Error("Duplicate job ID");
    const now = new Date().toISOString();
    const record: CaptureJobRecord = {
      id: jobId,
      tenantId,
      url: req.url,
      status: "queued",
      progress: {
        phase: "validating",
        pagesCaptured: 0,
        maxPages: req.budget?.maxPages ?? 5,
        currentUrl: req.url,
        bytesTransferred: 0,
        message: "Queued for isolated Playwright capture"
      },
      createdAt: now,
      updatedAt: now
    };
    const controller = new AbortController();
    this.jobs.set(jobId, record);
    this.controllers.set(jobId, controller);
    this.pending.push({ jobId, req });
    void this.onUpdate?.(record);
    this.pump();
    return record;
  }

  getJob(tenantId: string, jobId: string): CaptureJobRecord | null {
    const job = this.jobs.get(jobId);
    if (!job || job.tenantId !== tenantId) return null;
    return job;
  }

  listJobs(tenantId: string): CaptureJobRecord[] {
    return Array.from(this.jobs.values())
      .filter((job) => job.tenantId === tenantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  cancel(tenantId: string, jobId: string): CaptureJobRecord | null {
    const job = this.jobs.get(jobId);
    if (!job || job.tenantId !== tenantId) return null;
    if (job.status === "completed" || job.status === "failed" || job.status === "cancelled") {
      return job;
    }
    const pendingIdx = this.pending.findIndex((item) => item.jobId === jobId);
    if (pendingIdx >= 0) this.pending.splice(pendingIdx, 1);

    this.controllers.get(jobId)?.abort();
    job.status = "cancelled";
    job.progress = {
      ...job.progress,
      phase: "cancelled",
      message: "Capture job cancelled by user"
    };
    job.updatedAt = new Date().toISOString();
    void this.onUpdate?.(job);
    return job;
  }

  async waitFor(tenantId: string, jobId: string, timeoutMs = 60_000): Promise<CaptureJobRecord> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const job = this.getJob(tenantId, jobId);
      if (!job) throw new Error("Capture job not found");
      if (job.status === "completed" || job.status === "failed" || job.status === "cancelled") {
        return job;
      }
      await new Promise((r) => setTimeout(r, 40));
    }
    throw new Error("Timed out waiting for capture job");
  }

  private pump(): void {
    while (this.activeCount < this.concurrency && this.pending.length > 0) {
      const next = this.pending.shift()!;
      const job = this.jobs.get(next.jobId);
      const controller = this.controllers.get(next.jobId);
      if (!job || !controller || job.status === "cancelled") continue;

      this.activeCount += 1;
      job.status = "running";
      job.updatedAt = new Date().toISOString();
      void this.onUpdate?.(job);

      void this.runner({
        ...next.req,
        signal: controller.signal,
        onProgress: (progress) => {
          if (job.status === "cancelled") return;
          job.progress = progress;
          job.updatedAt = new Date().toISOString();
          void this.onUpdate?.(job);
        }
      })
        .then((result) => {
          if (job.status === "cancelled") return;
          job.status = "completed";
          job.result = result;
          job.progress = {
            phase: "completed",
            pagesCaptured: result.pages.length,
            maxPages: next.req.budget?.maxPages ?? 5,
            bytesTransferred: result.totalBytes,
            message: `Captured ${result.pages.length} page(s)`
          };
          job.updatedAt = new Date().toISOString();
          void this.onUpdate?.(job);
        })
        .catch((error: unknown) => {
          if (job.status === "cancelled" || (error instanceof Error && error.name === "AbortError")) {
            job.status = "cancelled";
            job.progress = { ...job.progress, phase: "cancelled", message: "Capture job cancelled" };
          } else {
            job.status = "failed";
            job.error = error instanceof Error ? error.message : "Capture failed";
            job.progress = { ...job.progress, phase: "failed", message: job.error };
          }
          job.updatedAt = new Date().toISOString();
          void this.onUpdate?.(job);
        })
        .finally(() => {
          this.activeCount -= 1;
          this.controllers.delete(next.jobId);
          this.pump();
        });
    }
  }
}
