"use client";

import { useEffect, useMemo, useState } from "react";
import {
  INITIAL_TOUR_STEPS,
  searchFeatureGuides,
  type FeatureGuideFlow,
  type GuideStep
} from "./feature-guide";

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface StudioTourOverlayProps {
  activeSteps: GuideStep[] | null;
  tourTitle: string;
  isAdmin: boolean;
  finderOpen: boolean;
  onCloseFinder(): void;
  onLaunchSteps(steps: GuideStep[], title: string): void;
  onCancelTour(): void;
  onFinishTour(): void;
  onEnsurePanel(panel: "left" | "right"): void;
}

export default function StudioTourOverlay({
  activeSteps,
  tourTitle,
  isAdmin,
  finderOpen,
  onCloseFinder,
  onLaunchSteps,
  onCancelTour,
  onFinishTour,
  onEnsurePanel
}: StudioTourOverlayProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<SpotlightRect | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    setStepIndex(0);
  }, [activeSteps]);

  const currentStep = activeSteps?.[stepIndex] ?? null;

  useEffect(() => {
    if (!currentStep) {
      setRect(null);
      return;
    }

    if (currentStep.ensureVisible) {
      onEnsurePanel(currentStep.ensureVisible);
    }

    const measure = () => {
      const el = document.querySelector<HTMLElement>(currentStep.selector);
      if (!el) {
        setRect(null);
        return;
      }
      el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
      const box = el.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) {
        setRect(null);
        return;
      }
      const pad = 6;
      setRect({
        top: Math.max(4, box.top - pad),
        left: Math.max(4, box.left - pad),
        width: box.width + pad * 2,
        height: box.height + pad * 2
      });
    };

    const timer = window.setTimeout(measure, 80);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [currentStep, onEnsurePanel]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (activeSteps) onCancelTour();
        else if (finderOpen) onCloseFinder();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeSteps, finderOpen, onCancelTour, onCloseFinder]);

  const matches = useMemo(() => searchFeatureGuides(query, isAdmin), [query, isAdmin]);

  function startFlow(flow: FeatureGuideFlow) {
    setQuery("");
    onCloseFinder();
    onLaunchSteps(flow.steps, flow.steps.length > 1 ? `Sequential Guide: ${flow.title}` : `Feature Highlight: ${flow.title}`);
  }

  function startFullTour() {
    setQuery("");
    onCloseFinder();
    onLaunchSteps(INITIAL_TOUR_STEPS, "VisualBliss Studio Guided Tour");
  }

  function computeCardStyle(): React.CSSProperties {
    if (!rect || typeof window === "undefined") {
      return { top: "50%", left: "50%", transform: "translate(-50%, -50%)" };
    }
    const cardW = 360;
    const cardH = 220;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Prefer right of spotlight, then below, then left, then above
    if (rect.left + rect.width + cardW + 24 < vw) {
      return {
        top: Math.max(16, Math.min(vh - cardH - 16, rect.top)),
        left: rect.left + rect.width + 14
      };
    }
    if (rect.top + rect.height + cardH + 24 < vh) {
      return {
        top: rect.top + rect.height + 14,
        left: Math.max(16, Math.min(vw - cardW - 16, rect.left))
      };
    }
    if (rect.left - cardW - 24 > 0) {
      return {
        top: Math.max(16, Math.min(vh - cardH - 16, rect.top)),
        left: rect.left - cardW - 14
      };
    }
    return {
      top: Math.max(16, rect.top - cardH - 14),
      left: Math.max(16, Math.min(vw - cardW - 16, rect.left))
    };
  }

  return (
    <>
      {finderOpen && (
        <div className="studio-modal-backdrop" role="dialog" aria-label="Feature Finder & Studio Tour">
          <div className="studio-modal tour-finder-modal">
            <div className="studio-modal-header">
              <div>
                <strong>Guided Tour & Feature Finder</strong>
                <small className="admin-subtitle">
                  Ask where any feature is to highlight it (or walk through multi-step workflows sequentially).
                </small>
              </div>
              <button type="button" onClick={onCloseFinder} aria-label="Close feature finder">×</button>
            </div>

            <div className="tour-finder-search-row">
              <input
                autoFocus
                aria-label="Ask where a feature is"
                placeholder='Ask e.g. "where is import url?", "where is puck?", "user management", "full page", "animations"...'
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && matches.length > 0) {
                    startFlow(matches[0]);
                  }
                }}
              />
              <button type="button" className="publish" onClick={startFullTour}>
                Launch Full Tour
              </button>
            </div>

            <div className="tour-finder-results" role="list" aria-label="Matching features">
              {matches.length === 0 ? (
                <p className="admin-muted">
                  No exact match for &ldquo;{query}&rdquo;. Try keywords like &ldquo;import url&rdquo;, &ldquo;puck&rdquo;, &ldquo;full page&rdquo;, &ldquo;assets&rdquo;, &ldquo;export&rdquo;, &ldquo;motion&rdquo;, or &ldquo;admin&rdquo;.
                </p>
              ) : (
                matches.map((flow) => (
                  <button
                    key={flow.id}
                    type="button"
                    role="listitem"
                    className="tour-finder-item"
                    onClick={() => startFlow(flow)}
                  >
                    <div>
                      <strong>{flow.title}</strong>
                      <small>{flow.steps[0]?.description}</small>
                    </div>
                    <span className="tour-step-pill">
                      {flow.steps.length > 1 ? `${flow.steps.length} steps →` : "Highlight →"}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {activeSteps && currentStep && (
        <div className="tour-overlay-layer" role="dialog" aria-label={tourTitle} aria-modal="false">
          {rect ? (
            <div
              className="tour-spotlight-box"
              style={{
                top: `${rect.top}px`,
                left: `${rect.left}px`,
                width: `${rect.width}px`,
                height: `${rect.height}px`
              }}
              aria-hidden="true"
            />
          ) : (
            <div className="tour-backdrop-dim" aria-hidden="true" />
          )}

          <div className="tour-popover-card" style={computeCardStyle()}>
            <div className="tour-popover-head">
              <span className="tour-badge">
                {tourTitle} · Step {stepIndex + 1} of {activeSteps.length}
              </span>
              <button type="button" className="tour-close-x" onClick={onCancelTour} aria-label="Cancel tour">×</button>
            </div>

            <h4>{currentStep.title}</h4>
            <p>{currentStep.description}</p>
            {currentStep.actionHint && <p className="tour-hint">{currentStep.actionHint}</p>}

            <div className="tour-progress-dots" aria-hidden="true">
              {activeSteps.map((s, idx) => (
                <span key={s.id} className={idx === stepIndex ? "active" : idx < stepIndex ? "done" : ""} />
              ))}
            </div>

            <div className="tour-popover-actions">
              <button type="button" className="tour-cancel-btn" onClick={onCancelTour}>
                Cancel tour
              </button>
              <div className="tour-nav-btns">
                {stepIndex > 0 && (
                  <button type="button" onClick={() => setStepIndex((i) => Math.max(0, i - 1))}>
                    Back
                  </button>
                )}
                {stepIndex < activeSteps.length - 1 ? (
                  <button
                    type="button"
                    className="publish"
                    onClick={() => setStepIndex((i) => Math.min(activeSteps.length - 1, i + 1))}
                  >
                    Next ({stepIndex + 2}/{activeSteps.length}) →
                  </button>
                ) : (
                  <button type="button" className="publish" onClick={onFinishTour}>
                    Finish
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
