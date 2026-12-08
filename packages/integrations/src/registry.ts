import type { EnabledIntegration, WebsiteIR } from "@visualbliss/shared";

export type ExportTargetFormat = "html-zip" | "react" | "nextjs" | "wordpress";
export type IntegrationCategory = "css" | "motion" | "3d" | "ui";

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
  description: string;
  capabilities: string[];
  conflictsWith: string[];
  requires?: string[];
  supportedFormats: ExportTargetFormat[];
  npmDependencies: Record<string, string>;
  npmDevDependencies?: Record<string, string>;
  defaultConfig: Record<string, string | number | boolean>;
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
  {
    id: "tailwind-css",
    name: "Tailwind CSS",
    version: "4.0.0",
    category: "css",
    description: "Utility-first CSS integration with design-token theme mapping.",
    capabilities: ["utility-classes", "design-tokens", "responsive-variants"],
    conflictsWith: ["bootstrap-css"],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: {},
    npmDevDependencies: { tailwindcss: "^4.0.0" },
    defaultConfig: { darkMode: "class", prefix: "" },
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
    description: "Grid and component CSS integration.",
    capabilities: ["grid-system", "component-classes"],
    conflictsWith: ["tailwind-css"],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { bootstrap: "^5.3.3" },
    defaultConfig: { enableGrid: true },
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
    id: "gsap-scrolltrigger",
    name: "GSAP + ScrollTrigger",
    version: "3.12.5",
    category: "motion",
    description: "Timeline and scroll-driven animation adapter with reduced-motion support.",
    capabilities: ["timelines", "scroll-trigger", "reduced-motion"],
    conflictsWith: ["framer-motion"],
    supportedFormats: ["html-zip", "react", "nextjs", "wordpress"],
    npmDependencies: { gsap: "^3.12.5" },
    defaultConfig: { respectReducedMotion: true },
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
    id: "framer-motion",
    name: "Motion (Framer Motion)",
    version: "12.0.0",
    category: "motion",
    description: "Declarative React spring and layout motion adapter.",
    capabilities: ["spring-physics", "layout-animations", "reduced-motion"],
    conflictsWith: ["gsap-scrolltrigger"],
    supportedFormats: ["react", "nextjs"],
    npmDependencies: { motion: "^12.0.0" },
    defaultConfig: { reducedMotion: "user" },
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
  {
    id: "threejs-scene",
    name: "Three.js WebGL Canvas",
    version: "0.175.0",
    category: "3d",
    description: "Declarative 3D canvas adapter with WebGL context guard and reduced-motion fallback.",
    capabilities: ["webgl-scene", "3d-camera", "reduced-motion-fallback"],
    conflictsWith: [],
    supportedFormats: ["react", "nextjs", "html-zip"],
    npmDependencies: { three: "^0.175.0" },
    npmDevDependencies: { "@types/three": "^0.175.0" },
    defaultConfig: { antialias: true, backgroundHex: "#101210" },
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
