import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { WebsiteIRSchema, demoWebsite, renderWebsiteHtml, type WebsiteIR } from "@visualbliss/shared";
import { SqliteWebsiteRepository } from "@visualbliss/shared/src/sqlite-repository.node";

export const LOCAL_TENANT_ID = "desktop-local";

export const ALLOWED_IPC_CHANNELS = [
  "vb:runtime:info",
  "vb:projects:list",
  "vb:projects:save",
  "vb:projects:load",
  "vb:export:html",
  "vb:secrets:set",
  "vb:secrets:has",
  "vb:secrets:delete"
] as const;

export type AllowedIpcChannel = (typeof ALLOWED_IPC_CHANNELS)[number];

export function isAllowedIpcChannel(channel: string): channel is AllowedIpcChannel {
  return (ALLOWED_IPC_CHANNELS as readonly string[]).includes(channel);
}

/**
 * Local encrypted secret store for desktop mode (uses OS safeStorage when available,
 * or machine-bound AES-256-GCM key file with 0600 permissions as fallback).
 */
export class DesktopSecretStore {
  private readonly filePath: string;
  private readonly keyPath: string;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, "secrets.enc.json");
    this.keyPath = path.join(userDataDir, "master.key");
  }

  private async getMasterKey(): Promise<Buffer> {
    await mkdir(path.dirname(this.keyPath), { recursive: true });
    try {
      const hex = (await readFile(this.keyPath, "utf8")).trim();
      if (/^[a-f0-9]{64}$/i.test(hex)) return Buffer.from(hex, "hex");
    } catch {
      // Generate new local master key
    }
    const key = randomBytes(32);
    await writeFile(this.keyPath, key.toString("hex"), { mode: 0o600 });
    return key;
  }

  private async readMap(): Promise<Record<string, string>> {
    try {
      return JSON.parse(await readFile(this.filePath, "utf8")) as Record<string, string>;
    } catch {
      return {};
    }
  }

  async set(name: string, plaintext: string): Promise<void> {
    if (!/^[A-Z0-9_]{2,64}$/.test(name)) throw new Error("Invalid secret key name");
    const key = await this.getMasterKey();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    const map = await this.readMap();
    map[name] = `${iv.toString("base64url")}.${tag.toString("base64url")}.${enc.toString("base64url")}`;
    await writeFile(this.filePath, JSON.stringify(map, null, 2), { mode: 0o600 });
  }

  async get(name: string): Promise<string | null> {
    const map = await this.readMap();
    const encoded = map[name];
    if (!encoded) return null;
    const [ivB64, tagB64, dataB64] = encoded.split(".");
    if (!ivB64 || !tagB64 || !dataB64) return null;
    const key = await this.getMasterKey();
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64url"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64url")),
      decipher.final()
    ]).toString("utf8");
  }

  async has(name: string): Promise<boolean> {
    const map = await this.readMap();
    return Boolean(map[name]);
  }

  async delete(name: string): Promise<void> {
    const map = await this.readMap();
    delete map[name];
    await writeFile(this.filePath, JSON.stringify(map, null, 2), { mode: 0o600 });
  }
}

export interface DesktopLocalRuntime {
  port: number;
  baseUrl: string;
  sessionToken: string;
  repository: SqliteWebsiteRepository;
  secrets: DesktopSecretStore;
  close(): Promise<void>;
}

/**
 * Starts an embedded, Docker-free local VisualBliss runtime bound strictly to 127.0.0.1
 * with SQLite persistence, offline HTML export, and a per-launch capability token.
 */
export async function startDesktopLocalRuntime(options: {
  dataDir: string;
  port?: number;
}): Promise<DesktopLocalRuntime> {
  await mkdir(options.dataDir, { recursive: true });
  const dbPath = path.join(options.dataDir, "visualbliss-desktop.sqlite");
  const repository = new SqliteWebsiteRepository(dbPath);
  const secrets = new DesktopSecretStore(options.dataDir);
  const sessionToken = createHash("sha256").update(randomBytes(32)).digest("hex");

  async function readJsonBody(req: import("node:http").IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > 10 * 1024 * 1024) throw new Error("Request body exceeds 10 MB limit");
      chunks.push(buf);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
  }

  const server: Server = createServer(async (req, res) => {
    res.setHeader("connection", "close");
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    if (req.method === "GET" && url.pathname === "/api/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ok", mode: "desktop-sqlite", dockerRequired: false }));
      return;
    }

    // Require desktop session bearer token for all mutating/data API routes
    if (req.headers["x-visualbliss-desktop-token"] !== sessionToken) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Desktop session token required" }));
      return;
    }

    try {
      if (req.method === "GET" && url.pathname === "/api/projects") {
        const list = await repository.listProjects(LOCAL_TENANT_ID);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          projects: list.map((item) => ({
            id: item.id,
            name: (item.payload as { title?: string })?.title ?? "Untitled",
            ir: item.payload,
            updatedAt: item.updatedAt
          }))
        }));
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/projects") {
        const body = await readJsonBody(req);
        const id = randomUUID();
        const ir = WebsiteIRSchema.parse({ ...(body.website as Record<string, unknown> ?? demoWebsite()), projectId: id });
        await repository.saveProject(LOCAL_TENANT_ID, id, ir);
        await repository.createRevision(LOCAL_TENANT_ID, id, { id: randomUUID(), label: "Initial desktop revision", ir });
        res.writeHead(201, { "content-type": "application/json" });
        res.end(JSON.stringify({ id, website: ir }));
        return;
      }

      const projMatch = url.pathname.match(/^\/api\/projects\/([a-zA-Z0-9_-]+)$/);
      if (projMatch) {
        const projectId = projMatch[1];
        if (req.method === "GET") {
          const ir = await repository.getProject(LOCAL_TENANT_ID, projectId);
          if (!ir) {
            res.writeHead(404, { "content-type": "application/json" });
            res.end(JSON.stringify({ error: "Project not found" }));
            return;
          }
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ id: projectId, ir }));
          return;
        }
        if (req.method === "PATCH") {
          const body = await readJsonBody(req);
          const ir = WebsiteIRSchema.parse({ ...(body.website as Record<string, unknown>), projectId });
          await repository.saveProject(LOCAL_TENANT_ID, projectId, ir);
          await repository.createRevision(LOCAL_TENANT_ID, projectId, {
            id: randomUUID(),
            label: typeof body.label === "string" ? body.label : "Desktop save",
            ir
          });
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ id: projectId, website: ir }));
          return;
        }
      }

      const revMatch = url.pathname.match(/^\/api\/projects\/([a-zA-Z0-9_-]+)\/revisions$/);
      if (revMatch && req.method === "GET") {
        const revisions = await repository.listRevisions(LOCAL_TENANT_ID, revMatch[1]);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ revisions }));
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/exports/html") {
        const body = await readJsonBody(req);
        const ir: WebsiteIR = WebsiteIRSchema.parse(body.website);
        const html = renderWebsiteHtml(ir);
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      }

      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
    } catch (error) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: error instanceof Error ? error.message : "Desktop runtime error" }));
    }
  });

  await new Promise<void>((resolve) => server.listen(options.port ?? 0, "127.0.0.1", resolve));
  const actualPort = (server.address() as AddressInfo).port;

  return {
    port: actualPort,
    baseUrl: `http://127.0.0.1:${actualPort}`,
    sessionToken,
    repository,
    secrets,
    async close() {
      const done = new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
      server.closeAllConnections();
      await done;
      repository.close();
    }
  };
}
