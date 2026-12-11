"use client";

import { useEffect, useRef, useState } from "react";

interface TooltipState {
  text: string;
  desc?: string;
  shortcut?: string;
  top: number;
  left: number;
  placement: "top" | "bottom";
}

/**
 * Global Fancy Tooltip Engine.
 * Automatically renders rich animated tooltips with optional descriptions & keyboard shortcut pills
 * for any element carrying `data-tip="..."` (plus optional `data-tip-desc` and `data-tip-shortcut`).
 * Supports both mouse hover and keyboard focus for full accessibility.
 */
export default function FancyTooltipLayer() {
  const [tip, setTip] = useState<TooltipState | null>(null);
  const showTimerRef = useRef<number | null>(null);
  const activeElRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const clearTimer = () => {
      if (showTimerRef.current !== null) {
        window.clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
    };

    const computeTip = (el: HTMLElement): TooltipState | null => {
      const text = el.getAttribute("data-tip")?.trim();
      if (!text) return null;
      const desc = el.getAttribute("data-tip-desc")?.trim() || undefined;
      const shortcut = el.getAttribute("data-tip-shortcut")?.trim() || undefined;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return null;

      const centerX = rect.left + rect.width / 2;
      const clampedLeft = Math.max(120, Math.min(window.innerWidth - 120, centerX));
      const preferBottom = rect.top < 84;
      return {
        text,
        desc,
        shortcut,
        left: clampedLeft,
        top: preferBottom ? rect.bottom + 10 : rect.top - 10,
        placement: preferBottom ? "bottom" : "top"
      };
    };

    const scheduleShow = (target: EventTarget | null, delayMs: number) => {
      const el = target instanceof Element ? target.closest<HTMLElement>("[data-tip]") : null;
      if (!el) return;
      if (activeElRef.current === el) return;
      clearTimer();
      activeElRef.current = el;
      showTimerRef.current = window.setTimeout(() => {
        if (activeElRef.current === el) {
          setTip(computeTip(el));
        }
      }, delayMs);
    };

    const hide = (target?: EventTarget | null) => {
      if (target instanceof Element && activeElRef.current) {
        const nextEl = target.closest<HTMLElement>("[data-tip]");
        if (nextEl === activeElRef.current) return;
      }
      clearTimer();
      activeElRef.current = null;
      setTip(null);
    };

    const onPointerOver = (e: PointerEvent) => scheduleShow(e.target, 160);
    const onPointerOut = (e: PointerEvent) => {
      if (!activeElRef.current) return;
      const rel = e.relatedTarget instanceof Element ? e.relatedTarget.closest<HTMLElement>("[data-tip]") : null;
      if (rel !== activeElRef.current) hide();
    };
    const onFocusIn = (e: FocusEvent) => scheduleShow(e.target, 100);
    const onFocusOut = () => hide();
    const onPointerDown = () => hide();
    const onScroll = () => hide();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };

    document.addEventListener("pointerover", onPointerOver, true);
    document.addEventListener("pointerout", onPointerOut, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      clearTimer();
      document.removeEventListener("pointerover", onPointerOver, true);
      document.removeEventListener("pointerout", onPointerOut, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  if (!tip) return null;

  return (
    <div
      className={`fancy-tooltip ${tip.placement}`}
      role="tooltip"
      style={{ top: `${tip.top}px`, left: `${tip.left}px` }}
    >
      <div className="fancy-tooltip-head">
        <strong>{tip.text}</strong>
        {tip.shortcut && <kbd>{tip.shortcut}</kbd>}
      </div>
      {tip.desc && <p>{tip.desc}</p>}
      <span className="fancy-tooltip-arrow" aria-hidden="true" />
    </div>
  );
}
