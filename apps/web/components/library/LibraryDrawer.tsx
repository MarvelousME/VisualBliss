"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ANIMATED_PAGE_TRANSITIONS,
  BUILTIN_LIBRARY_ENTRIES,
  FREE_UI_CONTROL_LIBRARIES,
  FREE_WEBPAGE_LAYOUTS,
  applyPageTransitionToWebsite,
  applyWebpageLayoutToWebsite,
  insertLibraryEntryIntoWebsite,
  searchLibraryEntries,
  type AnimatedPageTransition,
  type LibraryEntry,
  type LibraryItemKind
} from "@visualbliss/library";
import { defaultIntegrationRegistry } from "@visualbliss/integrations";
import { findNodeById, getActivePage, type WebsiteIR } from "@visualbliss/shared";
import { writeDragPayload } from "../editors/canvas-dnd";

export type LibraryDrawerTab = LibraryItemKind | "layouts" | "transitions" | "ui-controls";

interface LibraryDrawerProps {
  initialKind: LibraryDrawerTab;
  website: WebsiteIR;
  selectedNodeId: string;
  onWebsiteChange(next: WebsiteIR, message: string): void;
  onClose(): void;
}

export default function LibraryDrawer({
  initialKind,
  website,
  selectedNodeId,
  onWebsiteChange,
  onClose
}: LibraryDrawerProps) {
  const [tab, setTab] = useState<LibraryDrawerTab>(initialKind);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<LibraryEntry[]>(BUILTIN_LIBRARY_ENTRIES);
  const [saveName, setSaveName] = useState("");
  const [status, setStatus] = useState("");

  // Sub-filters
  const [transitionCategory, setTransitionCategory] = useState<string>("All");
  const [previewedTransition, setPreviewedTransition] = useState<AnimatedPageTransition>(ANIMATED_PAGE_TRANSITIONS[0]);
  const [codeTab, setCodeTab] = useState<"css" | "barba">("css");
  const [selectedUiLibId, setSelectedUiLibId] = useState<string>("all");
  const [layoutCategory, setLayoutCategory] = useState<string>("All");
  const previewStageRef = useRef<HTMLDivElement>(null);

  async function refresh(targetKind: LibraryItemKind, search = query) {
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      params.set("kind", targetKind);
      const res = await fetch(`/api/library?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setItems(data.items ?? []);
        return;
      }
    } catch {
      // Fall back to built-in catalog when offline
    }
    setItems(searchLibraryEntries(BUILTIN_LIBRARY_ENTRIES, { kind: targetKind, query: search }));
  }

  useEffect(() => {
    if (tab === "section" || tab === "component" || tab === "template") {
      void refresh(tab, query);
    }
  }, [tab]);

  function playTransitionPreview(transition: AnimatedPageTransition) {
    setPreviewedTransition(transition);
    const box = previewStageRef.current;
    if (!box || typeof box.animate !== "function") return;
    const frames: Keyframe[] = transition.enterKeyframes.map((kf) => {
      const frame: Keyframe = { offset: kf.offset };
      for (const [k, v] of Object.entries(kf.properties)) {
        frame[k] = v as string | number;
      }
      return frame;
    });
    box.getAnimations().forEach((a) => a.cancel());
    box.animate(frames, {
      duration: transition.durationMs,
      easing: transition.easing.startsWith("steps") ? transition.easing : "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "both"
    });
  }

  const transitionCategories = useMemo(
    () => ["All", ...Array.from(new Set(ANIMATED_PAGE_TRANSITIONS.map((t) => t.category)))],
    []
  );

  const filteredTransitions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ANIMATED_PAGE_TRANSITIONS.filter((t) => {
      if (transitionCategory !== "All" && t.category !== transitionCategory) return false;
      if (!q) return true;
      return `${t.name} ${t.category} ${t.description} ${t.id}`.toLowerCase().includes(q);
    });
  }, [transitionCategory, query]);

  const layoutCategories = useMemo(
    () => ["All", ...Array.from(new Set(FREE_WEBPAGE_LAYOUTS.map((l) => l.category)))],
    []
  );

  const filteredLayouts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FREE_WEBPAGE_LAYOUTS.filter((l) => {
      if (layoutCategory !== "All" && l.category !== layoutCategory) return false;
      if (!q) return true;
      return `${l.name} ${l.category} ${l.description} ${l.tags.join(" ")}`.toLowerCase().includes(q);
    });
  }, [layoutCategory, query]);

  const filteredUiLibraries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FREE_UI_CONTROL_LIBRARIES.filter((lib) => selectedUiLibId === "all" || lib.id === selectedUiLibId)
      .map((lib) => ({
        ...lib,
        controls: lib.controls.filter((ctrl) => {
          if (!q) return true;
          return `${lib.name} ${ctrl.name} ${ctrl.category} ${ctrl.description}`.toLowerCase().includes(q);
        })
      }))
      .filter((lib) => lib.controls.length > 0 || !q);
  }, [selectedUiLibId, query]);

  const enabledIntegrationIds = useMemo(
    () => new Set(website.integrations.filter((i) => i.enabled).map((i) => i.id)),
    [website.integrations]
  );

  async function saveSelectedAsComponent() {
    const activePage = getActivePage(website);
    const node = findNodeById(activePage.root, selectedNodeId);
    if (!node || !saveName.trim()) {
      setStatus("Select a node and enter a component name");
      return;
    }
    const res = await fetch("/api/library", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind: "component",
        name: saveName.trim(),
        category: "Custom",
        root: node,
        assets: website.assets
      })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      setStatus(err?.error ?? "Could not save component");
      return;
    }
    setSaveName("");
    setStatus(`Saved "${saveName.trim()}" to library`);
    await refresh("component", "");
  }

  return (
    <div className="studio-modal-backdrop" role="dialog" aria-label="Layouts, Page Transitions, UI Controls & Library">
      <div className="studio-modal" style={{ width: "min(1120px, 95vw)", maxHeight: "90vh" }}>
        <div className="studio-modal-header">
          <div>
            <strong>Design Library · 30 Page Transitions · 15 Webpage Layouts · 5 Free UI Control Libraries</strong>
            <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>
              All MIT / open-source free to import &amp; use — click to apply or drag any card straight onto the canvas.
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close library">×</button>
        </div>

        <div className="vault-toolbar" style={{ flexWrap: "wrap" }}>
          <button
            type="button"
            data-testid="lib-tab-layouts"
            className={tab === "layouts" ? "active" : ""}
            onClick={() => setTab("layouts")}
          >
            Webpage Layouts ({FREE_WEBPAGE_LAYOUTS.length})
          </button>
          <button
            type="button"
            data-testid="lib-tab-transitions"
            className={tab === "transitions" ? "active" : ""}
            onClick={() => setTab("transitions")}
          >
            Page Transitions ({ANIMATED_PAGE_TRANSITIONS.length})
          </button>
          <button
            type="button"
            data-testid="lib-tab-ui-controls"
            className={tab === "ui-controls" ? "active" : ""}
            onClick={() => setTab("ui-controls")}
          >
            UI Control Libraries ({FREE_UI_CONTROL_LIBRARIES.length})
          </button>
          <button
            type="button"
            data-testid="lib-tab-section"
            className={tab === "section" ? "active" : ""}
            onClick={() => setTab("section")}
          >
            Sections
          </button>
          <button
            type="button"
            data-testid="lib-tab-component"
            className={tab === "component" ? "active" : ""}
            onClick={() => setTab("component")}
          >
            Components
          </button>
          <input
            aria-label="Search library"
            placeholder="Search layouts, transitions, UI controls, sections..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (tab === "section" || tab === "component" || tab === "template")) {
                void refresh(tab, query);
              }
            }}
          />
        </div>

        {status && <p className="inline-status" role="status">{status}</p>}

        {/* TAB 1: 15 FREE WEBPAGE LAYOUTS */}
        {tab === "layouts" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, minHeight: 0, overflow: "auto" }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {layoutCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={layoutCategory === cat ? "primary" : ""}
                  style={{ fontSize: 11, padding: "4px 9px" }}
                  onClick={() => setLayoutCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="vault-grid" data-testid="webpage-layouts-grid">
              {filteredLayouts.map((layout) => (
                <div
                  key={layout.id}
                  className="vault-card"
                  draggable
                  data-testid={`layout-card-${layout.id}`}
                  onDragStart={(e) => {
                    writeDragPayload(e.dataTransfer, { kind: "layout", layoutId: layout.id });
                  }}
                  style={{ cursor: "grab" }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <strong>{layout.name}</strong>
                    <span style={{ fontSize: 10, opacity: 0.75 }}>⋮⋮ Drag</span>
                  </div>
                  <small>{layout.category} · {layout.license}</small>
                  <div style={{ display: "flex", gap: 5, margin: "4px 0" }}>
                    {[layout.surfaceColor, layout.accentColor].map((hex: string) => (
                      <span
                        key={hex}
                        title={hex}
                        style={{
                          width: 18,
                          height: 10,
                          borderRadius: 4,
                          background: hex,
                          border: "1px solid rgba(255,255,255,0.22)"
                        }}
                      />
                    ))}
                  </div>
                  <p style={{ margin: 0, fontSize: 11, color: "var(--muted)" }}>{layout.description}</p>
                  <div className="vault-card-actions" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="primary"
                      onClick={() => {
                        const res = applyWebpageLayoutToWebsite(website, layout.id, "replace");
                        onWebsiteChange(res.website, `Applied layout "${layout.name}" to active page`);
                        onClose();
                      }}
                    >
                      Replace Page
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const res = applyWebpageLayoutToWebsite(website, layout.id, "append");
                        onWebsiteChange(res.website, `Appended layout "${layout.name}" sections to page`);
                        onClose();
                      }}
                    >
                      + Append
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 2: 30 ANIMATED PAGE TRANSITIONS */}
        {tab === "transitions" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, minHeight: 0, overflow: "auto" }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              {transitionCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={transitionCategory === cat ? "primary" : ""}
                  style={{ fontSize: 11, padding: "4px 9px" }}
                  onClick={() => setTransitionCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Live Interactive Transition Preview Stage */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "minmax(220px, 280px) 1fr",
                gap: 12,
                padding: 12,
                borderRadius: 12,
                background: "rgba(255,255,255,0.03)",
                border: "1px solid var(--border)"
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div
                  style={{
                    height: 112,
                    borderRadius: 10,
                    background: "#0b0f0c",
                    border: "1px solid rgba(255,255,255,0.12)",
                    overflow: "hidden",
                    perspective: 900,
                    position: "relative"
                  }}
                >
                  <div
                    ref={previewStageRef}
                    style={{
                      width: "100%",
                      height: "100%",
                      padding: 12,
                      background: "linear-gradient(135deg, #1b2d22, #101914)",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "center",
                      gap: 4
                    }}
                  >
                    <span style={{ fontSize: 10, color: "#c8f042", fontWeight: 700, textTransform: "uppercase" }}>
                      {previewedTransition.category}
                    </span>
                    <strong style={{ fontSize: 13 }}>{previewedTransition.name}</strong>
                    <span style={{ fontSize: 11, color: "#9fb0a1" }}>{previewedTransition.durationMs}ms</span>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button type="button" onClick={() => playTransitionPreview(previewedTransition)}>
                    ▶ Replay
                  </button>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      const res = applyPageTransitionToWebsite(website, previewedTransition.id);
                      onWebsiteChange(res.website, `Applied page transition "${previewedTransition.name}"`);
                      setStatus(`Applied "${previewedTransition.name}" to active page CSS View Transitions + Motion Timeline`);
                    }}
                  >
                    Apply to Page
                  </button>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <button type="button" className={codeTab === "css" ? "active" : ""} onClick={() => setCodeTab("css")} style={{ fontSize: 11 }}>
                    CSS View Transitions API
                  </button>
                  <button type="button" className={codeTab === "barba" ? "active" : ""} onClick={() => setCodeTab("barba")} style={{ fontSize: 11 }}>
                    Barba.js + GSAP
                  </button>
                </div>
                <pre
                  style={{
                    margin: 0,
                    padding: 10,
                    borderRadius: 8,
                    background: "#0a0e0b",
                    color: "#d9f99d",
                    fontSize: 11,
                    overflow: "auto",
                    maxHeight: 118
                  }}
                >
                  {codeTab === "css" ? previewedTransition.viewTransitionCss : previewedTransition.barbaGsapSnippet}
                </pre>
              </div>
            </div>

            <div className="vault-grid" data-testid="page-transitions-grid">
              {filteredTransitions.map((t, idx) => (
                <div
                  key={t.id}
                  className="vault-card"
                  draggable
                  data-testid={`transition-card-${t.id}`}
                  onDragStart={(e) => {
                    writeDragPayload(e.dataTransfer, { kind: "transition", transitionId: t.id });
                  }}
                  style={{ cursor: "grab" }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <strong>{idx + 1}. {t.name}</strong>
                    <span style={{ fontSize: 10, opacity: 0.75 }}>{t.durationMs}ms</span>
                  </div>
                  <small>{t.category} · Free MIT</small>
                  <p style={{ margin: 0, fontSize: 11, color: "var(--muted)" }}>{t.description}</p>
                  <div className="vault-card-actions" style={{ display: "flex", gap: 6 }}>
                    <button type="button" onClick={() => playTransitionPreview(t)}>
                      ▶ Preview
                    </button>
                    <button
                      type="button"
                      className="primary"
                      onClick={() => {
                        const res = applyPageTransitionToWebsite(website, t.id);
                        onWebsiteChange(res.website, `Applied page transition "${t.name}"`);
                        onClose();
                      }}
                    >
                      Apply
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: 5 FREE UI CONTROL LIBRARIES */}
        {tab === "ui-controls" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12, minHeight: 0, overflow: "auto" }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className={selectedUiLibId === "all" ? "primary" : ""}
                style={{ fontSize: 11, padding: "4px 10px" }}
                onClick={() => setSelectedUiLibId("all")}
              >
                All 5 Free Libraries
              </button>
              {FREE_UI_CONTROL_LIBRARIES.map((lib) => (
                <button
                  key={lib.id}
                  type="button"
                  data-testid={`uilib-filter-${lib.id}`}
                  className={selectedUiLibId === lib.id ? "primary" : ""}
                  style={{ fontSize: 11, padding: "4px 10px" }}
                  onClick={() => setSelectedUiLibId(lib.id)}
                >
                  {lib.name} ({lib.controls.length})
                </button>
              ))}
            </div>

            <div data-testid="ui-control-libraries-list" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {filteredUiLibraries.map((lib) => {
                const isAdded = enabledIntegrationIds.has(lib.id);
                return (
                  <div
                    key={lib.id}
                    data-testid={`uilib-section-${lib.id}`}
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      border: "1px solid var(--border)",
                      background: "rgba(255,255,255,0.025)"
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
                      <div>
                        <strong style={{ fontSize: 14 }}>{lib.name}</strong>{" "}
                        <span style={{ fontSize: 11, color: "#c8f042", fontWeight: 600 }}>
                          {lib.license} · {lib.npmPackage}
                        </span>
                        <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>{lib.description}</div>
                      </div>
                      <button
                        type="button"
                        className={isAdded ? "" : "primary"}
                        data-testid={`uilib-add-${lib.id}`}
                        onClick={() => {
                          const next = isAdded
                            ? defaultIntegrationRegistry.disableOnWebsite(website, lib.id)
                            : defaultIntegrationRegistry.enableOnWebsite(website, lib.id);
                          onWebsiteChange(
                            next,
                            isAdded ? `Removed ${lib.name} from project` : `Added ${lib.name} (${lib.npmPackage}) to project`
                          );
                          setStatus(isAdded ? `Removed ${lib.name}` : `Enabled ${lib.name} in project integrations`);
                        }}
                      >
                        {isAdded ? "✓ Added to Project" : "+ Add Library to Project"}
                      </button>
                    </div>

                    <div className="vault-grid">
                      {lib.controls.map((ctrl) => (
                        <div
                          key={ctrl.id}
                          className="vault-card"
                          draggable
                          data-testid={`uicontrol-card-${ctrl.id}`}
                          onDragStart={(e) => {
                            writeDragPayload(e.dataTransfer, {
                              kind: "ui-control",
                              libraryId: lib.id,
                              controlId: ctrl.id
                            });
                          }}
                          style={{ cursor: "grab" }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                            <strong>{ctrl.name}</strong>
                            <span style={{ fontSize: 10, opacity: 0.75 }}>⋮⋮ Drag</span>
                          </div>
                          <small>{lib.name} · {ctrl.category}</small>
                          <p style={{ margin: 0, fontSize: 11, color: "var(--muted)" }}>{ctrl.description}</p>
                          <div className="vault-card-actions">
                            <button
                              type="button"
                              className="primary"
                              onClick={() => {
                                let baseSite = website;
                                if (!enabledIntegrationIds.has(lib.id)) {
                                  try {
                                    baseSite = defaultIntegrationRegistry.enableOnWebsite(baseSite, lib.id);
                                  } catch {
                                    // ignore
                                  }
                                }
                                const entry: LibraryEntry = {
                                  id: ctrl.id,
                                  kind: "component",
                                  name: ctrl.name,
                                  category: ctrl.category,
                                  description: ctrl.description,
                                  tags: [lib.id, ctrl.category.toLowerCase()],
                                  root: ctrl.node,
                                  variants: [],
                                  assets: []
                                };
                                const inserted = insertLibraryEntryIntoWebsite(baseSite, entry, {
                                  parentId: selectedNodeId || undefined
                                });
                                onWebsiteChange(inserted.website, `Inserted ${lib.name} control "${ctrl.name}" (#${inserted.insertedRootId})`);
                                onClose();
                              }}
                            >
                              Insert Control
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 4 & 5: SECTIONS & COMPONENTS VAULT */}
        {(tab === "section" || tab === "component" || tab === "template") && (
          <>
            <div className="vault-toolbar">
              <input
                aria-label="Save selected node as component name"
                placeholder={`Save selected (#${selectedNodeId}) as reusable component...`}
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
              />
              <button type="button" onClick={() => void saveSelectedAsComponent()}>Save component</button>
            </div>

            <div className="vault-grid">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="vault-card"
                  draggable
                  onDragStart={(e) => {
                    writeDragPayload(e.dataTransfer, { kind: "library-entry", entryId: item.id });
                  }}
                  style={{ cursor: "grab" }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                    <strong>{item.name}</strong>
                    <span style={{ fontSize: 10, opacity: 0.75 }}>⋮⋮ Drag</span>
                  </div>
                  <small>{item.category} · {item.kind}</small>
                  <p style={{ margin: 0, fontSize: "11px", color: "var(--muted)" }}>{item.description}</p>
                  <div className="vault-card-actions">
                    <button
                      type="button"
                      onClick={() => {
                        const inserted = insertLibraryEntryIntoWebsite(website, item);
                        onWebsiteChange(inserted.website, `Inserted ${item.name} (#${inserted.insertedRootId})`);
                        onClose();
                      }}
                    >
                      Insert into page
                    </button>
                  </div>
                </div>
              ))}
              {items.length === 0 && <p className="motion-empty">No matching library entries.</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
