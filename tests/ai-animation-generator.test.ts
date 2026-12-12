import { describe, expect, it } from "vitest";
import {
  DEFAULT_GSAP_CONTROLS,
  GSAP_ANIMATION_PRESETS,
  GSAP_EASE_OPTIONS,
  buildMotionTimelinesForMapping,
  compileGsapCodeOutputs,
  compileMotionGsapModule,
  compileMotionRuntimeJs,
  injectGsapControls,
  matchGsapPresetFromPrompt
} from "../packages/motion/src";
import { applyIRPatch, createBlankWebsite, MotionTimelineSchema } from "../packages/shared/src";

describe("AI Animation Generator — Local GSAPify Presets, Code Engine & Multi-Target Mapping", () => {
  it("provides all local GSAP presets & easings offline without any AI model configured", () => {
    expect(GSAP_ANIMATION_PRESETS.length).toBeGreaterThanOrEqual(15);
    expect(GSAP_EASE_OPTIONS.map((e) => e.id)).toContain("elastic.out(1,0.3)");
    expect(GSAP_EASE_OPTIONS.map((e) => e.id)).toContain("back.out(1.7)");

    expect(matchGsapPresetFromPrompt("Cinematic hero text reveal with blur").id).toBe("hero-text-reveal");
    expect(matchGsapPresetFromPrompt("Stagger cards in on scroll").id).toBe("scroll-card-stagger");
    expect(matchGsapPresetFromPrompt("Magnetic hover scale button").id).toBe("hover-scale");
    expect(matchGsapPresetFromPrompt("SVG circle stroke draw").id).toBe("svg-draw");
    expect(matchGsapPresetFromPrompt("Scramble terminal decode text").id).toBe("text-scramble");

    const preset = matchGsapPresetFromPrompt("Stagger cards on scroll");
    const controls = {
      ...DEFAULT_GSAP_CONTROLS,
      duration: 1.4,
      delay: 0.2,
      stagger: 0.15,
      ease: "back.out(1.7)",
      repeat: true,
      yoyo: true,
      trigger: "scroll" as const,
      scrub: true
    };
    const js = injectGsapControls(preset.targetJsTemplate, ".feature-card", controls);
    expect(js).toContain('".feature-card"');
    expect(js).toContain("duration: 1.4");
    expect(js).toContain("delay: 0.2");
    expect(js).toContain('ease: "back.out(1.7)"');
    expect(js).toContain("repeat: -1");
    expect(js).toContain("yoyo: true");
    expect(js).toContain("scrollTrigger:");

    const bundle = compileGsapCodeOutputs({
      name: preset.label,
      jsCode: js,
      targetSelector: ".feature-card",
      usesScrollTrigger: true
    });
    expect(bundle.vanilla).toContain("gsap.registerPlugin(ScrollTrigger)");
    expect(bundle.react).toContain('import { useGSAP } from "@gsap/react"');
    expect(bundle.fullHtml).toContain("ScrollTrigger.min.js");
  });

  it("maps multiple animations onto a single element, multiple elements, CSS class, and CSS selector without overwriting", () => {
    let site = createBlankWebsite("Motion Test Site", true);
    const pageId = site.activePageId;
    const heroNodeId = site.root.children[0].id;
    const secondNode = {
      id: "card-2",
      type: "container" as const,
      tagName: "div",
      name: "Card 2",
      props: { className: "hero-card" },
      styles: { base: {} },
      children: []
    };
    site = applyIRPatch(site, { op: "insertNode", pageId, parentId: site.root.id, node: secondNode });

    const fadePreset = GSAP_ANIMATION_PRESETS.find((p) => p.id === "fade-slide-up")!;
    const hoverPreset = GSAP_ANIMATION_PRESETS.find((p) => p.id === "hover-scale")!;
    const floatPreset = GSAP_ANIMATION_PRESETS.find((p) => p.id === "float-idle")!;

    // 1. Link TWO different animations onto the exact same element (#heroNodeId)
    const tl1 = buildMotionTimelinesForMapping({
      name: fadePreset.label,
      presetId: fadePreset.id,
      pageId,
      targetMode: "element",
      targetNodeIds: [heroNodeId],
      controls: { ...DEFAULT_GSAP_CONTROLS, trigger: "load" },
      keyframes: fadePreset.keyframes,
      idSeed: "anim1"
    });
    const tl2 = buildMotionTimelinesForMapping({
      name: hoverPreset.label,
      presetId: hoverPreset.id,
      pageId,
      targetMode: "element",
      targetNodeIds: [heroNodeId],
      controls: { ...DEFAULT_GSAP_CONTROLS, trigger: "hover" },
      keyframes: hoverPreset.keyframes,
      idSeed: "anim2"
    });
    // 2. Link an animation across MULTIPLE elements with stagger
    const tlMulti = buildMotionTimelinesForMapping({
      name: floatPreset.label,
      presetId: floatPreset.id,
      pageId,
      targetMode: "elements",
      targetNodeIds: [heroNodeId, "card-2"],
      controls: { ...DEFAULT_GSAP_CONTROLS, stagger: 0.2, repeat: true, yoyo: true },
      keyframes: floatPreset.keyframes,
      idSeed: "multi"
    });
    // 3. Link an animation to a CSS class (.hero-card)
    const tlClass = buildMotionTimelinesForMapping({
      name: "Class Reveal",
      pageId,
      targetMode: "class",
      targetNodeIds: ["card-2"],
      targetClass: ".hero-card",
      controls: { ...DEFAULT_GSAP_CONTROLS, trigger: "scroll" },
      keyframes: fadePreset.keyframes,
      idSeed: "cls"
    });
    // 4. Link an animation to a custom CSS selector
    const tlSelector = buildMotionTimelinesForMapping({
      name: "Selector Sweep",
      pageId,
      targetMode: "selector",
      targetNodeIds: [heroNodeId],
      targetSelector: "section > h1, .hero-card",
      controls: { ...DEFAULT_GSAP_CONTROLS, trigger: "inView" },
      keyframes: fadePreset.keyframes,
      idSeed: "sel"
    });

    for (const tl of [...tl1, ...tl2, ...tlMulti, ...tlClass, ...tlSelector]) {
      expect(MotionTimelineSchema.safeParse(tl).success).toBe(true);
      site = applyIRPatch(site, { op: "upsertMotionTimeline", timeline: tl });
    }

    // All 6 mapped timelines coexist cleanly (3 targeting heroNodeId + 1 card-2 + 1 class + 1 selector)
    expect(site.motion.timelines).toHaveLength(6);
    expect(site.motion.timelines.filter((t) => t.targetNodeId === heroNodeId).length).toBeGreaterThanOrEqual(3);
    expect(site.motion.timelines.some((t) => t.targetClass === "hero-card" && t.targetSelector === ".hero-card")).toBe(true);
    expect(site.motion.timelines.some((t) => t.targetSelector === "section > h1, .hero-card")).toBe(true);
    // Multi-element stagger applied distinct delay offsets
    expect(tlMulti[1].delayMs).toBeGreaterThan(tlMulti[0].delayMs);

    // Compiled runtime & GSAP ESM module include selector & class resolution
    const runtimeJs = compileMotionRuntimeJs(site.motion, pageId);
    expect(runtimeJs).toContain("resolveTargets");
    expect(runtimeJs).toContain("section > h1, .hero-card");
    expect(runtimeJs).toContain(".hero-card");

    const gsapModule = compileMotionGsapModule(site.motion);
    expect(gsapModule).toContain("tl.targetSelector");
    expect(gsapModule).toContain("tl.targetClass");
  });
});
