import { z } from "zod";

export const DesignTokenSchema = z.object({
  name: z.string().min(1),
  value: z.string().min(1),
  category: z.enum(["color", "spacing", "typography", "radius", "shadow", "breakpoint", "motion"])
});

export const WebsiteNodeSchema: z.ZodType<WebsiteNode> = z.lazy(() =>
  z.object({
    id: z.string().min(1),
    type: z.enum(["root", "section", "container", "text", "heading", "image", "button", "link", "video", "form"]),
    tagName: z.string().optional(),
    props: z.record(z.string(), z.any()).default({}),
    styles: z.record(z.string(), z.record(z.string(), z.string())).default({}),
    source: z.object({
      engine: z.enum(["visualbliss", "grapesjs", "puck", "craftjs", "wordpress", "import"]),
      selector: z.string().optional(),
      sourceId: z.string().optional()
    }).optional(),
    children: z.array(WebsiteNodeSchema).default([])
  })
);

export interface WebsiteNode {
  id: string;
  type: "root" | "section" | "container" | "text" | "heading" | "image" | "button" | "link" | "video" | "form";
  tagName?: string;
  props: Record<string, unknown>;
  styles: Record<string, Record<string, string>>;
  source?: { engine: "visualbliss" | "grapesjs" | "puck" | "craftjs" | "wordpress" | "import"; selector?: string; sourceId?: string };
  children: WebsiteNode[];
}

export const WebsiteIRSchema = z.object({
  schemaVersion: z.literal("1.0"),
  projectId: z.string().min(1),
  title: z.string().min(1),
  locale: z.string().default("en-ZA"),
  tokens: z.array(DesignTokenSchema).default([]),
  root: WebsiteNodeSchema,
  revisions: z.array(z.object({
    id: z.string(),
    createdAt: z.string(),
    label: z.string().optional()
  })).default([])
});

export type DesignToken = z.infer<typeof DesignTokenSchema>;
export type WebsiteIR = z.infer<typeof WebsiteIRSchema>;

export const demoWebsite = (): WebsiteIR => ({
  schemaVersion: "1.0",
  projectId: "demo",
  title: "Aster & Oak",
  locale: "en-ZA",
  tokens: [
    { name: "ink", value: "#18201B", category: "color" },
    { name: "sage", value: "#86A789", category: "color" },
    { name: "cream", value: "#F5F2EA", category: "color" }
  ],
  root: {
    id: "root",
    type: "root",
    tagName: "main",
    props: { lang: "en-ZA" },
    styles: { base: { background: "#F5F2EA", color: "#18201B", minHeight: "100vh" } },
    source: { engine: "visualbliss" },
    children: [
      {
        id: "hero",
        type: "section",
        tagName: "section",
        props: { "aria-label": "Hero" },
        styles: { base: { display: "grid", minHeight: "560px", placeItems: "center", padding: "72px 8%" } },
        source: { engine: "visualbliss", selector: "section.hero" },
        children: [
          { id: "heading", type: "heading", tagName: "h1", props: { text: "Build remarkable digital places." }, styles: { base: { fontSize: "clamp(3rem, 8vw, 7rem)", maxWidth: "900px", lineHeight: "0.95" } }, children: [] },
          { id: "cta", type: "button", tagName: "a", props: { text: "Start creating", href: "#" }, styles: { base: { display: "inline-block", marginTop: "32px", padding: "16px 24px", background: "#18201B", color: "white", borderRadius: "999px" } }, children: [] }
        ]
      }
    ]
  },
  revisions: []
});
