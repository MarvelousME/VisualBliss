import type { EnabledIntegration, MotionKeyframe, MotionTrigger, WebsiteIR } from "@visualbliss/shared";

export type ExportTargetFormat = "html-zip" | "react" | "nextjs" | "wordpress";
export type IntegrationCategory = "framework" | "motion" | "scroll" | "transitions" | "3d" | "css" | "build" | "ui";

export interface IntegrationUsageRecipe {
  id: string;
  label: string;
  scope: "webpage" | "element" | "both";
  summary: string;
  /** Safe data-* attributes applied to the selected element or page root */
  dataAttrs?: Record<string, string>;
  /** Optional semantic CSS class added to the target element */
  className?: string;
  /** Optional scoped CSS (uses %%SELECTOR%% placeholder) */
  cssTemplate?: string;
  /** Official usage code snippet (uses %%SELECTOR%% placeholder) */
  codeTemplate: string;
  codeLanguage: "ts" | "tsx" | "js" | "vue" | "svelte" | "html" | "css";
  /** Optional canonical MotionTimeline synthesized when applied so Motion Studio & Preview reflect it */
  motionPreset?: {
    name: string;
    trigger: MotionTrigger;
    durationMs: number;
    easing: string;
    iterations?: number;
    yoyo?: boolean;
    keyframes: MotionKeyframe[];
  };
}

export interface IntegrationExportContribution {
  npmDependencies: Record<string, string>;
  npmDevDependencies: Record<string, string>;
  files: Array<{ path: string; content: string }>;
}

export interface FrameworkAdapter {
  id: string;
  name: string;
  version: string;
  category: IntegrationCategory;
  badge?: string;
  description: string;
  capabilities: string[];
  conflictsWith: string[];
  requires?: string[];
  supportedFormats: ExportTargetFormat[];
  npmDependencies: Record<string, string>;
  npmDevDependencies?: Record<string, string>;
  defaultConfig: Record<string, string | number | boolean>;
  usageRecipes: IntegrationUsageRecipe[];
  generateExportFiles(config: Record<string, unknown>, format: ExportTargetFormat): Array<{ path: string; content: string }>;
}

function rejectArbitraryScriptConfig(config: Record<string, unknown>): void {
  for (const [key, val] of Object.entries(config)) {
    if (typeof val === "string") {
      if (/<script|javascript:|on[a-z]+\s*=|eval\s*\(|new\s+Function/i.test(val)) {
        throw new Error(`Unsafe script injection detected in integration config key "${key}"`);
      }
    } else if (typeof val !== "number" && typeof val !== "boolean") {
      throw new Error(`Integration config key "${key}" must be a primitive string, number, or boolean`);
    }
  }
}

export const BUILTIN_ADAPTERS: FrameworkAdapter[] = [
  // ==========================================================================
  // Frameworks: React, Next.js, Vue.js, Angular, Svelte
  // ==========================================================================
  {
    id: "react",
    name: "React",
    version: "19.0.0",
    category: "framework",
    badge: "⚛",
    description: "React 19 component runtime with @gsap/react useGSAP scoped lifecycle & cleanup.",
    capabilities: ["jsx-components", "useGSAP-hook", "strict-mode-cleanup", "element-hydration"],
    conflictsWith: [],
    supportedFormats: ["react", "nextjs", "html-zip", "wordpress"],
    npmDependencies: { react: "^19.0.0", "react-dom": "^19.0.0", "@gsap/react": "^2.1.2" },
    defaultConfig: { strictMode: true },
    usageRecipes: [
      {
        id: "react-usegsap-element",
        label: "React useGSAP Scoped Element Hook",
        scope: "both",
        summary: "Mounts GSAP animations inside a React component with automatic ctx.revert() cleanup on unmount.",
        dataAttrs: { "data-vb-framework": "react", "data-vb-react-scope": "useGSAP" },
        codeLanguage: "tsx",
        codeTemplate: `import { useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(useGSAP, ScrollTrigger);

export function AnimatedSection() {
  const scope = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    gsap.from("%%SELECTOR%%", {
      y: 36,
      opacity: 0,
      duration: 0.8,
      ease: "power3.out",
      scrollTrigger: { trigger: "%%SELECTOR%%", start: "top 85%" }
    });
  }, { scope });

  return <div ref={scope}>{/* Target: %%SELECTOR%% */}</div>;
}`
      },
      {
        id: "react-interactive-island",
        label: "React Interactive Element Island",
        scope: "element",
        summary: "Marks the selected element as an interactive React hydration island with state binding.",
        dataAttrs: { "data-vb-island": "react", "data-vb-hydrate": "visible" },
        className: "vb-react-island",
        codeLanguage: "tsx",
        codeTemplate: `import { useState } from "react";

export function InteractiveIsland() {
  const [active, setActive] = useState(false);
  return (
    <div data-vb-island="react" data-active={active} onClick={() => setActive((v) => !v)}>
      {/* Hydrated React element for %%SELECTOR%% */}
    </div>
  );
}`
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/react-adapter.tsx",
          content: `import React from "react";\nexport const reactAdapterConfig = ${JSON.stringify({ strictMode: Boolean(config.strictMode ?? true) })};\nexport function VisualBlissReactRoot({ children }: { children: React.ReactNode }) {\n  return <div data-vb-framework="react">{children}</div>;\n}\n`
        }
      ];
    }
  },
  {
    id: "nextjs",
    name: "Next.js",
    version: "16.5.0",
    category: "framework",
    badge: "▲",
    description: "Next.js App Router integration with SSR-safe \"use client\" boundaries & dynamic WebGL/motion imports.",
    capabilities: ["app-router", "ssr-safe-client-boundary", "dynamic-import", "image-optimization"],
    conflictsWith: [],
    supportedFormats: ["nextjs", "react", "html-zip"],
    npmDependencies: { next: "^16.5.0", react: "^19.0.0", "react-dom": "^19.0.0" },
    defaultConfig: { appRouter: true, ssrGuard: true },
    usageRecipes: [
      {
        id: "nextjs-client-motion",
        label: "Next.js App Router Client Motion Wrapper",
        scope: "both",
        summary: "Wraps page/element animations in a Next.js \"use client\" component with SSR-safe browser guards.",
        dataAttrs: { "data-vb-framework": "nextjs", "data-vb-next-boundary": "client" },
        codeLanguage: "tsx",
        codeTemplate: `"use client";

import { useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

export default function NextMotionClient({ children }: { children: React.ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    gsap.from("%%SELECTOR%%", {
      y: 30,
      opacity: 0,
      duration: 0.75,
      ease: "power2.out",
      scrollTrigger: { trigger: "%%SELECTOR%%", start: "top 85%" }
    });
  }, { scope: rootRef });

  return <div ref={rootRef}>{children}</div>;
}`
      },
      {
        id: "nextjs-dynamic-webgl",
        label: "Next.js SSR-Disabled Dynamic 3D / Canvas Loader",
        scope: "element",
        summary: "Loads Three.js, PixiJS, or Lottie widgets client-only via next/dynamic({ ssr: false }).",
        dataAttrs: { "data-vb-next-dynamic": "ssr-false" },
        codeLanguage: "tsx",
        codeTemplate: `import dynamic from "next/dynamic";

const ClientCanvas = dynamic(() => import("./VisualCanvas"), {
  ssr: false,
  loading: () => <div className="vb-canvas-skeleton" aria-busy="true" />
});

export function PageCanvasSlot() {
  return <ClientCanvas selector="%%SELECTOR%%" />;
}`
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/nextjs-client-boundary.tsx",
          content: `"use client";\nimport React from "react";\nexport const nextAdapterConfig = ${JSON.stringify({ appRouter: Boolean(config.appRouter ?? true) })};\nexport function NextClientBoundary({ children }: { children: React.ReactNode }) {\n  return <div data-vb-framework="nextjs">{children}</div>;\n}\n`
        }
      ];
    }
  },
  {
    id: "vuejs",
    name: "Vue.js",
    version: "3.5.13",
    category: "framework",
    badge: "V",
    description: "Vue 3 Composition API (<script setup>) adapter with onMounted/onUnmounted gsap.context() lifecycle.",
    capabilities: ["vue3-sfc", "composition-api", "reactivity-bindings", "cleanup-lifecycle"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { vue: "^3.5.13" },
    defaultConfig: { compositionApi: true },
    usageRecipes: [
      {
        id: "vue3-composition-motion",
        label: "Vue 3 Composition API Component & Element Hook",
        scope: "both",
        summary: "Binds GSAP / ScrollTrigger cleanly inside Vue 3 onMounted with automatic ctx.revert() on unmount.",
        dataAttrs: { "data-vb-framework": "vue3", "data-vb-vue-mount": "composition" },
        codeLanguage: "vue",
        codeTemplate: `<script setup lang="ts">
import { ref, onMounted, onUnmounted } from "vue";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

const rootEl = ref<HTMLElement | null>(null);
let ctx: gsap.Context | null = null;

onMounted(() => {
  ctx = gsap.context(() => {
    gsap.from("%%SELECTOR%%", {
      y: 36,
      opacity: 0,
      duration: 0.8,
      ease: "power2.out",
      scrollTrigger: { trigger: "%%SELECTOR%%", start: "top 85%" }
    });
  }, rootEl.value ?? undefined);
});

onUnmounted(() => {
  ctx?.revert();
});
</script>

<template>
  <section ref="rootEl" data-vb-framework="vue3">
    <slot />
  </section>
</template>`
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/vue-adapter.ts",
          content: `export const vueAdapterConfig = ${JSON.stringify({ compositionApi: Boolean(config.compositionApi ?? true) })};\nexport function getVueMountSelector(): string {\n  return '[data-vb-framework="vue3"]';\n}\n`
        }
      ];
    }
  },
  {
    id: "angular",
    name: "Angular",
    version: "19.0.0",
    category: "framework",
    badge: "A",
    description: "Angular standalone component & directive integration with SSR-safe isPlatformBrowser lifecycle cleanup.",
    capabilities: ["standalone-components", "element-directives", "ssr-platform-guard", "ngOnDestroy-cleanup"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { "@angular/core": "^19.0.0", "@angular/common": "^19.0.0" },
    defaultConfig: { standalone: true },
    usageRecipes: [
      {
        id: "angular-directive-motion",
        label: "Angular Standalone Component / Element Directive",
        scope: "both",
        summary: "Applies SSR-safe GSAP & WebGL lifecycle hooks using isPlatformBrowser + ngAfterViewInit/ngOnDestroy.",
        dataAttrs: { "data-vb-framework": "angular", "data-vb-ng-directive": "vbAnimate" },
        codeLanguage: "ts",
        codeTemplate: `import { Component, ElementRef, ViewChild, AfterViewInit, OnDestroy, inject, PLATFORM_ID } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

@Component({
  selector: "vb-animated-section",
  standalone: true,
  template: \`<div #container data-vb-framework="angular"><ng-content></ng-content></div>\`
})
export class VbAnimatedSectionComponent implements AfterViewInit, OnDestroy {
  @ViewChild("container") container!: ElementRef<HTMLElement>;
  private platformId = inject(PLATFORM_ID);
  private ctx?: gsap.Context;

  ngAfterViewInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    this.ctx = gsap.context(() => {
      gsap.from("%%SELECTOR%%", {
        y: 32,
        opacity: 0,
        duration: 0.8,
        ease: "power2.out",
        scrollTrigger: { trigger: "%%SELECTOR%%", start: "top 85%" }
      });
    }, this.container.nativeElement);
  }

  ngOnDestroy(): void {
    this.ctx?.revert();
  }
}`
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/angular-adapter.ts",
          content: `export const angularAdapterConfig = ${JSON.stringify({ standalone: Boolean(config.standalone ?? true) })};\nexport function getAngularHostSelector(): string {\n  return '[data-vb-framework="angular"]';\n}\n`
        }
      ];
    }
  },
  {
    id: "svelte",
    name: "Svelte",
    version: "5.14.0",
    category: "framework",
    badge: "S",
    description: "Svelte 5 runes & action directive (use:vbMotion) adapter with deterministic onMount teardown.",
    capabilities: ["svelte-actions", "runes-ready", "zero-runtime-overhead", "onMount-cleanup"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { svelte: "^5.14.0" },
    defaultConfig: { runes: true },
    usageRecipes: [
      {
        id: "svelte5-action-motion",
        label: "Svelte 5 Action Directive (use:vbMotion)",
        scope: "both",
        summary: "Reusable Svelte action and onMount hook applying GSAP + ScrollTrigger with clean revert on destroy.",
        dataAttrs: { "data-vb-framework": "svelte", "data-vb-svelte-action": "vbMotion" },
        codeLanguage: "svelte",
        codeTemplate: `<script lang="ts">
  import { onMount } from "svelte";
  import gsap from "gsap";
  import { ScrollTrigger } from "gsap/ScrollTrigger";

  gsap.registerPlugin(ScrollTrigger);
  let container: HTMLElement;

  onMount(() => {
    const ctx = gsap.context(() => {
      gsap.from("%%SELECTOR%%", {
        y: 36,
        opacity: 0,
        duration: 0.75,
        ease: "power3.out",
        scrollTrigger: { trigger: "%%SELECTOR%%", start: "top 85%" }
      });
    }, container);

    return () => ctx.revert();
  });
</script>

<div bind:this={container} data-vb-framework="svelte">
  <slot />
</div>`
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/svelte-adapter.ts",
          content: `export const svelteAdapterConfig = ${JSON.stringify({ runes: Boolean(config.runes ?? true) })};\nexport function getSvelteActionName(): string {\n  return "vbMotion";\n}\n`
        }
      ];
    }
  },

  // ==========================================================================
  // Motion, Scroll & Transitions: ScrollTrigger, MotionPathPlugin, Barba.js,
  // Locomotive Scroll, Lenis, Lottie, Framer Motion
  // ==========================================================================
  {
    id: "gsap-scrolltrigger",
    name: "ScrollTrigger (GSAP)",
    version: "3.12.5",
    category: "motion",
    badge: "ST",
    description: "GSAP ScrollTrigger for scroll-linked reveals, scrub timelines, sticky pinning, and reduced-motion support.",
    capabilities: ["timelines", "scroll-trigger", "scrub-pin", "reduced-motion"],
    conflictsWith: ["framer-motion"],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { gsap: "^3.12.5" },
    defaultConfig: { respectReducedMotion: true },
    usageRecipes: [
      {
        id: "scrolltrigger-reveal",
        label: "ScrollTrigger Reveal on Scroll",
        scope: "element",
        summary: "Animates the selected element smoothly into view when scrolled past top 85%.",
        dataAttrs: { "data-vb-scrolltrigger": "reveal", "data-scroll-start": "top 85%" },
        codeLanguage: "js",
        codeTemplate: `import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

gsap.from("%%SELECTOR%%", {
  y: 48,
  opacity: 0,
  duration: 0.85,
  ease: "power3.out",
  scrollTrigger: {
    trigger: "%%SELECTOR%%",
    start: "top 85%",
    toggleActions: "play none none reverse"
  }
});`,
        motionPreset: {
          name: "ScrollTrigger Reveal",
          trigger: { type: "scroll", start: "top 85%", end: "bottom 20%", scrub: false, once: true },
          durationMs: 850,
          easing: "power3.out",
          keyframes: [
            { offset: 0, properties: { opacity: 0, transform: "translateY(48px)" } },
            { offset: 1, properties: { opacity: 1, transform: "translateY(0px)" } }
          ]
        }
      },
      {
        id: "scrolltrigger-scrub-pin",
        label: "ScrollTrigger Scrub & Pin Section",
        scope: "both",
        summary: "Pins the target section and scrubs scale/transform directly with scrollbar progress.",
        dataAttrs: { "data-vb-scrolltrigger": "pin-scrub", "data-scroll-scrub": "1" },
        cssTemplate: `%%SELECTOR%% { will-change: transform, opacity; }`,
        codeLanguage: "js",
        codeTemplate: `import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

gsap.fromTo("%%SELECTOR%%",
  { scale: 0.92, y: 40 },
  {
    scale: 1,
    y: 0,
    ease: "none",
    scrollTrigger: {
      trigger: "%%SELECTOR%%",
      start: "top top",
      end: "+=600",
      scrub: 1,
      pin: true
    }
  }
);`,
        motionPreset: {
          name: "ScrollTrigger Scrub & Pin",
          trigger: { type: "scroll", start: "top top", end: "+=600", scrub: 1, pin: true },
          durationMs: 1200,
          easing: "none",
          keyframes: [
            { offset: 0, properties: { opacity: 0.85, transform: "scale(0.92) translateY(40px)" } },
            { offset: 1, properties: { opacity: 1, transform: "scale(1) translateY(0px)" } }
          ]
        }
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/gsap-adapter.ts",
          content: `import gsap from "gsap";\nimport { ScrollTrigger } from "gsap/ScrollTrigger";\n\nexport const gsapAdapterConfig = ${JSON.stringify({ respectReducedMotion: Boolean(config.respectReducedMotion ?? true) })};\nexport function registerGsap() {\n  gsap.registerPlugin(ScrollTrigger);\n}\n`
        }
      ];
    }
  },
  {
    id: "gsap-motionpath",
    name: "MotionPathPlugin (GSAP)",
    version: "3.12.5",
    category: "motion",
    badge: "MP",
    description: "Animate any DOM or SVG element along custom SVG paths or curved bezier trajectories with autoRotate.",
    capabilities: ["svg-path-flight", "bezier-curves", "auto-rotate", "scroll-scrub-path"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { gsap: "^3.12.5" },
    defaultConfig: { autoRotate: true, curviness: 1.5 },
    usageRecipes: [
      {
        id: "motionpath-bezier-flight",
        label: "Curved Bezier MotionPath Flight",
        scope: "element",
        summary: "Flies the selected element along a smooth curved bezier arc with optional autoRotate.",
        dataAttrs: { "data-vb-motionpath": "bezier", "data-motionpath-autorotate": "true" },
        cssTemplate: `%%SELECTOR%% { will-change: transform; }`,
        codeLanguage: "js",
        codeTemplate: `import gsap from "gsap";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";

gsap.registerPlugin(MotionPathPlugin);

gsap.to("%%SELECTOR%%", {
  duration: 2.2,
  ease: "power2.inOut",
  motionPath: {
    path: [
      { x: 0, y: 0 },
      { x: 80, y: -40 },
      { x: 160, y: 20 },
      { x: 0, y: 0 }
    ],
    curviness: 1.5,
    autoRotate: true
  }
});`,
        motionPreset: {
          name: "MotionPath Bezier Flight",
          trigger: { type: "load", once: false },
          durationMs: 2200,
          easing: "power2.out",
          keyframes: [
            { offset: 0, properties: { transform: "translate(0px, 0px) rotate(0deg)" } },
            { offset: 0.35, properties: { transform: "translate(40px, -28px) rotate(-6deg)" } },
            { offset: 0.7, properties: { transform: "translate(72px, 12px) rotate(4deg)" } },
            { offset: 1, properties: { transform: "translate(0px, 0px) rotate(0deg)" } }
          ]
        }
      },
      {
        id: "motionpath-svg-scroll",
        label: "Scroll-Scrubbed SVG Path Follow",
        scope: "element",
        summary: "Pins the element onto an SVG <path id=\"motion-curve\"> and scrubs progress as the user scrolls.",
        dataAttrs: { "data-vb-motionpath": "svg-scroll", "data-motionpath-target": "#motion-curve" },
        codeLanguage: "js",
        codeTemplate: `import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";

gsap.registerPlugin(ScrollTrigger, MotionPathPlugin);

gsap.to("%%SELECTOR%%", {
  scrollTrigger: {
    trigger: "%%SELECTOR%%",
    start: "top center",
    end: "bottom top",
    scrub: 1
  },
  motionPath: {
    path: "#motion-curve",
    align: "#motion-curve",
    alignOrigin: [0.5, 0.5],
    autoRotate: true
  },
  ease: "none"
});`,
        motionPreset: {
          name: "MotionPath Scroll Follow",
          trigger: { type: "scroll", start: "top center", end: "bottom top", scrub: 1 },
          durationMs: 1800,
          easing: "none",
          keyframes: [
            { offset: 0, properties: { transform: "translate(-32px, 20px) rotate(-8deg)" } },
            { offset: 0.5, properties: { transform: "translate(24px, -24px) rotate(5deg)" } },
            { offset: 1, properties: { transform: "translate(0px, 0px) rotate(0deg)" } }
          ]
        }
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/gsap-motionpath.ts",
          content: `import gsap from "gsap";\nimport { MotionPathPlugin } from "gsap/MotionPathPlugin";\n\nexport const motionPathConfig = ${JSON.stringify({ autoRotate: Boolean(config.autoRotate ?? true), curviness: Number(config.curviness ?? 1.5) })};\nexport function registerMotionPath() {\n  gsap.registerPlugin(MotionPathPlugin);\n}\n`
        }
      ];
    }
  },
  {
    id: "barba-js",
    name: "Barba.js",
    version: "2.10.3",
    category: "transitions",
    badge: "b",
    description: "PJAX fluid page transitions (data-barba wrapper & container) with GSAP leave/enter lifecycle hooks.",
    capabilities: ["page-transitions", "pjax-prefetch", "gsap-leave-enter", "namespace-views"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "wordpress", "react", "nextjs"],
    npmDependencies: { "@barba/core": "^2.10.3", gsap: "^3.12.5" },
    defaultConfig: { sync: true, transitionDuration: 0.5 },
    usageRecipes: [
      {
        id: "barba-page-fade",
        label: "Barba.js Webpage Wrapper & Fade Transition",
        scope: "webpage",
        summary: "Configures data-barba=\"container\" on the page root with smooth GSAP opacity leave/enter route transitions.",
        dataAttrs: { "data-barba": "container", "data-barba-namespace": "page" },
        cssTemplate: `%%SELECTOR%% { transition: opacity 0.45s ease; }`,
        codeLanguage: "js",
        codeTemplate: `import barba from "@barba/core";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

barba.init({
  sync: true,
  transitions: [
    {
      name: "visualbliss-fade",
      leave(data) {
        return gsap.to(data.current.container, { opacity: 0, duration: 0.45, ease: "power2.inOut" });
      },
      enter(data) {
        window.scrollTo(0, 0);
        return gsap.from(data.next.container, { opacity: 0, y: 16, duration: 0.55, ease: "power2.out" });
      },
      after() {
        ScrollTrigger.refresh();
      }
    }
  ]
});`,
        motionPreset: {
          name: "Barba Page Enter Transition",
          trigger: { type: "load", once: true },
          durationMs: 550,
          easing: "power2.out",
          keyframes: [
            { offset: 0, properties: { opacity: 0, transform: "translateY(16px)" } },
            { offset: 1, properties: { opacity: 1, transform: "translateY(0px)" } }
          ]
        }
      },
      {
        id: "barba-curtain-wipe",
        label: "Barba.js Curtain Wipe Transition Element",
        scope: "element",
        summary: "Marks an overlay or section element as a Barba transition curtain for dramatic route wipes.",
        dataAttrs: { "data-barba-transition": "curtain" },
        codeLanguage: "js",
        codeTemplate: `import barba from "@barba/core";
import gsap from "gsap";

barba.init({
  transitions: [{
    name: "curtain-wipe",
    async leave() {
      await gsap.fromTo("%%SELECTOR%%", { scaleY: 0, transformOrigin: "bottom" }, { scaleY: 1, duration: 0.45, ease: "power3.inOut" });
    },
    async enter() {
      await gsap.to("%%SELECTOR%%", { scaleY: 0, transformOrigin: "top", duration: 0.45, ease: "power3.inOut" });
    }
  }]
});`
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/barba-transitions.ts",
          content: `export const barbaConfig = ${JSON.stringify({ sync: Boolean(config.sync ?? true), transitionDuration: Number(config.transitionDuration ?? 0.5) })};\nexport function describeBarbaTransition(): string {\n  return "Barba.js v2 transitions configured (" + barbaConfig.transitionDuration + "s)";\n}\n`
        }
      ];
    }
  },
  {
    id: "locomotive-scroll",
    name: "Locomotive Scroll",
    version: "5.0.0-beta.21",
    category: "scroll",
    badge: "LS",
    description: "Locomotive Scroll v5 (Lenis-powered) smooth scrolling, element parallax (data-scroll-speed), and viewport detection.",
    capabilities: ["smooth-scroll", "data-scroll-speed", "viewport-detection", "scrolltrigger-sync"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { "locomotive-scroll": "^5.0.0-beta.21" },
    defaultConfig: { smooth: true, lerp: 0.1 },
    usageRecipes: [
      {
        id: "locomotive-page-container",
        label: "Locomotive Scroll v5 Webpage Container",
        scope: "webpage",
        summary: "Attaches data-scroll-container to the page root and initializes Locomotive Scroll v5 smoothly.",
        dataAttrs: { "data-scroll-container": "true", "data-vb-smooth-scroll": "locomotive" },
        cssTemplate: `html.lenis, html.lenis body { height: auto; }\n%%SELECTOR%% { scroll-behavior: smooth; }`,
        codeLanguage: "js",
        codeTemplate: `import LocomotiveScroll from "locomotive-scroll";

const locomotiveScroll = new LocomotiveScroll({
  lenisOptions: {
    lerp: 0.1,
    duration: 1.2,
    smoothWheel: true
  }
});

// Cleanup on route unmount:
// locomotiveScroll.destroy();`
      },
      {
        id: "locomotive-element-parallax",
        label: "Element Parallax (data-scroll & data-scroll-speed)",
        scope: "element",
        summary: "Applies Locomotive Scroll parallax depth (data-scroll-speed=\"0.35\") to the selected element.",
        dataAttrs: { "data-scroll": "", "data-scroll-speed": "0.35" },
        cssTemplate: `%%SELECTOR%% { will-change: transform; }`,
        codeLanguage: "html",
        codeTemplate: `<!-- Applied to %%SELECTOR%% -->
<div data-scroll data-scroll-speed="0.35" data-scroll-class="is-inview">
  Parallax element synced with Locomotive Scroll v5
</div>`,
        motionPreset: {
          name: "Locomotive Scroll Parallax",
          trigger: { type: "scroll", start: "top bottom", end: "bottom top", scrub: 1 },
          durationMs: 1200,
          easing: "none",
          keyframes: [
            { offset: 0, properties: { transform: "translateY(32px)" } },
            { offset: 1, properties: { transform: "translateY(-32px)" } }
          ]
        }
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/locomotive-scroll.ts",
          content: `export const locomotiveConfig = ${JSON.stringify({ smooth: Boolean(config.smooth ?? true), lerp: Number(config.lerp ?? 0.1) })};\nexport function getLocomotiveContainerSelector(): string {\n  return "[data-scroll-container]";\n}\n`
        }
      ];
    }
  },
  {
    id: "lenis",
    name: "Lenis Smooth Scroll",
    version: "1.1.20",
    category: "scroll",
    badge: "LN",
    description: "Ultra-lightweight Studio Freight Lenis smooth scroll synchronized with GSAP ticker & ScrollTrigger.",
    capabilities: ["smooth-wheel", "gsap-ticker-sync", "scrolltrigger-bridge", "anchor-scroll"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { lenis: "^1.1.20" },
    defaultConfig: { duration: 1.2, smoothWheel: true },
    usageRecipes: [
      {
        id: "lenis-gsap-sync",
        label: "Lenis Webpage Smooth Scroll + GSAP ScrollTrigger Sync",
        scope: "webpage",
        summary: "Enables Lenis buttery smooth scroll on the webpage synchronized 1:1 with gsap.ticker & ScrollTrigger.update.",
        dataAttrs: { "data-vb-lenis": "enabled" },
        cssTemplate: `html.lenis, html.lenis body { height: auto; }\n.lenis.lenis-smooth { scroll-behavior: auto !important; }`,
        codeLanguage: "js",
        codeTemplate: `import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

const lenis = new Lenis({
  duration: 1.2,
  easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
  smoothWheel: true
});

lenis.on("scroll", ScrollTrigger.update);
gsap.ticker.add((time) => lenis.raf(time * 1000));
gsap.ticker.lagSmoothing(0);`
      },
      {
        id: "lenis-prevent-nested",
        label: "Lenis Nested Scroll Guard (data-lenis-prevent)",
        scope: "element",
        summary: "Allows native inner scrolling inside modals, tables, or drawers without hijacking page Lenis scroll.",
        dataAttrs: { "data-lenis-prevent": "true" },
        cssTemplate: `%%SELECTOR%% { overscroll-behavior: contain; overflow: auto; }`,
        codeLanguage: "html",
        codeTemplate: `<!-- Applied to %%SELECTOR%% -->
<div data-lenis-prevent="true">
  Scrollable drawer/modal protected from Lenis wheel capture
</div>`
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/lenis-scroll.ts",
          content: `export const lenisConfig = ${JSON.stringify({ duration: Number(config.duration ?? 1.2), smoothWheel: Boolean(config.smoothWheel ?? true) })};\nexport function describeLenis(): string {\n  return "Lenis smooth scroll configured (" + lenisConfig.duration + "s)";\n}\n`
        }
      ];
    }
  },
  {
    id: "lottie",
    name: "Lottie (lottie-web)",
    version: "5.12.2",
    category: "motion",
    badge: "LT",
    description: "Scalable JSON vector animations via lottie-web (SVG/Canvas renderer) with autoplay, hover, and scroll scrub.",
    capabilities: ["lottie-json", "svg-renderer", "scroll-interactivity", "lightweight-vectors"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { "lottie-web": "^5.12.2" },
    defaultConfig: { renderer: "svg", loop: true, autoplay: true },
    usageRecipes: [
      {
        id: "lottie-element-mount",
        label: "Lottie JSON Vector Animation Mount",
        scope: "element",
        summary: "Turns the selected container/element into a Lottie SVG vector animation player.",
        dataAttrs: { "data-vb-lottie": "player", "data-lottie-renderer": "svg", "data-lottie-loop": "true" },
        className: "vb-lottie-stage",
        cssTemplate: `%%SELECTOR%% { display: inline-flex; align-items: center; justify-content: center; min-height: 120px; }`,
        codeLanguage: "js",
        codeTemplate: `import lottie from "lottie-web";

const target = document.querySelector("%%SELECTOR%%");
if (target) {
  const anim = lottie.loadAnimation({
    container: target,
    renderer: "svg",
    loop: true,
    autoplay: true,
    path: "/assets/animation.json"
  });
}`,
        motionPreset: {
          name: "Lottie Vector Reveal",
          trigger: { type: "inView", threshold: 0.2, once: true },
          durationMs: 700,
          easing: "power2.out",
          keyframes: [
            { offset: 0, properties: { opacity: 0, transform: "scale(0.92)" } },
            { offset: 1, properties: { opacity: 1, transform: "scale(1)" } }
          ]
        }
      },
      {
        id: "lottie-scroll-scrub",
        label: "Lottie Frame-Synced ScrollTrigger Scrub",
        scope: "element",
        summary: "Scrubs Lottie animation frames 1:1 with page scroll via GSAP ScrollTrigger.",
        dataAttrs: { "data-vb-lottie": "scroll-scrub" },
        codeLanguage: "js",
        codeTemplate: `import lottie from "lottie-web";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

const target = document.querySelector("%%SELECTOR%%");
if (target) {
  const anim = lottie.loadAnimation({ container: target, renderer: "svg", loop: false, autoplay: false, path: "/assets/animation.json" });
  const playhead = { frame: 0 };
  anim.addEventListener("DOMLoaded", () => {
    gsap.to(playhead, {
      frame: anim.totalFrames - 1,
      ease: "none",
      onUpdate: () => anim.goToAndStop(playhead.frame, true),
      scrollTrigger: { trigger: target, start: "top 80%", end: "bottom 20%", scrub: true }
    });
  });
}`
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/lottie-adapter.ts",
          content: `export const lottieAdapterConfig = ${JSON.stringify({ renderer: String(config.renderer ?? "svg"), loop: Boolean(config.loop ?? true) })};\nexport function getLottieSelector(): string {\n  return "[data-vb-lottie]";\n}\n`
        }
      ];
    }
  },

  // ==========================================================================
  // 3D & WebGL / WebGPU Graphics: Three.js, PixiJS
  // ==========================================================================
  {
    id: "threejs-scene",
    name: "Three.js",
    version: "0.175.0",
    category: "3d",
    badge: "3D",
    description: "Declarative Three.js WebGL 3D canvas adapter with GSAP ScrollTrigger camera/mesh sync & reduced-motion fallback.",
    capabilities: ["webgl-scene", "3d-camera", "scrolltrigger-mesh-sync", "reduced-motion-fallback"],
    conflictsWith: [],
    supportedFormats: ["react", "nextjs", "html-zip", "wordpress"],
    npmDependencies: { three: "^0.175.0" },
    npmDevDependencies: { "@types/three": "^0.175.0" },
    defaultConfig: { antialias: true, backgroundHex: "#101210" },
    usageRecipes: [
      {
        id: "threejs-element-stage",
        label: "Three.js 3D WebGL Canvas Stage on Element",
        scope: "both",
        summary: "Mounts a responsive transparent Three.js WebGL scene inside the selected section/container with resize & disposal guards.",
        dataAttrs: { "data-vb-three": "scene", "data-three-antialias": "true" },
        className: "vb-three-stage",
        cssTemplate: `%%SELECTOR%% { position: relative; overflow: hidden; min-height: 280px; }`,
        codeLanguage: "ts",
        codeTemplate: `import * as THREE from "three";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

const host = document.querySelector<HTMLElement>("%%SELECTOR%%");
if (host) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, host.clientWidth / Math.max(1, host.clientHeight), 0.1, 100);
  camera.position.z = 4;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(host.clientWidth, host.clientHeight);
  host.appendChild(renderer.domElement);

  const mesh = new THREE.Mesh(
    new THREE.TorusKnotGeometry(1, 0.32, 128, 32),
    new THREE.MeshNormalMaterial()
  );
  scene.add(mesh);

  gsap.to(mesh.rotation, {
    y: Math.PI * 2,
    scrollTrigger: { trigger: host, start: "top bottom", end: "bottom top", scrub: 1 }
  });

  const tick = () => renderer.render(scene, camera);
  gsap.ticker.add(tick);
}`
      }
    ],
    generateExportFiles(config) {
      const bg = typeof config.backgroundHex === "string" && /^#[0-9a-f]{6}$/i.test(config.backgroundHex)
        ? config.backgroundHex
        : "#101210";
      return [
        {
          path: "src/integrations/three-scene.ts",
          content: `export const threeSceneConfig = ${JSON.stringify({ antialias: Boolean(config.antialias ?? true), backgroundHex: bg })};\nexport function describeThreeScene(): string {\n  return "VisualBliss Three.js declarative scene configured with " + threeSceneConfig.backgroundHex;\n}\n`
        }
      ];
    }
  },
  {
    id: "pixijs",
    name: "PixiJS",
    version: "8.8.1",
    category: "3d",
    badge: "PX",
    description: "PixiJS v8 high-speed 2D WebGL/WebGPU graphics canvas with async app.init(), sprites, filters & interactive shaders.",
    capabilities: ["pixi-v8-webgpu", "2d-webgl-canvas", "sprite-filters", "interactive-particles"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { "pixi.js": "^8.8.1" },
    defaultConfig: { backgroundAlpha: 0, antialias: true },
    usageRecipes: [
      {
        id: "pixijs-v8-stage",
        label: "PixiJS v8 Async WebGL/WebGPU Canvas Overlay",
        scope: "both",
        summary: "Mounts a transparent PixiJS v8 Application onto the selected section or element with auto-resize.",
        dataAttrs: { "data-vb-pixi": "stage", "data-pixi-preference": "webgl" },
        className: "vb-pixi-stage",
        cssTemplate: `%%SELECTOR%% { position: relative; overflow: hidden; min-height: 240px; }`,
        codeLanguage: "ts",
        codeTemplate: `import { Application, Graphics } from "pixi.js";

async function mountPixiStage() {
  const host = document.querySelector<HTMLElement>("%%SELECTOR%%");
  if (!host) return;

  const app = new Application();
  await app.init({
    resizeTo: host,
    backgroundAlpha: 0,
    antialias: true,
    preference: "webgl"
  });

  app.canvas.style.position = "absolute";
  app.canvas.style.inset = "0";
  app.canvas.style.pointerEvents = "none";
  host.appendChild(app.canvas);

  const orb = new Graphics().circle(0, 0, 42).fill({ color: 0xb8cf66, alpha: 0.35 });
  orb.x = app.screen.width / 2;
  orb.y = app.screen.height / 2;
  app.stage.addChild(orb);

  app.ticker.add((ticker) => {
    orb.scale.set(1 + Math.sin(performance.now() * 0.002) * 0.12);
    orb.rotation += 0.01 * ticker.deltaTime;
  });
}

void mountPixiStage();`
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/pixi-stage.ts",
          content: `export const pixiConfig = ${JSON.stringify({ backgroundAlpha: Number(config.backgroundAlpha ?? 0), antialias: Boolean(config.antialias ?? true) })};\nexport function getPixiStageSelector(): string {\n  return '[data-vb-pixi="stage"]';\n}\n`
        }
      ];
    }
  },

  // ==========================================================================
  // Build Tooling: Webpack 5
  // ==========================================================================
  {
    id: "webpack",
    name: "Webpack",
    version: "5.98.0",
    category: "build",
    badge: "WP",
    description: "Webpack 5 bundler configuration with CSS/asset modules, tree-shaking, and GSAP/Three.js chunk optimization.",
    capabilities: ["webpack-5-config", "asset-modules", "tree-shaking", "code-splitting"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: {},
    npmDevDependencies: {
      webpack: "^5.98.0",
      "webpack-cli": "^6.0.1",
      "css-loader": "^7.1.2",
      "style-loader": "^4.0.0"
    },
    defaultConfig: { mode: "production", splitChunks: true },
    usageRecipes: [
      {
        id: "webpack5-bundle-config",
        label: "Webpack 5 Production Bundle & Asset Config",
        scope: "webpage",
        summary: "Emits a production webpack.config.mjs configured for CSS, images/fonts/GLB/Lottie assets, and vendor chunk splitting.",
        dataAttrs: { "data-vb-bundler": "webpack5" },
        codeLanguage: "js",
        codeTemplate: `import path from "node:path";

export default {
  mode: "production",
  entry: "./src/index.js",
  output: {
    filename: "[name].[contenthash].js",
    path: path.resolve(process.cwd(), "dist"),
    clean: true
  },
  module: {
    rules: [
      { test: /\\.css$/i, use: ["style-loader", "css-loader"] },
      { test: /\\.(png|jpe?g|gif|webp|svg|woff2?|glb|gltf|lottie)$/i, type: "asset/resource" }
    ]
  },
  optimization: {
    splitChunks: { chunks: "all" }
  }
};`
      }
    ],
    generateExportFiles(config) {
      const mode = config.mode === "development" ? "development" : "production";
      return [
        {
          path: "webpack.config.mjs",
          content: `import path from "node:path";\nexport default {\n  mode: ${JSON.stringify(mode)},\n  entry: "./src/index.js",\n  output: { filename: "[name].[contenthash].js", path: path.resolve(process.cwd(), "dist"), clean: true },\n  module: {\n    rules: [\n      { test: /\\.css$/i, use: ["style-loader", "css-loader"] },\n      { test: /\\.(png|jpe?g|gif|webp|svg|woff2?|glb|gltf)$/i, type: "asset/resource" }\n    ]\n  },\n  optimization: { splitChunks: { chunks: ${config.splitChunks === false ? '"async"' : '"all"'} } }\n};\n`
        }
      ];
    }
  },

  // ==========================================================================
  // Existing CSS & Motion Adapters (preserved 100% for backwards compatibility)
  // ==========================================================================
  {
    id: "tailwind-css",
    name: "Tailwind CSS",
    version: "4.0.0",
    category: "css",
    badge: "TW",
    description: "Utility-first CSS integration with design-token theme mapping.",
    capabilities: ["utility-classes", "design-tokens", "responsive-variants"],
    conflictsWith: ["bootstrap-css"],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: {},
    npmDevDependencies: { tailwindcss: "^4.0.0" },
    defaultConfig: { darkMode: "class", prefix: "" },
    usageRecipes: [
      {
        id: "tailwind-glass-card",
        label: "Tailwind Utility Card & Responsive Classes",
        scope: "element",
        summary: "Applies responsive Tailwind utility classes onto the selected element.",
        className: "rounded-2xl p-6 backdrop-blur-md border border-white/10 transition-all duration-300 hover:-translate-y-1",
        codeLanguage: "html",
        codeTemplate: `<div class="rounded-2xl p-6 backdrop-blur-md border border-white/10 transition-all duration-300 hover:-translate-y-1">
  <!-- Applied to %%SELECTOR%% -->
</div>`
      }
    ],
    generateExportFiles(config, format) {
      const darkMode = config.darkMode === "media" ? "media" : "class";
      const file = format === "nextjs" ? "tailwind.config.mjs" : "tailwind.config.js";
      return [
        {
          path: file,
          content: `export default {\n  darkMode: ${JSON.stringify(darkMode)},\n  content: ["./index.html", "./src/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}"],\n  theme: { extend: {} },\n  plugins: []\n};\n`
        }
      ];
    }
  },
  {
    id: "bootstrap-css",
    name: "Bootstrap 5",
    version: "5.3.3",
    category: "css",
    badge: "B5",
    description: "Grid and component CSS integration.",
    capabilities: ["grid-system", "component-classes"],
    conflictsWith: ["tailwind-css"],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { bootstrap: "^5.3.3" },
    defaultConfig: { enableGrid: true },
    usageRecipes: [
      {
        id: "bootstrap-card-grid",
        label: "Bootstrap 5 Responsive Container & Shadow",
        scope: "element",
        summary: "Adds Bootstrap 5 container, padding, and elevation utility classes to the selected element.",
        className: "container py-4 rounded-3 shadow-sm",
        codeLanguage: "html",
        codeTemplate: `<div class="container py-4 rounded-3 shadow-sm"><!-- %%SELECTOR%% --></div>`
      }
    ],
    generateExportFiles(_config, _format) {
      return [
        {
          path: "src/styles/bootstrap-integration.css",
          content: `/* VisualBliss Bootstrap 5 integration entry */\n@import "bootstrap/dist/css/bootstrap.min.css";\n`
        }
      ];
    }
  },
  {
    id: "framer-motion",
    name: "Motion (Framer Motion)",
    version: "12.0.0",
    category: "motion",
    badge: "FM",
    description: "Declarative React spring and layout motion adapter.",
    capabilities: ["spring-physics", "layout-animations", "reduced-motion"],
    conflictsWith: ["gsap-scrolltrigger"],
    supportedFormats: ["react", "nextjs"],
    npmDependencies: { motion: "^12.0.0" },
    defaultConfig: { reducedMotion: "user" },
    usageRecipes: [
      {
        id: "framer-spring-reveal",
        label: "Motion Spring Reveal Component",
        scope: "element",
        summary: "Declarative React spring entrance with whileInView and prefers-reduced-motion compliance.",
        dataAttrs: { "data-vb-motion-adapter": "framer" },
        codeLanguage: "tsx",
        codeTemplate: `import { motion } from "motion/react";

export function SpringElement({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ type: "spring", stiffness: 260, damping: 24 }}
    >
      {children}
    </motion.div>
  );
}`,
        motionPreset: {
          name: "Motion Spring Reveal",
          trigger: { type: "inView", threshold: 0.2, once: true },
          durationMs: 650,
          easing: "back.out(1.7)",
          keyframes: [
            { offset: 0, properties: { opacity: 0, transform: "translateY(24px)" } },
            { offset: 1, properties: { opacity: 1, transform: "translateY(0px)" } }
          ]
        }
      }
    ],
    generateExportFiles(config) {
      const reduced = config.reducedMotion === "always" ? "always" : "user";
      return [
        {
          path: "src/integrations/motion-provider.tsx",
          content: `import React from "react";\nexport const motionReducedPolicy = ${JSON.stringify(reduced)};\nexport function MotionAdapterProvider({ children }: { children: React.ReactNode }) {\n  return <div data-vb-motion-adapter="framer" data-reduced={motionReducedPolicy}>{children}</div>;\n}\n`
        }
      ];
    }
  },

  // ==========================================================================
  // 5 Free MIT UI Control Libraries: DaisyUI, Flowbite, Shoelace, Radix UI, Pico CSS
  // ==========================================================================
  {
    id: "daisyui",
    name: "DaisyUI (MIT UI Controls)",
    version: "5.0.0",
    category: "ui",
    badge: "DU",
    description: "Free MIT-licensed semantic UI component classes built for Tailwind CSS (buttons, toggles, stats, modals, alerts).",
    capabilities: ["semantic-ui-classes", "theme-switcher", "zero-js-controls", "tailwind-plugin"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: {},
    npmDevDependencies: { daisyui: "^5.0.0" },
    defaultConfig: { theme: "dark" },
    usageRecipes: [
      {
        id: "daisyui-theme-root",
        label: "Apply DaisyUI Theme to Webpage",
        scope: "webpage",
        summary: "Sets data-theme on the active page root for semantic DaisyUI controls.",
        dataAttrs: { "data-theme": "dark", "data-vb-uilib": "daisyui" },
        codeLanguage: "css",
        codeTemplate: `@import "tailwindcss";\n@plugin "daisyui";\n/* Applied to %%SELECTOR%%: <html data-theme="dark"> */`
      }
    ],
    generateExportFiles(config) {
      const theme = typeof config.theme === "string" ? config.theme : "dark";
      return [
        {
          path: "src/integrations/daisyui.ts",
          content: `export const daisyUiConfig = ${JSON.stringify({ theme, license: "MIT" })};\n`
        }
      ];
    }
  },
  {
    id: "flowbite",
    name: "Flowbite (MIT UI Controls)",
    version: "3.1.2",
    category: "ui",
    badge: "FB",
    description: "Free MIT interactive Tailwind UI controls: accordions, modals, dropdowns, navigation bars, alerts, and form inputs.",
    capabilities: ["accordions", "modals", "dropdowns", "data-attribute-triggers"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { flowbite: "^3.1.2" },
    defaultConfig: { initFlowbite: true },
    usageRecipes: [
      {
        id: "flowbite-init",
        label: "Initialize Flowbite Interactive Controls",
        scope: "webpage",
        summary: "Marks webpage for Flowbite data-attribute interactive controls (accordions, drawers, tooltips).",
        dataAttrs: { "data-vb-uilib": "flowbite" },
        codeLanguage: "js",
        codeTemplate: `import { initFlowbite } from "flowbite";\ndocument.addEventListener("DOMContentLoaded", () => initFlowbite());`
      }
    ],
    generateExportFiles() {
      return [
        {
          path: "src/integrations/flowbite.ts",
          content: `export const flowbiteConfig = { enabled: true, license: "MIT" };\n`
        }
      ];
    }
  },
  {
    id: "shoelace",
    name: "Shoelace Web Components (MIT)",
    version: "2.20.0",
    category: "ui",
    badge: "SL",
    description: "Framework-agnostic accessible Web Components library (sl-button, sl-alert, sl-switch, sl-dialog, sl-tabs).",
    capabilities: ["web-components", "framework-agnostic", "wcag-accessible", "design-tokens"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { "@shoelace-style/shoelace": "^2.20.0" },
    defaultConfig: { theme: "dark" },
    usageRecipes: [
      {
        id: "shoelace-autoloader",
        label: "Shoelace Web Components Autoloader",
        scope: "webpage",
        summary: "Registers Shoelace custom elements across any HTML, React, Vue, or Svelte export.",
        dataAttrs: { "data-vb-uilib": "shoelace" },
        className: "sl-theme-dark",
        codeLanguage: "js",
        codeTemplate: `import "@shoelace-style/shoelace/dist/themes/dark.css";\nimport "@shoelace-style/shoelace/dist/components/button/button.js";\nimport "@shoelace-style/shoelace/dist/components/alert/alert.js";`
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/shoelace.ts",
          content: `export const shoelaceConfig = ${JSON.stringify({ theme: String(config.theme ?? "dark"), license: "MIT" })};\n`
        }
      ];
    }
  },
  {
    id: "radix-ui",
    name: "Radix UI Primitives (MIT)",
    version: "1.1.0",
    category: "ui",
    badge: "RX",
    description: "Unstyled, WAI-ARIA compliant accessible React UI primitives for dialogs, tabs, popovers, accordions, and switches.",
    capabilities: ["wai-aria", "keyboard-navigation", "unstyled-primitives", "focus-management"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { "@radix-ui/react-tabs": "^1.1.2", "@radix-ui/react-dialog": "^1.1.4" },
    defaultConfig: { dir: "ltr" },
    usageRecipes: [
      {
        id: "radix-primitives",
        label: "Radix UI Accessible Primitives",
        scope: "both",
        summary: "Configures Radix UI ARIA primitive attributes on the page or selected container.",
        dataAttrs: { "data-vb-uilib": "radix-ui" },
        codeLanguage: "tsx",
        codeTemplate: `import * as Tabs from "@radix-ui/react-tabs";\nexport function AccessibleTabs() {\n  return <Tabs.Root defaultValue="t1"><Tabs.List><Tabs.Trigger value="t1">Overview</Tabs.Trigger></Tabs.List></Tabs.Root>;\n}`
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/radix-ui.ts",
          content: `export const radixUiConfig = ${JSON.stringify({ dir: String(config.dir ?? "ltr"), license: "MIT" })};\n`
        }
      ];
    }
  },
  {
    id: "pico-css",
    name: "Pico CSS (MIT Minimal Semantic UI)",
    version: "2.0.6",
    category: "ui",
    badge: "PC",
    description: "Classless semantic HTML5 UI styling for forms, cards, dialogs, progress bars, and switches with dark mode out of the box.",
    capabilities: ["classless-semantic-html", "dark-mode", "lightweight-css", "accessible-forms"],
    conflictsWith: [],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { "@picocss/pico": "^2.0.6" },
    defaultConfig: { colorScheme: "dark" },
    usageRecipes: [
      {
        id: "pico-semantic-root",
        label: "Enable Pico CSS Classless Semantic Styling",
        scope: "webpage",
        summary: "Applies Pico CSS semantic dark/light styling to native HTML controls (<article>, <details>, <form>, <dialog>).",
        dataAttrs: { "data-vb-uilib": "pico-css", "data-theme": "dark" },
        codeLanguage: "css",
        codeTemplate: `@import "@picocss/pico/css/pico.min.css";`
      }
    ],
    generateExportFiles(config) {
      return [
        {
          path: "src/integrations/pico-css.ts",
          content: `export const picoCssConfig = ${JSON.stringify({ colorScheme: String(config.colorScheme ?? "dark"), license: "MIT" })};\n`
        }
      ];
    }
  }
];

export class FrameworkIntegrationRegistry {
  private readonly adapters = new Map<string, FrameworkAdapter>();

  constructor(initialAdapters: FrameworkAdapter[] = BUILTIN_ADAPTERS) {
    for (const adapter of initialAdapters) this.register(adapter);
  }

  register(adapter: FrameworkAdapter): void {
    if (!/^[a-z0-9-]+$/.test(adapter.id)) throw new Error(`Invalid adapter ID "${adapter.id}"`);
    this.adapters.set(adapter.id, adapter);
  }

  list(): FrameworkAdapter[] {
    return Array.from(this.adapters.values());
  }

  get(id: string): FrameworkAdapter | undefined {
    return this.adapters.get(id);
  }

  validate(enabled: EnabledIntegration[], format?: ExportTargetFormat): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    const active = enabled.filter((item) => item.enabled);
    const activeIds = new Set(active.map((item) => item.id));

    for (const item of active) {
      const adapter = this.adapters.get(item.id);
      if (!adapter) {
        errors.push(`Unknown framework integration adapter "${item.id}"`);
        continue;
      }
      try {
        rejectArbitraryScriptConfig(item.config);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : "Invalid integration config");
      }
      for (const conflict of adapter.conflictsWith) {
        if (activeIds.has(conflict)) {
          errors.push(`Integration conflict: "${adapter.id}" cannot be enabled alongside "${conflict}"`);
        }
      }
      for (const reqId of adapter.requires ?? []) {
        if (!activeIds.has(reqId)) {
          errors.push(`Integration "${adapter.id}" requires "${reqId}" to be enabled`);
        }
      }
      if (format && !adapter.supportedFormats.includes(format)) {
        errors.push(`Integration "${adapter.id}" is not supported for export format "${format}"`);
      }
    }

    return { valid: errors.length === 0, errors };
  }

  enableOnWebsite(website: WebsiteIR, adapterId: string, config: Record<string, unknown> = {}): WebsiteIR {
    const adapter = this.adapters.get(adapterId);
    if (!adapter) throw new Error(`Unknown adapter "${adapterId}"`);
    const mergedConfig = { ...adapter.defaultConfig, ...config };
    rejectArbitraryScriptConfig(mergedConfig);

    const nextIntegrations: EnabledIntegration[] = [
      ...website.integrations.filter((i) => i.id !== adapterId),
      { id: adapter.id, version: adapter.version, enabled: true, config: mergedConfig }
    ];
    const check = this.validate(nextIntegrations);
    if (!check.valid) throw new Error(check.errors.join("; "));

    return { ...website, integrations: nextIntegrations };
  }

  disableOnWebsite(website: WebsiteIR, adapterId: string): WebsiteIR {
    return {
      ...website,
      integrations: website.integrations.filter((i) => i.id !== adapterId)
    };
  }

  collectExportContributions(website: WebsiteIR, format: ExportTargetFormat): IntegrationExportContribution {
    const check = this.validate(website.integrations, format);
    if (!check.valid) throw new Error(check.errors.join("; "));

    const npmDependencies: Record<string, string> = {};
    const npmDevDependencies: Record<string, string> = {};
    const files: Array<{ path: string; content: string }> = [];

    for (const item of website.integrations.filter((i) => i.enabled)) {
      const adapter = this.adapters.get(item.id)!;
      Object.assign(npmDependencies, adapter.npmDependencies);
      Object.assign(npmDevDependencies, adapter.npmDevDependencies ?? {});
      files.push(...adapter.generateExportFiles(item.config, format));
    }

    return { npmDependencies, npmDevDependencies, files };
  }
}

export const defaultIntegrationRegistry = new FrameworkIntegrationRegistry();
