"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { EASING_PRESETS, evaluateTimelineAtTime } from "@visualbliss/motion";
import type { IRPatchOperation, MotionTimeline, MotionTrigger, WebsiteIR } from "@visualbliss/shared";

interface MotionStudioProps {
  website: WebsiteIR;
  selectedNodeId: string;
  onPatch(operation: IRPatchOperation): void;
}

export default function MotionStudio({ website, selectedNodeId, onPatch }: MotionStudioProps) {
  const timelines = website.motion.timelines;
  const [activeId, setActiveId] = useState<string>(timelines[0]?.id ?? "");
  const [playheadMs, setPlayheadMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [simulateReduced, setSimulateReduced] = useState(false);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);

  const activeTimeline = useMemo(
    () => timelines.find((t) => t.id === activeId) ?? timelines[0] ?? null,
    [timelines, activeId]
  );

  const maxDurationMs = useMemo(() => {
    if (!timelines.length) return 1000;
    return Math.max(1000, ...timelines.map((t) => t.delayMs + t.durationMs));
  }, [timelines]);

  useEffect(() => {
    if (!playing) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      return;
    }
    startTimeRef.current = performance.now() - playheadMs;
    const tick = (now: number) => {
      const elapsed = now - startTimeRef.current;
      if (elapsed >= maxDurationMs) {
        setPlayheadMs(maxDurationMs);
        setPlaying(false);
        return;
      }
      setPlayheadMs(Math.round(elapsed));
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [playing, maxDurationMs]);

  function addTimelineForSelected() {
    const id = `tl-${selectedNodeId}-${Date.now().toString(36)}`;
    const timeline: MotionTimeline = {
      id,
      name: `Animate ${selectedNodeId}`,
      targetNodeId: selectedNodeId,
      pageId: website.activePageId,
      trigger: { type: "scroll", start: "top 80%", end: "bottom 20%", once: true },
      durationMs: 700,
      delayMs: 0,
      easing: "power2.out",
      iterations: 1,
      keyframes: [
        { offset: 0, properties: { opacity: 0, transform: "translateY(24px)" } },
        { offset: 1, properties: { opacity: 1, transform: "translateY(0px)" } }
      ],
      reducedMotionBehavior: "instantEnd"
    };
    onPatch({ op: "upsertMotionTimeline", timeline });
    setActiveId(id);
  }

  function updateActive(patch: Partial<MotionTimeline>) {
    if (!activeTimeline) return;
    onPatch({ op: "upsertMotionTimeline", timeline: { ...activeTimeline, ...patch } });
  }

  function updateTrigger(triggerPatch: Partial<MotionTrigger>) {
    if (!activeTimeline) return;
    updateActive({ trigger: { ...activeTimeline.trigger, ...triggerPatch } });
  }

  const evalResult = activeTimeline
    ? evaluateTimelineAtTime(activeTimeline, playheadMs, { reducedMotion: simulateReduced })
    : null;

  return (
    <footer className="timeline motion-studio" aria-label="Motion Studio">
      <div className="motion-controls">
        <div className="motion-header-row">
          <strong>Motion Studio</strong>
          <button
            type="button"
            aria-label={playing ? "Pause timeline" : "Play timeline"}
            onClick={() => {
              if (playheadMs >= maxDurationMs) setPlayheadMs(0);
              setPlaying((p) => !p);
            }}
          >
            {playing ? "❚❚" : "▶"}
          </button>
          <button
            type="button"
            aria-label="Replay timeline"
            onClick={() => {
              setPlayheadMs(0);
              setPlaying(true);
            }}
          >
            ↺
          </button>
          <button type="button" onClick={addTimelineForSelected}>+ Track</button>
        </div>

        <label className="motion-scrub-label">
          <span>{playheadMs}ms / {maxDurationMs}ms</span>
          <input
            type="range"
            aria-label="Timeline playhead scrubber"
            min={0}
            max={maxDurationMs}
            step={10}
            value={playheadMs}
            onChange={(e) => {
              setPlaying(false);
              setPlayheadMs(Number(e.target.value));
            }}
          />
        </label>

        <div className="motion-policy-row">
          <select
            aria-label="Reduced motion policy"
            value={website.motion.reducedMotionPolicy}
            onChange={(e) => onPatch({ op: "setReducedMotionPolicy", policy: e.target.value as "respect" | "simplify" | "disable" })}
          >
            <option value="respect">Reduced motion: Respect</option>
            <option value="simplify">Reduced motion: Simplify</option>
            <option value="disable">Reduced motion: Disable</option>
          </select>
          <label className="motion-checkbox">
            <input type="checkbox" checked={simulateReduced} onChange={(e) => setSimulateReduced(e.target.checked)} />
            <span>Test reduced</span>
          </label>
        </div>
      </div>

      <div className="motion-tracks-area">
        <div className="tracks">
          {timelines.map((tl) => {
            const leftPct = Math.min(95, (tl.delayMs / maxDurationMs) * 100);
            const widthPct = Math.max(4, Math.min(100 - leftPct, (tl.durationMs / maxDurationMs) * 100));
            return (
              <div
                key={tl.id}
                className={`track ${tl.id === activeTimeline?.id ? "selected" : ""}`}
                onClick={() => setActiveId(tl.id)}
              >
                <span style={{ left: `${leftPct}%`, width: `${widthPct}%` }}>
                  {tl.name} ({tl.trigger.type} · {tl.easing})
                </span>
              </div>
            );
          })}
          {timelines.length === 0 && <p className="motion-empty">No motion tracks yet. Select a node and click + Track.</p>}
        </div>

        {activeTimeline && (
          <div className="motion-props-bar" aria-label="Selected timeline settings">
            <select
              aria-label="Timeline trigger"
              value={activeTimeline.trigger.type}
              onChange={(e) => updateTrigger({ type: e.target.value as MotionTrigger["type"] })}
            >
              <option value="load">On Load</option>
              <option value="scroll">ScrollTrigger</option>
              <option value="inView">In View</option>
              <option value="hover">Hover</option>
              <option value="click">Click</option>
            </select>
            <select
              aria-label="Timeline easing"
              value={activeTimeline.easing}
              onChange={(e) => updateActive({ easing: e.target.value })}
            >
              {EASING_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>{preset.label}</option>
              ))}
            </select>
            <input
              type="number"
              aria-label="Duration ms"
              min={50}
              max={10000}
              step={50}
              value={activeTimeline.durationMs}
              onChange={(e) => updateActive({ durationMs: Math.max(50, Number(e.target.value)) })}
            />
            <span className="motion-preview-readout" aria-live="polite">
              {evalResult ? Object.entries(evalResult.style).map(([k, v]) => `${k}:${v}`).join(" ") : ""}
            </span>
            <button
              type="button"
              aria-label="Delete timeline"
              onClick={() => onPatch({ op: "deleteMotionTimeline", timelineId: activeTimeline.id })}
            >
              Delete
            </button>
          </div>
        )}
      </div>
    </footer>
  );
}
