import { NextRequest, NextResponse } from "next/server";
import { createProviderFromConfig } from "@visualbliss/agents";
import {
  DEFAULT_GSAP_CONTROLS,
  GSAP_ANIMATION_PRESETS,
  compileGsapCodeOutputs,
  injectGsapControls,
  matchGsapPresetFromPrompt,
  type GsapGeneratorControls
} from "@visualbliss/motion";
import { MotionKeyframeSchema, type MotionKeyframe, type MotionTrigger } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { getDecryptedTenantSecrets, getTenantSettings, type AiModelEntry } from "../../../../lib/tenant-settings";

async function resolveActiveUsableModel(tenantId: string): Promise<{
  usable: boolean;
  entry: AiModelEntry | null;
  apiKey?: string;
  baseUrl?: string;
  reason?: string;
}> {
  const [settings, secrets] = await Promise.all([
    getTenantSettings(tenantId).catch(() => null),
    getDecryptedTenantSecrets(tenantId).catch(() => null)
  ]);
  if (!settings) {
    return { usable: false, entry: null, reason: "No tenant AI configuration found — using local GSAP presets" };
  }
  const activeEntry =
    settings.aiConfig.models.find((m) => m.id === settings.aiConfig.activeModelId && m.enabled)
    ?? settings.aiConfig.models.find((m) => m.provider === settings.aiConfig.activeProvider && m.enabled)
    ?? settings.aiConfig.models.find((m) => m.enabled)
    ?? null;

  if (!activeEntry) {
    return { usable: false, entry: null, reason: "No AI model configured — using local GSAP presets" };
  }

  const apiKey = secrets?.customModelKeys[activeEntry.id]
    || (activeEntry.provider === "openai" ? secrets?.openaiApiKey : activeEntry.provider === "anthropic" ? secrets?.anthropicApiKey : undefined);
  const baseUrl = (activeEntry.baseUrl || (activeEntry.provider === "ollama" ? settings.aiConfig.ollamaBaseUrl : "")).trim() || undefined;

  if (activeEntry.provider === "openai" && !apiKey) {
    return { usable: false, entry: activeEntry, reason: "OpenAI API key not configured — using local GSAP presets" };
  }
  if (activeEntry.provider === "anthropic" && !apiKey) {
    return { usable: false, entry: activeEntry, reason: "Anthropic API key not configured — using local GSAP presets" };
  }
  if (activeEntry.provider === "ollama" && !baseUrl) {
    return { usable: false, entry: activeEntry, reason: "Ollama base URL not configured — using local GSAP presets" };
  }
  if (activeEntry.provider === "custom" && !baseUrl) {
    return { usable: false, entry: activeEntry, reason: "Custom model endpoint URL not configured — using local GSAP presets" };
  }

  return { usable: true, entry: activeEntry, apiKey, baseUrl };
}

export async function GET(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const resolved = await resolveActiveUsableModel(principal.tenantId);
  return NextResponse.json({
    aiConfigured: resolved.usable,
    activeModelLabel: resolved.entry?.label ?? null,
    activeProvider: resolved.entry?.provider ?? null,
    activeModelId: resolved.entry?.modelId ?? null,
    fallbackReason: resolved.reason ?? null,
    presetCount: GSAP_ANIMATION_PRESETS.length
  });
}

function buildPresetResponse(params: {
  prompt: string;
  presetId?: string;
  targetSelector: string;
  controls: GsapGeneratorControls;
  fallbackReason?: string;
}) {
  const preset = (params.presetId ? GSAP_ANIMATION_PRESETS.find((p) => p.id === params.presetId) : undefined)
    ?? matchGsapPresetFromPrompt(params.prompt);
  const effectiveControls: GsapGeneratorControls = {
    ...params.controls,
    trigger: params.controls.trigger || preset.defaultTrigger
  };
  const js = injectGsapControls(preset.targetJsTemplate, params.targetSelector, effectiveControls);
  const usesScrollTrigger = effectiveControls.trigger === "scroll" || effectiveControls.trigger === "inView" || js.includes("scrollTrigger");
  const code = compileGsapCodeOutputs({
    name: preset.label,
    jsCode: js,
    targetSelector: params.targetSelector,
    usesScrollTrigger
  });

  return {
    source: "preset" as const,
    presetId: preset.id,
    name: preset.label,
    explanation: preset.explanation,
    trigger: effectiveControls.trigger,
    keyframes: preset.keyframes,
    js,
    code,
    fallbackReason: params.fallbackReason ?? null
  };
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(trimmed.slice(start, end + 1));
        return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const body = await request.json().catch(() => null) as {
    prompt?: string;
    refineInstruction?: string;
    presetId?: string;
    targetSelector?: string;
    targetDescription?: string;
    controls?: Partial<GsapGeneratorControls>;
    preferPresetOnly?: boolean;
  } | null;

  const basePrompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  const refine = typeof body?.refineInstruction === "string" ? body.refineInstruction.trim() : "";
  const combinedPrompt = [basePrompt, refine].filter(Boolean).join(". ").slice(0, 1500);
  if (!combinedPrompt && !body?.presetId) {
    return NextResponse.json({ error: "Describe an animation or pick a preset" }, { status: 400 });
  }

  const targetSelector = (typeof body?.targetSelector === "string" && body.targetSelector.trim())
    ? body.targetSelector.trim().slice(0, 240)
    : ".animated-element";

  const controls: GsapGeneratorControls = {
    ...DEFAULT_GSAP_CONTROLS,
    ...(body?.controls ?? {}),
    duration: Math.max(0.1, Math.min(10, Number(body?.controls?.duration ?? DEFAULT_GSAP_CONTROLS.duration))),
    delay: Math.max(0, Math.min(10, Number(body?.controls?.delay ?? DEFAULT_GSAP_CONTROLS.delay))),
    stagger: Math.max(0, Math.min(3, Number(body?.controls?.stagger ?? DEFAULT_GSAP_CONTROLS.stagger)))
  };

  if (body?.preferPresetOnly || (body?.presetId && !refine)) {
    return NextResponse.json(
      buildPresetResponse({
        prompt: combinedPrompt,
        presetId: body?.presetId,
        targetSelector,
        controls
      })
    );
  }

  const resolved = await resolveActiveUsableModel(principal.tenantId);
  if (!resolved.usable || !resolved.entry) {
    return NextResponse.json(
      buildPresetResponse({
        prompt: combinedPrompt,
        presetId: body?.presetId,
        targetSelector,
        controls,
        fallbackReason: resolved.reason
      })
    );
  }

  try {
    const adapter = createProviderFromConfig({
      provider: resolved.entry.provider,
      model: resolved.entry.modelId,
      baseUrl: resolved.baseUrl,
      apiFormat: resolved.entry.apiFormat,
      apiKey: resolved.apiKey,
      maxTokens: Math.min(resolved.entry.maxTokens, 2400)
    });

    const systemPrompt = `You are a GSAP 3 + ScrollTrigger motion engineer.
Return ONLY valid JSON with this exact shape:
{
  "name": "Short descriptive animation name (max 60 chars)",
  "explanation": "One-sentence summary of the animation",
  "trigger": "load" | "scroll" | "inView" | "hover" | "click",
  "keyframes": [
    { "offset": 0, "properties": { "opacity": 0, "transform": "translateY(32px)" } },
    { "offset": 1, "properties": { "opacity": 1, "transform": "translateY(0px)" } }
  ],
  "js": "Production-ready GSAP 3 JavaScript targeting the exact selector"
}
Rules:
- keyframes must have 2 to 5 entries with offset between 0 and 1 and valid CSS property/value pairs (opacity, transform, filter, clipPath, letterSpacing, backgroundColor, color).
- js must use gsap.from / gsap.to / gsap.fromTo / gsap.timeline targeting the provided selector. Never include <script> tags or external network calls.`;

    const userPrompt = `Target selector: ${targetSelector}
Target context: ${body?.targetDescription || "Selected VisualBliss page element"}
Controls: duration=${controls.duration}s, delay=${controls.delay}s, stagger=${controls.stagger}s, ease="${controls.ease}", repeat=${controls.repeat}, yoyo=${controls.yoyo}, trigger="${controls.trigger}"
Animation request: ${combinedPrompt}`;

    const completion = await adapter.complete(userPrompt, {
      system: systemPrompt,
      signal: AbortSignal.timeout(25_000)
    });

    const parsed = extractJsonObject(completion.text);
    const rawFrames = Array.isArray(parsed?.keyframes) ? parsed.keyframes : [];
    const validFrames: MotionKeyframe[] = [];
    for (const f of rawFrames) {
      const check = MotionKeyframeSchema.safeParse(f);
      if (check.success) validFrames.push(check.data);
    }

    if (!parsed || validFrames.length < 2) {
      return NextResponse.json(
        buildPresetResponse({
          prompt: combinedPrompt,
          targetSelector,
          controls,
          fallbackReason: `Model "${resolved.entry.label}" returned unstructured keyframes — applied matched local GSAP preset instead`
        })
      );
    }

    const validTriggers: MotionTrigger["type"][] = ["load", "scroll", "inView", "hover", "click"];
    const trigger: MotionTrigger["type"] = typeof parsed.trigger === "string" && validTriggers.includes(parsed.trigger as MotionTrigger["type"])
      ? (parsed.trigger as MotionTrigger["type"])
      : controls.trigger;

    const name = typeof parsed.name === "string" && parsed.name.trim()
      ? parsed.name.trim().slice(0, 80)
      : `AI: ${combinedPrompt.slice(0, 48)}`;
    const explanation = typeof parsed.explanation === "string" && parsed.explanation.trim()
      ? parsed.explanation.trim().slice(0, 240)
      : `Generated by ${resolved.entry.label}`;

    const js = typeof parsed.js === "string" && parsed.js.trim()
      ? parsed.js.trim().slice(0, 12_000)
      : injectGsapControls(matchGsapPresetFromPrompt(combinedPrompt).targetJsTemplate, targetSelector, { ...controls, trigger });

    const usesScrollTrigger = trigger === "scroll" || trigger === "inView" || js.includes("scrollTrigger");
    const code = compileGsapCodeOutputs({
      name,
      jsCode: js,
      targetSelector,
      usesScrollTrigger
    });

    return NextResponse.json({
      source: "ai" as const,
      modelUsed: `${resolved.entry.label} (${resolved.entry.modelId})`,
      presetId: "ai-generated",
      name,
      explanation,
      trigger,
      keyframes: validFrames.sort((a, b) => a.offset - b.offset),
      js,
      code,
      tokensUsed: completion.inputTokens + completion.outputTokens,
      fallbackReason: null
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "AI provider unavailable";
    return NextResponse.json(
      buildPresetResponse({
        prompt: combinedPrompt,
        presetId: body?.presetId,
        targetSelector,
        controls,
        fallbackReason: `${resolved.entry.label} unavailable (${reason}) — used local GSAP preset`
      })
    );
  }
}
