import {
  MotionTimelineSchema,
  type MotionKeyframe,
  type MotionTimeline,
  type MotionTrigger
} from "@visualbliss/shared";

export interface GsapGeneratorControls {
  duration: number;   // seconds (0.1 - 5.0)
  delay: number;      // seconds (0 - 3.0)
  stagger: number;    // seconds (0 - 1.0)
  ease: string;       // GSAP ease string
  repeat: boolean;    // infinite loop (-1)
  yoyo: boolean;
  trigger: MotionTrigger["type"];
  scrollStart?: string;
  scrollEnd?: string;
  scrub?: boolean;
}

export const DEFAULT_GSAP_CONTROLS: GsapGeneratorControls = {
  duration: 1.0,
  delay: 0,
  stagger: 0.1,
  ease: "power2.out",
  repeat: false,
  yoyo: false,
  trigger: "load",
  scrollStart: "top 85%",
  scrollEnd: "bottom 20%",
  scrub: false
};

export const GSAP_EASE_OPTIONS = [
  { id: "none", label: "none" },
  { id: "power2.out", label: "power2" },
  { id: "power3.out", label: "power3" },
  { id: "power4.out", label: "power4" },
  { id: "back.out(1.7)", label: "back" },
  { id: "elastic.out(1,0.3)", label: "elastic" },
  { id: "bounce.out", label: "bounce" },
  { id: "circ.out", label: "circ" },
  { id: "expo.out", label: "expo" }
] as const;

export interface GsapAnimationPreset {
  id: string;
  key: string;
  label: string;
  category: "Text" | "Scroll" | "Interactive" | "Entrance" | "SVG & Loop";
  prompt: string;
  explanation: string;
  defaultTrigger: MotionTrigger["type"];
  defaultRepeat?: boolean;
  defaultYoyo?: boolean;
  keyframes: MotionKeyframe[];
  /** Authentic GSAPify demo markup/styles/script imported locally for zero-dependency execution */
  demoHtml: string;
  demoCss: string;
  demoJsTemplate: string;
  /** Target-mapped GSAP 3 template where %%TARGET%% is replaced with the selected element/selector/class */
  targetJsTemplate: string;
}

export const GSAP_ANIMATION_PRESETS: GsapAnimationPreset[] = [
  {
    id: "hero-text-reveal",
    key: "hero text reveal",
    label: "Hero Text Reveal",
    category: "Text",
    prompt: "Cinematic hero text with letter-by-letter 3D reveal, blur-in, and glowing underline",
    explanation: "Cinematic hero text with 3D perspective lift, blur-in, stagger, and smooth settle.",
    defaultTrigger: "load",
    keyframes: [
      { offset: 0, properties: { opacity: 0, transform: "translateY(48px) scale(0.96)", filter: "blur(8px)" } },
      { offset: 1, properties: { opacity: 1, transform: "translateY(0px) scale(1)", filter: "blur(0px)" } }
    ],
    demoHtml: `<div class="demo-hero">
  <div class="hero-badge-row"><span class="hero-chip">New Release</span></div>
  <h1 class="hero-heading">Build Something<br><span class="hero-accent">Extraordinary</span></h1>
  <p class="hero-sub">Animations that feel alive. Code that ships fast.</p>
  <div class="hero-line"></div>
</div>`,
    demoCss: `.demo-hero { text-align:center; padding:28px 20px; }
.hero-chip { display:inline-block; padding:4px 12px; border:1px solid rgba(184,207,102,0.4); border-radius:999px; font-size:0.7rem; font-weight:700; color:#b8cf66; text-transform:uppercase; letter-spacing:0.1em; }
.hero-heading { font-size:2rem; font-weight:900; color:#fff; line-height:1.08; margin:12px 0; }
.hero-accent { color:#b8cf66; }
.hero-sub { font-size:0.9rem; color:rgba(255,255,255,0.55); margin-bottom:16px; }
.hero-line { height:3px; width:60%; background:linear-gradient(90deg,transparent,#b8cf66,transparent); margin:0 auto; border-radius:2px; }`,
    demoJsTemplate: `var tl = gsap.timeline({ delay: %%DELAY%% });
tl.from(".hero-chip", { y: 20, opacity: 0, scale: 0.8, duration: 0.5, ease: "back.out(1.7)" }, 0);
tl.from(".hero-heading", { y: 50, opacity: 0, rotateX: -35, filter: "blur(8px)", duration: %%DURATION%%, ease: "%%EASE%%", stagger: %%STAGGER%%%%REPEAT%% }, 0.2);
tl.from(".hero-sub", { y: 20, opacity: 0, duration: 0.6, ease: "power2.out" }, "-=0.4");
tl.from(".hero-line", { scaleX: 0, duration: 0.8, ease: "power3.out" }, "-=0.3");`,
    targetJsTemplate: `gsap.from("%%TARGET%%", {
  y: 48,
  opacity: 0,
  rotateX: -35,
  filter: "blur(8px)",
  duration: %%DURATION%%,
  delay: %%DELAY%%,
  stagger: %%STAGGER%%,
  ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%%
});`
  },
  {
    id: "scroll-card-stagger",
    key: "scroll card stagger",
    label: "Scroll Card Stagger",
    category: "Scroll",
    prompt: "Cards fly in from below with 3D rotation, scale, and staggered spring physics on scroll",
    explanation: "Feature cards fly in with 3D perspective lift, scale, and staggered spring physics.",
    defaultTrigger: "scroll",
    keyframes: [
      { offset: 0, properties: { opacity: 0, transform: "translateY(64px) scale(0.88)" } },
      { offset: 1, properties: { opacity: 1, transform: "translateY(0px) scale(1)" } }
    ],
    demoHtml: `<div class="demo-cards">
  <div class="demo-card"><h3>Design Systems</h3><p>Tokens &amp; components at scale.</p></div>
  <div class="demo-card"><h3>Clean Code</h3><p>Framework-agnostic motion.</p></div>
  <div class="demo-card"><h3>Ship Fast</h3><p>Verified production deploys.</p></div>
  <div class="demo-card"><h3>Blazing Fast</h3><p>GPU-accelerated transforms.</p></div>
</div>`,
    demoCss: `.demo-cards { display:grid; grid-template-columns:repeat(2,1fr); gap:10px; padding:16px; }
.demo-card { background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.1); border-radius:12px; padding:14px; }
.demo-card h3 { font-size:0.85rem; margin:0 0 4px; color:#fff; }
.demo-card p { font-size:0.72rem; margin:0; color:rgba(255,255,255,0.5); }`,
    demoJsTemplate: `gsap.from(".demo-card", {
  y: 70, opacity: 0, rotateX: 25, scale: 0.86,
  duration: %%DURATION%%, delay: %%DELAY%%, ease: "%%EASE%%",
  stagger: { each: %%STAGGER%%, from: "start" }%%REPEAT%%%%SCROLLTRIGGER%%
});`,
    targetJsTemplate: `gsap.from("%%TARGET%%", {
  y: 64,
  opacity: 0,
  rotateX: 20,
  scale: 0.88,
  duration: %%DURATION%%,
  delay: %%DELAY%%,
  stagger: { each: %%STAGGER%%, from: "start" },
  ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%%
});`
  },
  {
    id: "hover-scale",
    key: "hover scale",
    label: "Hover Scale",
    category: "Interactive",
    prompt: "Magnetic button with elastic scale, lift, and luminous glow on hover",
    explanation: "Interactive elastic scale and subtle lift triggered on hover with crisp spring return.",
    defaultTrigger: "hover",
    keyframes: [
      { offset: 0, properties: { transform: "scale(1) translateY(0px)" } },
      { offset: 0.6, properties: { transform: "scale(1.07) translateY(-4px)" } },
      { offset: 1, properties: { transform: "scale(1.04) translateY(-2px)" } }
    ],
    demoHtml: `<div class="demo-btn-wrap"><button class="mag-btn">Get Started &rarr;</button></div>`,
    demoCss: `.demo-btn-wrap { display:flex; align-items:center; justify-content:center; padding:32px; }
.mag-btn { padding:14px 36px; border:2px solid #b8cf66; border-radius:999px; background:transparent; color:#b8cf66; font-weight:700; cursor:pointer; }`,
    demoJsTemplate: `var el = document.querySelector(".mag-btn");
el.addEventListener("mouseenter", function () {
  gsap.to(el, { scale: 1.08, y: -3, duration: %%DURATION%%, ease: "%%EASE%%" });
});
el.addEventListener("mouseleave", function () {
  gsap.to(el, { scale: 1, y: 0, duration: 0.45, ease: "elastic.out(1, 0.35)" });
});`,
    targetJsTemplate: `document.querySelectorAll("%%TARGET%%").forEach(function (el) {
  el.addEventListener("mouseenter", function () {
    gsap.to(el, { scale: 1.07, y: -4, duration: %%DURATION%%, ease: "%%EASE%%" });
  });
  el.addEventListener("mouseleave", function () {
    gsap.to(el, { scale: 1, y: 0, duration: 0.45, ease: "elastic.out(1, 0.35)" });
  });
});`
  },
  {
    id: "counter",
    key: "counter",
    label: "Counter Reveal",
    category: "Text",
    prompt: "Animated counter dashboard with scale-in pop and number counting up on scroll",
    explanation: "Metric cards scale in with back-out spring while numeric counters roll smoothly to target.",
    defaultTrigger: "inView",
    keyframes: [
      { offset: 0, properties: { opacity: 0, transform: "scale(0.75) translateY(20px)" } },
      { offset: 1, properties: { opacity: 1, transform: "scale(1) translateY(0px)" } }
    ],
    demoHtml: `<div class="demo-stats"><div class="stat-card"><strong class="stat-num">12,847</strong><span>Active Users</span></div><div class="stat-card"><strong class="stat-num">99.9%</strong><span>Uptime</span></div></div>`,
    demoCss: `.demo-stats { display:flex; gap:16px; justify-content:center; padding:24px; }
.stat-card { border:1px solid rgba(184,207,102,0.3); border-radius:12px; padding:16px 20px; text-align:center; }
.stat-num { display:block; font-size:1.5rem; font-weight:800; color:#b8cf66; }`,
    demoJsTemplate: `gsap.from(".stat-card", {
  scale: 0.75, opacity: 0, y: 20, duration: %%DURATION%%, delay: %%DELAY%%,
  ease: "%%EASE%%", stagger: %%STAGGER%%%%REPEAT%%%%SCROLLTRIGGER%%
});`,
    targetJsTemplate: `gsap.from("%%TARGET%%", {
  scale: 0.75,
  opacity: 0,
  y: 20,
  duration: %%DURATION%%,
  delay: %%DELAY%%,
  stagger: %%STAGGER%%,
  ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%%
});`
  },
  {
    id: "loading-spinner",
    key: "loading spinner",
    label: "Orbital Pulse Loop",
    category: "SVG & Loop",
    prompt: "Orbital loading animation with continuous rotation and pulsing glow loop",
    explanation: "Continuous ambient pulse & smooth orbital motion loop for icons, badges, or loaders.",
    defaultTrigger: "load",
    defaultRepeat: true,
    defaultYoyo: true,
    keyframes: [
      { offset: 0, properties: { opacity: 0.65, transform: "scale(0.95) rotate(0deg)" } },
      { offset: 0.5, properties: { opacity: 1, transform: "scale(1.06) rotate(180deg)" } },
      { offset: 1, properties: { opacity: 0.65, transform: "scale(0.95) rotate(360deg)" } }
    ],
    demoHtml: `<div class="demo-loader"><span class="orb"></span><span class="orb"></span><span class="orb"></span></div>`,
    demoCss: `.demo-loader { display:flex; gap:10px; justify-content:center; padding:32px; }
.orb { width:12px; height:12px; border-radius:50%; background:#b8cf66; }`,
    demoJsTemplate: `gsap.to(".orb", {
  scale: 1.5, opacity: 0.45, duration: %%DURATION%%, delay: %%DELAY%%,
  ease: "sine.inOut", stagger: %%STAGGER%%, repeat: -1, yoyo: true
});`,
    targetJsTemplate: `gsap.to("%%TARGET%%", {
  scale: 1.06,
  opacity: 0.7,
  duration: %%DURATION%%,
  delay: %%DELAY%%,
  stagger: %%STAGGER%%,
  ease: "%%EASE%%",
  repeat: -1,
  yoyo: true
});`
  },
  {
    id: "parallax-section",
    key: "parallax section",
    label: "Parallax Section",
    category: "Scroll",
    prompt: "Multi-layer parallax hero with depth drift and scroll-driven motion",
    explanation: "Smooth vertical parallax travel tied directly to scroll progress.",
    defaultTrigger: "scroll",
    keyframes: [
      { offset: 0, properties: { transform: "translateY(40px)", opacity: 0.85 } },
      { offset: 1, properties: { transform: "translateY(-40px)", opacity: 1 } }
    ],
    demoHtml: `<div class="demo-parallax"><h2>Depth &amp; Motion</h2><p>Scroll-linked parallax layer</p></div>`,
    demoCss: `.demo-parallax { padding:40px 20px; text-align:center; background:radial-gradient(circle, rgba(184,207,102,0.12), transparent 65%); }`,
    demoJsTemplate: `gsap.fromTo(".demo-parallax", { y: 40, opacity: 0.85 }, {
  y: -40, opacity: 1, duration: %%DURATION%%, ease: "%%EASE%%",
  scrollTrigger: { trigger: ".demo-parallax", start: "top bottom", end: "bottom top", scrub: 1 }
});`,
    targetJsTemplate: `gsap.fromTo("%%TARGET%%",
  { y: 40, opacity: 0.85 },
  {
    y: -40,
    opacity: 1,
    duration: %%DURATION%%,
    delay: %%DELAY%%,
    ease: "%%EASE%%",
    scrollTrigger: { trigger: "%%TARGET%%", start: "top bottom", end: "bottom top", scrub: 1 }
  }
);`
  },
  {
    id: "nav-reveal",
    key: "nav reveal",
    label: "Nav Reveal",
    category: "Entrance",
    prompt: "Cinematic navigation bar reveal sliding down with clip-path entrance and staggered items",
    explanation: "Navbar slides down with clean clip-path unmask and crisp opacity fade.",
    defaultTrigger: "load",
    keyframes: [
      { offset: 0, properties: { opacity: 0, transform: "translateY(-28px)", clipPath: "inset(0 0 100% 0)" } },
      { offset: 1, properties: { opacity: 1, transform: "translateY(0px)", clipPath: "inset(0 0 0% 0)" } }
    ],
    demoHtml: `<nav class="demo-navbar"><strong>VisualBliss</strong><div><a>Products</a> <a>Pricing</a> <a>Docs</a></div></nav>`,
    demoCss: `.demo-navbar { display:flex; justify-content:space-between; padding:12px 16px; border:1px solid rgba(255,255,255,0.12); border-radius:10px; }`,
    demoJsTemplate: `gsap.from(".demo-navbar", {
  y: -30, opacity: 0, clipPath: "inset(0 0 100% 0)",
  duration: %%DURATION%%, delay: %%DELAY%%, ease: "%%EASE%%"%%REPEAT%%
});`,
    targetJsTemplate: `gsap.from("%%TARGET%%", {
  y: -28,
  opacity: 0,
  clipPath: "inset(0 0 100% 0)",
  duration: %%DURATION%%,
  delay: %%DELAY%%,
  stagger: %%STAGGER%%,
  ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%%
});`
  },
  {
    id: "svg-draw",
    key: "svg draw",
    label: "SVG Draw & Bloom",
    category: "SVG & Loop",
    prompt: "SVG graphic path drawing with stroke reveal, scale bloom, and smooth ease",
    explanation: "Draws SVG strokes and blooms vector icons smoothly into view.",
    defaultTrigger: "inView",
    keyframes: [
      { offset: 0, properties: { opacity: 0, transform: "scale(0.82) rotate(-12deg)" } },
      { offset: 1, properties: { opacity: 1, transform: "scale(1) rotate(0deg)" } }
    ],
    demoHtml: `<div class="demo-svg"><svg viewBox="0 0 100 100" width="90" height="90"><circle class="draw-outer" cx="50" cy="50" r="40" fill="none" stroke="#b8cf66" stroke-width="3"/></svg></div>`,
    demoCss: `.demo-svg { display:flex; justify-content:center; padding:20px; }`,
    demoJsTemplate: `gsap.from(".draw-outer", {
  strokeDasharray: 252, strokeDashoffset: 252, opacity: 0,
  duration: %%DURATION%%, delay: %%DELAY%%, ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%%
});`,
    targetJsTemplate: `gsap.from("%%TARGET%%", {
  scale: 0.82,
  rotate: -12,
  opacity: 0,
  duration: %%DURATION%%,
  delay: %%DELAY%%,
  stagger: %%STAGGER%%,
  ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%%
});`
  },
  {
    id: "text-scramble",
    key: "text scramble",
    label: "Text Scramble / Decode",
    category: "Text",
    prompt: "Text scrambles and decodes cleanly into place with crisp tracking tighten",
    explanation: "Terminal-style text reveal combining opacity fade and letter-spacing snap.",
    defaultTrigger: "load",
    keyframes: [
      { offset: 0, properties: { opacity: 0, letterSpacing: "0.28em", filter: "blur(4px)" } },
      { offset: 1, properties: { opacity: 1, letterSpacing: "0em", filter: "blur(0px)" } }
    ],
    demoHtml: `<div class="demo-scramble"><h2>GSAP MOTION</h2></div>`,
    demoCss: `.demo-scramble { text-align:center; padding:28px; font-family:monospace; color:#b8cf66; }`,
    demoJsTemplate: `gsap.from(".demo-scramble h2", {
  opacity: 0, letterSpacing: "0.28em", filter: "blur(4px)",
  duration: %%DURATION%%, delay: %%DELAY%%, ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%%
});`,
    targetJsTemplate: `gsap.from("%%TARGET%%", {
  opacity: 0,
  letterSpacing: "0.28em",
  filter: "blur(4px)",
  duration: %%DURATION%%,
  delay: %%DELAY%%,
  stagger: %%STAGGER%%,
  ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%%
});`
  },
  {
    id: "fade-slide-up",
    key: "fade slide up",
    label: "Fade Slide Up",
    category: "Entrance",
    prompt: "Smooth editorial fade and upward slide reveal",
    explanation: "Clean universal entrance pairing opacity fade with vertical glide.",
    defaultTrigger: "inView",
    keyframes: [
      { offset: 0, properties: { opacity: 0, transform: "translateY(32px)" } },
      { offset: 1, properties: { opacity: 1, transform: "translateY(0px)" } }
    ],
    demoHtml: `<div class="demo-box">Editorial Reveal</div>`,
    demoCss: `.demo-box { padding:24px; text-align:center; font-weight:700; }`,
    demoJsTemplate: `gsap.from(".demo-box", { y: 32, opacity: 0, duration: %%DURATION%%, delay: %%DELAY%%, ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%% });`,
    targetJsTemplate: `gsap.from("%%TARGET%%", {
  y: 32,
  opacity: 0,
  duration: %%DURATION%%,
  delay: %%DELAY%%,
  stagger: %%STAGGER%%,
  ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%%
});`
  },
  {
    id: "zoom-pop",
    key: "zoom pop",
    label: "Elastic Zoom Pop",
    category: "Entrance",
    prompt: "Bouncy elastic scale pop entrance for cards, badges or CTAs",
    explanation: "Overshoot spring pop using back/elastic easing for callouts and cards.",
    defaultTrigger: "load",
    keyframes: [
      { offset: 0, properties: { opacity: 0, transform: "scale(0.68)" } },
      { offset: 1, properties: { opacity: 1, transform: "scale(1)" } }
    ],
    demoHtml: `<div class="demo-box">Elastic Pop</div>`,
    demoCss: `.demo-box { padding:24px; text-align:center; font-weight:700; }`,
    demoJsTemplate: `gsap.from(".demo-box", { scale: 0.68, opacity: 0, duration: %%DURATION%%, delay: %%DELAY%%, ease: "back.out(1.7)"%%REPEAT%%%%SCROLLTRIGGER%% });`,
    targetJsTemplate: `gsap.from("%%TARGET%%", {
  scale: 0.68,
  opacity: 0,
  duration: %%DURATION%%,
  delay: %%DELAY%%,
  stagger: %%STAGGER%%,
  ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%%
});`
  },
  {
    id: "clip-wipe-reveal",
    key: "clip wipe reveal",
    label: "Clip-Path Wipe",
    category: "Scroll",
    prompt: "Curtain clip-path horizontal wipe reveal for hero images and banners",
    explanation: "Editorial curtain unmask using GPU-friendly CSS clip-path inset.",
    defaultTrigger: "scroll",
    keyframes: [
      { offset: 0, properties: { opacity: 0.2, clipPath: "inset(0 100% 0 0)" } },
      { offset: 1, properties: { opacity: 1, clipPath: "inset(0 0% 0 0)" } }
    ],
    demoHtml: `<div class="demo-box">Clip Wipe Banner</div>`,
    demoCss: `.demo-box { padding:24px; text-align:center; font-weight:700; }`,
    demoJsTemplate: `gsap.from(".demo-box", { clipPath: "inset(0 100% 0 0)", opacity: 0.2, duration: %%DURATION%%, delay: %%DELAY%%, ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%% });`,
    targetJsTemplate: `gsap.from("%%TARGET%%", {
  clipPath: "inset(0 100% 0 0)",
  opacity: 0.2,
  duration: %%DURATION%%,
  delay: %%DELAY%%,
  stagger: %%STAGGER%%,
  ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%%
});`
  },
  {
    id: "blur-focus-in",
    key: "blur focus in",
    label: "Blur Focus In",
    category: "Entrance",
    prompt: "Soft optical blur dissolves into crisp focus with subtle scale settle",
    explanation: "Camera-lens pull-focus entrance ideal for hero typography and photography.",
    defaultTrigger: "load",
    keyframes: [
      { offset: 0, properties: { opacity: 0, filter: "blur(14px)", transform: "scale(1.04)" } },
      { offset: 1, properties: { opacity: 1, filter: "blur(0px)", transform: "scale(1)" } }
    ],
    demoHtml: `<div class="demo-box">Optical Focus</div>`,
    demoCss: `.demo-box { padding:24px; text-align:center; font-weight:700; }`,
    demoJsTemplate: `gsap.from(".demo-box", { opacity: 0, filter: "blur(14px)", scale: 1.04, duration: %%DURATION%%, delay: %%DELAY%%, ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%% });`,
    targetJsTemplate: `gsap.from("%%TARGET%%", {
  opacity: 0,
  filter: "blur(14px)",
  scale: 1.04,
  duration: %%DURATION%%,
  delay: %%DELAY%%,
  stagger: %%STAGGER%%,
  ease: "%%EASE%%"%%REPEAT%%%%SCROLLTRIGGER%%
});`
  },
  {
    id: "float-idle",
    key: "float idle",
    label: "Floating Idle",
    category: "SVG & Loop",
    prompt: "Gentle continuous vertical floating hover loop for product cards or illustrations",
    explanation: "Ambient yoyo float that pairs seamlessly on top of an entrance animation.",
    defaultTrigger: "load",
    defaultRepeat: true,
    defaultYoyo: true,
    keyframes: [
      { offset: 0, properties: { transform: "translateY(0px)" } },
      { offset: 0.5, properties: { transform: "translateY(-10px)" } },
      { offset: 1, properties: { transform: "translateY(0px)" } }
    ],
    demoHtml: `<div class="demo-box">Floating Card</div>`,
    demoCss: `.demo-box { padding:24px; text-align:center; font-weight:700; }`,
    demoJsTemplate: `gsap.to(".demo-box", { y: -10, duration: %%DURATION%%, ease: "sine.inOut", repeat: -1, yoyo: true });`,
    targetJsTemplate: `gsap.to("%%TARGET%%", {
  y: -10,
  duration: %%DURATION%%,
  delay: %%DELAY%%,
  ease: "sine.inOut",
  repeat: -1,
  yoyo: true
});`
  },
  {
    id: "click-pulse",
    key: "click pulse",
    label: "Click Tactile Pulse",
    category: "Interactive",
    prompt: "Tactile click press spring feedback with quick scale recoil",
    explanation: "Micro-interaction press pulse triggered on user click.",
    defaultTrigger: "click",
    keyframes: [
      { offset: 0, properties: { transform: "scale(1)" } },
      { offset: 0.4, properties: { transform: "scale(0.93)" } },
      { offset: 1, properties: { transform: "scale(1)" } }
    ],
    demoHtml: `<div class="demo-box">Click Me</div>`,
    demoCss: `.demo-box { padding:24px; text-align:center; font-weight:700; cursor:pointer; }`,
    demoJsTemplate: `document.querySelector(".demo-box").addEventListener("click", function (e) {
  gsap.fromTo(e.currentTarget, { scale: 0.93 }, { scale: 1, duration: %%DURATION%%, ease: "%%EASE%%" });
});`,
    targetJsTemplate: `document.querySelectorAll("%%TARGET%%").forEach(function (el) {
  el.addEventListener("click", function () {
    gsap.fromTo(el, { scale: 0.93 }, { scale: 1, duration: %%DURATION%%, ease: "%%EASE%%" });
  });
});`
  }
];

export function matchGsapPresetFromPrompt(prompt: string): GsapAnimationPreset {
  const lower = prompt.trim().toLowerCase();
  for (const preset of GSAP_ANIMATION_PRESETS) {
    if (lower.includes(preset.key) || lower.includes(preset.id)) return preset;
  }
  if (/\b(scramble|decode|terminal|decrypt|matrix)\b/.test(lower)) return GSAP_ANIMATION_PRESETS.find((p) => p.id === "text-scramble")!;
  if (/\b(clip|wipe|curtain|mask|unmask)\b/.test(lower)) return GSAP_ANIMATION_PRESETS.find((p) => p.id === "clip-wipe-reveal")!;
  if (/\b(blur|focus|lens|optical)\b/.test(lower)) return GSAP_ANIMATION_PRESETS.find((p) => p.id === "blur-focus-in")!;
  if (/\b(float|bob|levitate|drift|ambient)\b/.test(lower)) return GSAP_ANIMATION_PRESETS.find((p) => p.id === "float-idle")!;
  if (/\b(click|press|tap|tactile)\b/.test(lower)) return GSAP_ANIMATION_PRESETS.find((p) => p.id === "click-pulse")!;
  if (/\b(zoom|pop|bounce|elastic|spring)\b/.test(lower)) return GSAP_ANIMATION_PRESETS.find((p) => p.id === "zoom-pop")!;
  if (/\b(card|stagger|grid|list|items)\b/.test(lower)) return GSAP_ANIMATION_PRESETS.find((p) => p.id === "scroll-card-stagger")!;
  if (/\b(hover|button|scale|magnetic|cursor)\b/.test(lower)) return GSAP_ANIMATION_PRESETS.find((p) => p.id === "hover-scale")!;
  if (/\b(count|number|stat|metric)\b/.test(lower)) return GSAP_ANIMATION_PRESETS.find((p) => p.id === "counter")!;
  if (/\b(load|spinner|dots|pulse|loop|orbit)\b/.test(lower)) return GSAP_ANIMATION_PRESETS.find((p) => p.id === "loading-spinner")!;
  if (/\b(parallax|depth|layer|background)\b/.test(lower)) return GSAP_ANIMATION_PRESETS.find((p) => p.id === "parallax-section")!;
  if (/\b(nav|menu|header|bar)\b/.test(lower)) return GSAP_ANIMATION_PRESETS.find((p) => p.id === "nav-reveal")!;
  if (/\b(svg|draw|circle|stroke|path|line)\b/.test(lower)) return GSAP_ANIMATION_PRESETS.find((p) => p.id === "svg-draw")!;
  if (/\b(text|hero|heading|title|word|letter|split)\b/.test(lower)) return GSAP_ANIMATION_PRESETS.find((p) => p.id === "hero-text-reveal")!;
  return GSAP_ANIMATION_PRESETS.find((p) => p.id === "fade-slide-up")!;
}

export function injectGsapControls(
  template: string,
  targetSelector: string,
  controls: GsapGeneratorControls
): string {
  const safeTarget = targetSelector.replace(/"/g, '\\"') || ".animated-element";
  const repeatSnippet = controls.repeat
    ? `,\n  repeat: -1${controls.yoyo ? ",\n  yoyo: true" : ""}`
    : controls.yoyo
      ? `,\n  yoyo: true`
      : "";
  const scrollSnippet = controls.trigger === "scroll" || controls.trigger === "inView"
    ? `,\n  scrollTrigger: {\n    trigger: "${safeTarget}",\n    start: "${controls.scrollStart || "top 85%"}",\n    end: "${controls.scrollEnd || "bottom 20%"}"${controls.scrub ? ",\n    scrub: 1" : ""}\n  }`
    : "";

  return template
    .replace(/%%TARGET%%/g, safeTarget)
    .replace(/%%DURATION%%/g, String(Number(controls.duration.toFixed(2))))
    .replace(/%%DELAY%%/g, String(Number(controls.delay.toFixed(2))))
    .replace(/%%STAGGER%%/g, String(Number(controls.stagger.toFixed(2))))
    .replace(/%%EASE%%/g, controls.ease || "power2.out")
    .replace(/%%REPEAT%%/g, repeatSnippet)
    .replace(/%%SCROLLTRIGGER%%/g, scrollSnippet);
}

export interface CompiledGsapCodeBundle {
  vanilla: string;
  react: string;
  fullHtml: string;
}

export function compileGsapCodeOutputs(params: {
  name: string;
  jsCode: string;
  targetSelector: string;
  usesScrollTrigger: boolean;
}): CompiledGsapCodeBundle {
  const registerLine = params.usesScrollTrigger ? "gsap.registerPlugin(ScrollTrigger);\n\n" : "";
  const vanilla = `// ${params.name} — VisualBliss Local GSAP Generator\n${registerLine}${params.jsCode.trim()}\n`;

  const indented = params.jsCode
    .trim()
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");

  const react = `import { useRef } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";${params.usesScrollTrigger ? '\nimport { ScrollTrigger } from "gsap/ScrollTrigger";\n\ngsap.registerPlugin(ScrollTrigger);' : ""}

export default function AnimatedSection() {
  const scopeRef = useRef<HTMLDivElement | null>(null);

  useGSAP(() => {
${indented}
  }, { scope: scopeRef });

  return (
    <div ref={scopeRef}>
      {/* Target selector: ${params.targetSelector} */}
    </div>
  );
}
`;

  const fullHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${params.name}</title>
  <script src="https://cdn.jsdelivr.net/npm/gsap@3/dist/gsap.min.js"><\/script>${params.usesScrollTrigger ? '\n  <script src="https://cdn.jsdelivr.net/npm/gsap@3/dist/ScrollTrigger.min.js"><\/script>' : ""}
</head>
<body>
  <div class="animated-target">Target: ${params.targetSelector}</div>
  <script>
${registerLine}${params.jsCode.trim()}
  <\/script>
</body>
</html>
`;

  return { vanilla, react, fullHtml };
}

export function buildMotionTimelinesForMapping(params: {
  name: string;
  presetId?: string;
  pageId: string;
  targetMode: "element" | "elements" | "selector" | "class";
  targetNodeIds: string[];
  targetSelector?: string;
  targetClass?: string;
  controls: GsapGeneratorControls;
  keyframes: MotionKeyframe[];
  generatedCode?: string;
  idSeed?: string;
}): MotionTimeline[] {
  const seed = params.idSeed ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const durationMs = Math.max(100, Math.min(60_000, Math.round(params.controls.duration * 1000)));
  const delayMs = Math.max(0, Math.min(30_000, Math.round(params.controls.delay * 1000)));
  const staggerMs = Math.max(0, Math.min(5_000, Math.round(params.controls.stagger * 1000)));
  const trigger: MotionTrigger = params.controls.trigger === "scroll" || params.controls.trigger === "inView"
    ? {
        type: params.controls.trigger,
        start: params.controls.scrollStart || "top 85%",
        end: params.controls.scrollEnd || "bottom 20%",
        scrub: params.controls.scrub ? 1 : false,
        once: !params.controls.scrub
      }
    : { type: params.controls.trigger, once: false };

  const baseFields = {
    pageId: params.pageId,
    trigger,
    durationMs,
    delayMs,
    staggerMs,
    easing: params.controls.ease || "power2.out",
    iterations: params.controls.repeat ? -1 : 1,
    yoyo: Boolean(params.controls.yoyo),
    presetId: params.presetId,
    generatedCode: params.generatedCode,
    keyframes: params.keyframes,
    reducedMotionBehavior: "instantEnd" as const
  };

  // Class or custom CSS selector maps a single multi-target timeline with targetSelector/targetClass
  if (params.targetMode === "class" || params.targetMode === "selector") {
    const cleanClass = params.targetClass?.trim().replace(/^\.+/, "") || undefined;
    const selector = params.targetMode === "class"
      ? (cleanClass ? `.${cleanClass}` : params.targetSelector?.trim() || "")
      : (params.targetSelector?.trim() || "");
    const primaryNodeId = params.targetNodeIds[0] || "root";
    const parsed = MotionTimelineSchema.parse({
      ...baseFields,
      id: `tl-gen-${seed}`,
      name: `${params.name} (${selector || primaryNodeId})`.slice(0, 120),
      targetNodeId: primaryNodeId,
      targetMode: params.targetMode,
      ...(selector ? { targetSelector: selector } : {}),
      ...(cleanClass ? { targetClass: cleanClass } : {})
    });
    return [parsed];
  }

  // Element or Multiple Elements -> create one linked timeline per selected element (preserving stagger offsets!)
  const nodeIds = params.targetNodeIds.length > 0 ? [...new Set(params.targetNodeIds)] : ["root"];
  return nodeIds.map((nodeId, idx) =>
    MotionTimelineSchema.parse({
      ...baseFields,
      id: `tl-gen-${seed}-${idx + 1}`,
      name: nodeIds.length > 1 ? `${params.name} (#${nodeId})`.slice(0, 120) : params.name.slice(0, 120),
      targetNodeId: nodeId,
      targetMode: nodeIds.length > 1 ? "elements" : "element",
      targetSelector: `[data-vb-id="${nodeId}"]`,
      delayMs: Math.min(30_000, delayMs + idx * staggerMs)
    })
  );
}
