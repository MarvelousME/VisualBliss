import {
  WebsiteIRSchema,
  collectAllNodes,
  getActivePage,
  type WebsiteIR,
  type WebsiteNode
} from "@visualbliss/shared";
import type { LibraryEntry } from "./catalog";

export interface WebpageLayoutTemplate {
  id: string;
  name: string;
  category: string;
  license: string;
  description: string;
  tags: string[];
  accentColor: string;
  surfaceColor: string;
  sectionsCount: number;
  root: WebsiteNode;
}

function makeLayout(cfg: {
  id: string;
  name: string;
  category: string;
  description: string;
  tags: string[];
  bg: string;
  text: string;
  accent: string;
  cardBg: string;
  eyebrow: string;
  headline: string;
  subcopy: string;
  ctaLabel: string;
  secondaryCta?: string;
  gridCols?: number;
  cards: Array<{ title: string; body: string; meta?: string }>;
  footerCta?: string;
}): WebpageLayoutTemplate {
  const p = cfg.id.replace(/[^a-z0-9]/gi, "").slice(0, 14);
  const navLinks = ["Overview", "Features", "Work", "Pricing", "Contact"];

  const headerNode: WebsiteNode = {
    id: `${p}-nav`,
    type: "nav",
    tagName: "nav",
    name: "Header Navigation",
    props: { "aria-label": "Primary navigation" },
    styles: {
      base: {
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "18px 6%",
        borderBottom: "1px solid rgba(128,128,128,0.18)",
        background: cfg.bg,
        color: cfg.text
      }
    },
    children: [
      { id: `${p}-brand`, type: "heading", tagName: "h3", name: "Brand Logo", props: { text: cfg.name.split(" ")[0] }, styles: { base: { margin: "0", fontSize: "18px", fontWeight: "800", letterSpacing: "-0.02em" } }, children: [] },
      {
        id: `${p}-links`,
        type: "container",
        tagName: "div",
        name: "Nav Links",
        props: {},
        styles: { base: { display: "flex", gap: "20px", alignItems: "center", flexWrap: "wrap" } },
        children: navLinks.map((lbl, idx) => ({
          id: `${p}-lnk-${idx + 1}`,
          type: "link",
          tagName: "a",
          name: lbl,
          props: { text: lbl, href: `#${lbl.toLowerCase()}` },
          styles: { base: { color: cfg.text, textDecoration: "none", fontSize: "13px", opacity: "0.8" } },
          children: []
        }))
      }
    ]
  };

  const heroNode: WebsiteNode = {
    id: `${p}-hero`,
    type: "section",
    tagName: "section",
    name: "Hero Section",
    props: {},
    styles: {
      base: {
        padding: "76px 6% 56px",
        background: cfg.bg,
        color: cfg.text,
        display: "grid",
        gap: "18px"
      },
      mobile: { padding: "48px 5%" }
    },
    children: [
      { id: `${p}-eyebrow`, type: "text", tagName: "span", name: "Eyebrow", props: { text: cfg.eyebrow }, styles: { base: { fontSize: "12px", fontWeight: "700", letterSpacing: "0.14em", textTransform: "uppercase", color: cfg.accent } }, children: [] },
      { id: `${p}-h1`, type: "heading", tagName: "h1", name: "Headline", props: { text: cfg.headline }, styles: { base: { margin: "0", fontSize: "clamp(2.2rem, 5.2vw, 4.4rem)", lineHeight: "1.02", letterSpacing: "-0.03em", maxWidth: "820px" } }, children: [] },
      { id: `${p}-sub`, type: "text", tagName: "p", name: "Lead Copy", props: { text: cfg.subcopy }, styles: { base: { margin: "0", fontSize: "17px", lineHeight: "1.6", maxWidth: "640px", opacity: "0.78" } }, children: [] },
      {
        id: `${p}-actions`,
        type: "container",
        tagName: "div",
        name: "Hero Actions",
        props: {},
        styles: { base: { display: "flex", gap: "12px", flexWrap: "wrap", marginTop: "8px" } },
        children: [
          {
            id: `${p}-cta`,
            type: "button",
            tagName: "button",
            name: "Primary CTA",
            props: { text: cfg.ctaLabel },
            styles: { base: { padding: "13px 24px", borderRadius: "999px", border: "0", background: cfg.accent, color: "#111311", fontWeight: "700", fontSize: "14px", cursor: "pointer" } },
            children: []
          },
          ...(cfg.secondaryCta
            ? [{
                id: `${p}-cta2`,
                type: "link" as const,
                tagName: "a",
                name: "Secondary CTA",
                props: { text: cfg.secondaryCta, href: "#details" },
                styles: { base: { padding: "13px 22px", borderRadius: "999px", border: "1px solid rgba(128,128,128,0.35)", color: cfg.text, textDecoration: "none", fontSize: "14px" } },
                children: []
              }]
            : [])
        ]
      }
    ]
  };

  const gridNode: WebsiteNode = {
    id: `${p}-grid-sec`,
    type: "section",
    tagName: "section",
    name: "Content Grid Section",
    props: {},
    styles: {
      base: {
        padding: "40px 6% 68px",
        background: cfg.bg,
        color: cfg.text,
        display: "grid",
        gridTemplateColumns: `repeat(${cfg.gridCols ?? 3}, minmax(0, 1fr))`,
        gap: "18px"
      },
      mobile: { gridTemplateColumns: "1fr", padding: "32px 5%" }
    },
    children: cfg.cards.map((card, i): WebsiteNode => ({
      id: `${p}-card-${i + 1}`,
      type: "container",
      tagName: "div",
      name: card.title,
      props: { className: "vb-layout-card" },
      styles: {
        base: {
          padding: "24px",
          borderRadius: "14px",
          background: cfg.cardBg,
          border: "1px solid rgba(128,128,128,0.18)",
          display: "grid",
          gap: "8px",
          alignContent: "start"
        }
      },
      children: [
        ...(card.meta
          ? [{ id: `${p}-cmeta-${i + 1}`, type: "text" as const, tagName: "span", name: "Card Meta", props: { text: card.meta }, styles: { base: { fontSize: "11px", fontWeight: "700", color: cfg.accent, textTransform: "uppercase", letterSpacing: "0.08em" } }, children: [] }]
          : []),
        { id: `${p}-ctitle-${i + 1}`, type: "heading", tagName: "h3", name: "Card Title", props: { text: card.title }, styles: { base: { margin: "0", fontSize: "19px" } }, children: [] },
        { id: `${p}-cbody-${i + 1}`, type: "text", tagName: "p", name: "Card Body", props: { text: card.body }, styles: { base: { margin: "0", fontSize: "14px", lineHeight: "1.55", opacity: "0.78" } }, children: [] }
      ]
    }))
  };

  const footerNode: WebsiteNode = {
    id: `${p}-footer`,
    type: "section",
    tagName: "footer",
    name: "Footer Banner",
    props: {},
    styles: {
      base: {
        padding: "44px 6%",
        background: cfg.cardBg,
        color: cfg.text,
        borderTop: "1px solid rgba(128,128,128,0.18)",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        flexWrap: "wrap",
        gap: "16px"
      }
    },
    children: [
      { id: `${p}-ft-title`, type: "heading", tagName: "h3", name: "Footer Headline", props: { text: cfg.footerCta ?? `Built with ${cfg.name}` }, styles: { base: { margin: "0", fontSize: "20px" } }, children: [] },
      { id: `${p}-ft-btn`, type: "button", tagName: "button", name: "Footer Action", props: { text: cfg.ctaLabel }, styles: { base: { padding: "11px 20px", borderRadius: "999px", border: "0", background: cfg.accent, color: "#111311", fontWeight: "700", cursor: "pointer" } }, children: [] }
    ]
  };

  return {
    id: cfg.id,
    name: cfg.name,
    category: cfg.category,
    license: "MIT / Free Open-Source Layout",
    description: cfg.description,
    tags: cfg.tags,
    accentColor: cfg.accent,
    surfaceColor: cfg.bg,
    sectionsCount: 4,
    root: {
      id: `${p}-root`,
      type: "section",
      tagName: "section",
      name: cfg.name,
      props: { className: `vb-layout-${cfg.id}` },
      styles: { base: { margin: "0", padding: "0", background: cfg.bg, color: cfg.text, minHeight: "100vh" } },
      children: [headerNode, heroNode, gridNode, footerNode]
    }
  };
}

export const FREE_WEBPAGE_LAYOUTS: WebpageLayoutTemplate[] = [
  makeLayout({
    id: "layout-saas-bento",
    name: "SaaS Hero + Bento Grid",
    category: "SaaS & Startup",
    description: "Dark modern SaaS landing page with asymmetric Bento feature grid and conversion banner.",
    tags: ["saas", "bento", "dark", "landing"],
    bg: "#0e1116", text: "#f4f6f8", accent: "#b8cf66", cardBg: "#161b22",
    eyebrow: "NEXT-GEN PLATFORM", headline: "Ship visual systems 10x faster.", subcopy: "Unify design tokens, motion timelines, and multi-framework code exports in one workspace.",
    ctaLabel: "Start Free Trial", secondaryCta: "Watch Demo", gridCols: 3,
    cards: [
      { meta: "01 · Speed", title: "Instant Edge Deploys", body: "Zero-config global previews and immutable revision rollbacks." },
      { meta: "02 · Motion", title: "GSAP & ScrollTrigger", body: "Keyframes, scroll scrub, and prefers-reduced-motion compliance." },
      { meta: "03 · Scale", title: "Multi-Tenant Governance", body: "RBAC, POPIA compliance, and encrypted secret rotation." }
    ]
  }),
  makeLayout({
    id: "layout-agency-editorial",
    name: "Agency Editorial Portfolio",
    category: "Portfolio & Agency",
    description: "Warm cream architectural studio portfolio with crisp serif-inspired scale and 2-column case studies.",
    tags: ["agency", "portfolio", "editorial", "light"],
    bg: "#f5f2ea", text: "#18201b", accent: "#b8cf66", cardBg: "#ebe6da",
    eyebrow: "DESIGN & ENGINEERING STUDIO", headline: "Digital flagships built for permanence.", subcopy: "We partner with category leaders to craft responsive web architecture, identity systems, and kinetic storytelling.",
    ctaLabel: "Start a Project", secondaryCta: "View Case Studies", gridCols: 2,
    cards: [
      { meta: "Case Study · 2026", title: "Karoo Architecture House", body: "Full editorial rebrand, WebGL pavilion tour, and headless CMS publishing." },
      { meta: "Case Study · 2026", title: "Solstice Renewable Grid", body: "Interactive live telemetry dashboard and investor communications hub." }
    ]
  }),
  makeLayout({
    id: "layout-ecommerce-storefront",
    name: "E-Commerce Flagship Storefront",
    category: "E-Commerce",
    description: "Clean merchandising storefront with hero collection drop and 3-column product showcase cards.",
    tags: ["ecommerce", "shop", "products", "retail"],
    bg: "#ffffff", text: "#141619", accent: "#e8b949", cardBg: "#f6f6f7",
    eyebrow: "AUTUMN / WINTER COLLECTION", headline: "Precision crafted everyday gear.", subcopy: "Small-batch industrial goods engineered for longevity with carbon-neutral express shipping.",
    ctaLabel: "Shop Collection", secondaryCta: "Explore Lookbook", gridCols: 3,
    cards: [
      { meta: "$189 · In Stock", title: "Monolith Carry Pack", body: "Weatherproof ballistic nylon with modular magnetic compartments." },
      { meta: "$124 · Best Seller", title: "Aero Titanium Flask", body: "Double-wall vacuum insulated matte titanium vessel." },
      { meta: "$249 · Limited", title: "Chrono Field Watch", body: "Sapphire crystal, Japanese automatic movement, 100m water resistance." }
    ]
  }),
  makeLayout({
    id: "layout-pricing-matrix",
    name: "SaaS Pricing & Tier Matrix",
    category: "SaaS & Startup",
    description: "Conversion-focused 3-tier pricing architecture with transparent feature comparisons.",
    tags: ["pricing", "saas", "plans", "conversion"],
    bg: "#111318", text: "#eef2f6", accent: "#38bdf8", cardBg: "#1a1f29",
    eyebrow: "TRANSPARENT PRICING", headline: "Plans that scale from solo to enterprise.", subcopy: "Start free with full local presets and upgrade anytime with zero lock-in.",
    ctaLabel: "Choose Plan", secondaryCta: "Contact Sales", gridCols: 3,
    cards: [
      { meta: "$0 / month", title: "Starter", body: "Up to 5 seats, full visual builder, HTML exports, and 270+ local element presets." },
      { meta: "$49 / month · Popular", title: "Pro Studio", body: "25 seats, AI Agents, WordPress bidirectional sync, and React/Next.js exports." },
      { meta: "Custom · SLA", title: "Enterprise", body: "500+ seats, bespoke white-label branding, SSO, audit logs & dedicated support." }
    ]
  }),
  makeLayout({
    id: "layout-docs-sidebar",
    name: "Documentation & Knowledge Base",
    category: "Documentation",
    description: "Developer documentation portal with structured guides, API references, and quickstart cards.",
    tags: ["docs", "developer", "knowledge-base", "api"],
    bg: "#0b0e14", text: "#e6edf3", accent: "#58a6ff", cardBg: "#141923",
    eyebrow: "DOCUMENTATION v2.0", headline: "Everything you need to build & extend.", subcopy: "Comprehensive guides, canonical IR schemas, SDK references, and production deployment recipes.",
    ctaLabel: "Read Quickstart", secondaryCta: "API Reference", gridCols: 3,
    cards: [
      { meta: "Guide · 5 min", title: "Getting Started", body: "Install packages, configure environment secrets, and launch your first project." },
      { meta: "Reference", title: "Canonical IR v2 Schema", body: "Typed nodes, responsive breakpoints, motion timelines, and patch operations." },
      { meta: "Recipes", title: "Integrations & Exporters", body: "Wire React, Next.js, Vue, Angular, Svelte, Three.js, PixiJS, and GSAP." }
    ]
  }),
  makeLayout({
    id: "layout-analytics-dashboard",
    name: "Analytics Dashboard & KPI Shell",
    category: "Dashboard & App",
    description: "Executive KPI telemetry layout with metric cards and real-time operational highlights.",
    tags: ["dashboard", "analytics", "kpi", "saas"],
    bg: "#0f1419", text: "#f0f4f8", accent: "#34d399", cardBg: "#182028",
    eyebrow: "LIVE TELEMETRY", headline: "Operational clarity at a glance.", subcopy: "Monitor traffic velocity, conversion funnels, Core Web Vitals, and release health in real time.",
    ctaLabel: "Export Report", secondaryCta: "Configure Alerts", gridCols: 4,
    cards: [
      { meta: "+18.4% MoM", title: "$142,890", body: "Monthly Recurring Revenue across active enterprise tenants." },
      { meta: "99.98% SLA", title: "41 ms", body: "Global median edge response time across all published pages." },
      { meta: "1,284 active", title: "94 / 100", body: "Average Lighthouse accessibility & performance audit score." },
      { meta: "Zero incidents", title: "277 Presets", body: "Local component presets and 30 page transitions ready offline." }
    ]
  }),
  makeLayout({
    id: "layout-magazine-blog",
    name: "Editorial Magazine & Blog Grid",
    category: "Content & Media",
    description: "High-readability publication homepage with lead feature story and 3-column article grid.",
    tags: ["blog", "magazine", "editorial", "news"],
    bg: "#faf8f4", text: "#1a1917", accent: "#d97706", cardBg: "#ffffff",
    eyebrow: "ISSUE 42 · DIGITAL CRAFT", headline: "The future of motion on the open web.", subcopy: "Essays, engineering deep-dives, and interviews with designers pushing CSS View Transitions and WebGPU.",
    ctaLabel: "Read Cover Story", secondaryCta: "Subscribe Free", gridCols: 3,
    cards: [
      { meta: "Design Systems", title: "Fluid Typography Scales", body: "How CSS clamp() and container queries eliminate brittle breakpoint tables." },
      { meta: "Motion Craft", title: "Accessible Scroll Storytelling", body: "Honoring prefers-reduced-motion without sacrificing narrative depth." },
      { meta: "Architecture", title: "Framework-Agnostic IR", body: "Why canonical intermediate representations unlock lossless multi-editor workflows." }
    ]
  }),
  makeLayout({
    id: "layout-split-showcase",
    name: "Split-Screen 50/50 Product Showcase",
    category: "Marketing",
    description: "Bold dual-column split layout ideal for hardware launches, mobile apps, or flagship releases.",
    tags: ["split", "showcase", "launch", "product"],
    bg: "#121016", text: "#f7f5fb", accent: "#a78bfa", cardBg: "#1d1926",
    eyebrow: "INTRODUCING SERIES X", headline: "Engineered for tactile precision.", subcopy: "Anodized aluminum chassis meets studio-grade acoustics and 48-hour continuous battery endurance.",
    ctaLabel: "Pre-Order Now", secondaryCta: "Technical Specs", gridCols: 2,
    cards: [
      { meta: "Hardware", title: "CNC Unibody Enclosure", body: "Machined from aerospace-grade recycled alloy with zero visible fasteners." },
      { meta: "Software", title: "Zero-Latency Firmware", body: "Over-the-air updates with custom EQ profiles and spatial audio calibration." }
    ]
  }),
  makeLayout({
    id: "layout-developer-oss",
    name: "Developer & Open-Source Landing",
    category: "Developer",
    description: "Terminal-inspired dark open-source project homepage with MIT badge, benchmarks, and ecosystem cards.",
    tags: ["developer", "opensource", "cli", "dark"],
    bg: "#090c10", text: "#e2e8f0", accent: "#22d3ee", cardBg: "#11161d",
    eyebrow: "MIT OPEN SOURCE · v4.0", headline: "Zero-overhead web tooling for modern teams.", subcopy: "Composable primitives written in strict TypeScript with full tree-shaking and sub-second HMR.",
    ctaLabel: "npm install @pkg/core", secondaryCta: "Star on GitHub", gridCols: 3,
    cards: [
      { meta: "Type-Safe", title: "100% Strict TypeScript", body: "End-to-end Zod validation and autocompleted APIs out of the box." },
      { meta: "Portable", title: "Works Everywhere", body: "First-class adapters for React, Next.js, Vue, Angular, Svelte & Vanilla HTML." },
      { meta: "Audited", title: "Security Hardened", body: "Zero runtime eval, CSP-safe assets, and strict SSRF protections." }
    ]
  }),
  makeLayout({
    id: "layout-hospitality-dining",
    name: "Hospitality & Restaurant Booking",
    category: "Hospitality",
    description: "Warm evening dining layout featuring seasonal tasting menu highlights and reservation CTA.",
    tags: ["restaurant", "hospitality", "booking", "luxury"],
    bg: "#171412", text: "#f4ede4", accent: "#e0a96d", cardBg: "#221d1a",
    eyebrow: "CAPE TOWN · FINE DINING", headline: "Fire-kissed seasonal tasting menus.", subcopy: "Locally foraged coastal ingredients paired with small-estate biodynamic wines in an intimate dining room.",
    ctaLabel: "Reserve a Table", secondaryCta: "View Tasting Menu", gridCols: 3,
    cards: [
      { meta: "Course I", title: "Charred Heirloom Leek", body: "Smoked macadamia emulsion, coastal herbs, and crisp sourdough crumb." },
      { meta: "Course II", title: "Line-Caught Yellowtail", body: "Fermented citrus beurre blanc, fennel pollen, and charred baby gem." },
      { meta: "Course III", title: "Roasted Fig & Rooibos", body: "Honeycomb ice cream, toasted hazelnut praline, and warm caramel." }
    ]
  }),
  makeLayout({
    id: "layout-event-conference",
    name: "Tech Conference & Event Schedule",
    category: "Events",
    description: "High-energy summit landing page with keynote tracks, speaker highlights, and ticket registration.",
    tags: ["event", "conference", "schedule", "tickets"],
    bg: "#0d0b1a", text: "#f5f3ff", accent: "#f472b6", cardBg: "#181430",
    eyebrow: "OCTOBER 14–16 · GLOBAL SUMMIT", headline: "Where web engineering meets motion.", subcopy: "Three days of live workshops, browser engine keynotes, and interactive WebGPU labs with 2,500 builders.",
    ctaLabel: "Get Early-Bird Pass", secondaryCta: "Explore Agenda", gridCols: 3,
    cards: [
      { meta: "Day 1 · 09:30", title: "Keynote: View Transitions", body: "Building cinema-grade MPA and SPA transitions natively in CSS." },
      { meta: "Day 2 · 13:00", title: "Workshop: GSAP + Three.js", body: "Synchronizing scroll-driven 3D shaders with accessible DOM overlays." },
      { meta: "Day 3 · 16:00", title: "Panel: Enterprise Design Ops", body: "Scaling design systems across multi-brand SaaS organizations." }
    ]
  }),
  makeLayout({
    id: "layout-real-estate",
    name: "Real Estate Property Listings",
    category: "Real Estate",
    description: "Clean architectural property portal with featured residence listings and viewing scheduler.",
    tags: ["real-estate", "property", "listings", "architecture"],
    bg: "#f8f9fa", text: "#1c242b", accent: "#2a9d8f", cardBg: "#ffffff",
    eyebrow: "EXCLUSIVE RESIDENCES", headline: "Architectural homes curated for modern living.", subcopy: "Discover verified coastal villas, penthouses, and sustainable estates with private virtual tours.",
    ctaLabel: "Schedule Viewing", secondaryCta: "Browse Map", gridCols: 3,
    cards: [
      { meta: "4 Bed · 3.5 Bath", title: "Clifton Glass Pavilion", body: "Panoramic ocean terraces, infinity lap pool, and off-grid solar storage." },
      { meta: "3 Bed · 3 Bath", title: "Constantia Courtyard House", body: "Timber-and-stone sanctuary nestled among century-old oak trees." },
      { meta: "2 Bed · Penthouse", title: "Waterfront Sky Loft", body: "Double-volume glazing, private elevator access, and concierge amenities." }
    ]
  }),
  makeLayout({
    id: "layout-studio-gallery",
    name: "Masonry Photography & Visual Gallery",
    category: "Portfolio & Agency",
    description: "Minimal dark gallery canvas letting visual work, exhibitions, and prints take center stage.",
    tags: ["gallery", "photography", "masonry", "dark"],
    bg: "#0a0a0a", text: "#f2f2f2", accent: "#e5e5e5", cardBg: "#151515",
    eyebrow: "SELECTED WORKS · 2022–2026", headline: "Light, form, and architectural stillness.", subcopy: "Limited-edition archival pigment prints and editorial commissions photographed across southern Africa.",
    ctaLabel: "Acquire Prints", secondaryCta: "Exhibition Archive", gridCols: 3,
    cards: [
      { meta: "Series 01", title: "Namib Geometry", body: "Dawn shadows carved across shifting ochre dunes in medium format." },
      { meta: "Series 02", title: "Brutalist Concrete", body: "Monochrome architectural studies of civic landmarks in morning mist." },
      { meta: "Series 03", title: "Atlantic Horizon", body: "Long-exposure coastal studies capturing tide and atmospheric calm." }
    ]
  }),
  makeLayout({
    id: "layout-enterprise-firm",
    name: "Enterprise Consulting & Legal Firm",
    category: "Corporate",
    description: "Authoritative corporate homepage with practice area pillars, compliance credentials, and advisory CTA.",
    tags: ["corporate", "consulting", "legal", "enterprise"],
    bg: "#f4f6f9", text: "#102033", accent: "#1d4ed8", cardBg: "#ffffff",
    eyebrow: "STRATEGIC ADVISORY & GOVERNANCE", headline: "Trusted counsel for complex enterprise growth.", subcopy: "Cross-border regulatory compliance, technology M&A, and data privacy governance across 18 jurisdictions.",
    ctaLabel: "Book Consultation", secondaryCta: "Practice Areas", gridCols: 3,
    cards: [
      { meta: "Regulatory", title: "POPIA & GDPR Privacy", body: "End-to-end data governance frameworks, DPIAs, and incident response readiness." },
      { meta: "Corporate", title: "Technology Transactions", body: "SaaS licensing, IP structuring, and enterprise procurement negotiations." },
      { meta: "Advisory", title: "Board Risk & AI Policy", body: "Practical governance models for deploying autonomous AI systems safely." }
    ]
  }),
  makeLayout({
    id: "layout-link-in-bio",
    name: "Creator Link-in-Bio Micro-Site",
    category: "Personal",
    description: "Compact mobile-first creator hub with featured links, newsletter signup, and social cards.",
    tags: ["bio", "personal", "creator", "mobile"],
    bg: "#111311", text: "#f5f6f2", accent: "#b8cf66", cardBg: "#1c201c",
    eyebrow: "@CREATOR · DESIGN ENGINEER", headline: "Building open-source motion tools & guides.", subcopy: "Weekly teardowns of interactive UI engineering, GSAP recipes, and free starter kits.",
    ctaLabel: "Join Newsletter", secondaryCta: "Download Free Kit", gridCols: 2,
    cards: [
      { meta: "Featured", title: "Free Motion Starter Pack", body: "30 CSS View Transitions + 15 GSAP presets ready to drop into any site." },
      { meta: "Community", title: "Live Office Hours", body: "Every Thursday — UI critiques, WebGL debugging, and architecture Q&A." }
    ]
  })
];

export const WEBPAGE_LAYOUT_LIBRARY_ENTRIES: LibraryEntry[] = FREE_WEBPAGE_LAYOUTS.map((layout) => ({
  id: layout.id,
  kind: "template",
  name: layout.name,
  category: layout.category,
  description: `${layout.description} (${layout.license})`,
  tags: layout.tags,
  root: layout.root,
  variants: [{ id: "var-default", name: "Default" }],
  assets: []
}));

/**
 * Applies one of the 15 free webpage layouts onto the active page (replace or append mode).
 */
export function applyWebpageLayoutToWebsite(
  websiteInput: WebsiteIR,
  layoutId: string,
  mode: "replace" | "append" = "replace"
): { website: WebsiteIR; layout: WebpageLayoutTemplate } {
  const layout = FREE_WEBPAGE_LAYOUTS.find((l) => l.id === layoutId);
  if (!layout) throw new Error(`Unknown webpage layout "${layoutId}"`);

  const next = WebsiteIRSchema.parse(structuredClone(websiteInput));
  const activePage = getActivePage(next);
  const stamp = Date.now().toString(36).slice(-4);

  function cloneWithUniqueIds(node: WebsiteNode): WebsiteNode {
    return {
      ...structuredClone(node),
      id: `${node.id}-${stamp}`,
      children: node.children.map(cloneWithUniqueIds)
    };
  }

  const clonedSections = layout.root.children.map(cloneWithUniqueIds);
  if (mode === "replace") {
    activePage.root.children = clonedSections;
    activePage.root.styles = {
      ...activePage.root.styles,
      base: { ...activePage.root.styles.base, background: layout.surfaceColor }
    };
    // Prune any timelines on this page whose targetNodeId was replaced
    const validIds = new Set(collectAllNodes(activePage.root).map((n) => n.id));
    next.motion.timelines = next.motion.timelines.filter(
      (tl) => (tl.pageId && tl.pageId !== activePage.id) || validIds.has(tl.targetNodeId)
    );
  } else {
    activePage.root.children.push(...clonedSections);
  }

  next.root = activePage.root;
  return { website: WebsiteIRSchema.parse(next), layout };
}
