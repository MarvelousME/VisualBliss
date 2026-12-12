import type { WebsiteNode } from "@visualbliss/shared";

export interface UiControlItem {
  id: string;
  libraryId: string;
  name: string;
  category: string;
  description: string;
  node: WebsiteNode;
  cssSnippet?: string;
}

export interface FreeUiControlLibrary {
  id: string;
  name: string;
  version: string;
  license: string;
  npmPackage: string;
  websiteUrl: string;
  description: string;
  controls: UiControlItem[];
}

export const FREE_UI_CONTROL_LIBRARIES: FreeUiControlLibrary[] = [
  {
    id: "daisyui",
    name: "DaisyUI",
    version: "5.0.0",
    license: "MIT (Free)",
    npmPackage: "daisyui",
    websiteUrl: "https://daisyui.com",
    description: "Semantic component-class UI controls (buttons, toggles, alerts, tabs, stats, badges) with instant theming.",
    controls: [
      {
        id: "daisy-btn-primary",
        libraryId: "daisyui",
        name: "Daisy Primary Button",
        category: "Buttons",
        description: "Semantic pill CTA button with tactile focus ring.",
        node: {
          id: "daisy-btn",
          type: "button",
          tagName: "button",
          name: "Daisy Primary Button",
          props: { text: "Get Started", className: "btn btn-primary", dataAttrs: { "data-vb-ui-lib": "daisyui" } },
          styles: { base: { padding: "12px 24px", borderRadius: "10px", border: "0", background: "#570df8", color: "#ffffff", fontWeight: "700", fontSize: "14px", cursor: "pointer" } },
          children: []
        }
      },
      {
        id: "daisy-alert-info",
        libraryId: "daisyui",
        name: "Daisy Alert Banner",
        category: "Feedback",
        description: "Clean notification banner with accent bar.",
        node: {
          id: "daisy-alert",
          type: "container",
          tagName: "div",
          name: "Daisy Alert Banner",
          props: { className: "alert alert-info", dataAttrs: { "data-vb-ui-lib": "daisyui", "data-role": "alert" } },
          styles: { base: { display: "flex", alignItems: "center", gap: "12px", padding: "14px 18px", borderRadius: "12px", background: "#1e293b", color: "#e2e8f0", borderLeft: "4px solid #38bdf8" } },
          children: [
            { id: "daisy-alert-txt", type: "text", tagName: "span", props: { text: "New release available — zero-downtime upgrade ready." }, styles: { base: { fontSize: "14px" } }, children: [] }
          ]
        }
      },
      {
        id: "daisy-stats-card",
        libraryId: "daisyui",
        name: "Daisy Stats KPI Strip",
        category: "Data Display",
        description: "Multi-column KPI statistics bar.",
        node: {
          id: "daisy-stats",
          type: "container",
          tagName: "div",
          name: "Daisy Stats KPI",
          props: { className: "stats shadow", dataAttrs: { "data-vb-ui-lib": "daisyui" } },
          styles: { base: { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "12px", padding: "18px", borderRadius: "14px", background: "#1d232a", color: "#ecf9ff", border: "1px solid rgba(255,255,255,0.1)" } },
          children: [
            { id: "daisy-st-1", type: "text", tagName: "p", props: { text: "31K+ Downloads" }, styles: { base: { margin: "0", fontWeight: "800", fontSize: "20px" } }, children: [] },
            { id: "daisy-st-2", type: "text", tagName: "p", props: { text: "4,200 Active Users" }, styles: { base: { margin: "0", fontWeight: "800", fontSize: "20px", color: "#38bdf8" } }, children: [] },
            { id: "daisy-st-3", type: "text", tagName: "p", props: { text: "99.9% Uptime" }, styles: { base: { margin: "0", fontWeight: "800", fontSize: "20px", color: "#34d399" } }, children: [] }
          ]
        }
      },
      {
        id: "daisy-tabs",
        libraryId: "daisyui",
        name: "Daisy Tabbed Bar",
        category: "Navigation",
        description: "Boxed segmented tab switcher.",
        node: {
          id: "daisy-tabs",
          type: "nav",
          tagName: "nav",
          name: "Daisy Tabs",
          props: { className: "tabs tabs-boxed", dataAttrs: { "data-vb-ui-lib": "daisyui" } },
          styles: { base: { display: "inline-flex", gap: "6px", padding: "5px", borderRadius: "10px", background: "#191e24", border: "1px solid rgba(255,255,255,0.1)" } },
          children: [
            { id: "daisy-tab-1", type: "button", tagName: "button", props: { text: "Overview" }, styles: { base: { padding: "8px 14px", borderRadius: "7px", border: "0", background: "#570df8", color: "#fff", fontWeight: "600" } }, children: [] },
            { id: "daisy-tab-2", type: "button", tagName: "button", props: { text: "Analytics" }, styles: { base: { padding: "8px 14px", borderRadius: "7px", border: "0", background: "transparent", color: "#a6adbb" } }, children: [] },
            { id: "daisy-tab-3", type: "button", tagName: "button", props: { text: "Settings" }, styles: { base: { padding: "8px 14px", borderRadius: "7px", border: "0", background: "transparent", color: "#a6adbb" } }, children: [] }
          ]
        }
      }
    ]
  },
  {
    id: "flowbite",
    name: "Flowbite",
    version: "3.1.2",
    license: "MIT (Free)",
    npmPackage: "flowbite",
    websiteUrl: "https://flowbite.com",
    description: "Enterprise open-source Tailwind UI controls: search bars, accordions, cards, modals, badges, and forms.",
    controls: [
      {
        id: "flowbite-search-bar",
        libraryId: "flowbite",
        name: "Flowbite Search Bar",
        category: "Inputs",
        description: "Inline search form with submit action button.",
        node: {
          id: "fb-search",
          type: "form",
          tagName: "form",
          name: "Flowbite Search Bar",
          props: { className: "flowbite-search", dataAttrs: { "data-vb-ui-lib": "flowbite" } },
          styles: { base: { display: "flex", gap: "8px", maxWidth: "460px", padding: "6px", borderRadius: "10px", background: "#1f2937", border: "1px solid #374151" } },
          children: [
            { id: "fb-search-in", type: "input", tagName: "input", props: { type: "search", placeholder: "Search components, docs, pages..." }, styles: { base: { flex: "1", padding: "10px 12px", border: "0", background: "transparent", color: "#f9fafb", outline: "none" } }, children: [] },
            { id: "fb-search-btn", type: "button", tagName: "button", props: { text: "Search" }, styles: { base: { padding: "10px 18px", borderRadius: "7px", border: "0", background: "#2563eb", color: "#fff", fontWeight: "600", cursor: "pointer" } }, children: [] }
          ]
        }
      },
      {
        id: "flowbite-feature-card",
        libraryId: "flowbite",
        name: "Flowbite Action Card",
        category: "Cards",
        description: "Structured surface card with heading, summary, and CTA link.",
        node: {
          id: "fb-card",
          type: "container",
          tagName: "div",
          name: "Flowbite Action Card",
          props: { className: "flowbite-card", dataAttrs: { "data-vb-ui-lib": "flowbite" } },
          styles: { base: { maxWidth: "360px", padding: "24px", borderRadius: "12px", background: "#1f2937", border: "1px solid #374151", color: "#f9fafb", display: "grid", gap: "10px" } },
          children: [
            { id: "fb-card-h", type: "heading", tagName: "h3", props: { text: "Enterprise Design System" }, styles: { base: { margin: "0", fontSize: "20px" } }, children: [] },
            { id: "fb-card-p", type: "text", tagName: "p", props: { text: "Accessible interactive UI blocks built with semantic HTML and utility styling." }, styles: { base: { margin: "0", fontSize: "14px", color: "#9ca3af", lineHeight: "1.5" } }, children: [] },
            { id: "fb-card-a", type: "link", tagName: "a", props: { text: "Read more →", href: "#" }, styles: { base: { width: "max-content", padding: "9px 14px", borderRadius: "8px", background: "#2563eb", color: "#fff", textDecoration: "none", fontSize: "13px", fontWeight: "600" } }, children: [] }
          ]
        }
      },
      {
        id: "flowbite-accordion",
        libraryId: "flowbite",
        name: "Flowbite FAQ Accordion",
        category: "Disclosure",
        description: "Native accessible expandable <details> accordion item.",
        node: {
          id: "fb-acc",
          type: "container",
          tagName: "details",
          name: "Flowbite Accordion",
          props: { className: "flowbite-accordion", dataAttrs: { "data-vb-ui-lib": "flowbite" } },
          styles: { base: { padding: "16px 18px", borderRadius: "10px", background: "#111827", border: "1px solid #374151", color: "#f3f4f6" } },
          children: [
            { id: "fb-acc-sum", type: "container", tagName: "summary", props: { text: "How does multi-engine editing work?" }, styles: { base: { fontWeight: "700", cursor: "pointer" } }, children: [] },
            { id: "fb-acc-body", type: "text", tagName: "p", props: { text: "Every element is stored in canonical Website IR v2 and syncs losslessly across Freeform, GrapesJS, Puck, and Craft.js." }, styles: { base: { margin: "10px 0 0", color: "#9ca3af", fontSize: "14px" } }, children: [] }
          ]
        }
      }
    ]
  },
  {
    id: "shoelace",
    name: "Shoelace (Web Components)",
    version: "2.20.1",
    license: "MIT (Free)",
    npmPackage: "@shoelace-style/shoelace",
    websiteUrl: "https://shoelace.style",
    description: "Framework-agnostic accessible Web Components working seamlessly across HTML, React, Vue, Angular & Svelte.",
    controls: [
      {
        id: "sl-pill-cta",
        libraryId: "shoelace",
        name: "Shoelace Pill Button",
        category: "Buttons",
        description: "Themeable Web Component pill button with CSS custom properties.",
        node: {
          id: "sl-btn",
          type: "button",
          tagName: "button",
          name: "Shoelace Pill Button",
          props: { text: "Launch Component", className: "sl-btn-pill", dataAttrs: { "data-vb-ui-lib": "shoelace", "data-sl-variant": "primary" } },
          styles: { base: { padding: "11px 22px", borderRadius: "999px", border: "1px solid #0ea5e9", background: "#0284c7", color: "#ffffff", fontWeight: "600", cursor: "pointer" } },
          children: []
        }
      },
      {
        id: "sl-range-control",
        libraryId: "shoelace",
        name: "Shoelace Range Slider",
        category: "Inputs",
        description: "Labeled interactive slider control for settings & calculators.",
        node: {
          id: "sl-range-wrap",
          type: "container",
          tagName: "div",
          name: "Shoelace Range Slider",
          props: { className: "sl-range-group", dataAttrs: { "data-vb-ui-lib": "shoelace", "data-sl-control": "range" } },
          styles: { base: { display: "grid", gap: "8px", maxWidth: "340px", padding: "14px 16px", borderRadius: "10px", background: "#161b22", border: "1px solid #30363d", color: "#e6edf3" } },
          children: [
            { id: "sl-range-lbl", type: "text", tagName: "label", props: { text: "Animation Speed (0 – 100)" }, styles: { base: { fontSize: "12px", fontWeight: "600" } }, children: [] },
            { id: "sl-range-in", type: "input", tagName: "input", props: { type: "range", value: "65" }, styles: { base: { width: "100%", accentColor: "#0ea5e9" } }, children: [] }
          ]
        }
      },
      {
        id: "sl-badge-pill",
        libraryId: "shoelace",
        name: "Shoelace Status Badge",
        category: "Feedback",
        description: "High-contrast pill status badge.",
        node: {
          id: "sl-badge",
          type: "text",
          tagName: "span",
          name: "Shoelace Badge",
          props: { text: "● Production Ready", className: "sl-badge", dataAttrs: { "data-vb-ui-lib": "shoelace", "data-sl-variant": "success" } },
          styles: { base: { display: "inline-block", padding: "4px 12px", borderRadius: "999px", background: "rgba(16,185,129,0.16)", color: "#34d399", border: "1px solid rgba(16,185,129,0.4)", fontSize: "12px", fontWeight: "700" } },
          children: []
        }
      }
    ]
  },
  {
    id: "radix-ui",
    name: "Radix UI Primitives",
    version: "1.1.3",
    license: "MIT (Free)",
    npmPackage: "@radix-ui/react-dialog",
    websiteUrl: "https://www.radix-ui.com",
    description: "WAI-ARIA compliant headless UI primitives (Dialogs, Tabs, Accordions, Switches, Tooltips) for bespoke design systems.",
    controls: [
      {
        id: "radix-dialog-card",
        libraryId: "radix-ui",
        name: "Radix Accessible Dialog Panel",
        category: "Overlays",
        description: "ARIA role=dialog surface with header, body, and action footer.",
        node: {
          id: "rdx-dialog",
          type: "container",
          tagName: "div",
          name: "Radix Dialog Panel",
          props: { className: "radix-dialog-content", dataAttrs: { "data-vb-ui-lib": "radix-ui", "data-state": "open" } },
          accessibility: { role: "dialog", ariaLabel: "Confirmation dialog" },
          styles: { base: { maxWidth: "440px", padding: "24px", borderRadius: "14px", background: "#14161a", border: "1px solid rgba(255,255,255,0.14)", color: "#f8fafc", display: "grid", gap: "12px", boxShadow: "0 20px 50px rgba(0,0,0,0.45)" } },
          children: [
            { id: "rdx-dlg-h", type: "heading", tagName: "h3", props: { text: "Confirm Publication" }, styles: { base: { margin: "0", fontSize: "18px" } }, children: [] },
            { id: "rdx-dlg-p", type: "text", tagName: "p", props: { text: "Keyboard-accessible Radix dialog primitive ready for React & Next.js export." }, styles: { base: { margin: "0", fontSize: "13.5px", color: "#94a3b8" } }, children: [] },
            { id: "rdx-dlg-btn", type: "button", tagName: "button", props: { text: "Confirm" }, styles: { base: { width: "max-content", padding: "9px 18px", borderRadius: "8px", border: "0", background: "#b8cf66", color: "#111", fontWeight: "700" } }, children: [] }
          ]
        }
      },
      {
        id: "radix-switch-row",
        libraryId: "radix-ui",
        name: "Radix Toggle Switch",
        category: "Inputs",
        description: "Accessible switch control row with label.",
        node: {
          id: "rdx-switch",
          type: "container",
          tagName: "div",
          name: "Radix Switch Row",
          props: { className: "radix-switch-row", dataAttrs: { "data-vb-ui-lib": "radix-ui", "data-state": "checked" } },
          styles: { base: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "14px", maxWidth: "320px", padding: "12px 16px", borderRadius: "10px", background: "#181a1f", border: "1px solid rgba(255,255,255,0.12)", color: "#f1f5f9" } },
          children: [
            { id: "rdx-sw-lbl", type: "text", tagName: "span", props: { text: "Enable Smooth Scroll" }, styles: { base: { fontSize: "13.5px", fontWeight: "600" } }, children: [] },
            { id: "rdx-sw-in", type: "input", tagName: "input", props: { type: "checkbox" }, styles: { base: { width: "18px", height: "18px", accentColor: "#b8cf66" } }, children: [] }
          ]
        }
      }
    ]
  },
  {
    id: "pico-css",
    name: "Pico CSS",
    version: "2.0.6",
    license: "MIT (Free)",
    npmPackage: "@picocss/pico",
    websiteUrl: "https://picocss.com",
    description: "Minimalist classless semantic HTML UI controls with clean native typography, forms, and dark/light support.",
    controls: [
      {
        id: "pico-contact-form",
        libraryId: "pico-css",
        name: "Pico Semantic Contact Form",
        category: "Forms",
        description: "Clean classless HTML form with email, message, and submit button.",
        node: {
          id: "pico-form",
          type: "form",
          tagName: "form",
          name: "Pico Contact Form",
          props: { className: "pico-form", dataAttrs: { "data-vb-ui-lib": "pico-css" } },
          styles: { base: { display: "grid", gap: "12px", maxWidth: "440px", padding: "22px", borderRadius: "12px", background: "#13171f", border: "1px solid #262e3d", color: "#e2e8f0" } },
          children: [
            { id: "pico-f-h", type: "heading", tagName: "h3", props: { text: "Get in touch" }, styles: { base: { margin: "0", fontSize: "18px" } }, children: [] },
            { id: "pico-f-email", type: "input", tagName: "input", props: { type: "email", placeholder: "you@company.com" }, styles: { base: { padding: "10px 12px", borderRadius: "8px", border: "1px solid #334155", background: "#0b0f17", color: "#f8fafc" } }, children: [] },
            { id: "pico-f-msg", type: "input", tagName: "textarea", props: { placeholder: "Tell us about your project..." }, styles: { base: { padding: "10px 12px", borderRadius: "8px", border: "1px solid #334155", background: "#0b0f17", color: "#f8fafc", minHeight: "84px" } }, children: [] },
            { id: "pico-f-sub", type: "button", tagName: "button", props: { text: "Send Message" }, styles: { base: { padding: "11px 18px", borderRadius: "8px", border: "0", background: "#0172ad", color: "#ffffff", fontWeight: "700", cursor: "pointer" } }, children: [] }
          ]
        }
      },
      {
        id: "pico-article-card",
        libraryId: "pico-css",
        name: "Pico Semantic Article Card",
        category: "Cards",
        description: "Minimal <article> surface with clean spacing and readable prose.",
        node: {
          id: "pico-article",
          type: "section",
          tagName: "article",
          name: "Pico Article Card",
          props: { className: "pico-article", dataAttrs: { "data-vb-ui-lib": "pico-css" } },
          styles: { base: { maxWidth: "460px", padding: "22px", borderRadius: "12px", background: "#13171f", border: "1px solid #262e3d", color: "#e2e8f0", display: "grid", gap: "8px" } },
          children: [
            { id: "pico-a-h", type: "heading", tagName: "h3", props: { text: "Semantic HTML First" }, styles: { base: { margin: "0", fontSize: "19px" } }, children: [] },
            { id: "pico-a-p", type: "text", tagName: "p", props: { text: "Zero class clutter — pure accessible HTML elements styled with refined typographic rhythm." }, styles: { base: { margin: "0", fontSize: "14px", color: "#94a3b8", lineHeight: "1.6" } }, children: [] }
          ]
        }
      }
    ]
  }
];
