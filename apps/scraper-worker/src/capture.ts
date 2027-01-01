import { Archive, sweep } from "./mirror";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import {
  clampCaptureBudget,
  evaluateRobotsTxt,
  isLoopbackDevHost,
  resolveAndVerifyPublicAddress,
  validateCaptureUrl,
  type CaptureBudget,
  type NetworkPolicyOptions
} from "./policy";

export interface ViewportSpec {
  id: "desktop" | "tablet" | "mobile";
  width: number;
  height: number;
}

export const CAPTURE_VIEWPORTS: ViewportSpec[] = [
  { id: "desktop", width: 1440, height: 900 },
  { id: "tablet", width: 768, height: 1024 },
  { id: "mobile", width: 390, height: 844 }
];

export interface CapturedElementStyle {
  selector: string;
  tagName: string;
  id?: string;
  className?: string;
  textSample?: string;
  rect: { x: number; y: number; width: number; height: number };
  computed: Record<string, string>;
}

export interface CapturedAsset {
  url: string;
  kind: "image" | "video" | "font" | "stylesheet" | "other";
  mimeType?: string;
  alt?: string;
  width?: number;
  height?: number;
}

export interface ViewportCapture {
  viewport: ViewportSpec["id"];
  width: number;
  height: number;
  computedStyles: CapturedElementStyle[];
  screenshotBase64?: string;
  animations?: { target: string; state: string; duration: string; frames: number }[];
}

export interface CapturedPageSnapshot {
  url: string;
  pathname: string;
  depth: number;
  title: string;
  html: string;
  stylesheets: string[];
  assets: CapturedAsset[];
  links: string[];
  viewports: Record<ViewportSpec["id"], ViewportCapture>;
  bytesTransferred: number;
  capturedAt: string;
}

export interface CaptureProgressEvent {
  phase: "validating" | "robots" | "crawling" | "completed" | "cancelled" | "failed";
  pagesCaptured: number;
  maxPages: number;
  currentUrl?: string;
  bytesTransferred: number;
  message: string;
}

export interface CaptureRequest {
  url: string;
  authorized: boolean;
  budget?: Partial<CaptureBudget>;
  captureScreenshots?: boolean;
  policyOptions?: NetworkPolicyOptions;
  signal?: AbortSignal;
  onProgress?: (event: CaptureProgressEvent) => void;
}

export interface CaptureResult {
  mirror?: { id: string; resources: number; uniqueBodies: number };
  startUrl: string;
  pages: CapturedPageSnapshot[];
  totalBytes: number;
  blockedRequests: Array<{ url: string; reason: string }>;
  warnings: string[];
  startedAt: string;
  completedAt: string;
}

async function fetchRobotsPinned(
  originUrl: URL,
  pinnedCache: Map<string, string>,
  policyOptions?: NetworkPolicyOptions
): Promise<{ status: number; contentType: string; body: string }> {
  const robotsUrl = new URL("/robots.txt", originUrl);
  validateCaptureUrl(robotsUrl, policyOptions);
  const verified = await resolveAndVerifyPublicAddress(robotsUrl.hostname, pinnedCache, policyOptions);
  const requester = robotsUrl.protocol === "https:" ? httpsRequest : httpRequest;
  const isLoopback = Boolean(policyOptions?.allowLoopbackDev && isLoopbackDevHost(originUrl.hostname));

  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    const req = requester(robotsUrl, {
      method: "GET",
      headers: { "user-agent": "VisualBlissBot/2.0 (+authorized website capture)" },
      lookup: (_host, opts, cb) => {
        if (typeof opts === "object" && opts !== null && opts.all) {
          (cb as unknown as (err: NodeJS.ErrnoException | null, addresses: Array<{ address: string; family: number }>) => void)(
            null,
            [{ address: verified.ip, family: 4 }]
          );
          return;
        }
        cb(null, verified.ip, 4);
      }
    }, (res) => {
      const status = res.statusCode ?? 0;
      const contentType = String(res.headers["content-type"] ?? "").toLowerCase();
      const chunks: Buffer[] = [];
      let total = 0;
      res.on("data", (chunk: Buffer | string) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buf.length;
        if (total > 256 * 1024) {
          res.destroy(new Error("robots.txt exceeds 256 KB limit"));
          fail(new Error("robots.txt exceeds 256 KB limit"));
          return;
        }
        chunks.push(buf);
      });
      res.on("end", () => {
        if (settled) return;
        settled = true;
        resolve({ status, contentType, body: Buffer.concat(chunks).toString("utf8") });
      });
      res.on("error", fail);
    });
    req.setTimeout(isLoopback ? 10_000 : 60_000, () => req.destroy(new Error("robots.txt request timed out")));
    req.on("error", fail);
    req.end();
  });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error("Capture job was cancelled");
    err.name = "AbortError";
    throw err;
  }
}

export async function runPlaywrightCapture(req: CaptureRequest): Promise<CaptureResult> {
  if (!req.authorized) {
    throw new Error("Explicit site capture authorization is required before crawling");
  }
  const startedAt = new Date().toISOString();
  const budget = clampCaptureBudget(req.budget);
  const archive = new Archive();
  const large = process.env.VISUALBLISS_LARGE_MIRRORS === "true";
  if (large) {
    if(req.budget?.maxBytesPerPage === undefined) budget.maxBytesPerPage = 48 * 1024 ** 2;
    if(req.budget?.maxTotalBytes === undefined) budget.maxTotalBytes = 160 * 1024 ** 2;
    if(req.budget?.maxResourcesPerPage === undefined) budget.maxResourcesPerPage = 1000;
  }
  const pinnedCache = new Map<string, string>();
  const blockedRequests: Array<{ url: string; reason: string }> = [];
  const warnings: string[] = [];

  const emit = (event: CaptureProgressEvent) => {
    req.onProgress?.(event);
  };

  throwIfAborted(req.signal);
  const startUrl = new URL(req.url);
  emit({
    phase: "validating",
    pagesCaptured: 0,
    maxPages: budget.maxPages,
    currentUrl: startUrl.toString(),
    bytesTransferred: 0,
    message: "Validating URL and connection-time public IP policy"
  });

  validateCaptureUrl(startUrl, req.policyOptions);
  await resolveAndVerifyPublicAddress(startUrl.hostname, pinnedCache, req.policyOptions);

  // Check robots.txt
  throwIfAborted(req.signal);
  emit({
    phase: "robots",
    pagesCaptured: 0,
    maxPages: budget.maxPages,
    currentUrl: startUrl.toString(),
    bytesTransferred: 0,
    message: "Checking robots.txt authorization"
  });

  let robotsBody = "";
  const isLoopbackTarget = Boolean(req.policyOptions?.allowLoopbackDev && isLoopbackDevHost(startUrl.hostname));
  try {
    const robotsResponse = await fetchRobotsPinned(startUrl, pinnedCache, req.policyOptions);
    if (robotsResponse.status === 200) {
      if (!isLoopbackTarget || !robotsResponse.contentType || robotsResponse.contentType.includes("text/plain")) {
        robotsBody = robotsResponse.body;
        if (!evaluateRobotsTxt(robotsBody, startUrl)) {
          throw new Error("The requested start page is disallowed by robots.txt");
        }
      }
    } else if (
      robotsResponse.status !== 404
      && robotsResponse.status !== 410
      && !(isLoopbackTarget && (robotsResponse.status === 403 || robotsResponse.status === 405))
    ) {
      throw new Error(`Could not verify robots.txt (HTTP ${robotsResponse.status})`);
    }
  } catch (err) {
    if (!isLoopbackTarget || (err instanceof Error && err.message.includes("disallowed by robots.txt"))) {
      throw err;
    }
  }

  // Launch isolated Playwright Chromium context
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-background-networking",
      "--disable-default-apps",
      "--disable-extensions"
    ]
  });

  const jobDeadline = Date.now() + budget.jobTimeoutMs;
  const pages: CapturedPageSnapshot[] = [];
  const visited = new Set<string>();
  const queue: Array<{ url: URL; depth: number }> = [{ url: startUrl, depth: 0 }];
  let totalBytes = 0;

  try {
    while (queue.length > 0 && pages.length < budget.maxPages) {
      throwIfAborted(req.signal);
      if (Date.now() > jobDeadline) {
        warnings.push("Capture stopped: job timeout budget reached.");
        break;
      }
      if (totalBytes >= budget.maxTotalBytes) {
        warnings.push("Capture stopped: total byte transfer budget reached.");
        break;
      }

      const item = queue.shift()!;
      const canonicalKey = `${item.url.origin}${item.url.pathname}${item.url.search}`;
      if (visited.has(canonicalKey)) continue;
      visited.add(canonicalKey);

      if (robotsBody && !evaluateRobotsTxt(robotsBody, item.url)) {
        warnings.push(`Skipped ${item.url.pathname}: disallowed by robots.txt`);
        continue;
      }

      emit({
        phase: "crawling",
        pagesCaptured: pages.length,
        maxPages: budget.maxPages,
        currentUrl: item.url.toString(),
        bytesTransferred: totalBytes,
        message: `Capturing ${item.url.pathname} across 3 responsive viewports`
      });

      const context = await browser.newContext({
        viewport: { width: CAPTURE_VIEWPORTS[0].width, height: CAPTURE_VIEWPORTS[0].height },
        javaScriptEnabled: true,
        serviceWorkers: "block",
        acceptDownloads: false,
        ignoreHTTPSErrors: false,
        userAgent: "VisualBlissBot/2.0 (+authorized website capture)"
      });

      await context.routeWebSocket("**/*", ws => ws.close());
      const pageDeadline = Math.min(jobDeadline, Date.now()+budget.pageTimeoutMs);
      let pageBytes = 0;
      let pageResources = 0;
      let navigationBlockError: string | null = null;

      await context.route("**/*", async (route) => {
        const request = route.request();
        const reqUrlStr = request.url();

        if(request.method()!=="GET"){
          blockedRequests.push({url:reqUrlStr,reason:"Read-only capture"});
          await route.abort("blockedbyclient").catch(()=>{});
          return;
        }
        if (req.signal?.aborted || Date.now()>pageDeadline) {
          await route.abort("aborted");
          return;
        }

        if (reqUrlStr.startsWith("data:") || reqUrlStr.startsWith("about:")) {
          await route.continue();
          return;
        }

        // Reuse already validated bytes across responsive reloads.
        const cached=archive.lookup(reqUrlStr,request.headers().range || "");
        if(cached && ["document","stylesheet","script","image","media","font"].includes(request.resourceType())){
          await route.fulfill(cached).catch(()=>{});
          return;
        }
        pageResources += 1;
        if (pageResources > budget.maxResourcesPerPage) {
          blockedRequests.push({ url: reqUrlStr, reason: "Resource count budget exceeded" });
          await route.abort("blockedbyclient").catch(()=>{});
          return;
        }

        let currentUrl: URL;
        try {
          currentUrl = new URL(reqUrlStr);
          validateCaptureUrl(currentUrl, req.policyOptions);
          await resolveAndVerifyPublicAddress(currentUrl.hostname, pinnedCache, req.policyOptions);
        } catch (err) {
          const reason = err instanceof Error ? err.message : "Blocked by URL/IP policy";
          blockedRequests.push({ url: reqUrlStr, reason });
          if (request.isNavigationRequest()) navigationBlockError = reason;
          await route.abort("blockedbyclient").catch(()=>{});
          return;
        }

        // Manually chase redirects with maxRedirects: 0 so every redirect hop
        // is validated against public IP policy and DNS rebinding checks!
        try {
          let redirects = 0;
          let response = await route.fetch({ url: currentUrl.toString(), maxRedirects: 0 });
          while ([301, 302, 303, 307, 308].includes(response.status())) {
            redirects += 1;
            const loc = response.headers()["location"];
            if (!loc || redirects > budget.maxRedirects) {
              throw new Error("Redirect limit exceeded");
            }
            const nextUrl = new URL(loc, currentUrl);
            if (currentUrl.protocol === "https:" && nextUrl.protocol !== "https:") {
              throw new Error("HTTPS-to-HTTP redirects are blocked");
            }
            validateCaptureUrl(nextUrl, req.policyOptions);
            await resolveAndVerifyPublicAddress(nextUrl.hostname, pinnedCache, req.policyOptions);
            await response.dispose();
            currentUrl = nextUrl;
            response = await route.fetch({ url: currentUrl.toString(), maxRedirects: 0 });
          }

          const body = await response.body();
          pageBytes += body.byteLength;
          totalBytes += body.byteLength;

          if (pageBytes > budget.maxBytesPerPage || totalBytes > budget.maxTotalBytes) {
            const reason = "Byte transfer budget exceeded";
            blockedRequests.push({ url: currentUrl.toString(), reason });
            if (request.isNavigationRequest()) navigationBlockError = reason;
            await route.abort("blockedbyclient").catch(()=>{});
            return;
          }

          const headers = response.headers();
          delete headers["content-encoding"];
          delete headers["transfer-encoding"];
          delete headers["content-length"];
          const range=request.headers().range || "";
          archive.record(reqUrlStr,range,response.status(),headers,body);
          if(currentUrl.href!==reqUrlStr) archive.record(currentUrl.href,range,response.status(),headers,body);
          if(response.status()>=400 && warnings.length<200) warnings.push("HTTP "+response.status()+" "+reqUrlStr);
          await route.fulfill({status:response.status(),headers,body});
          await response.dispose().catch(()=>{});
        } catch (err) {
          const reason = err instanceof Error ? err.message : "Request blocked during redirect/fetch validation";
          blockedRequests.push({ url: reqUrlStr, reason });
          if (request.isNavigationRequest()) navigationBlockError = reason;
          await route.abort("blockedbyclient").catch(()=>{});
        }
      });

      const page = await context.newPage();
      page.on("pageerror",error=>{
        if(warnings.length<200) warnings.push("Script: "+error.message.slice(0,400));
      });
      try {
        await page.goto(item.url.toString(), {
          waitUntil: "domcontentloaded",
          timeout: budget.pageTimeoutMs
        });
        await page.waitForLoadState("load",{timeout:Math.max(1,Math.min(6000,pageDeadline-Date.now()))}).catch(()=>{});
        await page.waitForTimeout(350);
      } catch (err) {
        if (navigationBlockError) {
          await context.close();
          if (pages.length === 0) throw new Error(navigationBlockError);
          warnings.push(`Blocked page ${item.url.toString()}: ${navigationBlockError}`);
          continue;
        }
        // If navigation timed out after DOM loaded, proceed if DOM exists; otherwise fail on first page
        const hasBody = await page.evaluate(() => Boolean(document.body && document.body.children.length > 0)).catch(() => false);
        if (!hasBody) {
          await context.close();
          if (pages.length === 0) throw err;
          warnings.push(`Failed to load ${item.url.toString()}: ${err instanceof Error ? err.message : "navigation failed"}`);
          continue;
        }
      }

      throwIfAborted(req.signal);

      const viewportResults = {} as Record<ViewportSpec["id"], ViewportCapture>;
      const extract = () => page.evaluate(() => {
        const stylesheets: string[] = [];
        for (const sheet of Array.from(document.styleSheets)) {
          try {
            const rules = Array.from(sheet.cssRules).map((r) => r.cssText).join("\n");
            if (rules) stylesheets.push(rules);
          } catch {
            // Cross-origin stylesheet not readable via CSSOM
          }
        }
        const assets: Array<{ url: string; kind: "image" | "video" | "stylesheet"; alt?: string; width?: number; height?: number }> = [];
        for (const img of Array.from(document.querySelectorAll("img"))) {
          if (img.src) {
            assets.push({
              url: img.src,
              kind: "image",
              alt: img.alt || undefined,
              width: img.naturalWidth || undefined,
              height: img.naturalHeight || undefined
            });
          }
        }
        for (const video of Array.from(document.querySelectorAll("video, video source"))) {
          const src = video.getAttribute("src");
          if (src) assets.push({ url: new URL(src, location.href).toString(), kind: "video" });
        }
        const links = Array.from(document.querySelectorAll("a[href]"))
          .map((a) => {
            try {
              return new URL((a as HTMLAnchorElement).href, location.href).toString();
            } catch {
              return "";
            }
          })
          .filter(Boolean);
        return {
          title: document.title || "",
          html: document.documentElement.outerHTML,
          stylesheets,
          assets,
          links
        };
      });
      let snapshot: Awaited<ReturnType<typeof extract>> | undefined;
      for (const vp of CAPTURE_VIEWPORTS) {
        throwIfAborted(req.signal);
        await page.setViewportSize({ width: vp.width, height: vp.height });
        if(vp.id!=="desktop") {
          await page.goto(item.url.href,{waitUntil:"domcontentloaded",timeout:Math.max(1,pageDeadline-Date.now())});
          await page.waitForLoadState("load",{timeout:Math.max(1,Math.min(6000,pageDeadline-Date.now()))}).catch(()=>{});
          await page.waitForTimeout(350);
        }
        await page.waitForTimeout(200);
        await page.evaluate(()=>Promise.race([document.fonts.ready.then(()=>true),new Promise<boolean>(r=>setTimeout(()=>r(false),1200))]));
        const animations=await page.evaluate(()=>document.getAnimations().slice(0,200).map(a=>{
          const effect=a.effect instanceof KeyframeEffect?a.effect:null;
          const el=effect?.target;
          return {target:el?.id?"#"+el.id:el?.tagName||"",state:a.playState,duration:String(effect?.getTiming().duration),frames:effect?.getKeyframes().length||0};
        }));

        const computedStyles = await page.evaluate((): CapturedElementStyle[] => {
          const props = [
            "display", "position", "flexDirection", "justifyContent", "alignItems",
            "gridTemplateColumns", "gap", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
            "marginTop", "marginRight", "marginBottom", "marginLeft",
            "color", "backgroundColor", "fontFamily", "fontSize", "fontWeight", "lineHeight",
            "letterSpacing", "textAlign", "borderRadius", "boxShadow", "borderTopWidth",
            "maxWidth", "width", "height", "opacity", "zIndex", "transform", "transformOrigin", "animationName", "animationDuration", "transition", "clipPath", "filter"
          ];
          const elements = Array.from(document.querySelectorAll("body, body *")).slice(0, 250);
          return elements.map((el, index) => {
            const style = window.getComputedStyle(el);
            const rect = el.getBoundingClientRect();
            const computed: Record<string, string> = {};
            for (const p of props) {
              const val = style.getPropertyValue(p.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`));
              if (val) computed[p] = val;
            }
            const tag = el.tagName.toLowerCase();
            const id = el.id || undefined;
            const cls = typeof el.className === "string" ? el.className.trim() : "";
            const selector = id
              ? `#${id}`
              : cls
                ? `${tag}.${cls.split(/\s+/).slice(0, 2).join(".")}`
                : `${tag}:nth-of-type(${index + 1})`;
            return {
              selector,
              tagName: tag,
              id,
              className: cls || undefined,
              textSample: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 100) || undefined,
              rect: {
                x: Math.round(rect.x),
                y: Math.round(rect.y),
                width: Math.round(rect.width),
                height: Math.round(rect.height)
              },
              computed
            };
          });
        });

        let screenshotBase64: string | undefined;
        if (req.captureScreenshots) {
          const png = await page.screenshot({ fullPage: false, type: "png" });
          screenshotBase64 = png.toString("base64");
        }

        viewportResults[vp.id] = {
          viewport: vp.id,
          width: vp.width,
          height: vp.height,
          computedStyles,
          animations,
          screenshotBase64
        };
        if(vp.id==="desktop") snapshot=await extract();
        if(!await sweep(page, Math.min(pageDeadline,Date.now()+11000),req.signal)){
          warnings.push(vp.id+" scroll discovery incomplete: "+item.url.href);
        }
      }

      const extracted = snapshot ?? await extract();
      extracted.links.push(...await page.evaluate(()=>Array.from(document.links,l=>l.href)));
      const sameOriginLinks: string[] = [];
      for (const rawLink of extracted.links) {
        try {
          const parsedLink = new URL(rawLink);
          parsedLink.hash = "";
          if (parsedLink.origin === startUrl.origin && !parsedLink.pathname.match(/\.(?:pdf|zip|png|jpe?g|gif|webp|svg|mp4|css|js)$/i)) {
            const normalized = parsedLink.toString();
            if (!sameOriginLinks.includes(normalized)) sameOriginLinks.push(normalized);
            if (item.depth < budget.maxDepth && !visited.has(`${parsedLink.origin}${parsedLink.pathname}${parsedLink.search}`)) {
              queue.push({ url: parsedLink, depth: item.depth + 1 });
            }
          }
        } catch {
          // Ignore malformed hrefs
        }
      }

      const finalPageUrl = (() => {
        try {
          const current = page.url();
          return current && /^https?:\/\//i.test(current) ? new URL(current) : item.url;
        } catch {
          return item.url;
        }
      })();

      pages.push({
        url: finalPageUrl.toString(),
        pathname: finalPageUrl.pathname || "/",
        depth: item.depth,
        title: extracted.title || finalPageUrl.hostname,
        html: extracted.html.slice(0, budget.maxBytesPerPage),
        stylesheets: extracted.stylesheets,
        assets: extracted.assets,
        links: sameOriginLinks,
        viewports: viewportResults,
        bytesTransferred: pageBytes,
        capturedAt: new Date().toISOString()
      });

      await context.close();
    }
  } finally {
    await browser.close();
  }

  if (pages.length === 0) {
    throw new Error("Capture completed with zero valid pages");
  }

  throwIfAborted(req.signal);
  let mirror: CaptureResult["mirror"];
  try {
    mirror=await archive.save(startUrl.href);
    if(archive.variants) warnings.push(archive.variants+" variant responses used the first recorded body.");
  } catch(error) {
    warnings.push("Mirror unavailable: "+String(error));
  }
  emit({
    phase: "completed",
    pagesCaptured: pages.length,
    maxPages: budget.maxPages,
    bytesTransferred: totalBytes,
    message: `Captured ${pages.length} page(s) across 3 viewports`
  });

  return {
    mirror,
    startUrl: startUrl.toString(),
    pages,
    totalBytes,
    blockedRequests,
    warnings,
    startedAt,
    completedAt: new Date().toISOString()
  };
}
