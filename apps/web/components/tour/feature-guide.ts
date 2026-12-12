export const TOUR_STORAGE_KEY = "visualbliss:tour:dismissed:v1";

export interface GuideStep {
  id: string;
  selector: string;
  title: string;
  description: string;
  actionHint?: string;
  /** Optional callback key if the parent needs to ensure a panel is open so the element is visible */
  ensureVisible?: "left" | "right";
}

export interface FeatureGuideFlow {
  id: string;
  title: string;
  category: "Create" | "Edit" | "Preview" | "Assets & Library" | "Publish" | "SaaS Admin";
  keywords: string[];
  adminOnly?: boolean;
  steps: GuideStep[];
}

export const INITIAL_TOUR_STEPS: GuideStep[] = [
  {
    id: "tour-new-project",
    selector: '[data-tour="new-project"]',
    title: "1. Start or Import Any Website",
    description: "Click New project to launch the Creation Wizard — start blank, generate with AI, import any live public URL (with all CSS, JS, fonts, images & Design System), or upload a ZIP archive.",
    actionHint: "Previous work is automatically saved to history before starting a new project.",
    ensureVisible: "left"
  },
  {
    id: "tour-engines",
    selector: '[data-tour="engine-switcher"]',
    title: "2. Switch Across Four Live Editing Engines",
    description: "Move seamlessly between Preview, Freeform direct canvas, GrapesJS, Puck, and Craft.js on the exact same canonical Website IR.",
    actionHint: "A pre-conversion report warns you before any lossy switch."
  },
  {
    id: "tour-full-page",
    selector: '[data-tour="full-page"]',
    title: "3. Inspect Your Site Full Page",
    description: "Click Full Page at any time to view the reconstructed website edge-to-edge across Full Width, Desktop, Tablet, or Mobile — or open it in a dedicated browser tab."
  },
  {
    id: "tour-pages",
    selector: '[data-tour="pages"]',
    title: "4. Multi-Page Architecture & SEO",
    description: "Add new routes, switch active pages, attach shared headers/footers, and edit per-page SEO titles and descriptions right here.",
    ensureVisible: "left"
  },
  {
    id: "tour-inspector",
    selector: '[data-tour="inspector"]',
    title: "5. Responsive Visual Inspector",
    description: "Select any element on the canvas to fine-tune Content, Design (Desktop / Tablet / Mobile overrides), Accessibility (A11y), and Interactions.",
    ensureVisible: "right"
  },
  {
    id: "tour-libraries",
    selector: '[data-tour="libraries"]',
    title: "6. Asset Vault, Templates & Integrations",
    description: "Browse every imported image, stylesheet, font, and script in the Asset Vault, insert reusable sections/components, or enable Tailwind, GSAP, Framer Motion & Three.js.",
    ensureVisible: "left"
  },
  {
    id: "tour-motion",
    selector: '[data-tour="motion-studio"]',
    title: "7. AI Prompt Bar & Motion Studio",
    description: "Describe changes in the AI prompt bar or craft keyframe and scroll-triggered animations with prefers-reduced-motion compliance in Motion Studio."
  },
  {
    id: "tour-publish",
    selector: '[data-tour="publish-actions"]',
    title: "8. Save, Export & Publish",
    description: "Save immutable revisions, export offline HTML/React/Next.js/WordPress bundles, or publish directly to WordPress. Need to find anything later? Click Guide & Tour (?) anytime."
  }
];

export const FEATURE_GUIDE_FLOWS: FeatureGuideFlow[] = [
  {
    id: "find-full-page",
    title: "View Full Page Preview",
    category: "Preview",
    keywords: ["full page", "fullscreen", "full screen", "maximize", "expand", "big preview", "view site", "new tab"],
    steps: [
      {
        id: "fp-1",
        selector: '[data-tour="full-page"]',
        title: "Open Full Page Preview",
        description: "Click the Full Page button in the toolbar to expand your website edge-to-edge across the entire screen, switch pages/viewports, or open in a new tab."
      }
    ]
  },
  {
    id: "find-import-url",
    title: "Import Website via URL (CSS, JS, Assets & Design System)",
    category: "Create",
    keywords: ["import url", "url", "clone", "scrape", "crawl", "copy website", "remote website", "import site", "website link"],
    steps: [
      {
        id: "url-1",
        selector: '[data-tour="new-project"]',
        title: "Step 1: Open the Creation Wizard",
        description: "Click New project to open the Creation Wizard. Your current workspace will automatically be archived to Projects & Undo history before importing.",
        ensureVisible: "left"
      },
      {
        id: "url-2",
        selector: '[data-tour="assets"]',
        title: "Step 2: Inspect Imported Assets",
        description: "After choosing 'Import URL' in the wizard, all copied stylesheets, scripts, images, fonts, SVGs, and media appear in the Asset Vault here.",
        ensureVisible: "left"
      },
      {
        id: "url-3",
        selector: '[data-tour="full-page"]',
        title: "Step 3: Review the Reconstructed Page",
        description: "Use Full Page Preview or switch editors to verify and customize the reconstructed site."
      }
    ]
  },
  {
    id: "find-import-styling",
    title: "Import Styling & Animations from URL (Design System, CSS, JS, Snippets & *.* Files)",
    category: "Create",
    keywords: ["import styling", "styling", "animations", "design system", "css", "js", "snippets", "inline code", "keyframes", "script", "link", "extract styles"],
    steps: [
      {
        id: "sty-1",
        selector: '[data-tour="new-project"]',
        title: "Step 1: Open Adaptive Wizard (or Resume Wizard to Apply onto Active Project)",
        description: "Click New project (or Resume Wizard to keep your current pages) and choose 'Import Styling & Animations' to pull Design System tokens, CSS, JS, inline code, snippets, animations & all *.* referenced files from any authorized URL.",
        ensureVisible: "left"
      },
      {
        id: "sty-2",
        selector: '[data-tour="assets"]',
        title: "Step 2: Browse Downloaded CSS, JS, Snippets & *.* Assets",
        description: "All downloaded <link> & <script> files, inline styles/scripts, extracted code snippets, fonts, and media are stored in the Asset Vault.",
        ensureVisible: "left"
      },
      {
        id: "sty-3",
        selector: '[data-tour="motion-studio"]',
        title: "Step 3: Scrub Extracted Animations in Motion Studio",
        description: "Imported CSS @keyframes, AOS, and JS animations automatically load into Motion Studio tracks so you can inspect and customize them."
      }
    ]
  },
  {
    id: "find-import-zip",
    title: "Import Website from ZIP Archive",
    category: "Create",
    keywords: ["zip", "upload zip", "archive", "import react", "import next", "import html", "import wordpress"],
    steps: [
      {
        id: "zip-1",
        selector: '[data-tour="new-project"]',
        title: "Step 1: Open Creation Wizard & Select Import ZIP",
        description: "Click New project and choose the 'Import ZIP' branch to safely reconstruct static HTML, React, Next.js, or WordPress archives.",
        ensureVisible: "left"
      },
      {
        id: "zip-2",
        selector: '[data-tour="assets"]',
        title: "Step 2: Manage Extracted Assets",
        description: "View and reuse extracted media files in the Asset Vault.",
        ensureVisible: "left"
      }
    ]
  },
  {
    id: "find-editors",
    title: "Switch Visual Editors (GrapesJS, Puck, Craft.js, Freeform)",
    category: "Edit",
    keywords: ["puck", "pluck", "craft", "craftjs", "grapes", "grapesjs", "freeform", "editor", "switch editor", "drag and drop", "visual editor"],
    steps: [
      {
        id: "ed-1",
        selector: '[data-tour="engine-switcher"]',
        title: "Step 1: Choose Your Editing Engine",
        description: "Use the editor tabs right above the canvas to switch between Preview, Freeform, GrapesJS, Puck, and Craft.js."
      },
      {
        id: "ed-2",
        selector: '[data-tour="inspector"]',
        title: "Step 2: Fine-Tune Selected Elements",
        description: "Any element you select in the editor syncs with the Visual Inspector on the right for responsive styling, accessibility, and interactions.",
        ensureVisible: "right"
      }
    ]
  },
  {
    id: "find-admin-users",
    title: "SaaS User Management, Roles & Permissions",
    category: "SaaS Admin",
    adminOnly: true,
    keywords: ["user", "users", "user management", "add user", "rbac", "role", "roles", "suspend", "admin", "team", "seats", "permissions", "password"],
    steps: [
      {
        id: "adm-u-1",
        selector: '[data-tour="admin-console"]',
        title: "Step 1: Open Admin & Settings",
        description: "Click Admin & Settings in the sidebar to open the SaaS Administration console. It opens directly to the 'Users & RBAC' tab where you can provision, suspend, reset passwords, or change roles.",
        ensureVisible: "left"
      }
    ]
  },
  {
    id: "find-bespoke-branding",
    title: "Bespoke White-Label Branding, Accent Color & Theme",
    category: "SaaS Admin",
    adminOnly: true,
    keywords: ["branding", "brand", "white label", "whitelabel", "bespoke", "logo", "accent color", "custom domain", "custom css", "settings", "configure"],
    steps: [
      {
        id: "adm-b-1",
        selector: '[data-tour="admin-console"]',
        title: "Step 1: Open Admin & Settings -> Bespoke Branding",
        description: "Open Admin & Settings and select the 'Bespoke Branding' tab to configure your platform name, brand mark, accent color, custom domain, default theme, and bespoke CSS.",
        ensureVisible: "left"
      },
      {
        id: "adm-b-2",
        selector: '[data-tour="theme-toggle"]',
        title: "Step 2: Toggle Dark / Light Mode Anytime",
        description: "You can also switch between Dark and Light Studio themes instantly from this topbar toggle."
      }
    ]
  },
  {
    id: "find-ai-settings",
    title: "AI Providers, Models, API Keys & Prompt Generation",
    category: "Create",
    keywords: ["ai", "openai", "anthropic", "claude", "ollama", "prompt", "generate", "api key", "model", "agents"],
    steps: [
      {
        id: "ai-1",
        selector: '[data-tour="prompt-bar"]',
        title: "Step 1: Generate From the Prompt Bar",
        description: "Describe a section, page, or full website in the bottom AI prompt bar and click Generate."
      },
      {
        id: "ai-2",
        selector: '[data-tour="admin-console"]',
        title: "Step 2: Configure AI Providers & Encrypted Keys",
        description: "Administrators can select Ollama, OpenAI, or Anthropic, set token budgets, and store AES-256-GCM encrypted API keys under Admin & Settings -> AI & Models.",
        ensureVisible: "left"
      }
    ]
  },
  {
    id: "find-billing-integrations",
    title: "SaaS Plans, PayFast Billing, Figma & WordPress Config",
    category: "SaaS Admin",
    adminOnly: true,
    keywords: ["billing", "payfast", "subscription", "plan", "quota", "figma", "oauth", "popia", "audit", "compliance", "logs", "security"],
    steps: [
      {
        id: "bill-1",
        selector: '[data-tour="admin-console"]',
        title: "Step 1: Open Admin & Settings",
        description: "Click Admin & Settings to configure SaaS Plans & PayFast under 'Integrations & Billing', editor/import limits under 'Security & Editors', and POPIA exports & Audit Logs under 'POPIA & Audit'.",
        ensureVisible: "left"
      }
    ]
  },
  {
    id: "find-pages",
    title: "Multi-Page Manager & Page SEO",
    category: "Edit",
    keywords: ["page", "pages", "add page", "route", "seo", "meta", "shared layout", "navigation", "multi page"],
    steps: [
      {
        id: "pg-1",
        selector: '[data-tour="pages"]',
        title: "Manage Pages, Routes & SEO",
        description: "Switch between pages, create new routes (e.g. /pricing, /about), attach shared layouts, and update SEO title & meta description here.",
        ensureVisible: "left"
      }
    ]
  },
  {
    id: "find-inspector",
    title: "Visual Inspector (Typography, Spacing, Colors, Responsive & A11y)",
    category: "Edit",
    keywords: ["inspector", "style", "styles", "css", "color", "font", "typography", "spacing", "padding", "margin", "responsive", "mobile", "tablet", "a11y", "accessibility", "events"],
    steps: [
      {
        id: "ins-1",
        selector: '[data-tour="viewport-controls"]',
        title: "Step 1: Switch Preview Breakpoint",
        description: "Preview Desktop, Tablet, or Mobile widths from the topbar viewport switcher."
      },
      {
        id: "ins-2",
        selector: '[data-tour="inspector"]',
        title: "Step 2: Edit Element Properties & Breakpoint Overrides",
        description: "Use the Visual Inspector on the right to edit Content, Design (per breakpoint), Accessibility attributes, and Interactions.",
        ensureVisible: "right"
      }
    ]
  },
  {
    id: "find-motion",
    title: "AI Animation Generator (GSAP Presets) & Motion Studio",
    category: "Edit",
    keywords: ["motion", "animation", "animations", "ai animation", "animation generator", "gsap", "gsapify", "scroll", "scrolltrigger", "keyframe", "timeline", "reduced motion", "presets"],
    steps: [
      {
        id: "mot-1",
        selector: '[data-tour="elements-group"]',
        title: "Step 1: Select an Element in Elements & Selection",
        description: "Select any element on the canvas or under Elements & Selection — the AI Animation Generator automatically appears inside the Elements group with 15 built-in local GSAP presets (plus AI generation when a model is configured) and lets you map multiple animations to elements, classes, or CSS selectors.",
        ensureVisible: "left"
      },
      {
        id: "mot-2",
        selector: '[data-tour="motion-studio"]',
        title: "Step 2: Scrub & Fine-Tune Tracks in Motion Studio",
        description: "Open Motion Studio at the bottom to scrub, replay, or edit keyframes and prefers-reduced-motion behavior for every linked animation."
      }
    ]
  },
  {
    id: "find-assets",
    title: "Asset Vault (Images, CSS, JS, Fonts & Media)",
    category: "Assets & Library",
    keywords: ["asset", "assets", "vault", "image", "images", "media", "upload", "fonts", "css", "js", "files"],
    steps: [
      {
        id: "ast-1",
        selector: '[data-tour="assets"]',
        title: "Open the Asset Vault",
        description: "Click Assets to browse, upload, tag, export as ZIP, or insert images, fonts, stylesheets, and media into your project.",
        ensureVisible: "left"
      }
    ]
  },
  {
    id: "find-library",
    title: "Element Presets (FreeFrontend), Templates, Components & Integrations",
    category: "Assets & Library",
    keywords: ["preset", "presets", "freefrontend", "element presets", "css buttons", "hover effects", "template", "templates", "component", "components", "library", "tailwind", "bootstrap", "threejs", "three.js", "framer", "integrations", "react", "nextjs", "vue", "angular", "svelte", "scrolltrigger", "barba", "locomotive", "pixijs", "lottie", "webpack", "lenis", "motionpath"],
    steps: [
      {
        id: "lib-1",
        selector: '[data-tour="libraries"]',
        title: "Element Presets, Templates, Components & Integrations",
        description: "Open Element Presets to apply hundreds of locally crawled FreeFrontend HTML/CSS/JS presets directly onto your selected element, insert pre-built sections from Templates, reuse synced Components, or enable Tailwind, Bootstrap, GSAP, Framer Motion & Three.js.",
        ensureVisible: "left"
      }
    ]
  },
  {
    id: "find-export-publish",
    title: "Save, Export Code & Publish to WordPress",
    category: "Publish",
    keywords: ["export", "download", "html", "react", "nextjs", "wordpress", "publish", "save", "draft", "deploy"],
    steps: [
      {
        id: "pub-1",
        selector: '[data-tour="publish-actions"]',
        title: "Save, Export & Publish Controls",
        description: "Click Save to store an immutable revision, Export HTML to download your site, or choose Draft / Publish now and click Publish to WordPress."
      }
    ]
  },
  {
    id: "find-history",
    title: "Undo, Redo & Saved Project History",
    category: "Edit",
    keywords: ["undo", "redo", "history", "previous", "revert", "projects", "saved projects", "switch project"],
    steps: [
      {
        id: "his-1",
        selector: '[data-tour="undo-redo"]',
        title: "Step 1: Quick Undo & Redo",
        description: "Use Undo (↶) and Redo (↷) in the topbar to step backward or forward through edits and prior workspaces."
      },
      {
        id: "his-2",
        selector: '[data-tour="projects"]',
        title: "Step 2: Reopen Any Archived Project",
        description: "Every saved and archived project stays listed under PROJECTS in the sidebar so you can switch back anytime.",
        ensureVisible: "left"
      }
    ]
  },
  {
    id: "find-terminal-screen",
    title: "Integrated xterm.js Terminal Screen",
    category: "SaaS Admin",
    adminOnly: true,
    keywords: ["terminal", "xterm", "xtermjs", "shell", "console", "cli", "powershell", "bash", "cmd", "command line"],
    steps: [
      {
        id: "term-1",
        selector: '[data-tour="terminal-screen"]',
        title: "Launch Full-Screen xterm.js Terminal",
        description: "Click Terminal Screen in the sidebar (or >_ Terminal in the top bar) to open the dedicated multi-tab PowerShell / CMD / Bash terminal at /terminal.",
        ensureVisible: "left"
      }
    ]
  },
  {
    id: "find-transitions-layouts-uilibs",
    title: "30 Page Transitions, 15 Webpage Layouts, 5 UI Control Libraries & Drag-and-Drop",
    category: "Create",
    keywords: ["transition", "transitions", "page transition", "layout", "layouts", "ui controls", "daisyui", "flowbite", "shoelace", "radix", "pico", "drag", "drop"],
    steps: [
      {
        id: "tlu-1",
        selector: '[data-tour="libraries"]',
        title: "Step 1: Open Webpage Layouts (15), Page Transitions (30), or UI Control Libs (5 MIT)",
        description: "Browse free MIT webpage layouts, live-preview 30 CSS View Transitions / Barba.js animations, and drag DaisyUI, Flowbite, Shoelace, Radix UI & Pico CSS controls straight onto your canvas.",
        ensureVisible: "left"
      },
      {
        id: "tlu-2",
        selector: '[data-tour="elements-group"]',
        title: "Step 2: Drag & Drop Any Element",
        description: "Drag elements from the Elements palette, the Draggable Layers tree, or directly inside the Preview / Freeform canvas to reorder and nest.",
        ensureVisible: "left"
      }
    ]
  }
];

export function searchFeatureGuides(query: string, isAdmin: boolean): FeatureGuideFlow[] {
  const available = FEATURE_GUIDE_FLOWS.filter((flow) => !flow.adminOnly || isAdmin).map((flow) => ({
    ...flow,
    steps: flow.steps.filter((s) => isAdmin || s.selector !== '[data-tour="admin-console"]')
  }));

  const normalized = query.trim().toLowerCase();
  if (!normalized) return available;

  const stopWords = new Set(["where", "is", "the", "a", "an", "to", "do", "i", "find", "show", "me", "how", "can", "open", "get", "my", "for", "of", "in", "on"]);
  const tokens = normalized
    .replace(/[^a-z0-9\s.-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 0 && !stopWords.has(t));

  const effectiveTokens = tokens.length > 0 ? tokens : normalized.split(/\s+/).filter(Boolean);

  const scored = available
    .map((flow) => {
      let score = 0;
      const haystack = `${flow.title} ${flow.category} ${flow.keywords.join(" ")} ${flow.steps.map((s) => `${s.title} ${s.description}`).join(" ")}`.toLowerCase();
      if (flow.title.toLowerCase().includes(normalized)) score += 30;
      for (const kw of flow.keywords) {
        if (normalized.includes(kw)) score += 20;
        else if (kw.includes(normalized)) score += 14;
      }
      for (const tok of effectiveTokens) {
        if (flow.keywords.some((k) => k === tok)) score += 15;
        else if (flow.keywords.some((k) => k.includes(tok))) score += 10;
        else if (flow.title.toLowerCase().includes(tok)) score += 8;
        else if (haystack.includes(tok)) score += 3;
      }
      return { flow, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.map((entry) => entry.flow);
}
