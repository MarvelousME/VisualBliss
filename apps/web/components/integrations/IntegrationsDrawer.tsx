"use client";

import { useMemo, useState } from "react";
import {
  applyIntegrationUsageToWebsite,
  defaultIntegrationRegistry,
  renderRecipeCode,
  type FrameworkAdapter,
  type IntegrationCategory
} from "@visualbliss/integrations";
import { getActivePage, type WebsiteIR, type WebsiteNode } from "@visualbliss/shared";
import { useNotifications } from "../ui/NotificationProvider";

interface IntegrationsDrawerProps {
  website: WebsiteIR;
  selectedNode?: WebsiteNode | null;
  multiSelectedIds?: string[];
  onChange(next: WebsiteIR, message: string): void;
  onClose(): void;
}

const CATEGORY_TABS: Array<{ id: "all" | IntegrationCategory | "scroll-transitions"; label: string }> = [
  { id: "all", label: "All" },
  { id: "framework", label: "Frameworks" },
  { id: "motion", label: "Motion & Lottie" },
  { id: "scroll-transitions", label: "Scroll & Transitions" },
  { id: "3d", label: "3D & WebGL" },
  { id: "build", label: "Build (Webpack)" },
  { id: "css", label: "CSS" }
];

export default function IntegrationsDrawer({
  website,
  selectedNode = null,
  multiSelectedIds = [],
  onChange,
  onClose
}: IntegrationsDrawerProps) {
  const { notify } = useNotifications();
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [catFilter, setCatFilter] = useState<"all" | IntegrationCategory | "scroll-transitions">("all");

  const adapters = useMemo(() => defaultIntegrationRegistry.list(), []);
  const enabledIds = useMemo(
    () => new Set(website.integrations.filter((i) => i.enabled).map((i) => i.id)),
    [website.integrations]
  );

  const filteredAdapters = useMemo(() => {
    const q = query.trim().toLowerCase();
    return adapters.filter((a) => {
      if (catFilter === "scroll-transitions") {
        if (a.category !== "scroll" && a.category !== "transitions") return false;
      } else if (catFilter !== "all" && a.category !== catFilter) {
        return false;
      }
      if (!q) return true;
      return `${a.name} ${a.id} ${a.description} ${a.capabilities.join(" ")}`.toLowerCase().includes(q);
    });
  }, [adapters, catFilter, query]);

  const [activeAdapterId, setActiveAdapterId] = useState<string>(adapters[0]?.id ?? "react");
  const activeAdapter: FrameworkAdapter | undefined = useMemo(
    () => adapters.find((a) => a.id === activeAdapterId) ?? filteredAdapters[0] ?? adapters[0],
    [adapters, activeAdapterId, filteredAdapters]
  );

  const [activeRecipeId, setActiveRecipeId] = useState<string>("");
  const activeRecipe = useMemo(() => {
    if (!activeAdapter) return undefined;
    return activeAdapter.usageRecipes.find((r) => r.id === activeRecipeId) ?? activeAdapter.usageRecipes[0];
  }, [activeAdapter, activeRecipeId]);

  const activePage = useMemo(() => getActivePage(website), [website]);
  const targetNodeIds = useMemo(() => {
    if (multiSelectedIds.length > 0) return multiSelectedIds;
    if (selectedNode) return [selectedNode.id];
    return [];
  }, [multiSelectedIds, selectedNode]);

  const previewSelector = useMemo(() => {
    if (targetNodeIds.length > 1) return targetNodeIds.map((id) => `[data-vb-id="${id}"]`).join(", ");
    if (targetNodeIds.length === 1) return `[data-vb-id="${targetNodeIds[0]}"]`;
    return `[data-vb-id="${activePage.root.id}"]`;
  }, [targetNodeIds, activePage.root.id]);

  function toggleAdapter(id: string) {
    setError("");
    try {
      if (enabledIds.has(id)) {
        const next = defaultIntegrationRegistry.disableOnWebsite(website, id);
        onChange(next, `Removed integration ${id} from project`);
        notify({ title: "Integration removed", message: `Disabled ${id} on this project.`, severity: "warning" });
      } else {
        const next = defaultIntegrationRegistry.enableOnWebsite(website, id);
        onChange(next, `Added integration ${id} to project`);
        notify({ title: "Integration added to project", message: `Enabled ${id} for webpage & element usage + exports.`, severity: "success" });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not toggle integration";
      setError(msg);
      notify({ title: "Integration conflict", message: msg, severity: "error" });
    }
  }

  function applyUsage(scope: "webpage" | "element") {
    if (!activeAdapter || !activeRecipe) return;
    setError("");
    try {
      const result = applyIntegrationUsageToWebsite(website, activeAdapter.id, activeRecipe.id, {
        targetNodeIds: scope === "element" ? targetNodeIds : undefined,
        scope
      });
      const targetDesc = scope === "webpage"
        ? `webpage "${activePage.title}"`
        : targetNodeIds.length > 1
          ? `${targetNodeIds.length} selected elements`
          : selectedNode
            ? `#${selectedNode.id}`
            : "primary element";
      const msg = `Applied ${activeAdapter.name} (${activeRecipe.label}) to ${targetDesc}${result.timelinesAdded > 0 ? ` + ${result.timelinesAdded} Motion track` : ""}`;
      onChange(result.website, msg);
      notify({
        title: `${activeAdapter.name} applied`,
        message: msg,
        severity: "success"
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not apply integration usage";
      setError(msg);
      notify({ title: "Apply failed", message: msg, severity: "error" });
    }
  }

  async function copyUsageCode() {
    if (!activeRecipe) return;
    const code = renderRecipeCode(activeRecipe, previewSelector);
    await navigator.clipboard.writeText(code).catch(() => null);
    notify({ title: "Usage code copied", message: `Copied ${activeAdapter?.name} snippet for ${previewSelector}.`, severity: "success" });
  }

  return (
    <div className="studio-modal-backdrop" role="dialog" aria-label="Framework Integrations">
      <div className="studio-modal presets-modal">
        <div className="studio-modal-header">
          <div>
            <strong>⚡ Framework, Motion, Scroll, 3D &amp; Build Integrations ({adapters.length} Supported)</strong>
            <small className="admin-subtitle">
              Add any framework or engine to your project ({enabledIds.size} enabled) and apply official usage directly to webpages or {selectedNode ? `selected <${selectedNode.tagName || selectedNode.type}> #${selectedNode.id}` : "selected elements"}.
            </small>
          </div>
          <button type="button" onClick={onClose} aria-label="Close integrations">×</button>
        </div>

        {error && <p className="inline-error" role="alert">{error}</p>}

        <div className="presets-toolbar">
          <input
            aria-label="Search integrations"
            placeholder="Search React, Next.js, Vue, Angular, Svelte, Three.js, ScrollTrigger, Barba, Locomotive, PixiJS, Lottie, Webpack, Lenis, MotionPath..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="presets-category-strip" role="tablist" aria-label="Integration categories">
          {CATEGORY_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={catFilter === t.id}
              className={catFilter === t.id ? "active" : ""}
              onClick={() => setCatFilter(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="presets-split-layout">
          <div className="presets-list-pane">
            <div className="presets-cards-grid">
              {filteredAdapters.map((adapter) => {
                const active = enabledIds.has(adapter.id);
                const selectedCard = activeAdapter?.id === adapter.id;
                return (
                  <div
                    key={adapter.id}
                    className={`preset-card ${selectedCard ? "active" : ""}`}
                    onClick={() => {
                      setActiveAdapterId(adapter.id);
                      setActiveRecipeId(adapter.usageRecipes[0]?.id ?? "");
                    }}
                  >
                    <div className="preset-card-head">
                      <strong>
                        {adapter.badge ? <span style={{ marginRight: 5, color: "var(--accent)" }}>{adapter.badge}</span> : null}
                        {adapter.name}
                      </strong>
                      <span className="preset-cat-badge">{active ? "Added ✓" : `v${adapter.version}`}</span>
                    </div>
                    <p className="preset-desc">{adapter.description}</p>
                    <div className="preset-tags-row">
                      <span>{adapter.category}</span>
                      <span>{adapter.usageRecipes.length} usage recipe{adapter.usageRecipes.length === 1 ? "" : "s"}</span>
                    </div>
                    {adapter.conflictsWith.length > 0 && (
                      <small style={{ color: "#e5d28a", fontSize: 10 }}>Conflicts: {adapter.conflictsWith.join(", ")}</small>
                    )}
                    <div className="preset-card-actions">
                      <button
                        type="button"
                        className={active ? "" : "publish"}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleAdapter(adapter.id);
                        }}
                      >
                        {active ? "Remove" : "+ Add to Project"}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveAdapterId(adapter.id);
                          setActiveRecipeId(adapter.usageRecipes[0]?.id ?? "");
                        }}
                      >
                        Usage
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="presets-detail-pane">
            {activeAdapter && activeRecipe ? (
              <>
                <div className="presets-detail-head">
                  <div>
                    <strong>{activeAdapter.name} <small>v{activeAdapter.version}</small></strong>
                    <small className="admin-subtitle">
                      Packages: {Object.keys({ ...activeAdapter.npmDependencies, ...(activeAdapter.npmDevDependencies ?? {}) }).join(", ") || "Built-in"} · Exports: {activeAdapter.supportedFormats.join(", ")}
                    </small>
                  </div>
                  <button
                    type="button"
                    className={enabledIds.has(activeAdapter.id) ? "topbar-pill-btn" : "topbar-pill-btn guide-btn"}
                    onClick={() => toggleAdapter(activeAdapter.id)}
                  >
                    {enabledIds.has(activeAdapter.id) ? "Added ✓ (Disable)" : "+ Add to Project"}
                  </button>
                </div>

                {activeAdapter.usageRecipes.length > 1 && (
                  <div className="presets-category-strip" role="tablist" aria-label="Usage recipes">
                    {activeAdapter.usageRecipes.map((rec) => (
                      <button
                        key={rec.id}
                        type="button"
                        role="tab"
                        aria-selected={activeRecipe.id === rec.id}
                        className={activeRecipe.id === rec.id ? "active" : ""}
                        onClick={() => setActiveRecipeId(rec.id)}
                      >
                        {rec.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="anim-mapped-panel">
                  <div className="anim-section-title">USAGE RECIPE · SCOPE: {activeRecipe.scope.toUpperCase()}</div>
                  <p style={{ margin: 0, fontSize: 12, color: "var(--text)", lineHeight: 1.45 }}>{activeRecipe.summary}</p>
                  {activeRecipe.dataAttrs && (
                    <div className="preset-tags-row">
                      {Object.entries(activeRecipe.dataAttrs).map(([k, v]) => (
                        <span key={k}>{v ? `${k}="${v}"` : k}</span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="presets-apply-bar">
                  <button
                    type="button"
                    className="publish"
                    disabled={!selectedNode && activeRecipe.scope === "element"}
                    onClick={() => applyUsage("element")}
                  >
                    ✦ Apply to {selectedNode ? `Selected (#${selectedNode.id})` : "Primary Element"}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyUsage("webpage")}
                  >
                    ❏ Apply to Webpage ({activePage.title})
                  </button>
                </div>

                <div className="anim-code-panel">
                  <div className="anim-code-header">
                    <span className="anim-section-title">
                      OFFICIAL USAGE CODE ({activeRecipe.codeLanguage.toUpperCase()}) · TARGET: {previewSelector}
                    </span>
                    <button type="button" onClick={() => void copyUsageCode()}>Copy Code</button>
                  </div>
                  <pre className="anim-code-pre">
                    <code>{renderRecipeCode(activeRecipe, previewSelector)}</code>
                  </pre>
                </div>
              </>
            ) : (
              <p className="motion-empty">Select any framework or engine on the left to view and apply its usage.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
