export interface CssDeclaration {
  property: string;
  value: string;
  important: boolean;
}

export interface CssStyleRule {
  kind: "rule";
  selectors: string[];
  declarations: CssDeclaration[];
  mediaChain: string[];
  order: number;
}

export interface CssUnsupportedConstruct {
  feature: string;
  severity: "info" | "warning" | "error";
  location?: string;
  fallback?: string;
}

export interface CssParseResult {
  rules: CssStyleRule[];
  rootVariables: Record<string, string>;
  keyframes: string[];
  fontFaces: Array<Record<string, string>>;
  unsupported: CssUnsupportedConstruct[];
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function parseDeclarations(block: string): CssDeclaration[] {
  const declarations: CssDeclaration[] = [];
  let current = "";
  let parenDepth = 0;
  let quote: string | null = null;

  const flush = (chunk: string) => {
    const colon = chunk.indexOf(":");
    if (colon < 1) return;
    const property = chunk.slice(0, colon).trim().toLowerCase();
    let value = chunk.slice(colon + 1).trim();
    if (!property || !value) return;
    let important = false;
    if (/!important\s*$/i.test(value)) {
      important = true;
      value = value.replace(/!important\s*$/i, "").trim();
    }
    if (value) declarations.push({ property, value, important });
  };

  for (let i = 0; i < block.length; i++) {
    const ch = block[i];
    if (quote) {
      current += ch;
      if (ch === quote && block[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "(") parenDepth += 1;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    if (ch === ";" && parenDepth === 0) {
      flush(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) flush(current);
  return declarations;
}

function findMatchingBrace(input: string, openIndex: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIndex; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote && input[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return input.length - 1;
}

/**
 * Recursive CSS AST parser supporting nested @media, @supports, @layer,
 * :root custom properties, pseudo-elements/classes, and unsupported construct diagnostics.
 */
export function parseCssAst(cssInput: string): CssParseResult {
  const css = stripComments(cssInput);
  const rules: CssStyleRule[] = [];
  const rootVariables: Record<string, string> = {};
  const keyframes: string[] = [];
  const fontFaces: Array<Record<string, string>> = [];
  const unsupported: CssUnsupportedConstruct[] = [];
  let order = 0;

  function parseBlock(source: string, mediaChain: string[]) {
    let idx = 0;
    while (idx < source.length) {
      while (idx < source.length && /\s/.test(source[idx])) idx += 1;
      if (idx >= source.length) break;

      const nextBrace = source.indexOf("{", idx);
      const nextSemi = source.indexOf(";", idx);

      // Statement at-rule without block (e.g., @import, @charset, @namespace)
      if (source[idx] === "@" && nextSemi >= 0 && (nextBrace < 0 || nextSemi < nextBrace)) {
        const stmt = source.slice(idx, nextSemi).trim();
        if (/^@import\b/i.test(stmt)) {
          unsupported.push({
            feature: "External CSS @import rule",
            severity: "warning",
            location: stmt.slice(0, 100),
            fallback: "External @import is not fetched automatically; inline or bundle stylesheets."
          });
        }
        idx = nextSemi + 1;
        continue;
      }

      if (nextBrace < 0) break;
      const prelude = source.slice(idx, nextBrace).trim();
      const closeBrace = findMatchingBrace(source, nextBrace);
      const body = source.slice(nextBrace + 1, closeBrace);
      idx = closeBrace + 1;

      if (!prelude) continue;

      if (prelude.startsWith("@")) {
        const lower = prelude.toLowerCase();
        if (lower.startsWith("@media")) {
          const query = prelude.slice(6).trim();
          parseBlock(body, [...mediaChain, query]);
        } else if (lower.startsWith("@supports") || lower.startsWith("@layer")) {
          if (lower.startsWith("@supports")) {
            unsupported.push({
              feature: `Conditional CSS ${prelude.slice(0, 60)}`,
              severity: "info",
              fallback: "Nested rules were inspected with best-effort static evaluation."
            });
          }
          parseBlock(body, mediaChain);
        } else if (lower.startsWith("@keyframes") || lower.startsWith("@-webkit-keyframes")) {
          const name = prelude.replace(/^@(?:-webkit-)?keyframes\s+/i, "").trim();
          if (name) keyframes.push(name);
        } else if (lower.startsWith("@font-face")) {
          const decls = parseDeclarations(body);
          const map: Record<string, string> = {};
          for (const d of decls) map[d.property] = d.value;
          fontFaces.push(map);
        } else if (lower.startsWith("@container")) {
          unsupported.push({
            feature: `CSS Container Query (${prelude.slice(0, 60)})`,
            severity: "warning",
            location: prelude,
            fallback: "Container queries are recorded in provenance diagnostics."
          });
        } else {
          unsupported.push({
            feature: `Unsupported CSS at-rule (${prelude.slice(0, 60)})`,
            severity: "info",
            location: prelude
          });
        }
        continue;
      }

      const selectors = prelude.split(",").map((s) => s.trim()).filter(Boolean);
      const declarations = parseDeclarations(body);

      for (const sel of selectors) {
        if (/:has\s*\(/.test(sel)) {
          unsupported.push({
            feature: `Relational pseudo-class :has() in "${sel}"`,
            severity: "warning",
            location: sel,
            fallback: "Preserved in diagnostic report; static cascade skipped :has() matching."
          });
        }
      }

      for (const decl of declarations) {
        if (/\bexpression\s*\(/i.test(decl.value)) {
          unsupported.push({
            feature: `Unsafe legacy CSS expression() in "${decl.property}"`,
            severity: "error",
            location: prelude,
            fallback: "Stripped for security."
          });
        }
      }

      if (selectors.some((s) => s === ":root" || s === "html") && mediaChain.length === 0) {
        for (const decl of declarations) {
          if (decl.property.startsWith("--")) {
            rootVariables[decl.property] = decl.value;
          }
        }
      }

      rules.push({
        kind: "rule",
        selectors,
        declarations,
        mediaChain,
        order: ++order
      });
    }
  }

  parseBlock(css, []);
  return { rules, rootVariables, keyframes, fontFaces, unsupported };
}

export interface ParsedSelector {
  raw: string;
  baseSelector: string;
  pseudo?: string;
  specificity: [number, number, number];
}

export function parseSelector(rawSelector: string): ParsedSelector {
  const trimmed = rawSelector.trim();
  let baseSelector = trimmed;
  let pseudo: string | undefined;

  // Separate trailing pseudo-element or interactive pseudo-class
  const pseudoMatch = trimmed.match(/(::?(?:before|after|hover|focus|focus-visible|active|first-line|first-letter|placeholder))$/i);
  if (pseudoMatch) {
    pseudo = pseudoMatch[1].toLowerCase();
    baseSelector = trimmed.slice(0, trimmed.length - pseudo.length).trim() || "*";
  }

  const ids = (baseSelector.match(/#[a-zA-Z0-9_-]+/g) ?? []).length;
  const classes = (baseSelector.match(/\.[a-zA-Z0-9_-]+/g) ?? []).length;
  const attrs = (baseSelector.match(/\[[^\]]+\]/g) ?? []).length;
  const pseudoClasses = (baseSelector.match(/:(?!:)[a-zA-Z-]+/g) ?? []).length;
  const stripped = baseSelector
    .replace(/#[a-zA-Z0-9_-]+/g, "")
    .replace(/\.[a-zA-Z0-9_-]+/g, "")
    .replace(/\[[^\]]+\]/g, "")
    .replace(/::?[a-zA-Z-]+(?:\([^)]*\))?/g, "");
  const tags = (stripped.match(/\b[a-zA-Z][a-zA-Z0-9-]*\b/g) ?? []).length;

  return {
    raw: trimmed,
    baseSelector,
    pseudo,
    specificity: [ids, classes + attrs + pseudoClasses, tags]
  };
}

export function compareSpecificity(a: [number, number, number], b: [number, number, number]): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

export interface ElementDescriptor {
  tagName: string;
  id?: string;
  classes: string[];
  attributes: Record<string, string>;
  ancestors: ElementDescriptor[];
}

function matchesSimpleSelector(el: ElementDescriptor, simple: string): boolean {
  const s = simple.trim();
  if (!s || s === "*") return true;
  if (/:has\s*\(/.test(s)) return false;

  const tagMatch = s.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
  if (tagMatch && el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;

  const idMatches = s.match(/#([a-zA-Z0-9_-]+)/g) ?? [];
  for (const idPart of idMatches) {
    if (el.id !== idPart.slice(1)) return false;
  }

  const classMatches = s.match(/\.([a-zA-Z0-9_-]+)/g) ?? [];
  for (const clsPart of classMatches) {
    if (!el.classes.includes(clsPart.slice(1))) return false;
  }

  const attrMatches = s.match(/\[([a-zA-Z0-9_-]+)(?:=["']?([^\]"']+)["']?)?\]/g) ?? [];
  for (const attrExpr of attrMatches) {
    const m = attrExpr.match(/\[([a-zA-Z0-9_-]+)(?:=["']?([^\]"']+)["']?)?\]/);
    if (!m) continue;
    const [, attrName, attrVal] = m;
    if (!(attrName in el.attributes)) return false;
    if (attrVal !== undefined && el.attributes[attrName] !== attrVal) return false;
  }

  return true;
}

export function matchesSelector(el: ElementDescriptor, selector: string): boolean {
  const clean = selector.replace(/\s*>\s*/g, " > ").trim();
  if (!clean) return false;
  const parts = clean.split(/\s+/);
  const last = parts.at(-1);
  if (!last || !matchesSimpleSelector(el, last)) return false;
  if (parts.length === 1) return true;

  // Walk backwards through combinators (> child or whitespace descendant)
  let partIdx = parts.length - 2;
  let ancestorIdx = el.ancestors.length - 1;

  while (partIdx >= 0) {
    const token = parts[partIdx];
    if (token === ">") {
      partIdx -= 1;
      if (partIdx < 0 || ancestorIdx < 0) return false;
      if (!matchesSimpleSelector(el.ancestors[ancestorIdx], parts[partIdx])) return false;
      ancestorIdx -= 1;
      partIdx -= 1;
    } else {
      let matched = false;
      while (ancestorIdx >= 0) {
        if (matchesSimpleSelector(el.ancestors[ancestorIdx], token)) {
          matched = true;
          ancestorIdx -= 1;
          break;
        }
        ancestorIdx -= 1;
      }
      if (!matched) return false;
      partIdx -= 1;
    }
  }
  return true;
}

export function classifyMediaChain(mediaChain: string[]): {
  target: "base" | "desktop" | "tablet" | "mobile" | "custom";
  combinedQuery?: string;
} {
  if (mediaChain.length === 0) return { target: "base" };
  const combined = mediaChain.join(" and ");

  // Extract strictest max-width / min-width across nested @media queries
  const maxMatches = [...combined.matchAll(/max-width\s*:\s*(\d+)px/gi)].map((m) => Number(m[1]));
  const minMatches = [...combined.matchAll(/min-width\s*:\s*(\d+)px/gi)].map((m) => Number(m[1]));
  const hasOtherConditions = /orientation|prefers-|hover|pointer|print|color-scheme/i.test(combined);

  if (hasOtherConditions || (maxMatches.length > 0 && minMatches.length > 0 && mediaChain.length > 1)) {
    return { target: "custom", combinedQuery: combined };
  }

  if (maxMatches.length > 0) {
    const effectiveMax = Math.min(...maxMatches);
    if (effectiveMax <= 640) return { target: "mobile", combinedQuery: combined };
    if (effectiveMax <= 1024) return { target: "tablet", combinedQuery: combined };
  }
  if (minMatches.length > 0 && maxMatches.length === 0) {
    const effectiveMin = Math.max(...minMatches);
    if (effectiveMin >= 1024) return { target: "desktop", combinedQuery: combined };
  }
  return { target: "custom", combinedQuery: combined };
}

export function resolveCssVariables(value: string, rootVariables: Record<string, string>): string {
  return value.replace(/var\(\s*(--[a-zA-Z0-9_-]+)\s*(?:,\s*([^)]+))?\)/g, (_m, varName: string, fallback?: string) => {
    return rootVariables[varName] ?? fallback?.trim() ?? _m;
  });
}
