"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  PRESET_CATEGORIES,
  applyElementPresetToWebsite,
  type ElementPreset
} from "@visualbliss/library";
import { sanitizeImportedCss, type WebsiteIR, type WebsiteNode } from "@visualbliss/shared";
import { useNotifications } from "../ui/NotificationProvider";

interface ElementPresetsDrawerProps {
  website: WebsiteIR;
  selectedNode: WebsiteNode | null;
  multiSelectedIds: string[];
  onWebsiteChange(next: WebsiteIR, message: string): void;
  onClose(): void;
}

function buildSandboxedPreviewDoc(preset: ElementPreset): string {
  const safeCss = sanitizeImportedCss(preset.css)
    .replace(/<\/style/gi, "")
    .replace(/\bposition\s*:\s*fixed\b/gi, "position: relative");
  const safeHtml = preset.html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(["'])[\s\S]*?\1/gi, "");

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 16px; min-height: 100%; width: 100%;
    display: flex; align-items: center; justify-content: center;
    background: #101311; color: #f4f6f4; font-family: system-ui, -apple-system, sans-serif;
    overflow: hidden;
  }
  ${safeCss}
</style>
</head>
<body>${safeHtml}</body>
</html>`;
}

export default function ElementPresetsDrawer({
  website,
  selectedNode,
  multiSelectedIds,
  onWebsiteChange,
  onClose
}: ElementPresetsDrawerProps) {
  const { notify } = useNotifications();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>(selectedNode ? "Recommended" : "All");
  const [tech, setTech] = useState<"all" | "css-only" | "with-js" | "animated">("all");
  const [items, setItems] = useState<ElementPreset[]>([]);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [totalCatalog, setTotalCatalog] = useState(0);
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>({});
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [activePreset, setActivePreset] = useState<ElementPreset | null>(null);
  const [codeTab, setCodeTab] = useState<"css" | "html" | "js">("css");

  // Optional live site sync / crawl controls
  const [crawlOpen, setCrawlOpen] = useState(false);
  const [crawlUrl, setCrawlUrl] = useState("https://freefrontend.com/");
  const [crawlMaxPages, setCrawlMaxPages] = useState(100);
  const [crawlAuth, setCrawlAuth] = useState(false);
  const [crawling, setCrawling] = useState(false);

  const targetIds = useMemo(() => {
    if (multiSelectedIds.length > 0) return multiSelectedIds;
    if (selectedNode) return [selectedNode.id];
    return [];
  }, [multiSelectedIds, selectedNode]);

  const fetchPresets = useCallback(async (opts?: {
    q?: string;
    category?: string;
    tech?: "all" | "css-only" | "with-js" | "animated";
    offset?: number;
    append?: boolean;
  }) => {
    const qVal = opts?.q ?? query;
    const catVal = opts?.category ?? category;
    const techVal = opts?.tech ?? tech;
    const offVal = opts?.offset ?? 0;

    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (qVal.trim()) sp.set("q", qVal.trim());
      if (catVal) sp.set("category", catVal);
      if (selectedNode?.type) sp.set("elementType", selectedNode.type);
      sp.set("tech", techVal);
      sp.set("limit", "30");
      sp.set("offset", String(offVal));

      const res = await fetch(`/api/presets?${sp.toString()}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) throw new Error(data?.error ?? "Unable to load element presets");

      const nextItems = (data.items ?? []) as ElementPreset[];
      setItems((prev) => (opts?.append ? [...prev, ...nextItems] : nextItems));
      setTotalFiltered(Number(data.total ?? nextItems.length));
      setTotalCatalog(Number(data.meta?.totalPresets ?? nextItems.length));
      setCategoryCounts((data.meta?.categories ?? {}) as Record<string, number>);
      setOffset(offVal);
      if (!opts?.append && nextItems.length > 0) {
        setActivePreset((cur) => (cur && nextItems.some((i) => i.id === cur.id) ? cur : nextItems[0]));
      }
    } catch (err) {
      notify({
        title: "Preset catalog error",
        message: err instanceof Error ? err.message : "Could not load presets",
        severity: "error"
      });
    } finally {
      setLoading(false);
    }
  }, [query, category, tech, selectedNode?.type, notify]);

  useEffect(() => {
    void fetchPresets({ offset: 0, append: false });
  }, [category, tech, selectedNode?.type]);

  function applyPreset(preset: ElementPreset, mode: "style" | "insert") {
    const applied = applyElementPresetToWebsite(website, preset, {
      targetNodeIds: targetIds,
      mode
    });
    const targetLabel = targetIds.length > 1
      ? `${targetIds.length} selected elements`
      : selectedNode
        ? `#${selectedNode.id}`
        : "active page";
    const msg = mode === "style"
      ? `Applied "${preset.title}" styling${applied.timelinesAdded > 0 ? ` + ${applied.timelinesAdded} animation(s)` : ""} to ${targetLabel}`
      : `Inserted "${preset.title}" widget into ${targetLabel}`;
    onWebsiteChange(applied.website, msg);
    notify({
      title: mode === "style" ? "Preset applied to element" : "Preset widget inserted",
      message: msg,
      severity: "success"
    });
  }

  async function runLiveCrawl() {
    if (!crawlUrl.trim() || !crawlAuth) {
      notify({ title: "Enter a URL and confirm authorization first", severity: "warning" });
      return;
    }
    setCrawling(true);
    try {
      const res = await fetch("/api/presets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: crawlUrl.trim(), authorized: true, maxPages: crawlMaxPages })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "Crawl failed");
      notify({
        title: "Preset crawl completed",
        message: `Imported ${data.importedCount} presets from ${crawlUrl.trim()}.`,
        severity: "success"
      });
      setCrawlOpen(false);
      await fetchPresets({ offset: 0, append: false });
    } catch (err) {
      notify({
        title: "Preset crawl failed",
        message: err instanceof Error ? err.message : "Could not crawl site",
        severity: "error"
      });
    } finally {
      setCrawling(false);
    }
  }

  async function copyCode(code: string, label: string) {
    await navigator.clipboard.writeText(code).catch(() => null);
    notify({ title: `${label} copied`, severity: "success" });
  }

  return (
    <div className="studio-modal-backdrop" role="dialog" aria-label="Element Presets Library">
      <div className="studio-modal presets-modal">
        <div className="studio-modal-header">
          <div>
            <strong>✦ Element Presets Library ({totalCatalog.toLocaleString()} Local Code Presets)</strong>
            <small className="admin-subtitle">
              {selectedNode
                ? `Target: <${selectedNode.tagName || selectedNode.type}> #${selectedNode.id}${targetIds.length > 1 ? ` (+${targetIds.length - 1} more selected)` : ""} · Click Apply Style to transform your element without losing its text`
                : "Select an element on the canvas to style it directly, or insert any preset widget onto your page."}
            </small>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button type="button" className="topbar-pill-btn" onClick={() => setCrawlOpen((v) => !v)}>
              {crawlOpen ? "Hide Crawler" : "↻ Crawl / Sync Site"}
            </button>
            <button type="button" onClick={onClose} aria-label="Close Element Presets">×</button>
          </div>
        </div>

        {crawlOpen && (
          <div className="presets-crawl-bar">
            <input
              aria-label="Crawl preset source URL"
              value={crawlUrl}
              onChange={(e) => setCrawlUrl(e.target.value)}
              placeholder="https://freefrontend.com/"
            />
            <input
              type="number"
              aria-label="Max pages to crawl"
              min={5}
              max={800}
              value={crawlMaxPages}
              onChange={(e) => setCrawlMaxPages(Number(e.target.value) || 100)}
              style={{ width: 92 }}
              title="Max code pages"
            />
            <label className="admin-inline-check">
              <input type="checkbox" checked={crawlAuth} onChange={(e) => setCrawlAuth(e.target.checked)} />
              <span>Authorized &amp; respect robots.txt</span>
            </label>
            <button type="button" className="publish" disabled={crawling} onClick={() => void runLiveCrawl()}>
              {crawling ? "Crawling..." : "Crawl & Import"}
            </button>
          </div>
        )}

        <div className="presets-toolbar">
          <input
            aria-label="Search element presets"
            placeholder="Search buttons, liquid glass, hover cards, loaders, sliders, text effects..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void fetchPresets({ q: query, offset: 0, append: false }); }}
          />
          <button type="button" onClick={() => void fetchPresets({ q: query, offset: 0, append: false })}>Search</button>
          <select
            aria-label="Filter by technology"
            value={tech}
            onChange={(e) => setTech(e.target.value as "all" | "css-only" | "with-js" | "animated")}
          >
            <option value="all">All Code (CSS + JS)</option>
            <option value="css-only">Pure CSS Only</option>
            <option value="with-js">Includes JS</option>
            <option value="animated">Animated / Keyframes</option>
          </select>
        </div>

        <div className="presets-category-strip" role="tablist" aria-label="Preset categories">
          {selectedNode && (
            <button
              type="button"
              role="tab"
              aria-selected={category === "Recommended"}
              className={category === "Recommended" ? "active" : ""}
              onClick={() => setCategory("Recommended")}
            >
              ★ Recommended for &lt;{selectedNode.tagName || selectedNode.type}&gt;
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={category === "All"}
            className={category === "All" ? "active" : ""}
            onClick={() => setCategory("All")}
          >
            All ({totalCatalog})
          </button>
          {PRESET_CATEGORIES.map((cat) => {
            const count = categoryCounts[cat] ?? 0;
            if (count === 0) return null;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={category === cat}
                className={category === cat ? "active" : ""}
                onClick={() => setCategory(cat)}
              >
                {cat} ({count})
              </button>
            );
          })}
        </div>

        <div className="presets-split-layout">
          <div className="presets-list-pane">
            <div className="presets-count-bar">
              <span>Showing {items.length} of {totalFiltered.toLocaleString()} matching presets</span>
              {loading && <span>Loading...</span>}
            </div>
            <div className="presets-cards-grid">
              {items.map((preset) => (
                <div
                  key={preset.id}
                  className={`preset-card ${activePreset?.id === preset.id ? "active" : ""}`}
                  onClick={() => setActivePreset(preset)}
                >
                  <div className="preset-card-head">
                    <strong>{preset.title}</strong>
                    <span className="preset-cat-badge">{preset.category}</span>
                  </div>
                  {preset.description && <p className="preset-desc">{preset.description}</p>}
                  <div className="preset-tags-row">
                    <span>CSS</span>
                    {preset.hasJs && <span>JS</span>}
                    {preset.hasAnimation && <span>Animated</span>}
                  </div>
                  <div className="preset-card-actions">
                    <button
                      type="button"
                      className="publish"
                      onClick={(e) => {
                        e.stopPropagation();
                        applyPreset(preset, "style");
                      }}
                    >
                      {selectedNode ? `Apply to #${selectedNode.id}` : "Apply Style"}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        applyPreset(preset, "insert");
                      }}
                    >
                      Insert Widget
                    </button>
                  </div>
                </div>
              ))}
              {!loading && items.length === 0 && (
                <p className="motion-empty">No presets match your filter. Try clearing your search or switching category to All.</p>
              )}
            </div>
            {items.length < totalFiltered && (
              <button
                type="button"
                className="presets-load-more"
                disabled={loading}
                onClick={() => void fetchPresets({ offset: offset + 30, append: true })}
              >
                {loading ? "Loading..." : `Load more presets (${totalFiltered - items.length} remaining)`}
              </button>
            )}
          </div>

          <div className="presets-detail-pane">
            {activePreset ? (
              <>
                <div className="presets-detail-head">
                  <div>
                    <strong>{activePreset.title}</strong>
                    <small className="admin-subtitle">
                      {activePreset.category} · Targets: {activePreset.targetElementTypes.join(", ")}
                    </small>
                  </div>
                  <a href={activePreset.sourceUrl} target="_blank" rel="noreferrer" className="preset-source-link">
                    Source ↗
                  </a>
                </div>

                <div className="presets-preview-box">
                  <iframe
                    key={activePreset.id}
                    title={`Preview of ${activePreset.title}`}
                    sandbox=""
                    srcDoc={buildSandboxedPreviewDoc(activePreset)}
                  />
                </div>

                <div className="presets-apply-bar">
                  <button type="button" className="publish" onClick={() => applyPreset(activePreset, "style")}>
                    ✦ Apply Style &amp; Effects to {selectedNode ? `#${selectedNode.id}` : "Selected Element"}
                  </button>
                  <button type="button" onClick={() => applyPreset(activePreset, "insert")}>
                    ＋ Insert Full HTML/CSS Widget
                  </button>
                </div>

                <div className="anim-code-panel">
                  <div className="anim-code-header">
                    <div className="anim-code-tabs">
                      <button type="button" className={codeTab === "css" ? "active" : ""} onClick={() => setCodeTab("css")}>
                        CSS ({activePreset.css.length} chars)
                      </button>
                      <button type="button" className={codeTab === "html" ? "active" : ""} onClick={() => setCodeTab("html")}>
                        HTML ({activePreset.html.length} chars)
                      </button>
                      <button type="button" className={codeTab === "js" ? "active" : ""} onClick={() => setCodeTab("js")}>
                        JS ({activePreset.js.length} chars)
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyCode(activePreset[codeTab] || "", codeTab.toUpperCase())}
                    >
                      Copy {codeTab.toUpperCase()}
                    </button>
                  </div>
                  <pre className="anim-code-pre">
                    <code>{activePreset[codeTab] || `/* No ${codeTab.toUpperCase()} block in this preset */`}</code>
                  </pre>
                </div>
              </>
            ) : (
              <p className="motion-empty">Select any preset on the left to preview and inspect its HTML, CSS, and JS code.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
