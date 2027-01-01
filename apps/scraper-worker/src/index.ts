import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { CaptureJobQueue } from "./queue";

export * from "./policy";
export * from "./capture";
export * from "./queue";

function verifyWorkerToken(authHeader: string | undefined): boolean {
  const expected = process.env.SCRAPER_WORKER_TOKEN;
  if (!expected || expected.length < 32 || !authHeader?.startsWith("Bearer ")) return false;
  const actual = Buffer.from(authHeader.slice(7));
  const target = Buffer.from(expected);
  return actual.length === target.length && timingSafeEqual(actual, target);
}

export function startScraperServer(port = Number(process.env.SCRAPER_PORT ?? 4050)) {
  const queue = new CaptureJobQueue({ concurrency: 2 });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);

    if (req.method === "GET" && url.pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ok", worker: "visualbliss-scraper-worker" }));
      return;
    }

    if (!verifyWorkerToken(req.headers.authorization)) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized worker request" }));
      return;
    }

    if (req.method === "POST" && url.pathname === "/jobs") {
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buf.length;
        if (total > 256 * 1024) {
          res.writeHead(413, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "Payload too large" }));
          return;
        }
        chunks.push(buf);
      }
      try {
        const payload = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          jobId?: string;
          tenantId: string;
          url: string;
          authorized: boolean;
          budget?: Record<string, number>;
          captureScreenshots?: boolean;
          allowLoopback?: boolean;
          allowedLocalPorts?: string | number[];
        };
        if (!payload.tenantId || !payload.url || payload.authorized !== true) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "tenantId, url, and authorized=true are required" }));
          return;
        }
        const workerLoopbackProvisioned = process.env.VISUALBLISS_ALLOW_LOOPBACK_IMPORTS === "true";
        const policyOptions = payload.allowLoopback && workerLoopbackProvisioned
          ? {
              allowLoopbackDev: true,
              allowedLocalPorts: payload.allowedLocalPorts ?? (process.env.VISUALBLISS_ALLOWED_LOCAL_PORTS || undefined)
            }
          : undefined;
        const job = queue.enqueue(payload.tenantId, {
          url: payload.url,
          authorized: true,
          budget: payload.budget,
          captureScreenshots: Boolean(payload.captureScreenshots),
          policyOptions
        }, payload.jobId);
        res.writeHead(202, { "content-type": "application/json" });
        res.end(JSON.stringify({ job }));
      } catch (err) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : "Invalid request" }));
      }
      return;
    }

    const jobMatch = url.pathname.match(/^\/jobs\/([a-zA-Z0-9_-]+)$/);
    if (jobMatch) {
      const tenantId = String(req.headers["x-worker-tenant-id"] ?? "");
      if (!tenantId) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Missing tenant scope" }));
        return;
      }
      if (req.method === "GET") {
        const job = queue.getJob(tenantId, jobMatch[1]);
        if (!job) {
          res.writeHead(404, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "Job not found" }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ job }));
        return;
      }
      if (req.method === "DELETE") {
        const job = queue.cancel(tenantId, jobMatch[1]);
        if (!job) {
          res.writeHead(404, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "Job not found" }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ job }));
        return;
      }
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  server.listen(port, "0.0.0.0", () => {
    console.log(`VisualBliss isolated scraper worker listening on port ${port}`);
  });
  return { server, queue };
}

if (require.main === module) {
  startScraperServer();
}
