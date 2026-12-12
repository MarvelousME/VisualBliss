"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { defaultIntegrationRegistry } from "@visualbliss/integrations";
import {
  ANIMATED_PAGE_TRANSITIONS,
  BUILTIN_LIBRARY_ENTRIES,
  FREE_UI_CONTROL_LIBRARIES,
  FREE_WEBPAGE_LAYOUTS,
  applyPageTransitionToWebsite,
  applyWebpageLayoutToWebsite,
  insertLibraryEntryIntoWebsite,
  type LibraryEntry
} from "@visualbliss/library";
import { DEFAULT_GSAP_CONTROLS, GSAP_ANIMATION_PRESETS, buildMotionTimelinesForMapping, compileGsapCodeOutputs, injectGsapControls } from "@visualbliss/motion";
import { applyIRPatch, collectAllNodes, createBlankWebsite, demoWebsite, getActivePage, type IRPatchOperation, type WebsiteIR, type WebsiteNode } from "@visualbliss/shared";
import AdminConsoleModal from "../components/admin/AdminConsoleModal";
import AssetVaultDrawer from "../components/assets/AssetVaultDrawer";
import CreationWizard from "../components/wizard/CreationWizard";
import EditorWorkspace from "../components/editors/EditorWorkspace";
import type { EditorActions, StudioEditorMode } from "../components/editors/EditorContract";
import {
  findParentAndIndex,
  isDescendantNode,
  writeDragPayload,
  type ExternalDropLocation,
  type VisualBlissDragPayload
} from "../components/editors/canvas-dnd";
import VisualInspector from "../components/inspector/VisualInspector";
import IntegrationsDrawer from "../components/integrations/IntegrationsDrawer";
import ElementPresetsDrawer from "../components/library/ElementPresetsDrawer";
import LibraryDrawer, { type LibraryDrawerTab } from "../components/library/LibraryDrawer";
import AiAnimationGenerator, { getTimelinesForNode } from "../components/motion/AiAnimationGenerator";
import MotionStudio from "../components/motion/MotionStudio";
import PageManager from "../components/pages/PageManager";
import FullPagePreviewModal from "../components/preview/FullPagePreviewModal";
import StudioTourOverlay from "../components/tour/StudioTourOverlay";
import { INITIAL_TOUR_STEPS, TOUR_STORAGE_KEY, type GuideStep } from "../components/tour/feature-guide";
import { NotificationProvider, RealtimeNotificationBell, useNotifications } from "../components/ui/NotificationProvider";
import type { BrandConfig, ResolvedTenantSettings } from "../lib/tenant-settings";

const tools = ["Select", "Section", "Container", "Text", "Image", "Button", "Form"];
type ProjectSummary = { id: string; name: string };

function StudioWorkspaceContent() {
  const { notify, confirm } = useNotifications();
  const [website, setWebsite] = useState<WebsiteIR>(demoWebsite);
  // Inspector & AI Animation Generator are ONLY visible when an element is explicitly selected
  const [selected, setSelected] = useState<string>("");
  const [multiSelectedIds, setMultiSelectedIds] = useState<string[]>([]);
  const [animGenOpen, setAnimGenOpen] = useState(false);
  const [leftOpen, setLeftOpen] = useState(true);
  const [sidebarSection, setSidebarSection] = useState<"projects" | "pages" | "elements" | null>("elements");
  const [motionOpen, setMotionOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [preview, setPreview] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [prompt, setPrompt] = useState("");
  const setNotice = useCallback((message: string) => {
    if (!message) return;
    notify({ title: message });
  }, [notify]);
  const [history, setHistory] = useState<WebsiteIR[]>([]);
  const [future, setFuture] = useState<WebsiteIR[]>([]);
  const [savedProjectId, setSavedProjectId] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [publishStatus, setPublishStatus] = useState<"draft" | "publish">("draft");
  const [busy, setBusy] = useState(false);
  const [editorMode, setEditorMode] = useState<StudioEditorMode>("preview");
  const [engineActions, setEngineActions] = useState<EditorActions | null>(null);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardMode, setWizardMode] = useState<"new" | "append">("new");
  const [wizardFreshStart, setWizardFreshStart] = useState(false);
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
  const [libraryKind, setLibraryKind] = useState<LibraryDrawerTab | null>(null);
  const [draggedLayerId, setDraggedLayerId] = useState<string | null>(null);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [presetsCount, setPresetsCount] = useState<number>(0);
  const [integrationsOpen, setIntegrationsOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [fullPageOpen, setFullPageOpen] = useState(false);
  const [finderOpen, setFinderOpen] = useState(false);
  const [tourSteps, setTourSteps] = useState<GuideStep[] | null>(null);
  const [tourTitle, setTourTitle] = useState("VisualBliss Studio Guided Tour");
  const [currentUser, setCurrentUser] = useState<{ id: string; email: string; displayName: string | null; role: string } | null>(null);
  const [brandConfig, setBrandConfig] = useState<BrandConfig | null>(null);
  const [enabledEditors, setEnabledEditors] = useState<StudioEditorMode[]>(["preview", "freeform", "grapesjs", "puck", "craftjs"]);
  const [figmaConnected, setFigmaConnected] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (brandConfig?.primaryAccentColor) {
      document.documentElement.style.setProperty("--accent", brandConfig.primaryAccentColor);
    }
    if (brandConfig?.platformName) {
      document.title = `${brandConfig.platformName} Studio`;
    }
  }, [brandConfig]);

  useEffect(() => {
    void (async () => {
      try {
        const session = await fetch("/api/auth/session");
        if (session.status === 401) {
          window.location.replace("/login");
          return;
        }
        if (!session.ok) throw new Error("Unable to validate your session");
        const sessionData = await session.json().catch(() => null);
        if (sessionData?.user) setCurrentUser(sessionData.user);
        if (sessionData?.brandConfig) {
          setBrandConfig(sessionData.brandConfig as BrandConfig);
          if (sessionData.brandConfig.defaultTheme === "light" || sessionData.brandConfig.defaultTheme === "dark") {
            setTheme(sessionData.brandConfig.defaultTheme);
          }
        }
        if (Array.isArray(sessionData?.enabledEditors) && sessionData.enabledEditors.length > 0) {
          setEnabledEditors(sessionData.enabledEditors as StudioEditorMode[]);
        }
        if (sessionData?.defaultEditor) {
          setEditorMode(sessionData.defaultEditor as StudioEditorMode);
        }
        await refreshProjects();
        const figmaRes = await fetch("/api/integrations/figma").catch(() => null);
        if (figmaRes?.ok) {
          const figmaStatus = await figmaRes.json().catch(() => null);
          setFigmaConnected(Boolean(figmaStatus?.connected));
        }
        const presetsRes = await fetch("/api/presets?limit=1").catch(() => null);
        if (presetsRes?.ok) {
          const presetsData = await presetsRes.json().catch(() => null);
          setPresetsCount(Number(presetsData?.meta?.totalPresets ?? 0));
        }
        // Automatically launch the interactive onboarding tour on initial open (can be cancelled anytime)
        if (typeof window !== "undefined" && !window.localStorage.getItem(TOUR_STORAGE_KEY)) {
          setTourTitle("VisualBliss Studio Guided Tour");
          setTourSteps(INITIAL_TOUR_STEPS);
        }
      } catch {
        setNotice("Unable to validate your session");
      }
    })();
  }, []);

  const activePage = useMemo(() => getActivePage(website), [website]);
  const pageElements = useMemo(() => collectAllNodes(activePage.root), [activePage]);
  const selectedNode = useMemo<WebsiteNode | null>(
    () => (selected ? pageElements.find((n) => n.id === selected) ?? null : null),
    [selected, pageElements]
  );
  const inspectorVisible = Boolean(selectedNode);
  const selectedNodeAnimations = useMemo(
    () => getTimelinesForNode(website.motion.timelines, selectedNode),
    [website.motion.timelines, selectedNode]
  );

  useEffect(() => {
    if (!selected) {
      setMultiSelectedIds([]);
      setAnimGenOpen(false);
    } else {
      setMultiSelectedIds((prev) => (prev.includes(selected) ? prev : [selected, ...prev]));
    }
  }, [selected]);

  function quickLinkPresetToSelected(presetId: string) {
    if (!selectedNode) return;
    const preset = GSAP_ANIMATION_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const targetIds = multiSelectedIds.length > 0 ? multiSelectedIds : [selectedNode.id];
    const targetSelector = targetIds.map((id) => `[data-vb-id="${id}"]`).join(", ");
    const controls = {
      ...DEFAULT_GSAP_CONTROLS,
      trigger: preset.defaultTrigger,
      repeat: Boolean(preset.defaultRepeat),
      yoyo: Boolean(preset.defaultYoyo)
    };
    const js = injectGsapControls(preset.targetJsTemplate, targetSelector, controls);
    const code = compileGsapCodeOutputs({
      name: preset.label,
      jsCode: js,
      targetSelector,
      usesScrollTrigger: controls.trigger === "scroll" || controls.trigger === "inView"
    });
    const timelines = buildMotionTimelinesForMapping({
      name: preset.label,
      presetId: preset.id,
      pageId: activePage.id,
      targetMode: targetIds.length > 1 ? "elements" : "element",
      targetNodeIds: targetIds,
      targetSelector,
      controls,
      keyframes: preset.keyframes,
      generatedCode: code.vanilla
    });
    for (const tl of timelines) {
      applyPatch({ op: "upsertMotionTimeline", timeline: tl });
    }
    notify({
      title: `Linked "${preset.label}"`,
      message: `Added GSAP animation to ${targetIds.length > 1 ? `${targetIds.length} elements` : `#${selectedNode.id}`}.`,
      severity: "success"
    });
  }

  const ensurePanelVisible = useCallback((panel: "left" | "right") => {
    if (panel === "left") setLeftOpen(true);
    if (panel === "right") {
      setSelected((prev) => {
        if (prev) return prev;
        const first = activePage.root.children[0]?.children[0]?.id ?? activePage.root.children[0]?.id ?? activePage.root.id;
        return first;
      });
    }
  }, [activePage]);

  function buildPaletteNode(tool: string): WebsiteNode | null {
    const id = `${tool.toLowerCase()}-${Date.now().toString(36).slice(-4)}-${Math.random().toString(36).slice(2, 5)}`;
    const nodeTemplates: Record<string, WebsiteNode> = {
      Section: { id, type: "section", tagName: "section", name: "Section", props: {}, styles: { base: { padding: "48px 6%" } }, children: [] },
      Container: { id, type: "container", tagName: "div", name: "Container", props: {}, styles: { base: { display: "flex", gap: "16px", padding: "20px" } }, children: [] },
      Text: { id, type: "text", tagName: "p", name: "Text", props: { text: "New paragraph copy" }, styles: { base: { fontSize: "16px", lineHeight: "1.6" } }, children: [] },
      Image: { id, type: "image", tagName: "img", name: "Image", props: { src: "", alt: "New image" }, styles: { base: { maxWidth: "100%", borderRadius: "8px" } }, children: [] },
      Button: { id, type: "button", tagName: "button", name: "Button", props: { text: "Call to action" }, styles: { base: { padding: "12px 22px", borderRadius: "8px", background: "#18201B", color: "#fff" } }, children: [] },
      Form: { id, type: "form", tagName: "form", name: "Form", props: {}, styles: { base: { display: "grid", gap: "10px", maxWidth: "420px" } }, children: [] }
    };
    return nodeTemplates[tool] ?? null;
  }

  function insertElementFromPalette(tool: string, explicitLocation?: { parentId: string; index?: number }) {
    if (tool === "Select") {
      const first = activePage.root.children[0]?.children[0]?.id ?? activePage.root.children[0]?.id ?? activePage.root.id;
      setSelected(first);
      return;
    }
    const newNode = buildPaletteNode(tool);
    if (!newNode) return;
    const targetParentId = explicitLocation?.parentId ?? (
      selectedNode && ["root", "section", "container", "form", "nav", "list"].includes(selectedNode.type)
        ? selectedNode.id
        : activePage.root.id
    );
    applyPatch({
      op: "insertNode",
      pageId: activePage.id,
      parentId: targetParentId,
      index: explicitLocation?.index,
      node: newNode
    });
    setSelected(newNode.id);
    setNotice(`Added ${tool} element`);
  }

  const handleCanvasDropExternal = useCallback(
    (payload: VisualBlissDragPayload, location: ExternalDropLocation) => {
      if (payload.kind === "palette") {
        insertElementFromPalette(payload.tool, { parentId: location.parentId, index: location.index });
        return;
      }
      if (payload.kind === "ui-control") {
        const lib = FREE_UI_CONTROL_LIBRARIES.find((l) => l.id === payload.libraryId);
        const ctrl = lib?.controls.find((c) => c.id === payload.controlId);
        if (!lib || !ctrl) return;
        let baseSite = website;
        try {
          if (!baseSite.integrations.some((i) => i.id === lib.id && i.enabled)) {
            baseSite = defaultIntegrationRegistry.enableOnWebsite(baseSite, lib.id);
          }
        } catch {
          // ignore
        }
        const entry: LibraryEntry = {
          id: ctrl.id,
          kind: "component",
          name: ctrl.name,
          category: ctrl.category,
          description: ctrl.description,
          tags: [lib.id],
          root: ctrl.node,
          variants: [],
          assets: []
        };
        const inserted = insertLibraryEntryIntoWebsite(baseSite, entry, { parentId: location.parentId });
        setHistory((items) => [...items, structuredClone(website)]);
        setFuture([]);
        setWebsite(inserted.website);
        setSelected(inserted.insertedRootId);
        setNotice(`Dropped ${lib.name} "${ctrl.name}" onto canvas`);
        return;
      }
      if (payload.kind === "layout") {
        const res = applyWebpageLayoutToWebsite(website, payload.layoutId, "append");
        setHistory((items) => [...items, structuredClone(website)]);
        setFuture([]);
        setWebsite(res.website);
        setNotice(`Dropped layout "${res.layout.name}" onto page`);
        return;
      }
      if (payload.kind === "transition") {
        const res = applyPageTransitionToWebsite(website, payload.transitionId);
        setHistory((items) => [...items, structuredClone(website)]);
        setFuture([]);
        setWebsite(res.website);
        setNotice(`Applied page transition "${res.transition.name}"`);
        return;
      }
      if (payload.kind === "library-entry") {
        const entry = BUILTIN_LIBRARY_ENTRIES.find((e) => e.id === payload.entryId);
        if (!entry) return;
        const inserted = insertLibraryEntryIntoWebsite(website, entry, { parentId: location.parentId });
        setHistory((items) => [...items, structuredClone(website)]);
        setFuture([]);
        setWebsite(inserted.website);
        setSelected(inserted.insertedRootId);
        setNotice(`Dropped "${entry.name}" onto canvas`);
      }
    },
    [website, activePage, selectedNode]
  );

  function dismissTour() {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(TOUR_STORAGE_KEY, "1");
    }
    setTourSteps(null);
  }

  function handleAdminSettingsApplied(resolved: ResolvedTenantSettings) {
    setBrandConfig(resolved.brandConfig);
    setTheme(resolved.brandConfig.defaultTheme);
    setEnabledEditors(resolved.securityConfig.enabledEditors);
    if (!resolved.securityConfig.enabledEditors.includes(editorMode)) {
      setEditorMode(resolved.securityConfig.defaultEditor);
    }
    setPublishStatus(resolved.integrationsConfig.defaultPublishStatus);
    if (resolved.integrationsConfig.figmaEnabled) {
      setFigmaConnected(true);
    }
  }

  async function refreshProjects() {
    const response = await fetch("/api/projects");
    if (!response.ok) throw new Error("Projects could not be loaded");
    const data = await response.json();
    setProjects(data.projects.map((project: ProjectSummary) => ({ id: project.id, name: project.name })));
  }

  function applyPatch(operation: IRPatchOperation) {
    try {
      const next = applyIRPatch(website, operation);
      setHistory((items) => [...items, structuredClone(website)]);
      setFuture([]);
      setWebsite(next);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Patch could not be applied");
    }
  }

  async function openProject(projectId: string) {
    setBusy(true);
    try {
      const response = await fetch(`/api/projects/${projectId}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error ?? "Project could not be opened");
      const loaded = data.project.ir as WebsiteIR;
      setWebsite(loaded);
      setSavedProjectId(projectId);
      setSelected("");
      setHistory([]);
      setFuture([]);
      setNotice(`Opened ${data.project.name}`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Project could not be opened");
    } finally {
      setBusy(false);
    }
  }

  function newProject() {
    setWizardMode("new");
    setWizardFreshStart(true);
    setWizardOpen(true);
  }

  function resumeWizard() {
    setWizardMode("append");
    setWizardFreshStart(false);
    setWizardOpen(true);
  }

  async function archiveAndClearBeforeCreate() {
    const previousSnapshot = structuredClone(website);
    const hasPreviousContent = previousSnapshot.pages.some((page) => page.root.children.length > 0);

    // 1. Write the previous workspace into in-session Undo history
    if (hasPreviousContent) {
      setHistory((items) => [...items, previousSnapshot]);
    }

    // 2. Persist the previous workspace into durable project/revision history
    if (savedProjectId) {
      await fetch(`/api/projects/${savedProjectId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          website: previousSnapshot,
          name: previousSnapshot.title,
          label: "Archived to history before new project"
        })
      }).catch(() => null);
    } else if (hasPreviousContent) {
      await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          website: previousSnapshot,
          name: previousSnapshot.title,
          label: "Archived to history before new project"
        })
      }).catch(() => null);
    }

    // 3. Clear everything from the active workspace so only the new request shows
    setSavedProjectId(null);
    setWebsite(createBlankWebsite("Creating project...", false));
    setSelected("");
    setPrompt("");
    setFuture([]);
    setEngineActions(null);
    setVaultOpen(false);
    setLibraryKind(null);
    setIntegrationsOpen(false);
    setWorkspaceEpoch((epoch) => epoch + 1);
    await refreshProjects().catch(() => null);
  }

  function undo() {
    if (engineActions) {
      engineActions.undo();
      return;
    }
    if (!history.length) return;
    const prior = history.at(-1)!;
    setFuture((items) => [structuredClone(website), ...items]);
    setHistory((items) => items.slice(0, -1));
    setWebsite(prior);
  }

  function redo() {
    if (engineActions) {
      engineActions.redo();
      return;
    }
    if (!future.length) return;
    const next = future[0];
    setHistory((items) => [...items, structuredClone(website)]);
    setFuture((items) => items.slice(1));
    setWebsite(next);
  }

  async function generate() {
    if (!prompt.trim()) return;
    setBusy(true);
    setNotice("Engineering website...");
    try {
      const response = await fetch("/api/ai/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt })
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        setNotice(error?.error ?? "Generation failed");
        return;
      }
      const data = await response.json();
      setHistory((items) => [...items, structuredClone(website)]);
      setWebsite(data.website);
      setSavedProjectId(data.id);
      setPrompt("");
      await refreshProjects();
      setNotice("Website generated");
    } catch {
      setNotice("Generation request failed");
    } finally {
      setBusy(false);
    }
  }

  async function saveProject(): Promise<string | null> {
    setBusy(true);
    try {
      const response = await fetch(savedProjectId ? `/api/projects/${savedProjectId}` : "/api/projects", {
        method: savedProjectId ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ website, name: website.title, label: "Studio save" })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setNotice(data?.error ?? "Project could not be saved");
        return null;
      }
      const id = data.id as string;
      setSavedProjectId(id);
      setWebsite(data.website ?? data.project?.ir ?? data.project);
      await refreshProjects();
      setNotice("Project saved");
      return id;
    } catch {
      setNotice("Project could not be saved");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function exportHtml() {
    setBusy(true);
    try {
      const response = await fetch("/api/exports/html", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ website })
      });
      if (!response.ok) throw new Error("HTML export failed");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${website.title.replace(/[^a-zA-Z0-9._-]/g, "-") || "website"}.html`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice("HTML export downloaded");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "HTML export failed");
    } finally {
      setBusy(false);
    }
  }

  async function publishProject() {
    if (publishStatus === "publish") {
      const ok = await confirm({
        title: "Publish Live to WordPress?",
        message: `This will publish "${website.title}" immediately as a live public WordPress page.`,
        detail: "Switch the dropdown to Draft if you want to review in WordPress before going live.",
        severity: "warning",
        confirmText: "Publish live now",
        cancelText: "Cancel"
      });
      if (!ok) return;
    }
    const projectId = await saveProject();
    if (!projectId) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/projects/${projectId}/publish`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: publishStatus })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error ?? "WordPress publishing failed");
      setNotice(`WordPress ${data.wordpress.status}: ${data.wordpress.link}`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "WordPress publishing failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="studio-shell">
      <aside className={`left-panel admin-style-sidebar ${leftOpen ? "" : "closed"}`}>
        <div className="brand">
          <span className="brand-mark">{brandConfig?.brandMark || "V"}</span>
          <strong>{brandConfig?.platformName || "VISUALBLISS"}</strong>
        </div>

        <nav className="admin-side-nav" aria-label="Primary navigation">
          <div className="sidebar-cta-group" data-tour="new-project">
            <button
              className="admin-side-item primary-cta"
              data-tip="Create New Project"
              data-tip-desc="Opens the Creation Wizard (Manual, AI, URL Import, ZIP or Figma) and archives current work to history"
              onClick={newProject}
            >
              <span className="side-item-label"><i>＋</i> New Project</span>
              <span className="side-pill dark">Wizard</span>
            </button>
            <button
              className="admin-side-item"
              data-tip="Resume Wizard (Append)"
              data-tip-desc="Append sections, URLs, ZIPs or AI content directly into your current project without creating duplicates"
              onClick={resumeWizard}
            >
              <span className="side-item-label"><i>✦</i> Resume Wizard</span>
              <span className="side-pill">Append</span>
            </button>
          </div>

          <p className="sidebar-label">WORKSPACE</p>
          <div className="admin-side-group">
            <button
              type="button"
              className={`admin-side-item ${sidebarSection === "projects" ? "active" : ""}`}
              data-tour="projects"
              data-tip="Saved Projects & History"
              data-tip-desc="Switch between saved and archived projects"
              onClick={() => setSidebarSection(sidebarSection === "projects" ? null : "projects")}
            >
              <span className="side-item-label"><i>▤</i> Projects</span>
              <span className="side-pill">{projects.length}</span>
            </button>
            {sidebarSection === "projects" && (
              <div className="admin-side-card project-list">
                {projects.length === 0 ? (
                  <small className="admin-muted">No saved projects yet.</small>
                ) : (
                  projects.map((project) => (
                    <button
                      className={`side-sub-row ${project.id === savedProjectId ? "active" : ""}`}
                      key={project.id}
                      onClick={() => void openProject(project.id)}
                      disabled={busy}
                    >
                      <span>{project.name}</span>
                    </button>
                  ))
                )}
              </div>
            )}

            <button
              type="button"
              className={`admin-side-item ${sidebarSection === "pages" ? "active" : ""}`}
              data-tour="pages"
              data-tip="Pages & SEO"
              data-tip-desc="Add routes, switch active page, attach shared layouts & edit SEO"
              onClick={() => setSidebarSection(sidebarSection === "pages" ? null : "pages")}
            >
              <span className="side-item-label"><i>❏</i> Pages &amp; SEO</span>
              <span className="side-pill">{website.pages.length}</span>
            </button>
            {sidebarSection === "pages" && (
              <div className="admin-side-card">
                <PageManager
                  website={website}
                  onChange={(next, msg) => {
                    setHistory((items) => [...items, structuredClone(website)]);
                    setFuture([]);
                    setWebsite(next);
                    setSelected("");
                    if (msg) setNotice(msg);
                  }}
                />
              </div>
            )}

            {/* Grouped Elements & Selected Elements */}
            <button
              type="button"
              className={`admin-side-item ${sidebarSection === "elements" ? "active" : ""}`}
              data-tour="elements-group"
              data-tip="Elements & Selected Elements"
              data-tip-desc="Select elements to open the Inspector or add new elements to the page"
              onClick={() => setSidebarSection(sidebarSection === "elements" ? null : "elements")}
            >
              <span className="side-item-label"><i>◰</i> Elements &amp; Selection</span>
              <span className="side-pill">{selectedNode ? "1 sel" : pageElements.length}</span>
            </button>
            {sidebarSection === "elements" && (
              <div className="admin-side-card elements-grouped-card" aria-label="Elements and Selected Elements">
                <div className="selected-elements-block">
                  <div className="grouped-subhead">
                    <span>SELECTED ELEMENTS</span>
                    {selectedNode && (
                      <button
                        type="button"
                        className="deselect-mini-btn"
                        data-tip="Clear Selection"
                        data-tip-desc="Deselect element and hide the Inspector for maximum preview space"
                        onClick={() => setSelected("")}
                      >
                        Deselect ×
                      </button>
                    )}
                  </div>
                  <select
                    aria-label="Selected element"
                    value={selected}
                    onChange={(e) => setSelected(e.target.value)}
                  >
                    <option value="">None (Inspector hidden)</option>
                    {pageElements.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name || n.type} (#{n.id})
                      </option>
                    ))}
                  </select>
                  {selectedNode ? (
                    <div className="selected-chip">
                      <span><code>&lt;{selectedNode.tagName || selectedNode.type}&gt;</code> #{selectedNode.id}</span>
                      <small>{selectedNodeAnimations.length > 0 ? `${selectedNodeAnimations.length} anim` : "Inspector open"}</small>
                    </div>
                  ) : (
                    <small className="admin-muted">Select an element to open the Inspector &amp; AI Animation Generator.</small>
                  )}
                </div>

                {/* AI Animation Generator — grouped inside Elements & Selection, shown ONLY when an element is selected */}
                {selectedNode && (
                  <div className="ai-anim-sidebar-block" data-tour="ai-animation-generator" aria-label="AI Animation Generator">
                    <div className="grouped-subhead">
                      <span>✦ AI ANIMATION GENERATOR</span>
                      <small>{selectedNodeAnimations.length} linked</small>
                    </div>
                    <button
                      type="button"
                      className="ai-anim-launch-btn"
                      data-tip="Open AI Animation Generator"
                      data-tip-desc="Generate or pick GSAP presets & map multiple animations to elements, classes or selectors"
                      onClick={() => setAnimGenOpen(true)}
                    >
                      <span>✦ Open Animation Generator</span>
                      <span className="side-pill dark">GSAP</span>
                    </button>
                    <button
                      type="button"
                      className="ai-anim-launch-btn presets-launch-btn"
                      data-tour="element-presets"
                      data-tip="Apply Crawled Element Presets"
                      data-tip-desc="Browse all imported FreeFrontend HTML/CSS/JS presets & apply directly onto your selected element"
                      onClick={() => setPresetsOpen(true)}
                    >
                      <span>◈ Element Presets</span>
                      <span className="side-pill">{presetsCount > 0 ? presetsCount : "Browse"}</span>
                    </button>
                    <button
                      type="button"
                      className="ai-anim-launch-btn presets-launch-btn"
                      data-tip="Apply Framework / Engine Usage"
                      data-tip-desc="Apply React, Next.js, Vue, Angular, Svelte, Three.js, ScrollTrigger, Barba, Locomotive, PixiJS, Lottie, Lenis, MotionPath or Webpack directly to this element"
                      onClick={() => setIntegrationsOpen(true)}
                    >
                      <span>⚡ Frameworks &amp; Engines</span>
                      <span className="side-pill">{website.integrations.length}</span>
                    </button>
                    <div className="ai-anim-quick-presets" aria-label="Quick local GSAP presets">
                      {["fade-slide-up", "hero-text-reveal", "hover-scale", "scroll-card-stagger"].map((pid) => {
                        const preset = GSAP_ANIMATION_PRESETS.find((p) => p.id === pid);
                        if (!preset) return null;
                        return (
                          <button
                            key={pid}
                            type="button"
                            onClick={() => quickLinkPresetToSelected(pid)}
                            data-tip={`Quick-link ${preset.label}`}
                            data-tip-desc="Instantly attach this local GSAP preset to the selected element(s)"
                          >
                            + {preset.label}
                          </button>
                        );
                      })}
                    </div>
                    {selectedNodeAnimations.length > 0 && (
                      <div className="ai-anim-linked-mini" aria-label="Linked animations on selected element">
                        {selectedNodeAnimations.map((tl) => (
                          <div key={tl.id} className="ai-anim-linked-chip">
                            <span title={`${tl.name} (${tl.trigger.type})`}>
                              <strong>{tl.name}</strong> · {tl.trigger.type}
                            </span>
                            <button
                              type="button"
                              aria-label={`Remove ${tl.name}`}
                              onClick={() => applyPatch({ op: "deleteMotionTimeline", timelineId: tl.id })}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="elements-palette-block">
                  <div className="grouped-subhead">
                    <span>ELEMENTS</span>
                    <small>Drag onto canvas</small>
                  </div>
                  <div className="elements-grid">
                    {tools.map((tool) => (
                      <button
                        key={tool}
                        type="button"
                        draggable={tool !== "Select"}
                        data-testid={`palette-tool-${tool.toLowerCase()}`}
                        data-tip={tool === "Select" ? "Select Element" : `Add ${tool}`}
                        data-tip-desc={tool === "Select" ? "Select an element to inspect" : `Click to append a ${tool} or drag straight onto any canvas container`}
                        onClick={() => insertElementFromPalette(tool)}
                        onDragStart={(event) => writeDragPayload(event.dataTransfer, { kind: "palette", tool })}
                      >
                        {tool !== "Select" ? `⋮⋮ ${tool}` : tool}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Draggable Page Elements Layer List (Drag & Drop Reorder) */}
                <div className="elements-palette-block" data-testid="draggable-elements-layers">
                  <div className="grouped-subhead">
                    <span>DRAG &amp; DROP LAYERS</span>
                    <small>{Math.max(0, pageElements.length - 1)} items</small>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 170, overflowY: "auto" }}>
                    {pageElements.filter((n) => n.id !== activePage.root.id).map((n) => {
                      const isSel = n.id === selected;
                      return (
                        <div
                          key={n.id}
                          draggable
                          data-testid={`layer-item-${n.id}`}
                          onClick={() => setSelected(n.id)}
                          onDragStart={(e) => {
                            setDraggedLayerId(n.id);
                            writeDragPayload(e.dataTransfer, { kind: "node", nodeId: n.id });
                          }}
                          onDragEnd={() => setDraggedLayerId(null)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            const sourceId = draggedLayerId;
                            setDraggedLayerId(null);
                            if (!sourceId || sourceId === n.id) return;
                            if (isDescendantNode(activePage.root, sourceId, n.id)) return;
                            const rel = findParentAndIndex(activePage.root, n.id);
                            if (!rel) return;
                            applyPatch({
                              op: "moveNode",
                              pageId: activePage.id,
                              nodeId: sourceId,
                              newParentId: rel.parent.id,
                              index: rel.index
                            });
                            setSelected(sourceId);
                            setNotice(`Moved #${sourceId} before #${n.id}`);
                          }}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 6,
                            padding: "5px 8px",
                            borderRadius: 7,
                            fontSize: 11,
                            cursor: "grab",
                            background: isSel ? "rgba(184, 207, 102, 0.2)" : "rgba(255,255,255,0.04)",
                            border: isSel ? "1px solid rgba(184, 207, 102, 0.55)" : "1px solid rgba(255,255,255,0.08)"
                          }}
                        >
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            ⋮⋮ <strong>{n.name || n.type}</strong> <code style={{ opacity: 0.7 }}>#{n.id}</code>
                          </span>
                          <span style={{ fontSize: 10, opacity: 0.65 }}>{n.tagName || n.type}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          <p className="sidebar-label">LIBRARY &amp; VAULT</p>
          <div className="admin-side-group" data-tour="libraries">
            <button className="admin-side-item" data-testid="side-btn-layouts" data-tip="15 Free Webpage Layouts" data-tip-desc="Replace or append 15 free MIT responsive multi-section webpage layouts (click or drag)" onClick={() => setLibraryKind("layouts")}>
              <span className="side-item-label"><i>⊞</i> Webpage Layouts</span>
              <span className="side-pill accent">{FREE_WEBPAGE_LAYOUTS.length}</span>
            </button>
            <button className="admin-side-item" data-testid="side-btn-transitions" data-tip="30 Animated Page Transitions" data-tip-desc="Live preview & apply 30 free CSS View Transitions API + Barba.js/GSAP page transitions" onClick={() => setLibraryKind("transitions")}>
              <span className="side-item-label"><i>⇄</i> Page Transitions</span>
              <span className="side-pill accent">{ANIMATED_PAGE_TRANSITIONS.length}</span>
            </button>
            <button className="admin-side-item" data-testid="side-btn-uilibs" data-tip="5 Free UI Control Libraries" data-tip-desc="DaisyUI, Flowbite, Shoelace, Radix UI & Pico CSS — free MIT controls to drag onto canvas" onClick={() => setLibraryKind("ui-controls")}>
              <span className="side-item-label"><i>◫</i> UI Control Libs</span>
              <span className="side-pill accent">{FREE_UI_CONTROL_LIBRARIES.length} MIT</span>
            </button>
            <button className="admin-side-item" data-tip="Element Presets (FreeFrontend)" data-tip-desc="Apply hundreds of locally imported HTML/CSS/JS presets directly onto any selected element" onClick={() => setPresetsOpen(true)}>
              <span className="side-item-label"><i>◈</i> Element Presets</span>
              <span className="side-pill accent">{presetsCount > 0 ? presetsCount : "Load"}</span>
            </button>
            <button className="admin-side-item" data-tip="Reusable Components" data-tip-desc="Insert and manage synced components across pages" onClick={() => setLibraryKind("component")}>
              <span className="side-item-label"><i>❖</i> Components</span>
              <span className="side-pill">{website.components.length}</span>
            </button>
            <button className="admin-side-item" data-tour="assets" data-tip="Asset Vault" data-tip-desc="Browse all uploaded & imported CSS, JS, images, fonts, SVGs & media" onClick={() => setVaultOpen(true)}>
              <span className="side-item-label"><i>▣</i> Assets</span>
              <span className="side-pill">{website.assets.length}</span>
            </button>
            <button className="admin-side-item" data-tip="Framework Integrations" data-tip-desc="Enable React, Next.js, Vue, Angular, Svelte, Three.js, ScrollTrigger, Barba, Locomotive, PixiJS, Lottie, Lenis, MotionPath, Webpack or UI libs" onClick={() => setIntegrationsOpen(true)}>
              <span className="side-item-label"><i>⚡</i> Integrations</span>
              <span className="side-pill">{website.integrations.length}</span>
            </button>
          </div>

          {currentUser?.role === "ADMIN" && (
            <>
              <p className="sidebar-label">SAAS ADMINISTRATION</p>
              <div className="admin-side-group">
                <Link
                  href="/terminal"
                  className="admin-side-item"
                  data-testid="side-terminal-link"
                  data-tour="terminal-screen"
                  data-tip="Integrated xterm.js Terminal"
                  data-tip-desc="Open the full-screen multi-tab interactive shell (PowerShell / CMD / Bash)"
                  style={{ textDecoration: "none" }}
                >
                  <span className="side-item-label"><i>&gt;_</i> Terminal Screen</span>
                  <span className="side-pill accent">xterm</span>
                </Link>
                <button
                  className="admin-side-item admin-nav-trigger"
                  data-tour="admin-console"
                  data-tip="SaaS Admin & Solution Settings"
                  data-tip-desc="Manage users, RBAC, bespoke white-label branding, AI keys, billing, security & POPIA audit logs"
                  onClick={() => setAdminOpen(true)}
                >
                  <span className="side-item-label"><i>⚙</i> Admin &amp; Settings</span>
                  <span className="side-pill accent">Admin</span>
                </button>
              </div>
            </>
          )}
        </nav>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button" aria-label="Toggle navigation" data-tip="Toggle Sidebar" data-tip-desc="Expand or collapse navigation panel" onClick={() => setLeftOpen((value) => !value)}>☰</button>
            <div className="project-name"><span className="status-dot" />{website.title} <small>{savedProjectId ? "/ Saved project" : "/ Unsaved project"}</small></div>
          </div>

          <div className="topbar-center">
            <div className="action-pill-group" data-tour="viewport-controls" role="group" aria-label="Viewport breakpoints">
              {(["desktop", "tablet", "mobile"] as const).map((size) => (
                <button
                  key={size}
                  className={preview === size ? "active" : ""}
                  onClick={() => setPreview(size)}
                  aria-label={`${size} preview`}
                  data-tip={`${size[0].toUpperCase()}${size.slice(1)} Viewport`}
                  data-tip-desc={size === "desktop" ? "1440px desktop preview" : size === "tablet" ? "768px tablet breakpoint" : "390px mobile breakpoint"}
                >
                  {size[0].toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="top-actions">
            <div className="action-pill-group" data-tour="undo-redo">
              <button className="icon-button" aria-label="Undo" data-tip="Undo" data-tip-shortcut="Ctrl+Z" onClick={undo}>↶</button>
              <button className="icon-button" aria-label="Redo" data-tip="Redo" data-tip-shortcut="Ctrl+Y" onClick={redo}>↷</button>
            </div>
            {currentUser?.role === "ADMIN" && (
              <Link
                href="/terminal"
                className="topbar-pill-btn"
                data-testid="topbar-terminal-link"
                data-tip="Open Terminal Screen (xterm.js)"
                data-tip-desc="Launch the separate full-screen multi-tab interactive terminal"
                style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 5 }}
              >
                &gt;_ Terminal
              </Link>
            )}
            <button
              type="button"
              className="topbar-pill-btn guide-btn"
              data-tip="Guided Tour & Feature Finder"
              data-tip-desc="Replay the interactive tour or ask where any feature is"
              onClick={() => setFinderOpen(true)}
            >
              ? Tour &amp; Find
            </button>
            <RealtimeNotificationBell />
            <button className="icon-button" data-tour="theme-toggle" data-tip="Switch Studio Theme" data-tip-desc={`Switch to ${theme === "dark" ? "Light" : "Dark"} mode`} onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label="Toggle theme">◐</button>
            <div className="action-pill-group" data-tour="publish-actions">
              <button data-tip="Export HTML" data-tip-desc="Download standalone sanitized HTML bundle" onClick={exportHtml} disabled={busy}>Export HTML</button>
              <button data-tip="Save Revision" data-tip-shortcut="Ctrl+S" data-tip-desc="Persist an immutable version snapshot to PostgreSQL" onClick={() => void saveProject()} disabled={busy}>Save</button>
              <select aria-label="WordPress publishing status" data-tip="WordPress Status" data-tip-desc="Choose Draft or immediate live publication" value={publishStatus} onChange={(event) => setPublishStatus(event.target.value as "draft" | "publish")}>
                <option value="draft">Draft</option><option value="publish">Publish now</option>
              </select>
              <button className="publish" data-tip="Publish to WordPress" data-tip-desc="Idempotently sync this project to your WordPress site" onClick={() => void publishProject()} disabled={busy}>Publish to WordPress</button>
            </div>
            <button
              className={`icon-button ${inspectorVisible ? "active" : ""}`}
              aria-label="Toggle inspector"
              data-tip={inspectorVisible ? "Close Inspector" : "Select Element to Inspect"}
              data-tip-desc={inspectorVisible ? "Deselect element and expand preview" : "Select first element to open Inspector"}
              onClick={() => {
                if (inspectorVisible) {
                  setSelected("");
                } else {
                  const first = activePage.root.children[0]?.children[0]?.id ?? activePage.root.children[0]?.id ?? activePage.root.id;
                  setSelected(first);
                }
              }}
            >◫</button>
            <button className="icon-button" aria-label="Sign out" data-tip="Sign Out" data-tip-desc="End your current authenticated Studio session" onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.replace("/login"); }}>↪</button>
          </div>
        </header>

        <EditorWorkspace
          mode={editorMode}
          onModeChange={setEditorMode}
          enabledEditors={enabledEditors}
          onOpenFullPage={() => setFullPageOpen(true)}
          website={website}
          savedProjectId={savedProjectId}
          workspaceEpoch={workspaceEpoch}
          selectedNodeId={selected}
          viewport={preview}
          onChange={(next) => {
            setHistory((items) => [...items, structuredClone(website)]);
            setFuture([]);
            setWebsite(next);
          }}
          onPatch={applyPatch}
          onSelect={setSelected}
          onActions={setEngineActions}
          onDropExternal={handleCanvasDropExternal}
        />

        <div className="bottom-dock">
          <div className="prompt-bar" data-tour="prompt-bar">
            <span>✦</span>
            <input value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Describe a section, page or entire website..." onKeyDown={(event) => event.key === "Enter" && void generate()} />
            <button onClick={() => void generate()} disabled={busy}>Generate</button>
            <button
              type="button"
              className={`motion-toggle-btn ${motionOpen ? "active" : ""}`}
              data-tour="motion-studio"
              data-tip="Motion Studio"
              data-tip-desc="Expand or collapse keyframe & ScrollTrigger animation timeline"
              onClick={() => setMotionOpen((open) => !open)}
            >
              Motion {motionOpen ? "▼" : "▲"}
            </button>
          </div>

          {motionOpen && (
            <div className="motion-drawer-wrap">
              <MotionStudio
                website={website}
                selectedNodeId={selected || activePage.root.id}
                onPatch={applyPatch}
              />
            </div>
          )}
        </div>
      </section>

      <aside className={`right-panel ${inspectorVisible ? "" : "closed"}`} data-tour="inspector">
        {inspectorVisible && (
          <VisualInspector
            website={website}
            selectedNodeId={selected}
            onSelect={setSelected}
            onPatch={applyPatch}
            onClose={() => setSelected("")}
          />
        )}
      </aside>

      {wizardOpen && (
        <CreationWizard
          figmaEnabled={figmaConnected}
          freshStart={wizardFreshStart}
          mode={wizardMode}
          currentProjectId={savedProjectId}
          currentWebsite={website}
          onBeforeCreate={wizardMode === "new" ? archiveAndClearBeforeCreate : undefined}
          onClose={() => { setWizardOpen(false); setWizardFreshStart(false); }}
          onProjectCreated={(id, createdSite, msg, appended) => {
            if (appended) {
              setHistory((items) => [...items, structuredClone(website)]);
            }
            if (id) setSavedProjectId(id);
            setWebsite(createdSite);
            setSelected("");
            setFuture([]);
            setWorkspaceEpoch((epoch) => epoch + 1);
            setWizardOpen(false);
            setWizardFreshStart(false);
            setNotice(msg);
            void refreshProjects();
          }}
        />
      )}

      {integrationsOpen && (
        <IntegrationsDrawer
          website={website}
          selectedNode={selectedNode}
          multiSelectedIds={multiSelectedIds}
          onClose={() => setIntegrationsOpen(false)}
          onChange={(next, msg) => {
            setHistory((items) => [...items, structuredClone(website)]);
            setFuture([]);
            setWebsite(next);
            setNotice(msg);
          }}
        />
      )}

      {presetsOpen && (
        <ElementPresetsDrawer
          website={website}
          selectedNode={selectedNode}
          multiSelectedIds={multiSelectedIds}
          onWebsiteChange={(next, msg) => {
            setHistory((items) => [...items, structuredClone(website)]);
            setFuture([]);
            setWebsite(next);
            setNotice(msg);
          }}
          onClose={() => setPresetsOpen(false)}
        />
      )}

      {libraryKind && (
        <LibraryDrawer
          initialKind={libraryKind}
          website={website}
          selectedNodeId={selected}
          onClose={() => setLibraryKind(null)}
          onWebsiteChange={(next, msg) => {
            setHistory((items) => [...items, structuredClone(website)]);
            setFuture([]);
            setWebsite(next);
            setNotice(msg);
          }}
        />
      )}

      {vaultOpen && (
        <AssetVaultDrawer
          projectId={savedProjectId}
          onClose={() => setVaultOpen(false)}
          onInsertAsset={(asset) => {
            const refId = `asset-ref-${asset.id}`;
            applyPatch({
              op: "upsertAsset",
              asset: {
                id: refId,
                vaultAssetId: asset.id,
                kind: asset.mimeType.startsWith("image/") ? "image" : asset.mimeType.startsWith("video/") ? "video" : "other",
                mimeType: asset.mimeType,
                filename: asset.filename,
                alt: asset.alt
              }
            });
            setNotice(`Added ${asset.filename} to project assets`);
            setVaultOpen(false);
          }}
        />
      )}

      {fullPageOpen && (
        <FullPagePreviewModal
          website={website}
          onClose={() => setFullPageOpen(false)}
        />
      )}

      <StudioTourOverlay
        activeSteps={tourSteps}
        tourTitle={tourTitle}
        isAdmin={currentUser?.role === "ADMIN"}
        finderOpen={finderOpen}
        onCloseFinder={() => setFinderOpen(false)}
        onLaunchSteps={(steps, title) => {
          setTourTitle(title);
          setTourSteps(steps);
        }}
        onCancelTour={dismissTour}
        onFinishTour={dismissTour}
        onEnsurePanel={ensurePanelVisible}
      />

      {animGenOpen && selectedNode && (
        <AiAnimationGenerator
          website={website}
          selectedNode={selectedNode}
          multiSelectedIds={multiSelectedIds}
          onMultiSelectedChange={setMultiSelectedIds}
          onPatch={applyPatch}
          onClose={() => setAnimGenOpen(false)}
        />
      )}

      {adminOpen && currentUser?.role === "ADMIN" && (
        <AdminConsoleModal
          currentUserId={currentUser.id}
          onClose={() => setAdminOpen(false)}
          onSettingsApplied={handleAdminSettingsApplied}
        />
      )}

      {brandConfig?.customCss && (
        <style id="vb-bespoke-studio-css" dangerouslySetInnerHTML={{ __html: brandConfig.customCss.replace(/<\/style/gi, "") }} />
      )}
    </main>
  );
}

export default function StudioPage() {
  return (
    <NotificationProvider enabledRealtime>
      <StudioWorkspaceContent />
    </NotificationProvider>
  );
}
