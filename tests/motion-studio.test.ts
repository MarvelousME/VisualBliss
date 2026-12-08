import { describe, expect, it } from "vitest";
import {
  WebsiteIRSchema,
  applyIRPatch,
  demoWebsite,
  renderPageMarkup
} from "../packages/shared/src";
import {
  compileMotionCss,
  compileMotionGsapModule,
  compileMotionRuntimeJs,
  evaluateTimelineAtTime
} from "../packages/motion/src";

describe("VB-R08 Functional motion studio, scroll triggers & reduced motion", () => {
  it("scrubs and evaluates keyframes deterministically, respects reduced motion, and persists via IR patches", () => {
    const base = demoWebsite();
    const updated = applyIRPatch(base, {
      op: "upsertMotionTimeline",
      timeline: {
        id: "tl-scroll-cta",
        name: "CTA Scroll Reveal",
        targetNodeId: "cta",
        pageId: "page-home",
        trigger: { type: "scroll", start: "top 80%", end: "bottom 20%", scrub: true, once: true },
        durationMs: 1000,
        delayMs: 200,
        easing: "power2.out",
        iterations: 1,
        keyframes: [
          { offset: 0, properties: { opacity: 0, transform: "translateY(40px)" } },
          { offset: 1, properties: { opacity: 1, transform: "translateY(0px)" } }
        ],
        reducedMotionBehavior: "instantEnd"
      }
    });

    // Save/reload round-trip
    const reloaded = WebsiteIRSchema.parse(JSON.parse(JSON.stringify(updated)));
    const tl = reloaded.motion.timelines.find((t) => t.id === "tl-scroll-cta")!;
    expect(tl).toBeDefined();

    // Scrub at t=0 (before delay), t=700 (50% progress), t=1200 (100%)
    const atStart = evaluateTimelineAtTime(tl, 0);
    expect(atStart.progress).toBe(0);
    expect(atStart.style.opacity).toBe("0");
    expect(atStart.style.transform).toBe("translateY(40px)");

    const atMid = evaluateTimelineAtTime(tl, 700);
    expect(atMid.progress).toBe(0.5);
    expect(atMid.style.opacity).toBe("0.5");
    expect(atMid.style.transform).toBe("translateY(20px)");

    const atEnd = evaluateTimelineAtTime(tl, 1200);
    expect(atEnd.progress).toBe(1);
    expect(atEnd.style.opacity).toBe("1");
    expect(atEnd.style.transform).toBe("translateY(0px)");

    // Reduced motion jumps to end state immediately
    const reduced = evaluateTimelineAtTime(tl, 0, { reducedMotion: true });
    expect(reduced.style.opacity).toBe("1");

    // GSAP/ScrollTrigger export module & CSS keyframes
    const css = compileMotionCss(reloaded.motion);
    expect(css).toContain("@keyframes vb-motion-tl-scroll-cta");
    expect(css).toContain("prefers-reduced-motion: reduce");

    const gsapModule = compileMotionGsapModule(reloaded.motion);
    expect(gsapModule).toContain('import gsap from "gsap"');
    expect(gsapModule).toContain('import { ScrollTrigger } from "gsap/ScrollTrigger"');
    expect(gsapModule).toContain("tl-scroll-cta");
  });

  it("executes scroll triggers and honors prefers-reduced-motion in live Chromium browser", async () => {
    const site = applyIRPatch(demoWebsite(), {
      op: "upsertMotionTimeline",
      timeline: {
        id: "tl-scroll-test",
        name: "Scroll Heading",
        targetNodeId: "cta",
        pageId: "page-home",
        trigger: { type: "scroll", start: "top 80%", once: true },
        durationMs: 300,
        delayMs: 0,
        easing: "power2.out",
        iterations: 1,
        keyframes: [
          { offset: 0, properties: { opacity: 0, transform: "translateY(30px)" } },
          { offset: 1, properties: { opacity: 1, transform: "translateY(0px)" } }
        ],
        reducedMotionBehavior: "instantEnd"
      }
    });

    const runtimeJs = compileMotionRuntimeJs(site.motion, "page-home");
    const markup = renderPageMarkup(site, "page-home");
    const fixtureHtml = `<!doctype html><html><head><style>${compileMotionCss(site.motion)}</style></head><body><div style="height:1400px">Spacer</div>${markup}<script>${runtimeJs}</script></body></html>`;

    const { chromium } = await import("@playwright/test");
    const browser = await chromium.launch({ headless: true });
    try {
      // 1. Standard motion: scroll target into view triggers animation
      const pageNormal = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      await pageNormal.setContent(fixtureHtml);
      await pageNormal.locator('[data-vb-id="cta"]').scrollIntoViewIfNeeded();
      await pageNormal.waitForTimeout(150);
      const normalState = await pageNormal.locator('[data-vb-id="cta"]').getAttribute("data-vb-motion-state");
      expect(normalState).toBe("played");

      // 2. Reduced motion: honors prefers-reduced-motion: reduce immediately without animation
      const pageReduced = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      await pageReduced.emulateMedia({ reducedMotion: "reduce" });
      await pageReduced.setContent(fixtureHtml);
      await pageReduced.waitForTimeout(50);
      const reducedState = await pageReduced.locator('[data-vb-id="cta"]').getAttribute("data-vb-motion-state");
      expect(reducedState).toBe("reduced-complete");
    } finally {
      await browser.close();
    }
  }, 30_000);
});
