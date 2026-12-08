import { readFileSync } from "node:fs";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  createSessionToken,
  hasRole,
  matchesTrustedOrigin,
  sameOriginForCookieMutation,
  verifySessionToken,
  type Principal
} from "../apps/web/lib/auth";
import {
  isPrivateOrReservedIPv6,
  isPublicIPv4,
  resolvePublicAddress,
  validateSourceUrl
} from "../apps/web/lib/safe-crawl";
import {
  resolveAndVerifyPublicAddress,
  validateCaptureUrl
} from "../apps/scraper-worker/src/policy";
import { extractSafeZipInventory } from "../packages/importers/src";
import { scanRepositoryForSecrets } from "../scripts/security/secret-scan.mjs";

const REPO_ROOT = path.resolve(__dirname, "..");

function buildRawAdversarialZip(entries: Array<{ name: string; content: string; unixMode?: number; encrypted?: boolean }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf: Buffer): number => {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };

  for (const entry of entries) {
    const raw = Buffer.from(entry.content, "utf8");
    const method = entry.encrypted ? 8 : 0;
    const payload = entry.encrypted ? deflateRawSync(raw) : raw;
    const nameBuf = Buffer.from(entry.name, "utf8");
    const crc = crc32(raw);
    const flags = entry.encrypted ? 1 : 0;
    const extAttrs = ((entry.unixMode ?? 0o100644) << 16) >>> 0;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(0x0314, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(flags, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(extAttrs, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralDir, eocd]);
}

describe("VB-R21 security hardening — adversarial SSRF, ZIP, RBAC, secrets & deployment controls", () => {
  it("blocks adversarial SSRF vectors across both studio crawler and scraper-worker policy", async () => {
    const blockedUrls = [
      "http://127.0.0.1/",
      "http://localhost/admin",
      "http://sub.localhost/",
      "http://10.0.0.1/",
      "http://172.16.0.5/",
      "http://192.168.1.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://studio.local/",
      "http://[::1]/",
      "http://[fe80::1]/",
      "http://[fc00::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[::ffff:169.254.169.254]/",
      "https://user:pass@example.com/",
      "http://example.com:8080/",
      "file:///etc/passwd",
      "gopher://127.0.0.1:6379/_INFO",
      "javascript:alert(1)"
    ];

    for (const raw of blockedUrls) {
      const parsed = new URL(raw);
      expect(() => validateSourceUrl(parsed), `studio crawler should block ${raw}`).toThrow();
      expect(() => validateCaptureUrl(parsed), `scraper worker should block ${raw}`).toThrow();
    }

    expect(isPublicIPv4("93.184.216.34")).toBe(true);
    expect(isPublicIPv4("100.64.0.1")).toBe(false);
    expect(isPublicIPv4("169.254.169.254")).toBe(false);
    expect(isPrivateOrReservedIPv6("::1")).toBe(true);
    expect(isPrivateOrReservedIPv6("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIPv6("::ffff:7f00:0001")).toBe(true);
    expect(isPrivateOrReservedIPv6("fe80::1234")).toBe(true);
    expect(isPrivateOrReservedIPv6("fc00::1")).toBe(true);
    expect(isPrivateOrReservedIPv6("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);

    // DNS rebinding simulation on both studio and worker resolvers
    let studioCount = 0;
    const studioPin = new Map<string, string>();
    const rebindingDns = {
      async resolve4() {
        studioCount += 1;
        return studioCount === 1 ? ["93.184.216.34"] : ["169.254.169.254"];
      },
      async resolve6() {
        return [];
      }
    };
    expect(await resolvePublicAddress("rebind.example.com", studioPin, rebindingDns)).toBe("93.184.216.34");
    await expect(resolvePublicAddress("rebind.example.com", studioPin, rebindingDns)).rejects.toThrow(/private|reserved|rebind/i);

    let workerCount = 0;
    const workerPin = new Map<string, string>();
    const workerDns = {
      async resolve4() {
        workerCount += 1;
        return workerCount === 1 ? ["93.184.216.34"] : ["198.51.100.1"];
      },
      async resolve6() {
        return [];
      }
    };
    expect((await resolveAndVerifyPublicAddress("rebind-worker.example.com", workerPin, { resolver: workerDns })).ip).toBe("93.184.216.34");
    await expect(resolveAndVerifyPublicAddress("rebind-worker.example.com", workerPin, { resolver: workerDns })).rejects.toThrow(/private|reserved|rebind/i);
  });

  it("blocks adversarial ZIP archives (path traversal, symlink, encrypted and duplicate entries)", async () => {
    const traversalZip = buildRawAdversarialZip([{ name: "../../etc/passwd", content: "root:x:0:0" }]);
    await expect(extractSafeZipInventory(traversalZip)).rejects.toThrow(/traversal|relative|unsafe/i);

    const windowsTraversalZip = buildRawAdversarialZip([{ name: "..\\..\\Windows\\win.ini", content: "[fonts]" }]);
    await expect(extractSafeZipInventory(windowsTraversalZip)).rejects.toThrow(/traversal|relative|unsafe|invalid characters/i);

    const symlinkZip = buildRawAdversarialZip([{ name: "link.html", content: "/etc/passwd", unixMode: 0o120777 }]);
    await expect(extractSafeZipInventory(symlinkZip)).rejects.toThrow(/symbolic link|symlink/i);

    const encryptedZip = buildRawAdversarialZip([{ name: "index.html", content: "secret", encrypted: true }]);
    await expect(extractSafeZipInventory(encryptedZip)).rejects.toThrow(/encrypt/i);

    const duplicateZip = buildRawAdversarialZip([
      { name: "index.html", content: "<h1>safe</h1>" },
      { name: "index.html", content: "<h1>shadow</h1>" }
    ]);
    await expect(extractSafeZipInventory(duplicateZip)).rejects.toThrow(/duplicate/i);
  });

  it("enforces RBAC role hierarchy, session integrity and CSRF origin boundaries", () => {
    process.env.AUTH_SECRET = "visualbliss-test-auth-secret-minimum-32-bytes-long";
    process.env.VISUALBLISS_APP_ORIGIN = "https://studio.visualbliss.example";

    const viewer: Principal = { subject: "u-v", tenantId: "t-1", role: "VIEWER", service: false };
    const editor: Principal = { subject: "u-e", tenantId: "t-1", role: "EDITOR", service: false };
    const admin: Principal = { subject: "u-a", tenantId: "t-1", role: "ADMIN", service: false };
    const wpService: Principal = { subject: "wordpress-service", tenantId: "t-wp", role: "EDITOR", service: true };

    expect(hasRole(viewer, "VIEWER")).toBe(true);
    expect(hasRole(viewer, "EDITOR")).toBe(false);
    expect(hasRole(viewer, "ADMIN")).toBe(false);
    expect(hasRole(editor, "EDITOR")).toBe(true);
    expect(hasRole(editor, "ADMIN")).toBe(false);
    expect(hasRole(admin, "ADMIN")).toBe(true);

    const validToken = createSessionToken("u-e", Math.floor(Date.now() / 1000) + 300);
    expect(verifySessionToken(validToken)?.sub).toBe("u-e");
    const tamperedToken = validToken.slice(0, -4) + "AAAA";
    expect(verifySessionToken(tamperedToken)).toBeNull();
    const expiredToken = createSessionToken("u-e", Math.floor(Date.now() / 1000) - 10);
    expect(verifySessionToken(expiredToken)).toBeNull();

    expect(matchesTrustedOrigin("https://studio.visualbliss.example", "https://studio.visualbliss.example")).toBe(true);
    expect(matchesTrustedOrigin("https://evil.example", "https://studio.visualbliss.example")).toBe(false);
    expect(matchesTrustedOrigin("https://studio.visualbliss.example.evil.com", "https://studio.visualbliss.example")).toBe(false);

    const crossOriginReq = new NextRequest("https://studio.visualbliss.example/api/projects", {
      method: "POST",
      headers: { origin: "https://evil.example" }
    });
    expect(sameOriginForCookieMutation(crossOriginReq, editor)).toBe(false);
    expect(sameOriginForCookieMutation(crossOriginReq, wpService)).toBe(true);
  });

  it("passes automated repository secret scan with zero hardcoded secrets", () => {
    const result = scanRepositoryForSecrets(REPO_ROOT);
    expect(result.scannedFiles).toBeGreaterThan(50);
    expect(result.findings).toEqual([]);
  });

  it("verifies hardened Dockerfile, TLS reverse proxy and production compose overlay", () => {
    const dockerfile = readFileSync(path.join(REPO_ROOT, "apps/web/Dockerfile"), "utf8");
    expect(dockerfile).toContain("USER node");
    for (const pkg of [
      "packages/shared/package.json",
      "packages/importers/package.json",
      "packages/design-intelligence/package.json",
      "packages/motion/package.json",
      "packages/exporters/package.json",
      "packages/agents/package.json",
      "packages/library/package.json",
      "packages/integrations/package.json"
    ]) {
      expect(dockerfile, `Dockerfile must copy ${pkg}`).toContain(pkg);
    }

    const nginxTls = readFileSync(path.join(REPO_ROOT, "deploy/nginx/visualbliss-tls.conf"), "utf8");
    expect(nginxTls).toContain("ssl_protocols TLSv1.2 TLSv1.3;");
    expect(nginxTls).toContain("Strict-Transport-Security");
    expect(nginxTls).toContain("return 301 https://$host$request_uri;");
    expect(nginxTls).toContain("limit_req_zone");

    const prodCompose = readFileSync(path.join(REPO_ROOT, "deploy/docker-compose.prod.yml"), "utf8");
    expect(prodCompose).toContain("no-new-privileges:true");
    expect(prodCompose).toContain("cap_drop:");
    expect(prodCompose).toContain("internal: true");
    expect(prodCompose).toContain("edge-tls:");
  });
});
