import { resolve4 } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { IncomingHttpHeaders } from "node:http";
import { isIP } from "node:net";

interface SafeResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
  url: URL;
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

export function validateSourceUrl(url: URL): void {
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only HTTP and HTTPS source URLs are supported");
  if (url.username || url.password) throw new Error("Credentials embedded in source URLs are not allowed");
  const expectedPort = url.protocol === "https:" ? "443" : "80";
  if (url.port && url.port !== expectedPort) throw new Error("Source URLs may only use standard HTTP/HTTPS ports");
  if (!url.hostname || url.hostname.endsWith(".localhost") || url.hostname === "localhost") throw new Error("Local network URLs are blocked");
  if (isIP(url.hostname) === 6) throw new Error("IPv6 source addresses are not supported by the secure crawler");
  if (isIP(url.hostname) === 4 && !isPublicIPv4(url.hostname)) throw new Error("Private or reserved source addresses are blocked");
}

async function publicAddress(hostname: string): Promise<string> {
  if (isIP(hostname) === 4) {
    if (!isPublicIPv4(hostname)) throw new Error("Private or reserved source addresses are blocked");
    return hostname;
  }
  const addresses = await resolve4(hostname);
  if (!addresses.length || addresses.some((address) => !isPublicIPv4(address))) throw new Error("Source hostname resolves to a private or reserved address");
  return addresses[0];
}

async function requestPinned(url: URL, maxBytes: number): Promise<SafeResponse> {
  validateSourceUrl(url);
  const address = await publicAddress(url.hostname);
  const requester = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const req = requester(url, {
      method: "GET",
      headers: { "user-agent": "VisualBlissBot/1.0 (+authorized website import)", accept: "text/html,text/plain;q=0.8,*/*;q=0.1" },
      lookup: (_hostname, _options, callback) => callback(null, address, 4)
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
    req.setTimeout(12_000, () => req.destroy(new Error("Source request timed out")));
    req.on("error", fail);
    req.end();
  });
}

export async function fetchPublicUrl(
  input: URL,
  maxBytes = 2 * 1024 * 1024,
  maxRedirects = 5,
  beforeRequest?: (url: URL) => Promise<void>
): Promise<SafeResponse> {
  let url = new URL(input);
  for (let redirect = 0; redirect <= maxRedirects; redirect++) {
    await beforeRequest?.(url);
    const response = await requestPinned(url, maxBytes);
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.location;
    if (!location || redirect === maxRedirects) throw new Error("Source URL exceeded redirect limits");
    const next = new URL(location, url);
    validateSourceUrl(next);
    if (url.protocol === "https:" && next.protocol !== "https:") throw new Error("HTTPS-to-HTTP redirects are blocked");
    url = next;
  }
  throw new Error("Source URL exceeded redirect limits");
}

function robotsPattern(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped.replace(/\\\$$/, "$")}`);
}

export async function isAllowedByRobots(pageUrl: URL): Promise<boolean> {
  const robotsUrl = new URL("/robots.txt", pageUrl);
  const response = await fetchPublicUrl(robotsUrl, 256 * 1024);
  if (response.status === 404 || response.status === 410) return true;
  if (response.status !== 200) throw new Error(`Could not verify robots.txt (HTTP ${response.status})`);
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
