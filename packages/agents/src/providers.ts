export type ProviderName = "openai" | "anthropic" | "ollama" | "custom" | "mock";
export type ProviderApiFormat = "openai-compatible" | "anthropic" | "ollama";

export interface ProviderCompletionResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  provider: ProviderName;
  model: string;
}

export interface AIProviderAdapter {
  readonly name: ProviderName;
  readonly model: string;
  complete(prompt: string, options?: { system?: string; signal?: AbortSignal }): Promise<ProviderCompletionResult>;
}

export interface ProviderRuntimeConfig {
  provider: Exclude<ProviderName, "mock">;
  model: string;
  apiKey?: string;
  baseUrl?: string;
  apiFormat?: ProviderApiFormat;
  maxTokens?: number;
}

export interface ProviderTestResult {
  ok: boolean;
  provider: Exclude<ProviderName, "mock">;
  model: string;
  endpoint: string;
  latencyMs: number;
  responsePreview?: string;
  inputTokens?: number;
  outputTokens?: number;
  error?: string;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function resolveOpenAiCompatUrl(baseUrl?: string): string {
  const raw = (baseUrl || "https://api.openai.com/v1").trim();
  const parsed = new URL(raw);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("AI endpoint URL must use HTTP or HTTPS");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Credentials embedded in AI endpoint URL are not allowed");
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  if (cleanPath.endsWith("/chat/completions")) {
    return parsed.toString();
  }
  parsed.pathname = `${cleanPath}/chat/completions`;
  return parsed.toString();
}

function resolveAnthropicUrl(baseUrl?: string): string {
  const raw = (baseUrl || "https://api.anthropic.com/v1").trim();
  const parsed = new URL(raw);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Anthropic endpoint URL must use HTTP or HTTPS");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Credentials embedded in AI endpoint URL are not allowed");
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  if (cleanPath.endsWith("/messages")) {
    return parsed.toString();
  }
  parsed.pathname = `${cleanPath}/messages`;
  return parsed.toString();
}

function resolveOllamaUrl(baseUrl?: string): string {
  const raw = (baseUrl || "").trim();
  if (!raw) throw new Error("Ollama provider is selected but OLLAMA_BASE_URL is not configured");
  const parsed = new URL(raw);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Ollama URL must use HTTP or HTTPS");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Credentials embedded in Ollama URL are not allowed");
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  if (cleanPath.endsWith("/api/generate")) {
    return parsed.toString();
  }
  parsed.pathname = `${cleanPath}/api/generate`;
  return parsed.toString();
}

export function resolveProviderEndpoint(config: ProviderRuntimeConfig): string {
  const format: ProviderApiFormat = config.apiFormat
    ?? (config.provider === "anthropic" ? "anthropic" : config.provider === "ollama" ? "ollama" : "openai-compatible");
  if (format === "anthropic") return resolveAnthropicUrl(config.baseUrl);
  if (format === "ollama") return resolveOllamaUrl(config.baseUrl);
  return resolveOpenAiCompatUrl(config.baseUrl);
}

export function createProviderFromConfig(config: ProviderRuntimeConfig): AIProviderAdapter {
  const model = config.model.trim();
  if (!model) throw new Error("AI model ID is required");

  const format: ProviderApiFormat = config.apiFormat
    ?? (config.provider === "anthropic" ? "anthropic" : config.provider === "ollama" ? "ollama" : "openai-compatible");

  if (format === "openai-compatible") {
    return {
      name: config.provider,
      model,
      async complete(prompt, options) {
        const endpoint = resolveOpenAiCompatUrl(config.baseUrl);
        const key = config.apiKey?.trim() || (config.provider === "openai" ? process.env.OPENAI_API_KEY : undefined);
        if (config.provider === "openai" && !key) {
          throw new Error("OpenAI provider is selected but OPENAI_API_KEY is not configured");
        }
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (key) headers.Authorization = `Bearer ${key}`;

        const payload: Record<string, unknown> = {
          model,
          messages: [
            ...(options?.system ? [{ role: "system", content: options.system }] : []),
            { role: "user", content: prompt }
          ]
        };
        if (config.provider === "openai") {
          payload.response_format = { type: "json_object" };
        }
        if (config.maxTokens) {
          payload.max_tokens = Math.min(config.maxTokens, 16_000);
        }

        const res = await fetch(endpoint, {
          method: "POST",
          signal: options?.signal ?? AbortSignal.timeout(60_000),
          headers,
          body: JSON.stringify(payload)
        });
        if (!res.ok) {
          const errSnippet = await res.text().catch(() => "");
          throw new Error(`${config.provider === "openai" ? "OpenAI" : "Custom model endpoint"} returned HTTP ${res.status}${errSnippet ? `: ${errSnippet.slice(0, 180)}` : ""}`);
        }
        const data = await res.json();
        const rawContent = data.choices?.[0]?.message?.content;
        const text = typeof rawContent === "string"
          ? rawContent
          : Array.isArray(rawContent)
            ? rawContent.map((part: { text?: string }) => part?.text ?? "").join("")
            : "";
        if (!text) throw new Error("AI endpoint returned no message content");
        const inputTokens = Number(data.usage?.prompt_tokens ?? estimateTokens(prompt));
        const outputTokens = Number(data.usage?.completion_tokens ?? estimateTokens(text));
        return {
          text,
          inputTokens,
          outputTokens,
          estimatedCostUsd: config.provider === "openai"
            ? Number(((inputTokens * 0.00015 + outputTokens * 0.0006) / 1000).toFixed(6))
            : 0,
          provider: config.provider,
          model
        };
      }
    };
  }

  if (format === "anthropic") {
    return {
      name: config.provider,
      model,
      async complete(prompt, options) {
        const endpoint = resolveAnthropicUrl(config.baseUrl);
        const key = config.apiKey?.trim() || (config.provider === "anthropic" ? process.env.ANTHROPIC_API_KEY : undefined);
        if (!key) throw new Error("Anthropic provider is selected but ANTHROPIC_API_KEY is not configured");
        const res = await fetch(endpoint, {
          method: "POST",
          signal: options?.signal ?? AbortSignal.timeout(60_000),
          headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            max_tokens: Math.min(config.maxTokens ?? 3000, 8192),
            system: options?.system ?? "Return only the requested JSON object. Never return executable code.",
            messages: [{ role: "user", content: prompt }]
          })
        });
        if (!res.ok) {
          const errSnippet = await res.text().catch(() => "");
          throw new Error(`Anthropic returned HTTP ${res.status}${errSnippet ? `: ${errSnippet.slice(0, 180)}` : ""}`);
        }
        const data = await res.json();
        const text = data.content?.map((item: { text?: string }) => item.text ?? "").join("");
        if (!text) throw new Error("Anthropic returned no message content");
        const inputTokens = Number(data.usage?.input_tokens ?? estimateTokens(prompt));
        const outputTokens = Number(data.usage?.completion_tokens ?? estimateTokens(text));
        return {
          text,
          inputTokens,
          outputTokens,
          estimatedCostUsd: Number(((inputTokens * 0.0008 + outputTokens * 0.004) / 1000).toFixed(6)),
          provider: config.provider,
          model
        };
      }
    };
  }

  return {
    name: config.provider,
    model,
    async complete(prompt, options) {
      const endpoint = resolveOllamaUrl(config.baseUrl ?? process.env.OLLAMA_BASE_URL);
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (config.apiKey?.trim()) headers.Authorization = `Bearer ${config.apiKey.trim()}`;
      const res = await fetch(endpoint, {
        method: "POST",
        signal: options?.signal ?? AbortSignal.timeout(120_000),
        headers,
        body: JSON.stringify({ model, prompt, stream: false, format: "json" })
      });
      if (!res.ok) {
        const errSnippet = await res.text().catch(() => "");
        throw new Error(`Ollama returned HTTP ${res.status}${errSnippet ? `: ${errSnippet.slice(0, 180)}` : ""}`);
      }
      const data = await res.json();
      if (typeof data.response !== "string" || !data.response) throw new Error("Ollama returned no response text");
      const inputTokens = Number(data.prompt_eval_count ?? estimateTokens(prompt));
      const outputTokens = Number(data.eval_count ?? estimateTokens(data.response));
      return {
        text: data.response,
        inputTokens,
        outputTokens,
        estimatedCostUsd: 0,
        provider: config.provider,
        model
      };
    }
  };
}

export function createConfiguredProvider(providerName?: string): AIProviderAdapter {
  const selected = (providerName ?? process.env.AI_PROVIDER ?? "ollama") as ProviderName;
  if (!["openai", "anthropic", "ollama"].includes(selected)) {
    throw new Error(`Unsupported AI provider configuration: "${selected}"`);
  }
  if (selected === "openai") {
    return createProviderFromConfig({
      provider: "openai",
      model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
      apiKey: process.env.OPENAI_API_KEY,
      apiFormat: "openai-compatible"
    });
  }
  if (selected === "anthropic") {
    return createProviderFromConfig({
      provider: "anthropic",
      model: process.env.ANTHROPIC_MODEL ?? "claude-3-5-haiku-latest",
      apiKey: process.env.ANTHROPIC_API_KEY,
      apiFormat: "anthropic"
    });
  }
  return createProviderFromConfig({
    provider: "ollama",
    model: process.env.OLLAMA_MODEL ?? "llama3.2",
    baseUrl: process.env.OLLAMA_BASE_URL,
    apiFormat: "ollama"
  });
}

export async function testProviderConnection(
  config: ProviderRuntimeConfig,
  options?: { prompt?: string; timeoutMs?: number }
): Promise<ProviderTestResult> {
  const started = Date.now();
  let endpoint = config.baseUrl || "";
  try {
    endpoint = resolveProviderEndpoint(config);
    const adapter = createProviderFromConfig({
      ...config,
      maxTokens: Math.min(config.maxTokens ?? 128, 256)
    });
    const probePrompt = options?.prompt?.trim()
      || 'Respond with strictly valid JSON: {"status":"ok","echo":"VisualBliss"}';
    const result = await adapter.complete(probePrompt, {
      system: "Return a concise JSON response only.",
      signal: AbortSignal.timeout(options?.timeoutMs ?? 20_000)
    });
    return {
      ok: true,
      provider: config.provider,
      model: config.model,
      endpoint,
      latencyMs: Date.now() - started,
      responsePreview: result.text.trim().slice(0, 200),
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens
    };
  } catch (err) {
    return {
      ok: false,
      provider: config.provider,
      model: config.model,
      endpoint,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : "AI model connection test failed"
    };
  }
}
