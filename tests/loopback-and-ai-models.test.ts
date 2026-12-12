import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProviderFromConfig, testProviderConnection } from "../packages/agents/src";
import {
  fetchPublicUrl,
  isAllowedByRobots,
  validateSourceUrl
} from "../apps/web/lib/safe-crawl";
import {
  AiConfigSchema,
  SecurityConfigSchema,
  TenantSettingsPatchSchema
} from "../apps/web/lib/tenant-settings";
import { validateCaptureUrl } from "../apps/scraper-worker/src/policy";

describe("Loopback dev URL resolution & SSRF security boundaries", () => {
  let demoServer: Server;
  let demoPort: number;

  beforeAll(async () => {
    demoServer = createServer((req, res) => {
      const reqPath = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (reqPath === "/gsap-text-animations") {
        res.writeHead(301, { location: "/gsap-text-animations/" });
        res.end();
        return;
      }
      if (reqPath === "/gsap-text-animations/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(`<!doctype html>
          <html>
            <head>
              <title>GSAP Text Animations</title>
              <link rel="stylesheet" href="./style.css">
              <script src="./anim.js"></script>
            </head>
            <body><h1 class="split-title">Kinetic Typography</h1></body>
          </html>`);
        return;
      }
      if (reqPath === "/gsap-text-animations/style.css") {
        res.writeHead(200, { "content-type": "text/css" });
        res.end("@keyframes textRise { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }");
        return;
      }
      if (reqPath === "/gsap-text-animations/anim.js") {
        res.writeHead(200, { "application/javascript": "true", "content-type": "application/javascript" });
        res.end('gsap.from(".split-title", { y: 40, opacity: 0, duration: 0.9 });');
        return;
      }
      // Simulate local dev server returning SPA index.html for /robots.txt
      if (reqPath === "/robots.txt") {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<html><body>SPA fallback</body></html>");
        return;
      }
      res.writeHead(404);
      res.end("Not found");
    });
    await new Promise<void>((resolve) => demoServer.listen(0, "127.0.0.1", resolve));
    demoPort = (demoServer.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => demoServer.close((err) => (err ? reject(err) : resolve())));
  });

  it("keeps loopback & custom ports strictly blocked by default, and allows dev loopback ports only when explicitly provisioned", () => {
    // Default strict SSRF behavior unchanged
    expect(() => validateSourceUrl(new URL("http://127.0.0.1:55611/gsap-text-animations/"))).toThrow();
    expect(() => validateCaptureUrl(new URL("http://127.0.0.1:55611/gsap-text-animations/"))).toThrow();

    // Explicitly provisioned loopback policy permits local dev servers like 127.0.0.1:55611
    expect(() => validateSourceUrl(new URL("http://127.0.0.1:55611/gsap-text-animations/"), { allowLoopback: true })).not.toThrow();
    expect(() => validateSourceUrl(new URL("http://localhost:3000/demo/"), { allowLoopback: true })).not.toThrow();
    expect(() => validateCaptureUrl(new URL("http://127.0.0.1:55611/gsap-text-animations/"), { allowLoopbackDev: true })).not.toThrow();

    // Internal VisualBliss service ports ALWAYS remain blocked even when loopback imports are enabled
    for (const internalPort of [2051, 2054, 4050, 5432, 6379]) {
      expect(() => validateSourceUrl(new URL(`http://127.0.0.1:${internalPort}/`), { allowLoopback: true })).toThrow(/not permitted/i);
      expect(() => validateCaptureUrl(new URL(`http://127.0.0.1:${internalPort}/`), { allowLoopbackDev: true })).toThrow(/not permitted/i);
    }

    // Cloud metadata & private LAN ranges ALWAYS remain blocked even when loopback imports are enabled
    expect(() => validateSourceUrl(new URL("http://169.254.169.254/latest/meta-data/"), { allowLoopback: true })).toThrow();
    expect(() => validateSourceUrl(new URL("http://192.168.1.10/"), { allowLoopback: true })).toThrow();
    expect(() => validateSourceUrl(new URL("http://10.0.0.5/"), { allowLoopback: true })).toThrow();

    // Port range restrictions work accurately
    expect(() => validateSourceUrl(new URL("http://127.0.0.1:55611/"), { allowLoopback: true, allowedLocalPorts: "3000,55000-56000" })).not.toThrow();
    expect(() => validateSourceUrl(new URL("http://127.0.0.1:8888/"), { allowLoopback: true, allowedLocalPorts: "3000,55000-56000" })).toThrow();
  });

  it("resolves redirects and fetches local dev URLs like http://127.0.0.1:<port>/gsap-text-animations/ cleanly", async () => {
    const policy = { allowLoopback: true };
    const startUrl = new URL(`http://127.0.0.1:${demoPort}/gsap-text-animations`);
    expect(await isAllowedByRobots(startUrl, policy)).toBe(true);

    const res = await fetchPublicUrl(startUrl, 1024 * 1024, 5, undefined, undefined, policy);
    expect(res.status).toBe(200);
    expect(res.url.pathname).toBe("/gsap-text-animations/");
    expect(res.body.toString("utf8")).toContain("GSAP Text Animations");

    const cssUrl = new URL("./style.css", res.url);
    const cssRes = await fetchPublicUrl(cssUrl, 1024 * 1024, 5, undefined, undefined, policy);
    expect(cssRes.status).toBe(200);
    expect(cssRes.body.toString("utf8")).toContain("@keyframes textRise");
  });
});

describe("AI Models registry, custom models & live connection testing", () => {
  let mockAiServer: Server;
  let mockAiPort: number;

  beforeAll(async () => {
    mockAiServer = createServer(async (req, res) => {
      const reqPath = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>;

      if (reqPath === "/v1/chat/completions") {
        if (req.headers.authorization !== "Bearer test-custom-key-123") {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "Invalid API key" }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ status: "ok", echo: "VisualBliss", model: payload.model }) } }],
          usage: { prompt_tokens: 18, completion_tokens: 14 }
        }));
        return;
      }

      if (reqPath === "/api/generate") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          response: JSON.stringify({ status: "ok", echo: "VisualBliss-Ollama" }),
          prompt_eval_count: 12,
          eval_count: 9
        }));
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    });
    await new Promise<void>((resolve) => mockAiServer.listen(0, "127.0.0.1", resolve));
    mockAiPort = (mockAiServer.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => mockAiServer.close((err) => (err ? reject(err) : resolve())));
  });

  it("tests custom OpenAI-compatible and Ollama models live and reports real auth/network failures", async () => {
    const okCustom = await testProviderConnection({
      provider: "custom",
      model: "meta-llama/llama-3.3-70b-instruct",
      baseUrl: `http://127.0.0.1:${mockAiPort}/v1`,
      apiFormat: "openai-compatible",
      apiKey: "test-custom-key-123"
    });
    expect(okCustom.ok).toBe(true);
    expect(okCustom.latencyMs).toBeGreaterThanOrEqual(0);
    expect(okCustom.responsePreview).toContain("VisualBliss");
    expect(okCustom.inputTokens).toBe(18);
    expect(okCustom.outputTokens).toBe(14);

    // Wrong key must report real failure (never simulated success!)
    const badKey = await testProviderConnection({
      provider: "custom",
      model: "meta-llama/llama-3.3-70b-instruct",
      baseUrl: `http://127.0.0.1:${mockAiPort}/v1`,
      apiFormat: "openai-compatible",
      apiKey: "wrong-key"
    });
    expect(badKey.ok).toBe(false);
    expect(badKey.error).toContain("HTTP 401");

    // Local Ollama model test
    const okOllama = await testProviderConnection({
      provider: "ollama",
      model: "qwen2.5-coder:14b",
      baseUrl: `http://127.0.0.1:${mockAiPort}`,
      apiFormat: "ollama"
    });
    expect(okOllama.ok).toBe(true);
    expect(okOllama.responsePreview).toContain("VisualBliss-Ollama");

    // Direct adapter invocation works end-to-end
    const adapter = createProviderFromConfig({
      provider: "custom",
      model: "my-custom-vllm",
      baseUrl: `http://127.0.0.1:${mockAiPort}/v1`,
      apiFormat: "openai-compatible",
      apiKey: "test-custom-key-123"
    });
    const completion = await adapter.complete("Hello");
    expect(completion.model).toBe("my-custom-vllm");
    expect(completion.text).toContain("my-custom-vllm");
  });

  it("validates adding/removing custom models, custom keys & loopback security settings in TenantSettings schemas", () => {
    const aiParsed = AiConfigSchema.parse({
      activeProvider: "custom",
      activeModelId: "custom-openrouter-1",
      models: [
        {
          id: "custom-openrouter-1",
          label: "OpenRouter Llama 3.3",
          provider: "custom",
          modelId: "meta-llama/llama-3.3-70b-instruct",
          baseUrl: "https://openrouter.ai/api/v1",
          apiFormat: "openai-compatible",
          isCustom: true,
          enabled: true,
          maxTokens: 32000,
          notes: "Custom production gateway"
        }
      ]
    });
    expect(aiParsed.models).toHaveLength(1);
    expect(aiParsed.models[0].isCustom).toBe(true);

    const patch = TenantSettingsPatchSchema.parse({
      aiConfig: aiParsed,
      securityConfig: SecurityConfigSchema.parse({
        allowLocalLoopbackImports: true,
        allowedLocalImportPorts: "55000-56000"
      }),
      secrets: {
        customModelKeys: {
          "custom-openrouter-1": "sk-or-v1-test-key"
        }
      }
    });
    expect(patch.securityConfig?.allowLocalLoopbackImports).toBe(true);
    expect(patch.secrets?.customModelKeys?.["custom-openrouter-1"]).toBe("sk-or-v1-test-key");
  });
});
