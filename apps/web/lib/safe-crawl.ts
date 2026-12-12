import { resolve4, resolve6 } from "node:dns/promises";
import { Agent as HttpAgent, request as httpRequest } from "node:http";
import { Agent as HttpsAgent, request as httpsRequest } from "node:https";
import type { IncomingHttpHeaders } from "node:http";
import { isIP } from "node:net";

interface SafeResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
  url: URL;
}

export interface DnsLookupAdapter {
  resolve4(hostname: string): Promise<string[]>;
  resolve6?(hostname: string): Promise<string[]>;
}

export interface SafeCrawlPolicyOptions {
  /**
   * Explicitly allow local loopback dev servers (127.0.0.1 / localhost) on non-internal ports.
   * Default false: strictly blocks all loopback/private hosts and non-standard ports.
   */
  allowLoopback?: boolean;
  /**
   * Optional allowed local dev ports/ranges (e.g. "3000,5173,5500-56000" or [55611]).
   * Blank = any unprivileged local dev port (1024-65535) or 80/443, excluding VisualBliss internal service ports.
   */
  allowedLocalPorts?: string | number[];
  /** Per-request timeout in milliseconds (defaults to 300_000 ms for main page fetches). */
  requestTimeoutMs?: number;
}

const keepAliveHttpAgent = new HttpAgent({ keepAlive: true, maxSockets: 24, keepAliveMsecs: 10_000 });
const keepAliveHttpsAgent = new HttpsAgent({ keepAlive: true, maxSockets: 24, keepAliveMsecs: 10_000 });

export function isLoopbackHostname(hostname: string): boolean {
  const clean = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return clean === "127.0.0.1" || clean === "localhost";
}

export function getBlockedInternalServicePorts(): Set<number> {
  const blocked = new Set<number>([2051, 2052, 2054, 4050, 5432, 6379]);
  for (const key of [
    "VISUALBLISS_STUDIO_PORT",
    "VISUALBLISS_API_PORT",
    "VISUALBLISS_POSTGRES_PORT",
    "SCRAPER_PORT"
  ]) {
    const parsed = Number(process.env[key]);
    if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
      blocked.add(parsed);
    }
  }
  return blocked;
}

export function isAllowedLocalDevPort(port: number, spec?: string | number[]): boolean {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  if (getBlockedInternalServicePorts().has(port)) return false;

  if (Array.isArray(spec)) {
    return spec.includes(port);
  }
  const trimmed = (spec ?? "").trim();
  if (!trimmed) {
    return port === 80 || port === 443 || (port >= 1024 && port <= 65535);
  }

  for (const rawPart of trimmed.split(",")) {
    const part = rawPart.trim();
    if (!part) continue;
    const rangeMatch = part.match(/^(\d{1,5})\s*-\s*(\d{1,5})$/);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (port >= Math.min(start, end) && port <= Math.max(start, end)) return true;
    } else if (/^\d{1,5}$/.test(part)) {
      if (Number(part) === port) return true;
    }
  }
  return false;
}

export function isPublicIPv4(address: string): boolean {
  if (isIP(address) !== 4) return false;
  const octets = address.split(".").map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b, c] = octets;
  return !(
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || (b === 0 && c === 0) || (b === 0 && c === 2))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  );
}

export function isPrivateOrReservedIPv6(address: string): boolean {
  const normalized = address.replace(/^\[|\]$/g, "").toLowerCase();
  if (isIP(normalized) !== 6) return true;
  if (normalized === "::" || normalized === "::1") return true;
  if (/^fe[89ab][0-9a-f]:/i.test(normalized)) return true;
  if (/^f[cd][0-9a-f]{2}:/i.test(normalized)) return true;
  if (/^ff[0-9a-f]{2}:/i.test(normalized)) return true;
  if (normalized.startsWith("2001:db8:")) return true;
  const v4Match = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Match) return !isPublicIPv4(v4Match[1]);
  const hexMatch = normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMatch) {
    const hi = parseInt(hexMatch[1], 16);
    const lo = parseInt(hexMatch[2], 16);
    const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
    return !isPublicIPv4(ipv4);
  }
  return false;
}

export function validateSourceUrl(url: URL, policy?: SafeCrawlPolicyOptions): void {
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only HTTP and HTTPS source URLs are supported");
  if (url.username || url.password) throw new Error("Credentials embedded in source URLs are not allowed");
  const hostname = url.hostname.toLowerCase();
  const expectedPort = url.protocol === "https:" ? 443 : 80;
  const actualPort = url.port ? Number(url.port) : expectedPort;

  if (policy?.allowLoopback && isLoopbackHostname(hostname)) {
    if (!isAllowedLocalDevPort(actualPort, policy.allowedLocalPorts)) {
      throw new Error(`Local port ${actualPort} is not permitted for loopback URL imports`);
    }
    return;
  }

  if (url.port && actualPort !== expectedPort) throw new Error("Source URLs may only use standard HTTP/HTTPS ports");
  if (!hostname || hostname.endsWith(".localhost") || hostname === "localhost" || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    throw new Error("Local network URLs are blocked");
  }
  const bare = hostname.replace(/^\[|\]$/g, "");
  if (isIP(bare) === 6) throw new Error("IPv6 source addresses are not supported by the secure crawler");
  if (isIP(bare) === 4 && !isPublicIPv4(bare)) throw new Error("Private or reserved source addresses are blocked");
}

export async function resolvePublicAddress(
  hostname: string,
  pinnedCache = new Map<string, string>(),
  dnsAdapter?: DnsLookupAdapter,
  policy?: SafeCrawlPolicyOptions
): Promise<string> {
  const cleanHost = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (policy?.allowLoopback && isLoopbackHostname(cleanHost)) {
    return "127.0.0.1";
  }

  if (isIP(cleanHost) === 4) {
    if (!isPublicIPv4(cleanHost)) throw new Error("Private or reserved source addresses are blocked");
    return cleanHost;
  }
  if (isIP(cleanHost) === 6) {
    throw new Error("IPv6 source addresses are not supported by the secure crawler");
  }

  const lookup6 = dnsAdapter?.resolve6 ?? resolve6;
  try {
    const v6 = await lookup6(cleanHost);
    if (v6.some((addr) => isPrivateOrReservedIPv6(addr))) {
      throw new Error("Source hostname resolves to a private or reserved IPv6 address");
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("private or reserved")) throw err;
  }

  const lookup4 = dnsAdapter?.resolve4 ?? resolve4;
  const addresses = await lookup4(cleanHost);
  if (!addresses.length || addresses.some((address) => !isPublicIPv4(address))) {
    throw new Error("Source hostname resolves to a private or reserved address");
  }

  const priorPin = pinnedCache.get(cleanHost);
  if (priorPin && !addresses.includes(priorPin)) {
    throw new Error(`DNS rebinding detected for "${cleanHost}"`);
  }
  const chosen = priorPin ?? addresses[0];
  pinnedCache.set(cleanHost, chosen);
  return chosen;
}

async function requestPinned(
  url: URL,
  maxBytes: number,
  pinnedCache: Map<string, string>,
  dnsAdapter?: DnsLookupAdapter,
  policy?: SafeCrawlPolicyOptions
): Promise<SafeResponse> {
  validateSourceUrl(url, policy);
  const address = await resolvePublicAddress(url.hostname, pinnedCache, dnsAdapter, policy);
  const isHttps = url.protocol === "https:";
  const requester = isHttps ? httpsRequest : httpRequest;
  const timeoutMs = policy?.requestTimeoutMs ?? 300_000;

  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const req = requester(url, {
      method: "GET",
      agent: isHttps ? keepAliveHttpsAgent : keepAliveHttpAgent,
      headers: { "user-agent": "VisualBlissBot/2.0 (+authorized website import)", accept: "text/html,text/plain;q=0.8,*/*;q=0.1" },
      lookup: (_hostname, options, callback) => {
        if (typeof options === "object" && options !== null && options.all) {
          (callback as unknown as (err: NodeJS.ErrnoException | null, addresses: Array<{ address: string; family: number }>) => void)(
            null,
            [{ address, family: 4 }]
          );
          return;
        }
        callback(null, address, 4);
      }
    }, (response) => {
      const status = response.statusCode ?? 0;
      const chunks: Buffer[] = [];
      let total = 0;
      response.on("data", (chunk: Buffer | string) => {
        const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += data.length;
        if (total > maxBytes) {
          response.destroy(new Error("Source response exceeded the size limit"));
          fail(new Error("Source response exceeded the size limit"));
          return;
        }
        chunks.push(data);
      });
      response.on("end", () => {
        if (settled) return;
        settled = true;
        resolve({ status, headers: response.headers, body: Buffer.concat(chunks), url });
      });
      response.on("error", fail);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`Source request timed out after ${Math.round(timeoutMs / 1000)}s`)));
    req.on("error", fail);
    req.end();
  });
}

export async function fetchPublicUrl(
  input: URL,
  maxBytes = 2 * 1024 * 1024,
  maxRedirects = 5,
  beforeRequest?: (url: URL) => Promise<void>,
  dnsAdapter?: DnsLookupAdapter,
  policy?: SafeCrawlPolicyOptions
): Promise<SafeResponse> {
  let url = new URL(input);
  const pinnedCache = new Map<string, string>();
  for (let redirect = 0; redirect <= maxRedirects; redirect++) {
    await beforeRequest?.(url);
    const response = await requestPinned(url, maxBytes, pinnedCache, dnsAdapter, policy);
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.location;
    if (!location || redirect === maxRedirects) throw new Error("Source URL exceeded redirect limits");
    const next = new URL(location, url);
    validateSourceUrl(next, policy);
    if (url.protocol === "https:" && next.protocol !== "https:") throw new Error("HTTPS-to-HTTP redirects are blocked");
    url = next;
  }
  throw new Error("Source URL exceeded redirect limits");
}

function robotsPattern(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped.replace(/\\\$$/, "$")}`);
}

export async function isAllowedByRobots(pageUrl: URL, policy?: SafeCrawlPolicyOptions): Promise<boolean> {
  const robotsUrl = new URL("/robots.txt", pageUrl);
  const loopbackTarget = Boolean(policy?.allowLoopback && isLoopbackHostname(pageUrl.hostname));
  let response: SafeResponse;
  try {
    response = await fetchPublicUrl(robotsUrl, 256 * 1024, 3, undefined, undefined, {
      ...policy,
      requestTimeoutMs: loopbackTarget ? 10_000 : 30_000
    });
  } catch (err) {
    if (loopbackTarget) return true;
    throw err;
  }
  if (response.status === 404 || response.status === 410) return true;
  if (loopbackTarget && (response.status === 403 || response.status === 405)) return true;
  if (response.status !== 200) throw new Error(`Could not verify robots.txt (HTTP ${response.status})`);
  const ct = String(response.headers["content-type"] ?? "").toLowerCase();
  if (loopbackTarget && ct && !ct.includes("text/plain")) {
    // Local SPA/dev servers often return index.html for /robots.txt
    return true;
  }
  const groups: Array<{ agents: string[]; rules: Array<{ allow: boolean; path: string }> }> = [];
  let group = { agents: [] as string[], rules: [] as Array<{ allow: boolean; path: string }> };
  for (const rawLine of response.body.toString("utf8").split(/\r?\n/)) {
    const line = rawLine.split("#", 1)[0].trim();
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (group.rules.length) {
        groups.push(group);
        group = { agents: [], rules: [] };
      }
      group.agents.push(value.toLowerCase());
    } else if ((key === "allow" || key === "disallow") && value) {
      group.rules.push({ allow: key === "allow", path: value });
    }
  }
  if (group.agents.length) groups.push(group);
  const specific = groups.filter((item) => item.agents.includes("visualblissbot"));
  const selected = specific.length ? specific : groups.filter((item) => item.agents.includes("*"));
  const target = `${pageUrl.pathname}${pageUrl.search}`;
  const matching = selected.flatMap((item) => item.rules)
    .filter((rule) => robotsPattern(rule.path).test(target))
    .sort((left, right) => right.path.length - left.path.length);
  return matching.length === 0 || matching[0].allow;
}
