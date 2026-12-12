import {
  MotionTimelineSchema,
  WebsiteIRSchema,
  findNodeById,
  getActivePage,
  sanitizeImportedCss,
  type MotionTimeline,
  type WebsiteIR,
  type WebsiteNode,
  type WebsiteNodeType
} from "@visualbliss/shared";

export interface ElementPreset {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
  targetElementTypes: WebsiteNodeType[];
  sourceUrl: string;
  html: string;
  css: string;
  js: string;
  externalDeps: string[];
  hasAnimation: boolean;
  hasJs: boolean;
}

export interface ElementPresetCatalogMeta {
  sourceOrigin: string;
  crawledAt: string;
  totalPagesScanned: number;
  totalPresetsImported: number;
  skipped404OrEmpty: number;
  categories: Record<string, number>;
}

export interface ElementPresetCatalogFile {
  meta: ElementPresetCatalogMeta;
  presets: ElementPreset[];
}

export const PRESET_CATEGORIES = [
  "Buttons",
  "Cards",
  "Text & Typography",
  "Loaders & Spinners",
  "Forms & Inputs",
  "Navigation & Menus",
  "Sliders & Carousels",
  "3D & Glassmorphism",
  "Hover & Micro-Interactions",
  "Backgrounds & Shaders",
  "Modals & Overlays",
  "Animations & Effects"
] as const;

export function classifyPresetCategoryAndTargets(
  title: string,
  slug: string,
  description: string,
  html: string,
  css: string
): { category: string; targetElementTypes: WebsiteNodeType[]; tags: string[] } {
  const hay = `${title} ${slug} ${description}`.toLowerCase();
  const tags = new Set<string>();

  if (/\bcss\b/.test(hay) || css.length > 0) tags.add("css");
  if (/\bgsap\b/.test(hay)) tags.add("gsap");
  if (/\bsvg\b/.test(hay) || html.includes("<svg")) tags.add("svg");
  if (/\b3d\b|perspective|rotate3d|webgl|three\.js/i.test(hay + css)) tags.add("3d");
  if (/\bglass|frosted|liquid|backdrop-filter/i.test(hay + css)) tags.add("glass");
  if (/\bhover\b|:hover/.test(hay + css)) tags.add("hover");
  if (/@keyframes|animation:/i.test(css)) tags.add("animated");
  if (/\bscroll|scroll-timeline|view-timeline/i.test(hay + css)) tags.add("scroll");

  if (/\b(button|btn|cta|toggle switch|like button|add to cart)\b/.test(hay) || /^<button\b/i.test(html.trim())) {
    tags.add("button");
    return { category: "Buttons", targetElementTypes: ["button", "link", "container"], tags: [...tags] };
  }
  if (/\b(card|profile card|pricing|tile|bento|badge|chip)\b/.test(hay)) {
    tags.add("card");
    return { category: "Cards", targetElementTypes: ["container", "section"], tags: [...tags] };
  }
  if (/\b(text|typography|font|heading|title|typewriter|marquee|glitch|letter|word|counter|clock|number)\b/.test(hay)) {
    tags.add("typography");
    return { category: "Text & Typography", targetElementTypes: ["heading", "text", "container"], tags: [...tags] };
  }
  if (/\b(loader|loading|spinner|progress|preloader|skeleton|pulse)\b/.test(hay)) {
    tags.add("loader");
    return { category: "Loaders & Spinners", targetElementTypes: ["container", "icon", "section"], tags: [...tags] };
  }
  if (/\b(input|form|checkbox|radio|slider|range|select|dropdown|search|login|textarea|switch|upload|rating|tabs)\b/.test(hay)) {
    tags.add("form");
    return { category: "Forms & Inputs", targetElementTypes: ["form", "input", "button", "container"], tags: [...tags] };
  }
  if (/\b(nav|navbar|menu|hamburger|sidebar|breadcrumb|header|footer|dock|pagination)\b/.test(hay)) {
    tags.add("navigation");
    return { category: "Navigation & Menus", targetElementTypes: ["nav", "list", "container", "section"], tags: [...tags] };
  }
  if (/\b(carousel|gallery|slideshow|accordion|timeline|grid|masonry|parallax|split)\b/.test(hay)) {
    tags.add("gallery");
    return { category: "Sliders & Carousels", targetElementTypes: ["section", "container", "image"], tags: [...tags] };
  }
  if (/\b(modal|dialog|popover|tooltip|drawer|toast|notification|alert)\b/.test(hay)) {
    tags.add("overlay");
    return { category: "Modals & Overlays", targetElementTypes: ["container", "section", "button"], tags: [...tags] };
  }
  if (/\b(glass|liquid|3d|cube|isometric|prism|neumorphism|claymorphism|holographic|crystal)\b/.test(hay)) {
    tags.add("glass-3d");
    return { category: "3D & Glassmorphism", targetElementTypes: ["container", "section", "button", "image"], tags: [...tags] };
  }
  if (/\b(background|gradient|wave|particle|shader|webgl|canvas|aurora|mesh|blob|matrix|starfield|noise)\b/.test(hay)) {
    tags.add("background");
    return { category: "Backgrounds & Shaders", targetElementTypes: ["section", "container", "root"], tags: [...tags] };
  }
  if (/\b(hover|cursor|mouse|magnetic|ripple|shine|glow|border|shadow|reveal|micro-interaction)\b/.test(hay)) {
    tags.add("interaction");
    return { category: "Hover & Micro-Interactions", targetElementTypes: ["button", "link", "container", "image", "heading"], tags: [...tags] };
  }
  return {
    category: "Animations & Effects",
    targetElementTypes: ["section", "container", "heading", "text", "button", "image"],
    tags: [...tags]
  };
}

/**
 * Extracts the primary CSS class name from a preset's HTML snippet (e.g. "glass-button").
 */
export function extractPrimaryPresetClass(html: string): string | null {
  const m = html.match(/class\s*=\s*["']([^"']+)["']/i);
  if (!m) return null;
  const first = m[1].trim().split(/\s+/)[0];
  return first && /^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(first) ? first : null;
}

/**
 * Strips demo-page global layout resets (html/body/*) and scopes all remaining CSS rules
 * strictly to `scopeSelector` (e.g. `[data-vb-id="cta-1"]` or `.vb-preset-abc`) so applying
 * a FreeFrontend preset to a selected element NEVER breaks the rest of the user's page!
 */
export function scopePresetCssToElement(
  rawCss: string,
  scopeSelector: string,
  primaryPresetClass?: string | null
): string {
  const cleaned = sanitizeImportedCss(rawCss)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .trim();
  if (!cleaned) return "";

  const output: string[] = [];
  let i = 0;
  const len = cleaned.length;

  function readBlock(startIdx: number): { block: string; endIdx: number } {
    let depth = 0;
    let cursor = startIdx;
    while (cursor < len) {
      const ch = cleaned[cursor];
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) return { block: cleaned.slice(startIdx, cursor + 1), endIdx: cursor + 1 };
      }
      cursor += 1;
    }
    return { block: cleaned.slice(startIdx), endIdx: len };
  }

  function rewriteSelectorList(rawSel: string): string | null {
    const parts = rawSel.split(",").map((s) => s.trim()).filter(Boolean);
    const rewritten: string[] = [];

    for (const sel of parts) {
      const lower = sel.toLowerCase();
      // Drop demo-canvas page resets that would hijack the whole Studio document
      if (
        lower === "html"
        || lower === "body"
        || lower === "html, body"
        || lower === "*"
        || lower === "*::before"
        || lower === "*::after"
        || lower === "*:before"
        || lower === "*:after"
        || /^body\s+/.test(lower)
      ) {
        continue;
      }

      if (lower === ":root") {
        rewritten.push(scopeSelector);
        continue;
      }

      // If this selector targets the preset's primary class (e.g. `.glass-button:hover`), bind it directly onto the selected element!
      if (primaryPresetClass) {
        const classRe = new RegExp(`\\.${primaryPresetClass.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-zA-Z0-9_-])`, "g");
        if (classRe.test(sel)) {
          rewritten.push(sel.replace(classRe, scopeSelector));
          continue;
        }
      }

      // If it targets a bare tag matching common interactive elements (button, a, h1, input), bind both directly and as descendant
      if (/^(?:button|a|h[1-6]|p|input|div|section|nav|img|span)(?:[:.\[]|$)/i.test(sel)) {
        const suffix = sel.replace(/^[a-z0-9]+/i, "");
        rewritten.push(`${scopeSelector}${suffix}`, `${scopeSelector} ${sel}`);
      } else {
        rewritten.push(`${scopeSelector} ${sel}`);
      }
    }

    return rewritten.length > 0 ? [...new Set(rewritten)].join(", ") : null;
  }

  while (i < len) {
    while (i < len && /\s/.test(cleaned[i])) i += 1;
    if (i >= len) break;

    if (cleaned[i] === "@") {
      // Find next `{` or `;`
      let j = i;
      while (j < len && cleaned[j] !== "{" && cleaned[j] !== ";") j += 1;
      if (j >= len) break;
      if (cleaned[j] === ";") {
        // @import / @property / @charset -> keep safe @property / @font-face / @import
        const stmt = cleaned.slice(i, j + 1).trim();
        if (/^@(?:property|layer|import)\b/i.test(stmt)) output.push(stmt);
        i = j + 1;
        continue;
      }
      const atHead = cleaned.slice(i, j).trim();
      const { block, endIdx } = readBlock(j);
      const lowerHead = atHead.toLowerCase();
      if (
        lowerHead.startsWith("@keyframes")
        || lowerHead.startsWith("@-webkit-keyframes")
        || lowerHead.startsWith("@font-face")
        || lowerHead.startsWith("@property")
      ) {
        output.push(`${atHead} ${block}`);
      } else if (lowerHead.startsWith("@media") || lowerHead.startsWith("@supports") || lowerHead.startsWith("@container")) {
        const inner = block.slice(1, -1).trim();
        const scopedInner = scopePresetCssToElement(inner, scopeSelector, primaryPresetClass);
        if (scopedInner) output.push(`${atHead} {\n${scopedInner}\n}`);
      }
      i = endIdx;
      continue;
    }

    // Standard selector { declarations }
    const braceIdx = cleaned.indexOf("{", i);
    if (braceIdx === -1) break;
    const rawSelector = cleaned.slice(i, braceIdx).trim();
    const { block, endIdx } = readBlock(braceIdx);
    const rewrittenSel = rewriteSelectorList(rawSelector);
    if (rewrittenSel) {
      // Avoid breaking page positioning if preset has position: fixed
      const safeBlock = block.replace(/\bposition\s*:\s*fixed\b/gi, "position: relative");
      output.push(`${rewrittenSel} ${safeBlock}`);
    }
    i = endIdx;
  }

  return output.join("\n").slice(0, 60_000);
}

/**
 * Extracts first keyframe animations from preset CSS into canonical MotionTimeline entries
 * so applied presets also appear cleanly inside Motion Studio.
 */
function extractPresetKeyframesToTimelines(
  css: string,
  targetNodeId: string,
  pageId: string,
  presetTitle: string,
  presetId: string
): MotionTimeline[] {
  const timelines: MotionTimeline[] = [];
  const regex = /@(?:-webkit-)?keyframes\s+([a-zA-Z0-9_-]+)\s*\{/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(css)) !== null && timelines.length < 3) {
    const kfName = m[1];
    let depth = 1;
    let cursor = regex.lastIndex;
    while (cursor < css.length && depth > 0) {
      if (css[cursor] === "{") depth += 1;
      else if (css[cursor] === "}") depth -= 1;
      cursor += 1;
    }
    if (depth !== 0) continue;
    const inner = css.slice(regex.lastIndex, cursor - 1);
    const frames: Array<{ offset: number; properties: Record<string, string | number> }> = [];
    const stopRe = /([^{}]+?)\s*\{([^{}]*)\}/g;
    let sm: RegExpExecArray | null;
    while ((sm = stopRe.exec(inner)) !== null) {
      const sel = sm[1].split(",")[0].trim().toLowerCase();
      let offset: number | null = null;
      if (sel === "from") offset = 0;
      else if (sel === "to") offset = 1;
      else if (sel.endsWith("%")) {
        const pct = Number.parseFloat(sel.slice(0, -1));
        if (Number.isFinite(pct) && pct >= 0 && pct <= 100) offset = Number((pct / 100).toFixed(3));
      }
      if (offset === null) continue;
      const props: Record<string, string | number> = {};
      for (const decl of sm[2].split(";")) {
        const colon = decl.indexOf(":");
        if (colon === -1) continue;
        const k = decl.slice(0, colon).trim().toLowerCase();
        const v = decl.slice(colon + 1).trim();
        if (k && v && v.length <= 160 && !/[;{}]/.test(v)) props[k] = v;
      }
      if (Object.keys(props).length > 0) frames.push({ offset, properties: props });
    }
    if (frames.length >= 2) {
      const parsed = MotionTimelineSchema.safeParse({
        id: `tl-preset-${presetId.slice(0, 20)}-${kfName}-${Date.now().toString(36).slice(-4)}`,
        name: `${presetTitle.slice(0, 48)} (@${kfName})`,
        targetNodeId,
        targetSelector: `[data-vb-id="${targetNodeId}"]`,
        targetMode: "element",
        pageId,
        trigger: { type: "load", once: false },
        durationMs: 900,
        delayMs: 0,
        easing: "ease-out",
        iterations: 1,
        presetId,
        keyframes: frames.sort((a, b) => a.offset - b.offset),
        reducedMotionBehavior: "instantEnd"
      });
      if (parsed.success) timelines.push(parsed.data);
    }
  }
  return timelines;
}

/**
 * Applies a crawled ElementPreset onto one or more selected elements in the canonical Website IR.
 * - mode = "style": Keeps the selected element's content/text intact and scopes the preset's CSS & animations directly to the element(s).
 * - mode = "insert": Inserts the preset's full HTML markup as a preserved visual widget inside/after the selected element with scoped CSS.
 */
export function applyElementPresetToWebsite(
  websiteInput: WebsiteIR,
  preset: ElementPreset,
  options: {
    targetNodeIds: string[];
    mode?: "style" | "insert";
  }
): { website: WebsiteIR; appliedClass: string; timelinesAdded: number } {
  const next = WebsiteIRSchema.parse(structuredClone(websiteInput));
  const activePage = getActivePage(next);
  const targetIds = options.targetNodeIds.length > 0 ? [...new Set(options.targetNodeIds)] : [activePage.root.children[0]?.id ?? activePage.root.id];
  const mode = options.mode ?? "style";

  const shortPresetId = preset.id.replace(/[^a-zA-Z0-9_-]/g, "").slice(-16) || "fx";
  const appliedClass = `vb-preset-${shortPresetId}`;
  const primaryPresetClass = extractPrimaryPresetClass(preset.html);

  const scopedCssBlocks: string[] = [];
  let timelinesAdded = 0;

  for (const nodeId of targetIds) {
    const node = findNodeById(activePage.root, nodeId);
    if (!node) continue;

    if (mode === "style") {
      const existingCls = typeof node.props.className === "string" ? node.props.className.split(/\s+/).filter(Boolean) : [];
      if (!existingCls.includes(appliedClass)) existingCls.push(appliedClass);
      if (primaryPresetClass && !existingCls.includes(primaryPresetClass)) existingCls.push(primaryPresetClass);
      node.props.className = existingCls.join(" ");

      const scopeSel = `[data-vb-id="${node.id}"]`;
      const scoped = scopePresetCssToElement(preset.css, scopeSel, primaryPresetClass);
      if (scoped) {
        scopedCssBlocks.push(`/* vb-preset:${preset.id}:${node.id} */\n${scoped}\n/* /vb-preset:${preset.id}:${node.id} */`);
      }

      const extractedTimelines = extractPresetKeyframesToTimelines(preset.css, node.id, activePage.id, preset.title, preset.id);
      for (const tl of extractedTimelines) {
        next.motion.timelines.push(tl);
        timelinesAdded += 1;
      }
    } else {
      const widgetId = `preset-widget-${shortPresetId}-${Date.now().toString(36).slice(-4)}`;
      const widgetNode: WebsiteNode = {
        id: widgetId,
        type: "opaque",
        tagName: "div",
        name: preset.title.slice(0, 100),
        props: {
          className: appliedClass,
          presetId: preset.id,
          sourceUrl: preset.sourceUrl
        },
        styles: { base: { display: "inline-block", position: "relative" } },
        opaque: {
          engine: "freefrontend-preset",
          originalTag: "div",
          preservedHtml: preset.html.slice(0, 200_000),
          unsupportedReason: `Imported UI preset: ${preset.title}`
        },
        children: []
      };
      const containerTarget = ["root", "section", "container", "nav", "form"].includes(node.type)
        ? node
        : activePage.root;
      containerTarget.children.push(widgetNode);

      const scoped = scopePresetCssToElement(preset.css, `[data-vb-id="${widgetId}"]`, primaryPresetClass);
      if (scoped) {
        scopedCssBlocks.push(`/* vb-preset:${preset.id}:${widgetId} */\n${scoped}\n/* /vb-preset:${preset.id}:${widgetId} */`);
      }
    }
  }

  if (scopedCssBlocks.length > 0) {
    // Replace prior block for same preset+node if re-applied, then append cleanly
    let mergedCss = next.customCss ?? "";
    for (const block of scopedCssBlocks) {
      const header = block.split("\n", 1)[0];
      const footer = header.replace("/* vb-preset:", "/* /vb-preset:");
      const startIdx = mergedCss.indexOf(header);
      if (startIdx !== -1) {
        const endIdx = mergedCss.indexOf(footer, startIdx);
        if (endIdx !== -1) {
          mergedCss = `${mergedCss.slice(0, startIdx)}${mergedCss.slice(endIdx + footer.length)}`.trim();
        }
      }
      mergedCss = [mergedCss, block].filter(Boolean).join("\n\n");
    }
    next.customCss = mergedCss.slice(0, 1_500_000);
  }

  next.root = activePage.root;
  return {
    website: WebsiteIRSchema.parse(next),
    appliedClass,
    timelinesAdded
  };
}
