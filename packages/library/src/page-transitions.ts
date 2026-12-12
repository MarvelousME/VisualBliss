import {
  MotionTimelineSchema,
  WebsiteIRSchema,
  getActivePage,
  type MotionKeyframe,
  type WebsiteIR
} from "@visualbliss/shared";

export interface AnimatedPageTransition {
  id: string;
  name: string;
  category: "Fade & Blur" | "Curtains & Wipes" | "Geometric & Iris" | "Slides & Sheets" | "3D & Perspective" | "Kinetic & Creative";
  license: string;
  description: string;
  durationMs: number;
  easing: string;
  outKeyframeCss: string;
  inKeyframeCss: string;
  enterKeyframes: MotionKeyframe[];
  viewTransitionCss: string;
  barbaGsapSnippet: string;
}

interface RawTransitionDef {
  id: string;
  name: string;
  category: AnimatedPageTransition["category"];
  description: string;
  durationMs: number;
  easing: string;
  outCss: string;
  inCss: string;
  enterKeyframes: MotionKeyframe[];
  perspective?: boolean;
  gsapFrom: string;
}

const RAW_TRANSITIONS: RawTransitionDef[] = [
  // 1-5: Fade & Blur
  {
    id: "fade-cross",
    name: "Smooth Crossfade",
    category: "Fade & Blur",
    description: "Classic opacity crossfade with gentle ease-in-out.",
    durationMs: 450,
    easing: "ease-in-out",
    outCss: "from { opacity: 1; } to { opacity: 0; }",
    inCss: "from { opacity: 0; } to { opacity: 1; }",
    enterKeyframes: [{ offset: 0, properties: { opacity: 0 } }, { offset: 1, properties: { opacity: 1 } }],
    gsapFrom: "{ opacity: 0, duration: 0.45, ease: 'power2.inOut' }"
  },
  {
    id: "fade-through-black",
    name: "Cinema Fade Through Black",
    category: "Fade & Blur",
    description: "Dip-to-dark theatrical fade separating outgoing and incoming routes.",
    durationMs: 650,
    easing: "cubic-bezier(0.4, 0, 0.2, 1)",
    outCss: "from { opacity: 1; filter: brightness(1); } to { opacity: 0; filter: brightness(0); }",
    inCss: "from { opacity: 0; filter: brightness(0); } to { opacity: 1; filter: brightness(1); }",
    enterKeyframes: [{ offset: 0, properties: { opacity: 0, filter: "brightness(0)" } }, { offset: 1, properties: { opacity: 1, filter: "brightness(1)" } }],
    gsapFrom: "{ opacity: 0, filter: 'brightness(0)', duration: 0.65, ease: 'power2.out' }"
  },
  {
    id: "fade-blur",
    name: "Optical Blur Dissolve",
    category: "Fade & Blur",
    description: "Soft camera-lens gaussian blur dissolve between views.",
    durationMs: 600,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    outCss: "from { opacity: 1; filter: blur(0px); } to { opacity: 0; filter: blur(18px); }",
    inCss: "from { opacity: 0; filter: blur(18px); } to { opacity: 1; filter: blur(0px); }",
    enterKeyframes: [{ offset: 0, properties: { opacity: 0, filter: "blur(18px)" } }, { offset: 1, properties: { opacity: 1, filter: "blur(0px)" } }],
    gsapFrom: "{ opacity: 0, filter: 'blur(18px)', duration: 0.6, ease: 'power3.out' }"
  },
  {
    id: "fade-exposure-flash",
    name: "Overexposure Glow Fade",
    category: "Fade & Blur",
    description: "Editorial high-key luminance bloom dissolve.",
    durationMs: 550,
    easing: "ease-out",
    outCss: "from { opacity: 1; filter: brightness(1); } to { opacity: 0; filter: brightness(1.9); }",
    inCss: "from { opacity: 0; filter: brightness(1.9); } to { opacity: 1; filter: brightness(1); }",
    enterKeyframes: [{ offset: 0, properties: { opacity: 0, filter: "brightness(1.8)" } }, { offset: 1, properties: { opacity: 1, filter: "brightness(1)" } }],
    gsapFrom: "{ opacity: 0, filter: 'brightness(1.8)', duration: 0.55, ease: 'power2.out' }"
  },
  {
    id: "fade-grayscale-colorize",
    name: "Monochrome to Color Dissolve",
    category: "Fade & Blur",
    description: "Desaturates outgoing page while colorizing the incoming route.",
    durationMs: 700,
    easing: "ease-in-out",
    outCss: "from { opacity: 1; filter: grayscale(0); } to { opacity: 0; filter: grayscale(1); }",
    inCss: "from { opacity: 0; filter: grayscale(1); } to { opacity: 1; filter: grayscale(0); }",
    enterKeyframes: [{ offset: 0, properties: { opacity: 0, filter: "grayscale(1)" } }, { offset: 1, properties: { opacity: 1, filter: "grayscale(0)" } }],
    gsapFrom: "{ opacity: 0, filter: 'grayscale(1)', duration: 0.7, ease: 'power2.inOut' }"
  },

  // 6-10: Curtains & Wipes
  {
    id: "curtain-left",
    name: "Curtain Wipe Left-to-Right",
    category: "Curtains & Wipes",
    description: "Codrops-style horizontal clip-path curtain sweep left to right.",
    durationMs: 750,
    easing: "cubic-bezier(0.77, 0, 0.175, 1)",
    outCss: "from { opacity: 1; } to { opacity: 0.35; }",
    inCss: "from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); }",
    enterKeyframes: [{ offset: 0, properties: { clipPath: "inset(0 100% 0 0)" } }, { offset: 1, properties: { clipPath: "inset(0 0% 0 0)" } }],
    gsapFrom: "{ clipPath: 'inset(0 100% 0 0)', duration: 0.75, ease: 'power4.inOut' }"
  },
  {
    id: "curtain-right",
    name: "Curtain Wipe Right-to-Left",
    category: "Curtains & Wipes",
    description: "Clean clip-path curtain reveal sweeping right to left.",
    durationMs: 750,
    easing: "cubic-bezier(0.77, 0, 0.175, 1)",
    outCss: "from { opacity: 1; } to { opacity: 0.35; }",
    inCss: "from { clip-path: inset(0 0 0 100%); } to { clip-path: inset(0 0 0 0); }",
    enterKeyframes: [{ offset: 0, properties: { clipPath: "inset(0 0 0 100%)" } }, { offset: 1, properties: { clipPath: "inset(0 0 0 0%)" } }],
    gsapFrom: "{ clipPath: 'inset(0 0 0 100%)', duration: 0.75, ease: 'power4.inOut' }"
  },
  {
    id: "curtain-up",
    name: "Curtain Rise Bottom-to-Top",
    category: "Curtains & Wipes",
    description: "Vertical stage curtain rising cleanly from the bottom edge.",
    durationMs: 750,
    easing: "cubic-bezier(0.77, 0, 0.175, 1)",
    outCss: "from { transform: translateY(0); } to { transform: translateY(-40px); opacity: 0.3; }",
    inCss: "from { clip-path: inset(100% 0 0 0); } to { clip-path: inset(0 0 0 0); }",
    enterKeyframes: [{ offset: 0, properties: { clipPath: "inset(100% 0 0 0)" } }, { offset: 1, properties: { clipPath: "inset(0% 0 0 0)" } }],
    gsapFrom: "{ clipPath: 'inset(100% 0 0 0)', duration: 0.75, ease: 'power4.inOut' }"
  },
  {
    id: "split-doors-horizontal",
    name: "Split Doors Horizontal Open",
    category: "Curtains & Wipes",
    description: "Center vertical seam splits open outward like theater doors.",
    durationMs: 800,
    easing: "cubic-bezier(0.65, 0, 0.35, 1)",
    outCss: "from { opacity: 1; } to { opacity: 0.25; }",
    inCss: "from { clip-path: inset(0 50% 0 50%); } to { clip-path: inset(0 0 0 0); }",
    enterKeyframes: [{ offset: 0, properties: { clipPath: "inset(0 50% 0 50%)" } }, { offset: 1, properties: { clipPath: "inset(0 0% 0 0%)" } }],
    gsapFrom: "{ clipPath: 'inset(0 50% 0 50%)', duration: 0.8, ease: 'power3.inOut' }"
  },
  {
    id: "diagonal-wipe-ne",
    name: "Diagonal Slash Wipe (NE)",
    category: "Curtains & Wipes",
    description: "Angled polygon wipe sweeping diagonally across the viewport.",
    durationMs: 800,
    easing: "cubic-bezier(0.77, 0, 0.175, 1)",
    outCss: "from { opacity: 1; } to { opacity: 0.3; }",
    inCss: "from { clip-path: polygon(0 100%, 0 100%, 0 100%, 0 100%); } to { clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%); }",
    enterKeyframes: [
      { offset: 0, properties: { clipPath: "polygon(0 100%, 0 100%, 0 100%, 0 100%)" } },
      { offset: 1, properties: { clipPath: "polygon(0 0, 100% 0, 100% 100%, 0 100%)" } }
    ],
    gsapFrom: "{ clipPath: 'polygon(0 100%, 0 100%, 0 100%, 0 100%)', duration: 0.8, ease: 'power3.inOut' }"
  },

  // 13-17: Geometric & Iris
  {
    id: "iris-circle-expand",
    name: "Iris Circle Expand (Center)",
    category: "Geometric & Iris",
    description: "Expanding circular iris mask radiating from viewport center.",
    durationMs: 850,
    easing: "cubic-bezier(0.65, 0, 0.35, 1)",
    outCss: "from { opacity: 1; } to { opacity: 0.8; }",
    inCss: "from { clip-path: circle(0% at 50% 50%); } to { clip-path: circle(150% at 50% 50%); }",
    enterKeyframes: [{ offset: 0, properties: { clipPath: "circle(0% at 50% 50%)" } }, { offset: 1, properties: { clipPath: "circle(150% at 50% 50%)" } }],
    gsapFrom: "{ clipPath: 'circle(0% at 50% 50%)', duration: 0.85, ease: 'power3.inOut' }"
  },
  {
    id: "iris-circle-corner",
    name: "Radial Corner Iris Bloom",
    category: "Geometric & Iris",
    description: "Circular reveal blooming outward from the top-right corner.",
    durationMs: 850,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    outCss: "from { opacity: 1; } to { opacity: 0.6; }",
    inCss: "from { clip-path: circle(0% at 100% 0%); } to { clip-path: circle(160% at 100% 0%); }",
    enterKeyframes: [{ offset: 0, properties: { clipPath: "circle(0% at 100% 0%)" } }, { offset: 1, properties: { clipPath: "circle(160% at 100% 0%)" } }],
    gsapFrom: "{ clipPath: 'circle(0% at 100% 0%)', duration: 0.85, ease: 'expo.out' }"
  },
  {
    id: "diamond-reveal",
    name: "Geometric Diamond Reveal",
    category: "Geometric & Iris",
    description: "Sharp 4-point diamond polygon expanding to fill the screen.",
    durationMs: 800,
    easing: "cubic-bezier(0.77, 0, 0.175, 1)",
    outCss: "from { opacity: 1; } to { opacity: 0.3; }",
    inCss: "from { clip-path: polygon(50% 50%, 50% 50%, 50% 50%, 50% 50%); } to { clip-path: polygon(50% -60%, 160% 50%, 50% 160%, -60% 50%); }",
    enterKeyframes: [
      { offset: 0, properties: { clipPath: "polygon(50% 50%, 50% 50%, 50% 50%, 50% 50%)" } },
      { offset: 1, properties: { clipPath: "polygon(50% -60%, 160% 50%, 50% 160%, -60% 50%)" } }
    ],
    gsapFrom: "{ clipPath: 'polygon(50% 50%, 50% 50%, 50% 50%, 50% 50%)', duration: 0.8, ease: 'power3.inOut' }"
  },
  {
    id: "spotlight-ellipse-reveal",
    name: "Spotlight Ellipse Sweep",
    category: "Geometric & Iris",
    description: "Wide elliptical spotlight aperture opening from bottom center.",
    durationMs: 850,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    outCss: "from { opacity: 1; } to { opacity: 0.4; }",
    inCss: "from { clip-path: ellipse(0% 0% at 50% 100%); } to { clip-path: ellipse(150% 140% at 50% 100%); }",
    enterKeyframes: [
      { offset: 0, properties: { clipPath: "ellipse(0% 0% at 50% 100%)" } },
      { offset: 1, properties: { clipPath: "ellipse(150% 140% at 50% 100%)" } }
    ],
    gsapFrom: "{ clipPath: 'ellipse(0% 0% at 50% 100%)', duration: 0.85, ease: 'expo.out' }"
  },
  {
    id: "rounded-frame-expand",
    name: "Rounded Card Frame Expand",
    category: "Geometric & Iris",
    description: "Inset rounded card frame expanding smoothly into full-bleed viewport.",
    durationMs: 700,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    outCss: "from { opacity: 1; } to { opacity: 0.35; }",
    inCss: "from { clip-path: inset(18% 18% 18% 18% round 32px); opacity: 0.5; } to { clip-path: inset(0% 0% 0% 0% round 0px); opacity: 1; }",
    enterKeyframes: [
      { offset: 0, properties: { clipPath: "inset(18% 18% 18% 18% round 32px)", opacity: 0.5 } },
      { offset: 1, properties: { clipPath: "inset(0% 0% 0% 0% round 0px)", opacity: 1 } }
    ],
    gsapFrom: "{ clipPath: 'inset(18% 18% 18% 18% round 32px)', opacity: 0.5, duration: 0.7, ease: 'power3.out' }"
  },

  // 18-22: Slides & Sheets
  {
    id: "slide-push-left",
    name: "Push Slide Left",
    category: "Slides & Sheets",
    description: "Native mobile-style horizontal push sliding incoming route from right.",
    durationMs: 600,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    outCss: "from { transform: translateX(0); } to { transform: translateX(-100%); }",
    inCss: "from { transform: translateX(100%); } to { transform: translateX(0); }",
    enterKeyframes: [{ offset: 0, properties: { transform: "translateX(100%)" } }, { offset: 1, properties: { transform: "translateX(0%)" } }],
    gsapFrom: "{ xPercent: 100, duration: 0.6, ease: 'power3.out' }"
  },
  {
    id: "slide-push-right",
    name: "Push Slide Right",
    category: "Slides & Sheets",
    description: "Reverse horizontal push sliding incoming route from left.",
    durationMs: 600,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    outCss: "from { transform: translateX(0); } to { transform: translateX(100%); }",
    inCss: "from { transform: translateX(-100%); } to { transform: translateX(0); }",
    enterKeyframes: [{ offset: 0, properties: { transform: "translateX(-100%)" } }, { offset: 1, properties: { transform: "translateX(0%)" } }],
    gsapFrom: "{ xPercent: -100, duration: 0.6, ease: 'power3.out' }"
  },
  {
    id: "slide-over-up",
    name: "Sheet Slide Over Up",
    category: "Slides & Sheets",
    description: "Layered bottom sheet gliding upward over a subtly dimmed previous page.",
    durationMs: 650,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    outCss: "from { transform: scale(1); opacity: 1; } to { transform: scale(0.95); opacity: 0.4; }",
    inCss: "from { transform: translateY(100%); } to { transform: translateY(0); }",
    enterKeyframes: [{ offset: 0, properties: { transform: "translateY(100%)" } }, { offset: 1, properties: { transform: "translateY(0%)" } }],
    gsapFrom: "{ yPercent: 100, duration: 0.65, ease: 'power3.out' }"
  },
  {
    id: "slide-over-down",
    name: "Sheet Pull Down",
    category: "Slides & Sheets",
    description: "Top sheet dropping down smoothly with gentle parallax depth.",
    durationMs: 650,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    outCss: "from { transform: scale(1); opacity: 1; } to { transform: scale(0.95); opacity: 0.4; }",
    inCss: "from { transform: translateY(-100%); } to { transform: translateY(0); }",
    enterKeyframes: [{ offset: 0, properties: { transform: "translateY(-100%)" } }, { offset: 1, properties: { transform: "translateY(0%)" } }],
    gsapFrom: "{ yPercent: -100, duration: 0.65, ease: 'power3.out' }"
  },
  {
    id: "parallax-glide-left",
    name: "Parallax Depth Slide",
    category: "Slides & Sheets",
    description: "Incoming route glides fast while outgoing view drifts slowly behind.",
    durationMs: 700,
    easing: "cubic-bezier(0.16, 1, 0.3, 1)",
    outCss: "from { transform: translateX(0); opacity: 1; } to { transform: translateX(-25%); opacity: 0.3; }",
    inCss: "from { transform: translateX(100%); opacity: 0.8; } to { transform: translateX(0); opacity: 1; }",
    enterKeyframes: [{ offset: 0, properties: { transform: "translateX(80%)", opacity: 0.6 } }, { offset: 1, properties: { transform: "translateX(0%)", opacity: 1 } }],
    gsapFrom: "{ xPercent: 80, opacity: 0.6, duration: 0.7, ease: 'expo.out' }"
  },

  // 23-27: 3D & Perspective
  {
    id: "cube-rotate-left",
    name: "3D Cube Rotate Left",
    category: "3D & Perspective",
    description: "Perspective 3D cube turn rotating outgoing view -90deg and incoming from +90deg.",
    durationMs: 800,
    easing: "cubic-bezier(0.4, 0, 0.2, 1)",
    perspective: true,
    outCss: "from { transform: rotateY(0deg); opacity: 1; } to { transform: rotateY(-90deg) scale(0.9); opacity: 0; }",
    inCss: "from { transform: rotateY(90deg) scale(0.9); opacity: 0; } to { transform: rotateY(0deg) scale(1); opacity: 1; }",
    enterKeyframes: [{ offset: 0, properties: { transform: "perspective(1200px) rotateY(45deg) scale(0.92)", opacity: 0 } }, { offset: 1, properties: { transform: "perspective(1200px) rotateY(0deg) scale(1)", opacity: 1 } }],
    gsapFrom: "{ rotationY: 65, scale: 0.9, opacity: 0, transformPerspective: 1200, duration: 0.8, ease: 'power2.inOut' }"
  },
  {
    id: "cube-rotate-right",
    name: "3D Cube Rotate Right",
    category: "3D & Perspective",
    description: "Reverse 3D cube spin turning cleanly from the left hinge.",
    durationMs: 800,
    easing: "cubic-bezier(0.4, 0, 0.2, 1)",
    perspective: true,
    outCss: "from { transform: rotateY(0deg); opacity: 1; } to { transform: rotateY(90deg) scale(0.9); opacity: 0; }",
    inCss: "from { transform: rotateY(-90deg) scale(0.9); opacity: 0; } to { transform: rotateY(0deg) scale(1); opacity: 1; }",
    enterKeyframes: [{ offset: 0, properties: { transform: "perspective(1200px) rotateY(-45deg) scale(0.92)", opacity: 0 } }, { offset: 1, properties: { transform: "perspective(1200px) rotateY(0deg) scale(1)", opacity: 1 } }],
    gsapFrom: "{ rotationY: -65, scale: 0.9, opacity: 0, transformPerspective: 1200, duration: 0.8, ease: 'power2.inOut' }"
  },
  {
    id: "cube-rotate-up",
    name: "3D Vertical Cube Flip",
    category: "3D & Perspective",
    description: "X-axis vertical 3D perspective roll between pages.",
    durationMs: 800,
    easing: "cubic-bezier(0.4, 0, 0.2, 1)",
    perspective: true,
    outCss: "from { transform: rotateX(0deg); opacity: 1; } to { transform: rotateX(80deg) scale(0.9); opacity: 0; }",
    inCss: "from { transform: rotateX(-80deg) scale(0.9); opacity: 0; } to { transform: rotateX(0deg) scale(1); opacity: 1; }",
    enterKeyframes: [{ offset: 0, properties: { transform: "perspective(1200px) rotateX(-40deg) scale(0.94)", opacity: 0 } }, { offset: 1, properties: { transform: "perspective(1200px) rotateX(0deg) scale(1)", opacity: 1 } }],
    gsapFrom: "{ rotationX: -55, scale: 0.92, opacity: 0, transformPerspective: 1200, duration: 0.8, ease: 'power2.inOut' }"
  },
  {
    id: "card-flip-y",
    name: "3D Card Flip Y-Axis",
    category: "3D & Perspective",
    description: "Full-page 180-degree card flip reveal.",
    durationMs: 750,
    easing: "cubic-bezier(0.34, 1.56, 0.64, 1)",
    perspective: true,
    outCss: "from { transform: rotateY(0deg); opacity: 1; } to { transform: rotateY(90deg); opacity: 0; }",
    inCss: "from { transform: rotateY(-90deg); opacity: 0; } to { transform: rotateY(0deg); opacity: 1; }",
    enterKeyframes: [{ offset: 0, properties: { transform: "perspective(1000px) rotateY(-60deg)", opacity: 0 } }, { offset: 1, properties: { transform: "perspective(1000px) rotateY(0deg)", opacity: 1 } }],
    gsapFrom: "{ rotationY: -90, opacity: 0, transformPerspective: 1000, duration: 0.75, ease: 'back.out(1.2)' }"
  },
  {
    id: "origami-unfold",
    name: "Origami Perspective Unfold",
    category: "3D & Perspective",
    description: "Top-hinged architectural fold dropping forward into flat focus.",
    durationMs: 850,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    perspective: true,
    outCss: "from { transform: scale(1); opacity: 1; } to { transform: scale(0.88) translateY(30px); opacity: 0; }",
    inCss: "from { transform: rotateX(-35deg) translateY(-40px) scale(0.92); opacity: 0; } to { transform: rotateX(0deg) translateY(0) scale(1); opacity: 1; }",
    enterKeyframes: [{ offset: 0, properties: { transform: "perspective(1200px) rotateX(-30deg) translateY(-30px) scale(0.94)", opacity: 0 } }, { offset: 1, properties: { transform: "perspective(1200px) rotateX(0deg) translateY(0px) scale(1)", opacity: 1 } }],
    gsapFrom: "{ rotationX: -35, y: -40, scale: 0.92, opacity: 0, transformPerspective: 1200, duration: 0.85, ease: 'power3.out' }"
  },

  // 28-30: Kinetic & Creative (+ Zoom Morph / Elastic / Glitch)
  {
    id: "zoom-in-morph",
    name: "Depth Zoom-In Morph",
    category: "Kinetic & Creative",
    description: "Camera fly-through zoom pushing forward into the destination page.",
    durationMs: 650,
    easing: "cubic-bezier(0.16, 1, 0.3, 1)",
    outCss: "from { transform: scale(1); opacity: 1; } to { transform: scale(1.16); opacity: 0; }",
    inCss: "from { transform: scale(0.86); opacity: 0; } to { transform: scale(1); opacity: 1; }",
    enterKeyframes: [{ offset: 0, properties: { transform: "scale(0.86)", opacity: 0 } }, { offset: 1, properties: { transform: "scale(1)", opacity: 1 } }],
    gsapFrom: "{ scale: 0.86, opacity: 0, duration: 0.65, ease: 'expo.out' }"
  },
  {
    id: "zoom-out-recede",
    name: "Recede Zoom-Out Scale",
    category: "Kinetic & Creative",
    description: "Outgoing view shrinks away while incoming page settles from 1.12x.",
    durationMs: 650,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    outCss: "from { transform: scale(1); opacity: 1; } to { transform: scale(0.84); opacity: 0; }",
    inCss: "from { transform: scale(1.12); opacity: 0; } to { transform: scale(1); opacity: 1; }",
    enterKeyframes: [{ offset: 0, properties: { transform: "scale(1.12)", opacity: 0 } }, { offset: 1, properties: { transform: "scale(1)", opacity: 1 } }],
    gsapFrom: "{ scale: 1.12, opacity: 0, duration: 0.65, ease: 'power3.out' }"
  },
  {
    id: "skew-velocity-glide",
    name: "Kinetic Skew Velocity Glide",
    category: "Kinetic & Creative",
    description: "High-speed horizontal glide with subtle motion skew snapping straight.",
    durationMs: 650,
    easing: "cubic-bezier(0.16, 1, 0.3, 1)",
    outCss: "from { transform: skewX(0deg) translateX(0); opacity: 1; } to { transform: skewX(-8deg) translateX(-40%); opacity: 0; }",
    inCss: "from { transform: skewX(8deg) translateX(40%); opacity: 0; } to { transform: skewX(0deg) translateX(0); opacity: 1; }",
    enterKeyframes: [{ offset: 0, properties: { transform: "skewX(8deg) translateX(35%)", opacity: 0 } }, { offset: 1, properties: { transform: "skewX(0deg) translateX(0%)", opacity: 1 } }],
    gsapFrom: "{ skewX: 8, xPercent: 35, opacity: 0, duration: 0.65, ease: 'expo.out' }"
  },
  {
    id: "elastic-spring-drop",
    name: "Elastic Spring Bounce Drop",
    category: "Kinetic & Creative",
    description: "Playful spring-overshoot vertical entrance for interactive experiences.",
    durationMs: 750,
    easing: "cubic-bezier(0.34, 1.56, 0.64, 1)",
    outCss: "from { opacity: 1; } to { opacity: 0; transform: translateY(20px); }",
    inCss: "from { opacity: 0; transform: translateY(-48px) scale(0.96); } to { opacity: 1; transform: translateY(0) scale(1); }",
    enterKeyframes: [{ offset: 0, properties: { transform: "translateY(-44px) scale(0.96)", opacity: 0 } }, { offset: 1, properties: { transform: "translateY(0px) scale(1)", opacity: 1 } }],
    gsapFrom: "{ y: -48, scale: 0.96, opacity: 0, duration: 0.75, ease: 'back.out(1.7)' }"
  },
  {
    id: "glitch-rgb-flash",
    name: "Cyberpunk Glitch Flash Cut",
    category: "Kinetic & Creative",
    description: "Rapid digital contrast shift & micro-jitter cut between views.",
    durationMs: 500,
    easing: "steps(6, end)",
    outCss: "0% { opacity: 1; filter: contrast(1); } 50% { transform: translateX(-6px); filter: contrast(2.2) hue-rotate(45deg); } 100% { opacity: 0; }",
    inCss: "0% { opacity: 0; transform: translateX(8px); filter: contrast(2.2) hue-rotate(-45deg); } 60% { opacity: 1; transform: translateX(-3px); } 100% { opacity: 1; transform: translateX(0); filter: none; }",
    enterKeyframes: [
      { offset: 0, properties: { opacity: 0, transform: "translateX(10px)", filter: "contrast(2) hue-rotate(-30deg)" } },
      { offset: 0.6, properties: { opacity: 1, transform: "translateX(-4px)", filter: "contrast(1.3)" } },
      { offset: 1, properties: { opacity: 1, transform: "translateX(0px)", filter: "none" } }
    ],
    gsapFrom: "{ x: 10, opacity: 0, filter: 'contrast(2)', duration: 0.45, ease: 'steps(5)' }"
  }
];

function buildTransitionCss(def: RawTransitionDef): string {
  const outName = `vb-vt-out-${def.id}`;
  const inName = `vb-vt-in-${def.id}`;
  const sec = (def.durationMs / 1000).toFixed(2);
  return `/* VisualBliss Page Transition: ${def.name} (${def.id}) */
@view-transition { navigation: auto; }
${def.perspective ? "::view-transition { perspective: 1200px; }\n" : ""}@keyframes ${outName} { ${def.outCss} }
@keyframes ${inName} { ${def.inCss} }
::view-transition-old(root) { animation: ${sec}s ${def.easing} both ${outName}; }
::view-transition-new(root) { animation: ${sec}s ${def.easing} both ${inName}; }
@media (prefers-reduced-motion: reduce) {
  ::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*) { animation: none !important; }
}`;
}

function buildBarbaSnippet(def: RawTransitionDef): string {
  return `// ${def.name} — Barba.js + GSAP Page Transition
import barba from "@barba/core";
import gsap from "gsap";

barba.init({
  sync: true,
  transitions: [{
    name: "${def.id}",
    leave(data) {
      return gsap.to(data.current.container, { opacity: 0, duration: ${(def.durationMs / 1500).toFixed(2)}, ease: "power2.inOut" });
    },
    enter(data) {
      window.scrollTo(0, 0);
      return gsap.from(data.next.container, ${def.gsapFrom});
    }
  }]
});`;
}

export const ANIMATED_PAGE_TRANSITIONS: AnimatedPageTransition[] = RAW_TRANSITIONS.map((def) => ({
  id: def.id,
  name: def.name,
  category: def.category,
  license: "MIT / Free CSS View Transitions API",
  description: def.description,
  durationMs: def.durationMs,
  easing: def.easing,
  outKeyframeCss: def.outCss,
  inKeyframeCss: def.inCss,
  enterKeyframes: def.enterKeyframes,
  viewTransitionCss: buildTransitionCss(def),
  barbaGsapSnippet: buildBarbaSnippet(def)
}));

/**
 * Applies any of the 30 animated page transitions directly to the active webpage (and exports):
 * - Injects the CSS View Transitions API rules cleanly into website.customCss (replacing any prior page transition block)
 * - Registers a previewable MotionTimeline on the active page root so Motion Studio & Preview play it immediately!
 */
export function applyPageTransitionToWebsite(
  websiteInput: WebsiteIR,
  transitionId: string
): { website: WebsiteIR; transition: AnimatedPageTransition } {
  const transition = ANIMATED_PAGE_TRANSITIONS.find((t) => t.id === transitionId);
  if (!transition) throw new Error(`Unknown page transition "${transitionId}"`);

  const next = WebsiteIRSchema.parse(structuredClone(websiteInput));
  const activePage = getActivePage(next);

  const markerStart = "/* vb-page-transition:start */";
  const markerEnd = "/* vb-page-transition:end */";
  let css = next.customCss ?? "";
  const sIdx = css.indexOf(markerStart);
  if (sIdx !== -1) {
    const eIdx = css.indexOf(markerEnd, sIdx);
    if (eIdx !== -1) {
      css = `${css.slice(0, sIdx)}${css.slice(eIdx + markerEnd.length)}`.trim();
    }
  }
  const block = `${markerStart}\n${transition.viewTransitionCss}\n${markerEnd}`;
  next.customCss = [css, block].filter(Boolean).join("\n\n").slice(0, 1_500_000);

  // Mark page root with Barba/View-Transition data attributes
  const existingData = (activePage.root.props.dataAttrs && typeof activePage.root.props.dataAttrs === "object")
    ? { ...(activePage.root.props.dataAttrs as Record<string, string>) }
    : {};
  activePage.root.props.dataAttrs = {
    ...existingData,
    "data-vb-page-transition": transition.id,
    "data-barba": "container"
  };

  // Upsert a live MotionTimeline on the page root (replacing prior page-transition timeline for this page)
  next.motion.timelines = next.motion.timelines.filter(
    (tl) => !(tl.pageId === activePage.id && tl.id.startsWith("tl-page-transition-"))
  );
  next.motion.timelines.push(
    MotionTimelineSchema.parse({
      id: `tl-page-transition-${activePage.id}-${transition.id}`,
      name: `Page Transition: ${transition.name}`,
      targetNodeId: activePage.root.id,
      targetSelector: `[data-vb-id="${activePage.root.id}"]`,
      targetMode: "element",
      pageId: activePage.id,
      trigger: { type: "load", once: true },
      durationMs: transition.durationMs,
      delayMs: 0,
      easing: "power2.out",
      iterations: 1,
      presetId: transition.id,
      generatedCode: transition.barbaGsapSnippet,
      keyframes: transition.enterKeyframes,
      reducedMotionBehavior: "instantEnd"
    })
  );

  next.root = activePage.root;
  return { website: WebsiteIRSchema.parse(next), transition };
}
