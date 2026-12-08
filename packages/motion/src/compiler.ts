import type { MotionKeyframe, MotionSystem, MotionTimeline } from "@visualbliss/shared";

export const EASING_PRESETS = [
  { id: "linear", label: "Linear", css: "linear" },
  { id: "power1.out", label: "Power1 Out", css: "cubic-bezier(0.25, 0.46, 0.45, 0.94)" },
  { id: "power2.out", label: "Power2 Out", css: "cubic-bezier(0.22, 1, 0.36, 1)" },
  { id: "power3.inOut", label: "Power3 InOut", css: "cubic-bezier(0.65, 0, 0.35, 1)" },
  { id: "back.out(1.7)", label: "Back Out", css: "cubic-bezier(0.34, 1.56, 0.64, 1)" },
  { id: "expo.out", label: "Expo Out", css: "cubic-bezier(0.16, 1, 0.3, 1)" }
] as const;

export function easingToCss(easing: string): string {
  const match = EASING_PRESETS.find((p) => p.id === easing);
  if (match) return match.css;
  if (/^(?:linear|ease|ease-in|ease-out|ease-in-out|cubic-bezier\([0-9.,\s-]+\))$/i.test(easing)) {
    return easing;
  }
  return "ease-out";
}

function safeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function toKebab(prop: string): string {
  return prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

function isSafeProp(prop: string, value: string | number): boolean {
  return /^[a-zA-Z][a-zA-Z0-9-]*$/.test(prop) && String(value).length <= 160 && !/[;{}]/.test(String(value));
}

/**
 * Deterministic timeline evaluator for live scrubbing and playback preview.
 */
export function evaluateTimelineAtTime(
  timeline: MotionTimeline,
  timeMs: number,
  options?: { reducedMotion?: boolean }
): { progress: number; active: boolean; style: Record<string, string> } {
  const sorted = [...timeline.keyframes].sort((a, b) => a.offset - b.offset);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  if (options?.reducedMotion) {
    if (timeline.reducedMotionBehavior === "skip") {
      return { progress: 0, active: false, style: {} };
    }
    if (timeline.reducedMotionBehavior === "opacityOnly") {
      const endOpacity = last?.properties.opacity !== undefined ? String(last.properties.opacity) : "1";
      return { progress: 1, active: false, style: { opacity: endOpacity } };
    }
    const endStyle: Record<string, string> = {};
    for (const [k, v] of Object.entries(last?.properties ?? {})) {
      if (isSafeProp(k, v)) endStyle[k] = String(v);
    }
    return { progress: 1, active: false, style: endStyle };
  }

  const localTime = timeMs - timeline.delayMs;
  if (localTime <= 0) {
    const startStyle: Record<string, string> = {};
    for (const [k, v] of Object.entries(first?.properties ?? {})) {
      if (isSafeProp(k, v)) startStyle[k] = String(v);
    }
    return { progress: 0, active: false, style: startStyle };
  }

  const duration = Math.max(1, timeline.durationMs);
  const progress = Math.min(1, localTime / duration);

  let prev: MotionKeyframe = first;
  let next: MotionKeyframe = last;
  for (let i = 0; i < sorted.length - 1; i++) {
    if (progress >= sorted[i].offset && progress <= sorted[i + 1].offset) {
      prev = sorted[i];
      next = sorted[i + 1];
      break;
    }
  }

  const span = Math.max(0.0001, next.offset - prev.offset);
  const t = Math.max(0, Math.min(1, (progress - prev.offset) / span));
  const style: Record<string, string> = {};
  const keys = new Set([...Object.keys(prev.properties), ...Object.keys(next.properties)]);

  for (const key of keys) {
    const a = prev.properties[key];
    const b = next.properties[key];
    if (typeof a === "number" && typeof b === "number") {
      style[key] = (a + (b - a) * t).toFixed(3).replace(/\.?0+$/, "");
    } else if (typeof a === "string" && typeof b === "string") {
      // Interpolate numeric CSS transforms like translateY(24px) -> translateY(0px)
      const numA = a.match(/^([a-zA-Z]+\()(-?\d+(?:\.\d+)?)([a-z%]*\))$/);
      const numB = b.match(/^([a-zA-Z]+\()(-?\d+(?:\.\d+)?)([a-z%]*\))$/);
      if (numA && numB && numA[1] === numB[1] && numA[3] === numB[3]) {
        const val = Number(numA[2]) + (Number(numB[2]) - Number(numA[2])) * t;
        style[key] = `${numA[1]}${val.toFixed(2).replace(/\.?0+$/, "")}${numA[3]}`;
      } else {
        style[key] = t < 0.5 ? a : b;
      }
    } else if (b !== undefined) {
      style[key] = String(b);
    } else if (a !== undefined) {
      style[key] = String(a);
    }
  }

  return { progress, active: progress > 0 && progress < 1, style };
}

/**
 * Compiles MotionSystem into pure CSS @keyframes with prefers-reduced-motion compliance.
 */
export function compileMotionCss(motion: MotionSystem): string {
  const blocks: string[] = [];
  for (const tl of motion.timelines) {
    const name = `vb-motion-${safeId(tl.id)}`;
    const frames = [...tl.keyframes]
      .sort((a, b) => a.offset - b.offset)
      .map((kf) => {
        const decls = Object.entries(kf.properties)
          .filter(([k, v]) => isSafeProp(k, v))
          .map(([k, v]) => `${toKebab(k)}:${String(v)}`)
          .join(";");
        return `${Math.round(kf.offset * 100)}%{${decls}}`;
      })
      .join("");
    if (frames) blocks.push(`@keyframes ${name}{${frames}}`);
  }

  if (motion.reducedMotionPolicy !== "disable" && motion.timelines.length > 0) {
    blocks.push(
      `@media (prefers-reduced-motion: reduce){[data-vb-motion-target]{animation:none!important;transition:none!important;transform:none!important}}`
    );
  }
  return blocks.join("\n");
}

/**
 * Emits a self-contained browser runtime script that uses GSAP + ScrollTrigger when present
 * and falls back cleanly to Web Animations API + IntersectionObserver + scroll progress
 * so exported HTML works offline with scroll triggers and prefers-reduced-motion.
 */
export function compileMotionRuntimeJs(motion: MotionSystem, pageId?: string): string {
  const timelines = motion.timelines.filter((tl) => !pageId || !tl.pageId || tl.pageId === pageId);
  const configJson = JSON.stringify({
    reducedMotionPolicy: motion.reducedMotionPolicy,
    timelines: timelines.map((tl) => ({
      ...tl,
      cssEasing: easingToCss(tl.easing)
    }))
  });

  return `(function(){
  var cfg = ${configJson};
  var reduced = cfg.reducedMotionPolicy !== "disable" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function applyFinal(el, tl) {
    var last = tl.keyframes[tl.keyframes.length - 1];
    if (!last || !last.properties) return;
    if (tl.reducedMotionBehavior === "skip") { el.setAttribute("data-vb-motion-state", "skipped-reduced"); return; }
    Object.keys(last.properties).forEach(function(k){
      if (tl.reducedMotionBehavior === "opacityOnly" && k !== "opacity") return;
      el.style[k] = String(last.properties[k]);
    });
    el.setAttribute("data-vb-motion-state", "reduced-complete");
  }
  function runWithGsap(el, tl) {
    var gsap = window.gsap;
    var ST = window.ScrollTrigger;
    if (!gsap) return false;
    if (ST) gsap.registerPlugin(ST);
    var first = tl.keyframes[0] || { properties: {} };
    var last = tl.keyframes[tl.keyframes.length - 1] || { properties: {} };
    var vars = Object.assign({ duration: tl.durationMs / 1000, delay: tl.delayMs / 1000, ease: tl.easing }, last.properties);
    if (tl.trigger.type === "scroll" && ST) {
      vars.scrollTrigger = { trigger: el, start: tl.trigger.start || "top 80%", end: tl.trigger.end || "bottom 20%", scrub: tl.trigger.scrub || false, pin: Boolean(tl.trigger.pin) };
    }
    gsap.fromTo(el, first.properties, vars);
    el.setAttribute("data-vb-motion-state", "gsap-active");
    return true;
  }
  function playWebAnim(el, tl) {
    var frames = tl.keyframes.map(function(kf){ return Object.assign({ offset: kf.offset }, kf.properties); });
    if (el.animate) {
      el.animate(frames, { duration: tl.durationMs, delay: tl.delayMs, easing: tl.cssEasing, iterations: tl.iterations === -1 ? Infinity : tl.iterations, fill: "both" });
    }
    var last = tl.keyframes[tl.keyframes.length - 1];
    if (last && last.properties) { Object.keys(last.properties).forEach(function(k){ el.style[k] = String(last.properties[k]); }); }
    el.setAttribute("data-vb-motion-state", "played");
  }
  function init() {
    cfg.timelines.forEach(function(tl){
      var el = document.querySelector('[data-vb-id="' + tl.targetNodeId + '"]');
      if (!el) return;
      el.setAttribute("data-vb-motion-target", tl.id);
      if (reduced) { applyFinal(el, tl); return; }
      if (runWithGsap(el, tl)) return;
      if (tl.trigger.type === "load") { playWebAnim(el, tl); }
      else if (tl.trigger.type === "click") { el.addEventListener("click", function(){ playWebAnim(el, tl); }); }
      else if (tl.trigger.type === "hover") { el.addEventListener("mouseenter", function(){ playWebAnim(el, tl); }); }
      else if (tl.trigger.type === "scroll" || tl.trigger.type === "inView") {
        el.setAttribute("data-vb-scroll-trigger", tl.trigger.start || "top 80%");
        if (typeof IntersectionObserver !== "undefined") {
          var io = new IntersectionObserver(function(entries){
            entries.forEach(function(entry){
              if (entry.isIntersecting) {
                playWebAnim(el, tl);
                if (tl.trigger.once !== false) io.unobserve(el);
              }
            });
          }, { threshold: tl.trigger.threshold || 0.1 });
          io.observe(el);
        } else {
          playWebAnim(el, tl);
        }
      }
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();`;
}

/**
 * Generates clean ESM GSAP + ScrollTrigger integration code for React / Next.js exports (VB-R09).
 */
export function compileMotionGsapModule(motion: MotionSystem): string {
  return `import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

export const motionConfig = ${JSON.stringify(motion, null, 2)};

export function initVisualBlissMotion(scope?: HTMLElement | null) {
  if (typeof window === "undefined") return () => {};
  const reduced = motionConfig.reducedMotionPolicy !== "disable" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  gsap.registerPlugin(ScrollTrigger);
  const ctx = gsap.context(() => {
    for (const tl of motionConfig.timelines) {
      const target = (scope ?? document).querySelector(\`[data-vb-id="\${tl.targetNodeId}"]\`);
      if (!target) continue;
      const first = tl.keyframes[0]?.properties ?? {};
      const last = tl.keyframes[tl.keyframes.length - 1]?.properties ?? {};
      if (reduced) {
        if (tl.reducedMotionBehavior !== "skip") gsap.set(target, last);
        continue;
      }
      gsap.fromTo(target, first, {
        ...last,
        duration: tl.durationMs / 1000,
        delay: tl.delayMs / 1000,
        ease: tl.easing,
        ...(tl.trigger.type === "scroll" || tl.trigger.type === "inView"
          ? { scrollTrigger: { trigger: target, start: tl.trigger.start ?? "top 80%", end: tl.trigger.end ?? "bottom 20%", scrub: tl.trigger.scrub ?? false } }
          : {})
      });
    }
  }, scope ?? undefined);
  return () => ctx.revert();
}
`;
}
