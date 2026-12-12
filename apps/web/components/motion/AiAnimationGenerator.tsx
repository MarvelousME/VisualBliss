"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_GSAP_CONTROLS,
  GSAP_ANIMATION_PRESETS,
  GSAP_EASE_OPTIONS,
  buildMotionTimelinesForMapping,
  compileGsapCodeOutputs,
  easingToCss,
  injectGsapControls,
  matchGsapPresetFromPrompt,
  type CompiledGsapCodeBundle,
  type GsapAnimationPreset,
  type GsapGeneratorControls
} from "@visualbliss/motion";
import {
  collectAllNodes,
  getActivePage,
  type IRPatchOperation,
  type MotionKeyframe,
  type MotionTimeline,
  type WebsiteIR,
  type WebsiteNode
} from "@visualbliss/shared";
import { useNotifications } from "../ui/NotificationProvider";

export interface AiAnimationGeneratorProps {
  website: WebsiteIR;
  selectedNode: WebsiteNode;
  multiSelectedIds: string[];
  onMultiSelectedChange(ids: string[]): void;
  onPatch(operation: IRPatchOperation): void;
  onClose(): void;
}

interface GeneratedAnimationState {
  source: "ai" | "preset";
  modelUsed?: string | null;
  presetId: string;
  name: string;
  explanation: string;
  keyframes: MotionKeyframe[];
  rawJsTemplate?: string;
  js: string;
  code: CompiledGsapCodeBundle;
  fallbackReason?: string | null;
}

function extractNodeClasses(nodes: WebsiteNode[]): string[] {
  const set = new Set<string>();
  for (const n of nodes) {
    const cls = typeof n.props.className === "string" ? n.props.className : "";
    for (const token of cls.split(/\s+/)) {
      const clean = token.trim();
      if (clean && /^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(clean)) set.add(clean);
    }
  }
  return [...set].sort();
}

export function getTimelinesForNode(timelines: MotionTimeline[], node: WebsiteNode | null): MotionTimeline[] {
  if (!node) return [];
  const nodeClasses = typeof node.props.className === "string"
    ? node.props.className.split(/\s+/).map((s) => s.trim()).filter(Boolean)
    : [];
  return timelines.filter((tl) => {
    if (tl.targetNodeId === node.id) return true;
    if (tl.targetClass && nodeClasses.includes(tl.targetClass.replace(/^\.+/, ""))) return true;
    if (tl.targetSelector && (
      tl.targetSelector.includes(`[data-vb-id="${node.id}"]`)
      || tl.targetSelector.includes(`#${node.id}`)
      || nodeClasses.some((c) => tl.targetSelector?.includes(`.${c}`))
    )) {
      return true;
    }
    return false;
  });
}

export default function AiAnimationGenerator({
  website,
  selectedNode,
  multiSelectedIds,
  onMultiSelectedChange,
  onPatch,
  onClose
}: AiAnimationGeneratorProps) {
  const { notify } = useNotifications();
  const activePage = useMemo(() => getActivePage(website), [website]);
  const pageElements = useMemo(() => collectAllNodes(activePage.root), [activePage]);
  const discoveredClasses = useMemo(() => extractNodeClasses(pageElements), [pageElements]);

  // AI provider status (checked from configured Admin models; presets always work even if false)
  const [aiStatus, setAiStatus] = useState<{
    loaded: boolean;
    aiConfigured: boolean;
    activeModelLabel: string | null;
    fallbackReason: string | null;
  }>({ loaded: false, aiConfigured: false, activeModelLabel: null, fallbackReason: null });

  // Target mapping mode: single element, multiple elements, CSS class, or custom selector
  const [targetMode, setTargetMode] = useState<"element" | "elements" | "class" | "selector">(
    multiSelectedIds.length > 1 ? "elements" : "element"
  );
  const [targetClassInput, setTargetClassInput] = useState(() => {
    const cls = typeof selectedNode.props.className === "string" ? selectedNode.props.className.trim().split(/\s+/)[0] : "";
    return cls || discoveredClasses[0] || "animated-item";
  });
  const [targetSelectorInput, setTargetSelectorInput] = useState(`[data-vb-id="${selectedNode.id}"]`);

  // Prompt, refine, preset & fine-tune controls (imported locally from GSAPify architecture)
  const [prompt, setPrompt] = useState(GSAP_ANIMATION_PRESETS[0].prompt);
  const [refineText, setRefineText] = useState("");
  const [selectedPresetId, setSelectedPresetId] = useState<string>(GSAP_ANIMATION_PRESETS[0].id);
  const [controls, setControls] = useState<GsapGeneratorControls>({ ...DEFAULT_GSAP_CONTROLS });
  const [loading, setLoading] = useState(false);
  const [activeCodeTab, setActiveCodeTab] = useState<"vanilla" | "react" | "fullHtml">("vanilla");
  const [history, setHistory] = useState<Array<{ prompt: string; name: string; source: "ai" | "preset" }>>([]);

  // Live preview ref for WAAPI instant playback
  const previewBoxRef = useRef<HTMLDivElement | null>(null);
  const [replayNonce, setReplayNonce] = useState(0);

  // Compute effective target selector string based on mapping mode
  const effectiveTargetIds = useMemo(() => {
    if (targetMode === "elements") {
      return multiSelectedIds.length > 0 ? multiSelectedIds : [selectedNode.id];
    }
    return [selectedNode.id];
  }, [targetMode, multiSelectedIds, selectedNode.id]);

  const effectiveTargetSelector = useMemo(() => {
    if (targetMode === "class") {
      const clean = targetClassInput.trim().replace(/^\.+/, "");
      return clean ? `.${clean}` : ".animated-item";
    }
    if (targetMode === "selector") {
      return targetSelectorInput.trim() || `[data-vb-id="${selectedNode.id}"]`;
    }
    if (targetMode === "elements" && effectiveTargetIds.length > 1) {
      return effectiveTargetIds.map((id) => `[data-vb-id="${id}"]`).join(", ");
    }
    return `[data-vb-id="${selectedNode.id}"]`;
  }, [targetMode, targetClassInput, targetSelectorInput, effectiveTargetIds, selectedNode.id]);

  // Initialize immediately with the default local preset (works even with ZERO AI models configured!)
  const [generated, setGenerated] = useState<GeneratedAnimationState>(() => {
    const preset = GSAP_ANIMATION_PRESETS[0];
    const initialSelector = `[data-vb-id="${selectedNode.id}"]`;
    const js = injectGsapControls(preset.targetJsTemplate, initialSelector, DEFAULT_GSAP_CONTROLS);
    return {
      source: "preset",
      presetId: preset.id,
      name: preset.label,
      explanation: preset.explanation,
      keyframes: preset.keyframes,
      rawJsTemplate: preset.targetJsTemplate,
      js,
      code: compileGsapCodeOutputs({
        name: preset.label,
        jsCode: js,
        targetSelector: initialSelector,
        usesScrollTrigger: false
      })
    };
  });

  useEffect(() => {
    let mounted = true;
    void fetch("/api/ai/animations")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!mounted || !data) return;
        setAiStatus({
          loaded: true,
          aiConfigured: Boolean(data.aiConfigured),
          activeModelLabel: data.activeModelLabel ?? null,
          fallbackReason: data.fallbackReason ?? null
        });
      })
      .catch(() => null);
    return () => { mounted = false; };
  }, []);

  // Recompile live GSAP code whenever fine-tune controls or target selector change for presets
  useEffect(() => {
    setGenerated((prev) => {
      if (!prev.rawJsTemplate) return prev;
      const js = injectGsapControls(prev.rawJsTemplate, effectiveTargetSelector, controls);
      const usesScrollTrigger = controls.trigger === "scroll" || controls.trigger === "inView" || js.includes("scrollTrigger");
      return {
        ...prev,
        js,
        code: compileGsapCodeOutputs({
          name: prev.name,
          jsCode: js,
          targetSelector: effectiveTargetSelector,
          usesScrollTrigger
        })
      };
    });
  }, [controls, effectiveTargetSelector]);

  // Replay live animation inside the preview box whenever keyframes, controls, or replayNonce changes
  useEffect(() => {
    const el = previewBoxRef.current;
    if (!el || typeof el.animate !== "function") return;
    try {
      for (const anim of el.getAnimations()) anim.cancel();
      const frames = generated.keyframes.map((kf) => ({
        offset: kf.offset,
        ...Object.fromEntries(Object.entries(kf.properties).map(([k, v]) => [k, String(v)]))
      }));
      el.animate(frames as Keyframe[], {
        duration: Math.max(150, Math.round(controls.duration * 1000)),
        delay: Math.round(controls.delay * 1000),
        easing: easingToCss(controls.ease),
        iterations: controls.repeat ? Infinity : 1,
        direction: controls.yoyo ? "alternate" : "normal",
        fill: "both"
      });
    } catch {
      // Ignore unsupported CSS property in headless preview
    }
  }, [generated.keyframes, controls, replayNonce]);

  function applyLocalPreset(preset: GsapAnimationPreset) {
    setSelectedPresetId(preset.id);
    setPrompt(preset.prompt);
    const nextControls: GsapGeneratorControls = {
      ...controls,
      trigger: preset.defaultTrigger,
      repeat: Boolean(preset.defaultRepeat),
      yoyo: Boolean(preset.defaultYoyo)
    };
    setControls(nextControls);
    const js = injectGsapControls(preset.targetJsTemplate, effectiveTargetSelector, nextControls);
    const usesScrollTrigger = nextControls.trigger === "scroll" || nextControls.trigger === "inView" || js.includes("scrollTrigger");
    setGenerated({
      source: "preset",
      presetId: preset.id,
      name: preset.label,
      explanation: preset.explanation,
      keyframes: preset.keyframes,
      rawJsTemplate: preset.targetJsTemplate,
      js,
      code: compileGsapCodeOutputs({
        name: preset.label,
        jsCode: js,
        targetSelector: effectiveTargetSelector,
        usesScrollTrigger
      }),
      fallbackReason: null
    });
    setReplayNonce((n) => n + 1);
  }

  async function runGeneration(isRefine = false, preferPresetOnly = false) {
    const activePrompt = prompt.trim();
    if (!activePrompt) {
      notify({ title: "Enter an animation description or click a preset", severity: "warning" });
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/ai/animations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          prompt: activePrompt,
          refineInstruction: isRefine ? refineText.trim() : undefined,
          targetSelector: effectiveTargetSelector,
          targetDescription: `${selectedNode.tagName || selectedNode.type} (#${selectedNode.id})`,
          controls,
          preferPresetOnly
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) throw new Error(data?.error ?? "Animation generation failed");

      const matchedPreset = GSAP_ANIMATION_PRESETS.find((p) => p.id === data.presetId);
      setGenerated({
        source: data.source === "ai" ? "ai" : "preset",
        modelUsed: data.modelUsed ?? null,
        presetId: data.presetId ?? "custom",
        name: data.name,
        explanation: data.explanation,
        keyframes: data.keyframes,
        rawJsTemplate: data.source === "preset" ? matchedPreset?.targetJsTemplate : undefined,
        js: data.js,
        code: data.code,
        fallbackReason: data.fallbackReason ?? null
      });
      if (data.trigger) {
        setControls((prev) => ({ ...prev, trigger: data.trigger }));
      }
      setHistory((prev) => [{ prompt: isRefine && refineText.trim() ? `${activePrompt} · ${refineText.trim()}` : activePrompt, name: data.name, source: data.source }, ...prev].slice(0, 8));
      if (isRefine) setRefineText("");
      setReplayNonce((n) => n + 1);

      notify({
        title: data.source === "ai" ? `AI generated "${data.name}"` : `Applied local preset "${data.name}"`,
        message: data.source === "ai"
          ? `Powered by ${data.modelUsed}`
          : (data.fallbackReason || "Generated locally using GSAP presets (no external API required)."),
        severity: "success"
      });
    } catch (err) {
      // Deterministic client-side fallback so presets NEVER fail even offline
      const preset = matchGsapPresetFromPrompt(activePrompt);
      applyLocalPreset(preset);
      notify({
        title: `Loaded local preset "${preset.label}"`,
        message: err instanceof Error ? err.message : "Switched to built-in local GSAP preset engine.",
        severity: "info"
      });
    } finally {
      setLoading(false);
    }
  }

  function linkAnimationToTarget() {
    const timelines = buildMotionTimelinesForMapping({
      name: generated.name,
      presetId: generated.presetId,
      pageId: activePage.id,
      targetMode,
      targetNodeIds: effectiveTargetIds,
      targetSelector: effectiveTargetSelector,
      targetClass: targetMode === "class" ? targetClassInput : undefined,
      controls,
      keyframes: generated.keyframes,
      generatedCode: generated.code.vanilla
    });

    for (const tl of timelines) {
      onPatch({ op: "upsertMotionTimeline", timeline: tl });
    }

    const targetDesc = targetMode === "elements"
      ? `${effectiveTargetIds.length} selected elements`
      : effectiveTargetSelector;

    notify({
      title: `Linked "${generated.name}"`,
      message: `Mapped ${timelines.length} GSAP animation timeline(s) to ${targetDesc}. You can map additional animations onto the same target anytime.`,
      severity: "success"
    });
  }

  function toggleMultiElement(nodeId: string) {
    const current = multiSelectedIds.length > 0 ? multiSelectedIds : [selectedNode.id];
    const next = current.includes(nodeId)
      ? current.filter((id) => id !== nodeId)
      : [...current, nodeId];
    onMultiSelectedChange(next.length > 0 ? next : [selectedNode.id]);
  }

  async function copyActiveCode() {
    const text = generated.code[activeCodeTab];
    await navigator.clipboard.writeText(text).catch(() => null);
    notify({ title: "GSAP code copied", message: `Copied ${activeCodeTab} code for ${effectiveTargetSelector}.`, severity: "success" });
  }

  function downloadHtmlSnippet() {
    const blob = new Blob([generated.code.fullHtml], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${generated.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "gsap-animation"}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const mappedTimelines = useMemo(() => {
    return website.motion.timelines.filter((tl) => {
      if (targetMode === "class") {
        const clean = targetClassInput.trim().replace(/^\.+/, "");
        return Boolean(clean && (tl.targetClass === clean || tl.targetSelector === `.${clean}`));
      }
      if (targetMode === "selector") {
        return tl.targetSelector === effectiveTargetSelector;
      }
      return effectiveTargetIds.includes(tl.targetNodeId) || tl.targetSelector === effectiveTargetSelector;
    });
  }, [website.motion.timelines, targetMode, targetClassInput, effectiveTargetSelector, effectiveTargetIds]);

  return (
    <div className="studio-modal-backdrop" role="dialog" aria-label="AI Animation Generator">
      <div className="studio-modal anim-gen-modal">
        <div className="studio-modal-header">
          <div>
            <strong>✦ AI Animation Generator — Local GSAP Engine</strong>
            <small className="admin-subtitle">
              {aiStatus.aiConfigured
                ? `AI Model Active: ${aiStatus.activeModelLabel} · Local GSAP presets always available offline`
                : `Running on Built-In Local GSAP Presets (${GSAP_ANIMATION_PRESETS.length} presets ready · configure any AI model in Admin & Settings for custom AI generation)`}
            </small>
          </div>
          <button type="button" onClick={onClose} aria-label="Close AI Animation Generator">×</button>
        </div>

        {/* Target Mapping Bar — Single Element, Multiple Elements, CSS Class, or CSS Selector */}
        <div className="anim-target-bar">
          <div className="anim-target-modes" role="tablist" aria-label="Animation target mapping mode">
            {(
              [
                ["element", `Selected (#${selectedNode.id})`],
                ["elements", `Multiple Elements (${effectiveTargetIds.length})`],
                ["class", "CSS Class (.class)"],
                ["selector", "CSS Selector"]
              ] as const
            ).map(([modeId, label]) => (
              <button
                key={modeId}
                type="button"
                role="tab"
                aria-selected={targetMode === modeId}
                className={targetMode === modeId ? "active" : ""}
                onClick={() => setTargetMode(modeId)}
              >
                {label}
              </button>
            ))}
          </div>

          {targetMode === "elements" && (
            <div className="anim-multi-elements-list" aria-label="Select multiple elements to animate">
              {pageElements.map((el) => {
                const checked = effectiveTargetIds.includes(el.id);
                return (
                  <label key={el.id} className={`anim-el-check ${checked ? "checked" : ""}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMultiElement(el.id)}
                    />
                    <span>{el.name || el.type} <code>#{el.id}</code></span>
                  </label>
                );
              })}
            </div>
          )}

          {targetMode === "class" && (
            <div className="anim-selector-row">
              <input
                aria-label="Target CSS class"
                placeholder="e.g. hero-card or btn-primary"
                value={targetClassInput}
                onChange={(e) => setTargetClassInput(e.target.value)}
              />
              {discoveredClasses.length > 0 && (
                <select
                  aria-label="Pick existing page class"
                  value=""
                  onChange={(e) => { if (e.target.value) setTargetClassInput(e.target.value); }}
                >
                  <option value="">Pick page class...</option>
                  {discoveredClasses.map((c) => <option key={c} value={c}>.{c}</option>)}
                </select>
              )}
            </div>
          )}

          {targetMode === "selector" && (
            <div className="anim-selector-row">
              <input
                aria-label="Target CSS selector"
                placeholder="e.g. section h1, .hero-card, [data-animate]"
                value={targetSelectorInput}
                onChange={(e) => setTargetSelectorInput(e.target.value)}
              />
            </div>
          )}

          <div className="anim-target-readout">
            <span>Target Selector: <code>{effectiveTargetSelector}</code></span>
            <span>Mapped Animations on Target: <strong>{mappedTimelines.length}</strong></span>
          </div>
        </div>

        {/* Split GSAPify-style Workspace: Left (Prompt + Presets + Controls) | Right (Live Preview + Code + Mapped List) */}
        <div className="anim-gen-grid">
          <div className="anim-gen-left">
            <label className="anim-field-label">
              DESCRIBE YOUR ANIMATION
              <textarea
                aria-label="Describe your GSAP animation"
                rows={3}
                placeholder="e.g. Stagger cards in from below with elastic bounce on scroll..."
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
            </label>

            <div className="anim-gen-btn-row">
              <button
                type="button"
                className="publish"
                disabled={loading}
                onClick={() => void runGeneration(false, false)}
              >
                {loading ? "Generating..." : aiStatus.aiConfigured ? "✦ Generate with AI" : "⚡ Generate (Local Presets)"}
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void runGeneration(false, true)}
              >
                Instant Preset Match
              </button>
            </div>

            <div className="anim-refine-row">
              <input
                aria-label="Refine animation instruction"
                placeholder="Refine it... (e.g. make it bouncier, add scroll trigger)"
                value={refineText}
                onChange={(e) => setRefineText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && refineText.trim()) void runGeneration(true, false); }}
              />
              <button type="button" disabled={loading || !refineText.trim()} onClick={() => void runGeneration(true, false)}>
                Refine
              </button>
            </div>

            <div className="anim-section-title">LOCAL GSAP PRESETS ({GSAP_ANIMATION_PRESETS.length} — ALWAYS AVAILABLE)</div>
            <div className="anim-preset-chips">
              {GSAP_ANIMATION_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`anim-preset-chip ${selectedPresetId === p.id ? "active" : ""}`}
                  onClick={() => applyLocalPreset(p)}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="anim-section-title">FINE-TUNE CONTROLS</div>
            <div className="anim-controls-card">
              <label>
                TRIGGER
                <select
                  aria-label="Animation trigger"
                  value={controls.trigger}
                  onChange={(e) => setControls({ ...controls, trigger: e.target.value as GsapGeneratorControls["trigger"] })}
                >
                  <option value="load">On Load</option>
                  <option value="scroll">ScrollTrigger (Scroll)</option>
                  <option value="inView">In View (Reveal)</option>
                  <option value="hover">On Hover</option>
                  <option value="click">On Click</option>
                </select>
              </label>
              <div className="anim-sliders-grid">
                <label>
                  DURATION ({controls.duration.toFixed(1)}s)
                  <input type="range" min={0.1} max={5} step={0.1} value={controls.duration} onChange={(e) => setControls({ ...controls, duration: Number(e.target.value) })} />
                </label>
                <label>
                  DELAY ({controls.delay.toFixed(1)}s)
                  <input type="range" min={0} max={3} step={0.1} value={controls.delay} onChange={(e) => setControls({ ...controls, delay: Number(e.target.value) })} />
                </label>
                <label>
                  STAGGER ({controls.stagger.toFixed(2)}s)
                  <input type="range" min={0} max={1} step={0.02} value={controls.stagger} onChange={(e) => setControls({ ...controls, stagger: Number(e.target.value) })} />
                </label>
              </div>

              <div className="anim-ease-grid" aria-label="GSAP Easing options">
                {GSAP_EASE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={controls.ease === opt.id ? "active" : ""}
                    onClick={() => setControls({ ...controls, ease: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="anim-toggles-row">
                <label className="admin-inline-check">
                  <input type="checkbox" checked={controls.repeat} onChange={(e) => setControls({ ...controls, repeat: e.target.checked })} />
                  <span>Repeat Loop</span>
                </label>
                <label className="admin-inline-check">
                  <input type="checkbox" checked={controls.yoyo} onChange={(e) => setControls({ ...controls, yoyo: e.target.checked })} />
                  <span>Yoyo</span>
                </label>
                {(controls.trigger === "scroll" || controls.trigger === "inView") && (
                  <label className="admin-inline-check">
                    <input type="checkbox" checked={Boolean(controls.scrub)} onChange={(e) => setControls({ ...controls, scrub: e.target.checked })} />
                    <span>Scroll Scrub</span>
                  </label>
                )}
              </div>
            </div>
          </div>

          <div className="anim-gen-right">
            <div className="anim-preview-stage">
              <div className="anim-preview-head">
                <div>
                  <strong>{generated.name}</strong>
                  <span className={`admin-pill ${generated.source === "ai" ? "ok" : ""}`}>
                    {generated.source === "ai" ? `AI · ${generated.modelUsed}` : "Local GSAP Preset"}
                  </span>
                </div>
                <button type="button" onClick={() => setReplayNonce((n) => n + 1)}>↻ Replay</button>
              </div>
              <div className="anim-preview-canvas">
                <div ref={previewBoxRef} className="anim-preview-target">
                  <span>&lt;{selectedNode.tagName || selectedNode.type}&gt;</span>
                  <strong>{typeof selectedNode.props.text === "string" && selectedNode.props.text ? selectedNode.props.text.slice(0, 42) : (selectedNode.name || `#${selectedNode.id}`)}</strong>
                  <small>{effectiveTargetSelector}</small>
                </div>
              </div>
              <p className="anim-explanation">{generated.explanation}</p>
            </div>

            <div className="anim-link-cta-bar">
              <button
                type="button"
                className="publish"
                onClick={linkAnimationToTarget}
              >
                ＋ Link Animation to Target ({targetMode === "elements" ? `${effectiveTargetIds.length} elements` : effectiveTargetSelector})
              </button>
            </div>

            {/* Mapped Animations on Current Target — supports stacking multiple animations per element/selector/class! */}
            <div className="anim-mapped-panel">
              <div className="anim-section-title">
                LINKED ANIMATIONS ON THIS TARGET ({mappedTimelines.length}) — STACK MULTIPLE ANIMATIONS
              </div>
              {mappedTimelines.length === 0 ? (
                <p className="admin-muted" style={{ margin: 0 }}>
                  No animations linked to this target yet. Click <strong>＋ Link Animation to Target</strong> above — you can link multiple animations (e.g. Load Reveal + Hover Scale + Float Idle).
                </p>
              ) : (
                <div className="anim-mapped-list">
                  {mappedTimelines.map((tl) => (
                    <div key={tl.id} className="anim-mapped-row">
                      <div>
                        <strong>{tl.name}</strong>
                        <small className="admin-muted">
                          {tl.trigger.type} · {tl.durationMs}ms · {tl.easing} · target: <code>{tl.targetSelector || `#${tl.targetNodeId}`}</code>
                        </small>
                      </div>
                      <button
                        type="button"
                        aria-label={`Unlink ${tl.name}`}
                        onClick={() => {
                          onPatch({ op: "deleteMotionTimeline", timelineId: tl.id });
                          notify({ title: "Unlinked animation", message: `Removed "${tl.name}" from target.`, severity: "warning" });
                        }}
                      >
                        Unlink ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Generated Code Tabs: Vanilla GSAP | React (@gsap/react) | Full HTML */}
            <div className="anim-code-panel">
              <div className="anim-code-header">
                <div className="anim-code-tabs">
                  {(
                    [
                      ["vanilla", "Vanilla GSAP"],
                      ["react", "React (@gsap/react)"],
                      ["fullHtml", "Full HTML"]
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={activeCodeTab === id ? "active" : ""}
                      onClick={() => setActiveCodeTab(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="anim-code-actions">
                  <button type="button" onClick={() => void copyActiveCode()}>Copy</button>
                  <button type="button" onClick={downloadHtmlSnippet}>Download HTML</button>
                </div>
              </div>
              <pre className="anim-code-pre"><code>{generated.code[activeCodeTab]}</code></pre>
            </div>

            {history.length > 0 && (
              <div className="anim-history-strip">
                <small className="admin-muted">Recent: </small>
                {history.slice(0, 4).map((h, i) => (
                  <button key={`${h.name}-${i}`} type="button" className="anim-history-pill" onClick={() => setPrompt(h.prompt)}>
                    {h.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
