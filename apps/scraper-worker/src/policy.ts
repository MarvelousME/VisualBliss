import { resolve4, resolve6 } from "node:dns/promises";
import { isIP } from "node:net";

export interface CaptureBudget {
  maxPages: number;
  maxDepth: number;
  maxBytesPerPage: number;
  maxTotalBytes: number;
  maxResourcesPerPage: number;
  pageTimeoutMs: number;
  jobTimeoutMs: number;
  maxRedirects: number;
}

export const DEFAULT_CAPTURE_BUDGET: CaptureBudget = {
  maxPages: 5,
  maxDepth: 2,
  maxBytesPerPage: 2 * 1024 * 1024,
  maxTotalBytes: 25 * 1024 * 1024,
  maxResourcesPerPage: 250,
  pageTimeoutMs: 300_000,
  jobTimeoutMs: 300_000,
  maxRedirects: 5
};

export interface DnsResolver {
  resolve4(hostname: string): Promise<string[]>;
  resolve6?(hostname: string): Promise<string[]>;
}

export interface NetworkPolicyOptions {
  resolver?: DnsResolver;
  /**
   * Explicitly allow local loopback dev servers (127.0.0.1 / localhost) when provisioned
   * by server env VISUALBLISS_ALLOW_LOOPBACK_IMPORTS=true & admin security policy.
   * Internal VisualBliss service ports (2051, 2052, 2054, 4050, 5432, 6379) remain blocked.
   */
  allowLoopbackDev?: boolean;
  /** Optional comma-separated ports/ranges or port numbers for local dev servers. */
  allowedLocalPorts?: string | number[];
  /**
   * Test-only explicit host allowlist for local fixture servers.
   * NEVER populated from request headers or user input in production.
   */
  allowLoopbackHostsForTest?: string[];
  /**
   * Optional allowed custom ports for test-only local fixture servers.
   */
  allowPortsForTest?: number[];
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

/**
 * Checks whether an IPv6 literal is private, loopback, link-local, unique-local,
 * multicast, unspecified, or IPv4-mapped to a private IPv4 address.
 * By default VisualBliss denies all non-public IPv6 literals (and denies IPv6 crawling
 * unless explicitly permitted by egress controls).
 */
export function isPrivateOrReservedIPv6(address: string): boolean {
  const normalized = address.replace(/^\[|\]$/g, "").toLowerCase();
  if (isIP(normalized) !== 6) return true;
  if (normalized === "::" || normalized === "::1") return true;
  if (/^fe[89ab][0-9a-f]:/i.test(normalized)) return true; // link-local fe80::/10
  if (/^f[cd][0-9a-f]{2}:/i.test(normalized)) return true; // unique local fc00::/7
  if (/^ff[0-9a-f]{2}:/i.test(normalized)) return true; // multicast ff00::/8
  if (normalized.startsWith("2001:db8:")) return true; // documentation
  // IPv4-mapped IPv6 ::ffff:a.b.c.d
  const v4Match = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Match) return !isPublicIPv4(v4Match[1]);
  // Hex IPv4-mapped ::ffff:7f00:0001
  const hexMatch = normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMatch) {
    const hi = parseInt(hexMatch[1], 16);
    const lo = parseInt(hexMatch[2], 16);
    const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
    return !isPublicIPv4(ipv4);
  }
  return false;
}

export function getBlockedInternalPorts(): Set<number> {
  const blocked = new Set<number>([2051, 2052, 2054, 4050, 5432, 6379]);
  for (const key of ["VISUALBLISS_STUDIO_PORT", "VISUALBLISS_API_PORT", "VISUALBLISS_POSTGRES_PORT", "SCRAPER_PORT"]) {
    const parsed = Number(process.env[key]);
    if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) blocked.add(parsed);
  }
  return blocked;
}

export function isLoopbackDevHost(hostname: string): boolean {
  const clean = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return clean === "127.0.0.1" || clean === "localhost";
}

export function isAllowedLoopbackDevPort(port: number, spec?: string | number[]): boolean {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  if (getBlockedInternalPorts().has(port)) return false;
  if (Array.isArray(spec)) return spec.includes(port);
  const trimmed = (spec ?? "").trim();
  if (!trimmed) return port === 80 || port === 443 || (port >= 1024 && port <= 65535);
  for (const rawPart of trimmed.split(",")) {
    const part = rawPart.trim();
    if (!part) continue;
    const range = part.match(/^(\d{1,5})\s*-\s*(\d{1,5})$/);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (port >= Math.min(a, b) && port <= Math.max(a, b)) return true;
    } else if (/^\d{1,5}$/.test(part) && Number(part) === port) {
      return true;
    }
  }
  return false;
}

export function isAllowedLoopbackForTest(hostname: string, options?: NetworkPolicyOptions): boolean {
  if (!options?.allowLoopbackHostsForTest?.length) return false;
  return options.allowLoopbackHostsForTest.includes(hostname.toLowerCase());
}

export function validateCaptureUrl(url: URL, options?: NetworkPolicyOptions): void {
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Only HTTP and HTTPS source URLs are supported");
  }
  if (url.username || url.password) {
    throw new Error("Credentials embedded in source URLs are not allowed");
  }
  const hostname = url.hostname.toLowerCase();
  if (!hostname) throw new Error("Source URL hostname is required");

  const expectedPort = url.protocol === "https:" ? 443 : 80;
  const actualPort = url.port ? Number(url.port) : expectedPort;

  if (options?.allowLoopbackDev && isLoopbackDevHost(hostname)) {
    if (!isAllowedLoopbackDevPort(actualPort, options.allowedLocalPorts)) {
      throw new Error(`Local port ${actualPort} is not permitted for loopback captures`);
    }
    return;
  }

  const loopbackAllowed = isAllowedLoopbackForTest(hostname, options);
  const customPortAllowed = Boolean(options?.allowPortsForTest?.includes(actualPort));
  if (actualPort !== expectedPort && !(loopbackAllowed && customPortAllowed)) {
    throw new Error("Source URLs may only use standard HTTP/HTTPS ports");
  }

  if (loopbackAllowed) return;

  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    throw new Error("Local network URLs are blocked");
  }

  const strippedHost = hostname.replace(/^\[|\]$/g, "");
  const ipKind = isIP(strippedHost);
  if (ipKind === 6) {
    throw new Error("IPv6 source addresses are not supported by the secure crawler");
  }
  if (ipKind === 4 && !isPublicIPv4(strippedHost)) {
    throw new Error("Private or reserved source addresses are blocked");
  }
}

export interface VerifiedAddress {
  hostname: string;
  ip: string;
  allAddresses: string[];
}

/**
 * Resolves a hostname and verifies EVERY returned A and AAAA address against public IP policy.
 * Detects DNS rebinding by comparing against previously pinned addresses for the same hostname
 * during a capture session.
 */
export async function resolveAndVerifyPublicAddress(
  hostname: string,
  pinnedCache: Map<string, string>,
  options?: NetworkPolicyOptions
): Promise<VerifiedAddress> {
  const cleanHost = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (isAllowedLoopbackForTest(cleanHost, options) || (options?.allowLoopbackDev && isLoopbackDevHost(cleanHost))) {
    return { hostname: cleanHost, ip: cleanHost === "localhost" ? "127.0.0.1" : cleanHost, allAddresses: ["127.0.0.1"] };
  }

  if (isIP(cleanHost) === 4) {
    if (!isPublicIPv4(cleanHost)) throw new Error("Private or reserved source addresses are blocked");
    return { hostname: cleanHost, ip: cleanHost, allAddresses: [cleanHost] };
  }
  if (isIP(cleanHost) === 6) {
    throw new Error("IPv6 source addresses are not supported by the secure crawler");
  }

  const dns4 = options?.resolver?.resolve4 ?? resolve4;
  const dns6 = options?.resolver?.resolve6 ?? resolve6;

  // Check IPv6 AAAA records too so dual-stack hostnames pointing to private IPv6 are rejected
  try {
    const v6Addresses = await dns6(cleanHost);
    if (v6Addresses.some((addr) => isPrivateOrReservedIPv6(addr))) {
      throw new Error("Source hostname resolves to a private or reserved IPv6 address");
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("private or reserved")) throw error;
    // ENODATA / ENOTFOUND for AAAA is expected for IPv4-only hosts
  }

  const v4Addresses = await dns4(cleanHost);
  if (!v4Addresses.length || v4Addresses.some((addr) => !isPublicIPv4(addr))) {
    throw new Error("Source hostname resolves to a private or reserved address");
  }

  // DNS rebinding protection: if this host was already pinned during this capture job,
  // reject any lookup that suddenly shifts to a private IP or disjoint IP set.
  const previousPin = pinnedCache.get(cleanHost);
  if (previousPin && !v4Addresses.includes(previousPin)) {
    throw new Error(`DNS rebinding detected for "${cleanHost}": resolved set changed from pinned ${previousPin}`);
  }

  const selected = previousPin ?? v4Addresses[0];
  pinnedCache.set(cleanHost, selected);
  return { hostname: cleanHost, ip: selected, allAddresses: v4Addresses };
}

export function clampCaptureBudget(partial?: Partial<CaptureBudget>): CaptureBudget {
  return {
    maxPages: Math.max(1, Math.min(15, partial?.maxPages ?? DEFAULT_CAPTURE_BUDGET.maxPages)),
    maxDepth: Math.max(0, Math.min(3, partial?.maxDepth ?? DEFAULT_CAPTURE_BUDGET.maxDepth)),
    maxBytesPerPage: Math.max(16 * 1024, Math.min(5 * 1024 * 1024, partial?.maxBytesPerPage ?? DEFAULT_CAPTURE_BUDGET.maxBytesPerPage)),
    maxTotalBytes: Math.max(64 * 1024, Math.min(25 * 1024 * 1024, partial?.maxTotalBytes ?? DEFAULT_CAPTURE_BUDGET.maxTotalBytes)),
    maxResourcesPerPage: Math.max(5, Math.min(300, partial?.maxResourcesPerPage ?? DEFAULT_CAPTURE_BUDGET.maxResourcesPerPage)),
    pageTimeoutMs: Math.max(2_000, Math.min(300_000, partial?.pageTimeoutMs ?? DEFAULT_CAPTURE_BUDGET.pageTimeoutMs)),
    jobTimeoutMs: Math.max(5_000, Math.min(300_000, partial?.jobTimeoutMs ?? DEFAULT_CAPTURE_BUDGET.jobTimeoutMs)),
    maxRedirects: Math.max(0, Math.min(5, partial?.maxRedirects ?? DEFAULT_CAPTURE_BUDGET.maxRedirects))
  };
}

function robotsPattern(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped.replace(/\\\$$/, "$")}`);
}

export function evaluateRobotsTxt(robotsBody: string, pageUrl: URL, userAgent = "visualblissbot"): boolean {
  const groups: Array<{ agents: string[]; rules: Array<{ allow: boolean; path: string }> }> = [];
  let group = { agents: [] as string[], rules: [] as Array<{ allow: boolean; path: string }> };
  for (const rawLine of robotsBody.split(/\r?\n/)) {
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
  const specific = groups.filter((item) => item.agents.includes(userAgent.toLowerCase()));
  const selected = specific.length ? specific : groups.filter((item) => item.agents.includes("*"));
  const target = `${pageUrl.pathname}${pageUrl.search}`;
  const matching = selected.flatMap((item) => item.rules)
    .filter((rule) => robotsPattern(rule.path).test(target))
    .sort((left, right) => right.path.length - left.path.length);
  return matching.length === 0 || matching[0].allow;
}
