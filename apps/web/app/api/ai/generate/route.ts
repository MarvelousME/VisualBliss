import { NextRequest, NextResponse } from "next/server";
import { generatedContentPrompt, generatedTextToWebsite } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { createProject } from "../../../../lib/project-service";

type Provider = "openai" | "anthropic" | "ollama";

async function generateWithProvider(provider: Provider, prompt: string): Promise<string> {
  const systemPrompt = generatedContentPrompt(prompt);
  if (provider === "openai") {
    const key = process.env.OPENAI_API_KEY;
    if (!key) throw new Error("OpenAI provider is selected but OPENAI_API_KEY is not configured");
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(60_000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: systemPrompt }]
      })
    });
    if (!response.ok) throw new Error(`OpenAI returned HTTP ${response.status}`);
    const data = await response.json();
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== "string") throw new Error("OpenAI returned no message content");
    return text;
  }
  if (provider === "anthropic") {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error("Anthropic provider is selected but ANTHROPIC_API_KEY is not configured");
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(60_000),
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL ?? "claude-3-5-haiku-latest",
        max_tokens: 3000,
        system: "Return only the JSON object requested by the user. Never return HTML or executable code.",
        messages: [{ role: "user", content: systemPrompt }]
      })
    });
    if (!response.ok) throw new Error(`Anthropic returned HTTP ${response.status}`);
    const data = await response.json();
    const text = data.content?.map((item: { text?: string }) => item.text ?? "").join("");
    if (!text) throw new Error("Anthropic returned no message content");
    return text;
  }

  const baseUrl = process.env.OLLAMA_BASE_URL;
  if (!baseUrl) throw new Error("Ollama provider is selected but OLLAMA_BASE_URL is not configured");
  const url = new URL("/api/generate", baseUrl);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Ollama URL must use HTTP or HTTPS");
  const response = await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(120_000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: process.env.OLLAMA_MODEL ?? "llama3.2", prompt: systemPrompt, stream: false, format: "json" })
  });
  if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}`);
  const data = await response.json();
  if (typeof data.response !== "string" || !data.response) throw new Error("Ollama returned no response text");
  return data.response;
}

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const body = await request.json().catch(() => null);
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt || prompt.length > 4000) return NextResponse.json({ error: "Prompt must be 1-4000 characters" }, { status: 400 });
  const configuredProvider = process.env.AI_PROVIDER ?? "ollama";
  if (!["openai", "anthropic", "ollama"].includes(configuredProvider)) {
    return NextResponse.json({ error: "Unsupported AI provider configuration" }, { status: 500 });
  }
  try {
    const provider = configuredProvider as Provider;
    const text = await generateWithProvider(provider, prompt);
    const website = generatedTextToWebsite(text, crypto.randomUUID());
    const saved = await createProject(principal, website, website.title);
    return NextResponse.json({ id: saved.project.id, website: saved.website, provider });
  } catch (error) {
    console.error("AI generation failed", error);
    const message = error instanceof Error ? error.message : "AI provider request failed";
    const status = message.includes("not configured") ? 503 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
