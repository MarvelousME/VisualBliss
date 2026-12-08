import type { DesignToken, WebsiteNode } from "@visualbliss/shared";
import { collectAllNodes } from "@visualbliss/shared";

function categorizeCssVar(name: string, value: string): DesignToken["category"] {
  const lower = name.toLowerCase();
  if (lower.includes("color") || lower.includes("bg") || lower.includes("ink") || lower.includes("brand") || /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value) || /^rgba?\(/i.test(value)) {
    return "color";
  }
  if (lower.includes("font") || lower.includes("text") || lower.includes("type") || lower.includes("line-height")) {
    return "typography";
  }
  if (lower.includes("radius") || lower.includes("round")) return "radius";
  if (lower.includes("shadow") || lower.includes("elev")) return "shadow";
  if (lower.includes("space") || lower.includes("gap") || lower.includes("pad") || lower.includes("margin")) return "spacing";
  if (lower.includes("ease") || lower.includes("duration") || lower.includes("motion")) return "motion";
  if (lower.includes("z-") || lower.includes("zindex")) return "zIndex";
  return "spacing";
}

export function extractDesignTokens(
  rootVariables: Record<string, string>,
  roots: WebsiteNode[]
): {
  tokens: DesignToken[];
  observedCount: number;
  inferredCount: number;
} {
  const tokens: DesignToken[] = [];
  const seenKeys = new Set<string>();
  let observedCount = 0;
  let inferredCount = 0;

  // 1. Observed tokens from explicit :root CSS custom properties
  for (const [cssVar, value] of Object.entries(rootVariables)) {
    const cleanName = cssVar.replace(/^--/, "").replace(/[^a-zA-Z0-9_-]/g, "-");
    if (!cleanName || !value) continue;
    const category = categorizeCssVar(cleanName, value);
    const key = `${category}:${cleanName}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    observedCount += 1;
    tokens.push({
      id: `tok-obs-${category}-${cleanName}`,
      name: cleanName,
      value,
      category,
      cssVar,
      mode: "observed",
      confidence: 1
    });
  }

  // 2. Inferred tokens from recurring style values across nodes
  const colorCounts = new Map<string, number>();
  const fontCounts = new Map<string, number>();
  const radiusCounts = new Map<string, number>();

  for (const root of roots) {
    for (const node of collectAllNodes(root)) {
      const styles = node.styles.base ?? {};
      for (const prop of ["color", "background", "background-color", "border-color"]) {
        const val = styles[prop];
        if (val && (/^#[0-9a-f]{3,8}$/i.test(val) || /^rgba?\(/i.test(val))) {
          const norm = val.toLowerCase();
          colorCounts.set(norm, (colorCounts.get(norm) ?? 0) + 1);
        }
      }
      if (styles["font-family"]) {
        const f = styles["font-family"].trim();
        fontCounts.set(f, (fontCounts.get(f) ?? 0) + 1);
      }
      if (styles["border-radius"] && styles["border-radius"] !== "0" && styles["border-radius"] !== "0px") {
        const r = styles["border-radius"].trim();
        radiusCounts.set(r, (radiusCounts.get(r) ?? 0) + 1);
      }
    }
  }

  const existingColorValues = new Set(tokens.filter((t) => t.category === "color").map((t) => t.value.toLowerCase()));
  const sortedColors = [...colorCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  sortedColors.forEach(([val, count], idx) => {
    if (existingColorValues.has(val)) return;
    const name = `inferred-color-${idx + 1}`;
    const key = `color:${name}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    inferredCount += 1;
    tokens.push({
      id: `tok-inf-color-${idx + 1}`,
      name,
      value: val,
      category: "color",
      cssVar: `--vb-${name}`,
      mode: "inferred",
      confidence: Math.min(0.92, 0.55 + count * 0.1)
    });
  });

  const sortedFonts = [...fontCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  sortedFonts.forEach(([val, count], idx) => {
    const name = `inferred-font-${idx + 1}`;
    const key = `typography:${name}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    inferredCount += 1;
    tokens.push({
      id: `tok-inf-font-${idx + 1}`,
      name,
      value: val,
      category: "typography",
      cssVar: `--vb-${name}`,
      mode: "inferred",
      confidence: Math.min(0.9, 0.6 + count * 0.1)
    });
  });

  const sortedRadii = [...radiusCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  sortedRadii.forEach(([val, count], idx) => {
    const name = `inferred-radius-${idx + 1}`;
    const key = `radius:${name}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    inferredCount += 1;
    tokens.push({
      id: `tok-inf-radius-${idx + 1}`,
      name,
      value: val,
      category: "radius",
      cssVar: `--vb-${name}`,
      mode: "inferred",
      confidence: Math.min(0.88, 0.55 + count * 0.1)
    });
  });

  return { tokens, observedCount, inferredCount };
}
