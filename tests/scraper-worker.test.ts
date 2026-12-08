import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CaptureJobQueue,
  evaluateRobotsTxt,
  isPrivateOrReservedIPv6,
  isPublicIPv4,
  resolveAndVerifyPublicAddress,
  runPlaywrightCapture,
  validateCaptureUrl
} from "../apps/scraper-worker/src";
import { resolvePublicAddress } from "../apps/web/lib/safe-crawl";

describe("VB-R02 Isolated Playwright capture worker", () => {
  let server: Server;
  let port: number;
  let baseUrl: string;

  beforeAll(async () => {
    server = createServer((req, res) => {
      const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (path === "/robots.txt") {
        res.writeHead(200, { "content-type": "text/plain" });
        res.end("User-agent: *\nDisallow: /disallowed\n");
        return;
      }
      if (path === "/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(`<!doctype html><html><head><title>Fixture Home</title><style>
          body { margin: 0; font-family: sans-serif; background: rgb(245, 242, 234); }
          .hero { padding: 80px; font-size: 48px; }
          @media (max-width: 640px) { .hero { padding: 16px; font-size: 20px; } }
        </style></head><body>
          <main class="hero"><h1>Home</h1><div id="js-mount"></div>
          <nav><a href="/about">About</a><a href="/disallowed">Secret</a><a href="/page3">Page 3</a></nav>
          </main>
          <script>document.getElementById("js-mount").textContent = "Hydrated by client JS";</script>
        </body></html>`);
        return;
      }
      if (path === "/about") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(`<!doctype html><html><head><title>Fixture About</title></head><body><main><h1>About Us</h1><p>Second page</p></main></body></html>`);
        return;
      }
      if (path === "/page3") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(`<!doctype html><html><head><title>Fixture Page 3</title></head><body><main><h1>Page 3</h1></main></body></html>`);
        return;
      }
      if (path === "/disallowed") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(`<!doctype html><html><head><title>Disallowed</title></head><body><main><h1>Should Not Crawl</h1></main></body></html>`);
        return;
      }
      if (path === "/redirect-private") {
        res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" });
        res.end();
        return;
      }
      if (path === "/huge") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(`<html><body>${"A".repeat(80 * 1024)}</body></html>`);
        return;
      }
      res.writeHead(404);
      res.end("Not Found");
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });

  it("enforces IPv4, IPv6, private redirect and DNS rebinding security policies", async () => {
    expect(isPublicIPv4("1.1.1.1")).toBe(true);
    expect(isPublicIPv4("169.254.169.254")).toBe(false);
    expect(isPrivateOrReservedIPv6("::1")).toBe(true);
    expect(isPrivateOrReservedIPv6("fe80::1")).toBe(true);
    expect(isPrivateOrReservedIPv6("fc00::1234")).toBe(true);
    expect(isPrivateOrReservedIPv6("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIPv6("::ffff:10.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIPv6("2606:4700:4700::1111")).toBe(false);

    // Rejects loopback, IPv6, metadata IPs, and non-standard ports by default
    expect(() => validateCaptureUrl(new URL("http://127.0.0.1/"))).toThrow();
    expect(() => validateCaptureUrl(new URL("http://[::1]/"))).toThrow();
    expect(() => validateCaptureUrl(new URL("http://169.254.169.254/latest/meta-data/"))).toThrow();
    expect(() => validateCaptureUrl(new URL("https://example.com:8443/"))).toThrow();

    // DNS rebinding defense: first lookup resolves public IP, second lookup shifts to private/new IP
    let calls = 0;
    const rebindingResolver = {
      resolve4: async () => {
        calls += 1;
        return calls === 1 ? ["93.184.216.34"] : ["127.0.0.1"];
      },
      resolve6: async () => []
    };
    const cache = new Map<string, string>();
    const first = await resolveAndVerifyPublicAddress("rebind.example", cache, { resolver: rebindingResolver });
    expect(first.ip).toBe("93.184.216.34");
    await expect(resolveAndVerifyPublicAddress("rebind.example", cache, { resolver: rebindingResolver }))
      .rejects.toThrow(/private or reserved|rebinding/i);

    // Also verifies shifting between two public IPs mid-session is flagged as rebinding
    let shiftCalls = 0;
    const shiftingResolver = {
      resolve4: async () => {
        shiftCalls += 1;
        return shiftCalls === 1 ? ["93.184.216.34"] : ["1.1.1.1"];
      },
      resolve6: async () => []
    };
    const shiftCache = new Map<string, string>();
    await resolvePublicAddress("shift.example", shiftCache, shiftingResolver);
    await expect(resolvePublicAddress("shift.example", shiftCache, shiftingResolver))
      .rejects.toThrow(/DNS rebinding detected/i);

    // Robots evaluation
    expect(evaluateRobotsTxt("User-agent: *\nDisallow: /private\n", new URL("https://example.com/private/page"))).toBe(false);
    expect(evaluateRobotsTxt("User-agent: *\nDisallow: /private\n", new URL("https://example.com/public"))).toBe(true);
  });

  it("captures an authorized multi-page JS fixture across 3 widths, enforces robots.txt and maxPages budget", async () => {
    const progressEvents: string[] = [];
    const result = await runPlaywrightCapture({
      url: `${baseUrl}/`,
      authorized: true,
      budget: { maxPages: 2, maxDepth: 1 },
      policyOptions: {
        allowLoopbackHostsForTest: ["127.0.0.1"],
        allowPortsForTest: [port]
      },
      onProgress: (ev) => progressEvents.push(ev.phase)
    });

    // Captured exactly 2 pages (budget enforced: / and /about, skipping /disallowed and stopping before /page3)
    expect(result.pages).toHaveLength(2);
    expect(result.pages.map((p) => p.pathname)).toEqual(["/", "/about"]);
    expect(result.pages[0].html).toContain("Hydrated by client JS");

    // Three responsive viewports captured with distinct computed styles
    expect(result.pages[0].viewports.desktop.width).toBe(1440);
    expect(result.pages[0].viewports.tablet.width).toBe(768);
    expect(result.pages[0].viewports.mobile.width).toBe(390);

    const desktopHero = result.pages[0].viewports.desktop.computedStyles.find((s) => s.selector.includes("hero"));
    const mobileHero = result.pages[0].viewports.mobile.computedStyles.find((s) => s.selector.includes("hero"));
    expect(desktopHero?.computed.fontSize).toBe("48px");
    expect(mobileHero?.computed.fontSize).toBe("20px");

    expect(progressEvents).toContain("validating");
    expect(progressEvents).toContain("robots");
    expect(progressEvents).toContain("crawling");
    expect(progressEvents).toContain("completed");
  }, 45_000);

  it("denies private IP redirects during Playwright navigation and enforces byte budgets", async () => {
    await expect(runPlaywrightCapture({
      url: `${baseUrl}/redirect-private`,
      authorized: true,
      policyOptions: {
        allowLoopbackHostsForTest: ["127.0.0.1"],
        allowPortsForTest: [port]
      }
    })).rejects.toThrow(/Private or reserved|blocked/i);

    await expect(runPlaywrightCapture({
      url: `${baseUrl}/huge`,
      authorized: true,
      budget: { maxBytesPerPage: 16 * 1024 },
      policyOptions: {
        allowLoopbackHostsForTest: ["127.0.0.1"],
        allowPortsForTest: [port]
      }
    })).rejects.toThrow(/budget exceeded|zero valid pages/i);

    await expect(runPlaywrightCapture({
      url: `${baseUrl}/`,
      authorized: false
    })).rejects.toThrow(/authorization is required/i);
  }, 30_000);

  it("queues capture jobs, isolates tenants, and cancels running jobs cleanly", async () => {
    let abortObserved = false;
    const queue = new CaptureJobQueue({
      concurrency: 1,
      runner: async (req) => {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 5000);
          req.signal?.addEventListener("abort", () => {
            abortObserved = true;
            clearTimeout(timer);
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        });
        throw new Error("Should have been aborted");
      }
    });

    const job = queue.enqueue("tenant-alpha", { url: "https://example.com", authorized: true });
    expect(queue.getJob("tenant-beta", job.id)).toBeNull();
    expect(queue.cancel("tenant-beta", job.id)).toBeNull();

    const cancelled = queue.cancel("tenant-alpha", job.id);
    expect(cancelled?.status).toBe("cancelled");
    await new Promise((r) => setTimeout(r, 50));
    expect(abortObserved).toBe(true);
  });
});
