export type ProviderName = "openai" | "anthropic" | "ollama" | "mock";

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

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function createConfiguredProvider(providerName?: string): AIProviderAdapter {
  const selected = (providerName ?? process.env.AI_PROVIDER ?? "ollama") as ProviderName;
  if (!["openai", "anthropic", "ollama"].includes(selected)) {
    throw new Error(`Unsupported AI provider configuration: "${selected}"`);
  }

  if (selected === "openai") {
    const model = process.env.OPENAI_MODEL ?? "gpt-4o-mini";
    return {
      name: "openai",
      model,
      async complete(prompt, options) {
        const key = process.env.OPENAI_API_KEY;
        if (!key) throw new Error("OpenAI provider is selected but OPENAI_API_KEY is not configured");
        const res = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          signal: options?.signal ?? AbortSignal.timeout(60_000),
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            response_format: { type: "json_object" },
            messages: [
              ...(options?.system ? [{ role: "system", content: options.system }] : []),
              { role: "user", content: prompt }
            ]
          })
        });
        if (!res.ok) throw new Error(`OpenAI returned HTTP ${res.status}`);
        const data = await res.json();
        const text = data.choices?.[0]?.message?.content;
        if (typeof text !== "string") throw new Error("OpenAI returned no message content");
        const inputTokens = Number(data.usage?.prompt_tokens ?? estimateTokens(prompt));
        const outputTokens = Number(data.usage?.completion_tokens ?? estimateTokens(text));
        return {
          text,
          inputTokens,
          outputTokens,
          estimatedCostUsd: Number(((inputTokens * 0.00015 + outputTokens * 0.0006) / 1000).toFixed(6)),
          provider: "openai",
          model
        };
      }
    };
  }

  if (selected === "anthropic") {
    const model = process.env.ANTHROPIC_MODEL ?? "claude-3-5-haiku-latest";
    return {
      name: "anthropic",
      model,
      async complete(prompt, options) {
        const key = process.env.ANTHROPIC_API_KEY;
        if (!key) throw new Error("Anthropic provider is selected but ANTHROPIC_API_KEY is not configured");
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          signal: options?.signal ?? AbortSignal.timeout(60_000),
          headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            max_tokens: 3000,
            system: options?.system ?? "Return only the requested JSON object. Never return executable code.",
            messages: [{ role: "user", content: prompt }]
          })
        });
        if (!res.ok) throw new Error(`Anthropic returned HTTP ${res.status}`);
        const data = await res.json();
        const text = data.content?.map((item: { text?: string }) => item.text ?? "").join("");
        if (!text) throw new Error("Anthropic returned no message content");
        const inputTokens = Number(data.usage?.input_tokens ?? estimateTokens(prompt));
        const outputTokens = Number(data.usage?.output_tokens ?? estimateTokens(text));
        return {
          text,
          inputTokens,
          outputTokens,
          estimatedCostUsd: Number(((inputTokens * 0.0008 + outputTokens * 0.004) / 1000).toFixed(6)),
          provider: "anthropic",
          model
        };
      }
    };
  }

  const model = process.env.OLLAMA_MODEL ?? "llama3.2";
  return {
    name: "ollama",
    model,
    async complete(prompt, options) {
      const baseUrl = process.env.OLLAMA_BASE_URL;
      if (!baseUrl) throw new Error("Ollama provider is selected but OLLAMA_BASE_URL is not configured");
      const url = new URL("/api/generate", baseUrl);
      if (!["http:", "https:"].includes(url.protocol)) throw new Error("Ollama URL must use HTTP or HTTPS");
      const res = await fetch(url, {
        method: "POST",
        signal: options?.signal ?? AbortSignal.timeout(120_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, prompt, stream: false, format: "json" })
      });
      if (!res.ok) throw new Error(`Ollama returned HTTP ${res.status}`);
      const data = await res.json();
      if (typeof data.response !== "string" || !data.response) throw new Error("Ollama returned no response text");
      const inputTokens = Number(data.prompt_eval_count ?? estimateTokens(prompt));
      const outputTokens = Number(data.eval_count ?? estimateTokens(data.response));
      return {
        text: data.response,
        inputTokens,
        outputTokens,
        estimatedCostUsd: 0,
        provider: "ollama",
        model
      };
    }
  };
}
