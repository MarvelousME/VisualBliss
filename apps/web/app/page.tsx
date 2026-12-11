"use client";

import { useCallback, useEffect, useState } from "react";
import { applyIRPatch, createBlankWebsite, demoWebsite, getActivePage, type IRPatchOperation, type WebsiteIR } from "@visualbliss/shared";
import AdminConsoleModal from "../components/admin/AdminConsoleModal";
import AssetVaultDrawer from "../components/assets/AssetVaultDrawer";
import CreationWizard from "../components/wizard/CreationWizard";
import EditorWorkspace from "../components/editors/EditorWorkspace";
import type { EditorActions, StudioEditorMode } from "../components/editors/EditorContract";
import VisualInspector from "../components/inspector/VisualInspector";
import IntegrationsDrawer from "../components/integrations/IntegrationsDrawer";
import LibraryDrawer from "../components/library/LibraryDrawer";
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
  const [selected, setSelected] = useState("heading");
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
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
  const [wizardFreshStart, setWizardFreshStart] = useState(false);
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
  const [libraryKind, setLibraryKind] = useState<"section" | "component" | null>(null);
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

  const ensurePanelVisible = useCallback((panel: "left" | "right") => {
    if (panel === "left") setLeftOpen(true);
    if (panel === "right") setRightOpen(true);
  }, []);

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
      setSelected(loaded.root.children[0]?.children[0]?.id ?? loaded.root.children[0]?.id ?? loaded.root.id);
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
    setWizardFreshStart(true);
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
    setSelected("root");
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
      <aside className={`left-panel ${leftOpen ? "" : "closed"}`}>
        <div className="brand">
          <span className="brand-mark">{brandConfig?.brandMark || "V"}</span>
          <strong>{brandConfig?.platformName || "VISUALBLISS"}</strong>
        </div>
        <nav aria-label="Primary navigation">
          <div className="sidebar-cta-group" data-tour="new-project">
            <button
              className="nav-row primary-cta"
              data-tip="Create New Project"
              data-tip-desc="Opens the Creation Wizard (Manual, AI, URL Import, ZIP or Figma) and archives current work to history"
              onClick={newProject}
            >
              <span>+ New project</span><small>Wizard</small>
            </button>
            <button
              className="nav-row"
              data-tip="Resume Creation Wizard"
              data-tip-desc="Continue an in-progress creation or import draft"
              onClick={() => { setWizardFreshStart(false); setWizardOpen(true); }}
            >
              <span>Resume Wizard</span><small>✦</small>
            </button>
          </div>

          <p className="sidebar-label">PROJECTS</p>
          <div className="project-list" data-tour="projects">
            {projects.map((project) => (
              <button className={`nav-row ${project.id === savedProjectId ? "active" : ""}`} key={project.id} onClick={() => void openProject(project.id)} disabled={busy}>
                <span>{project.name}</span>
              </button>
            ))}
          </div>

          <div data-tour="pages">
            <PageManager
              website={website}
              onChange={(next, msg) => {
                setHistory((items) => [...items, structuredClone(website)]);
                setFuture([]);
                setWebsite(next);
                const nextActive = getActivePage(next);
                setSelected(nextActive.root.children[0]?.children[0]?.id ?? nextActive.root.children[0]?.id ?? nextActive.root.id);
                if (msg) setNotice(msg);
              }}
            />
          </div>

          <p className="sidebar-label">LIBRARY &amp; VAULT</p>
          <div data-tour="libraries">
            <button className="nav-row" data-tip="Templates Library" data-tip-desc="Insert curated sections and page starters" onClick={() => setLibraryKind("section")}><span>Templates</span><small>⊞</small></button>
            <button className="nav-row" data-tip="Reusable Components" data-tip-desc="Insert and manage synced components across pages" onClick={() => setLibraryKind("component")}><span>Components</span><small>{website.components.length}</small></button>
            <button className="nav-row" data-tour="assets" data-tip="Asset Vault" data-tip-desc="Browse all uploaded & imported CSS, JS, images, fonts, SVGs & media" onClick={() => setVaultOpen(true)}><span>Assets</span><small>{website.assets.length}</small></button>
            <button className="nav-row" data-tip="Framework Integrations" data-tip-desc="Enable Tailwind, Bootstrap, GSAP, Framer Motion or Three.js" onClick={() => setIntegrationsOpen(true)}><span>Integrations</span><small>{website.integrations.length}</small></button>
          </div>

          {currentUser?.role === "ADMIN" && (
            <>
              <p className="sidebar-label">SAAS ADMINISTRATION</p>
              <button
                className="nav-row admin-nav-trigger"
                data-tour="admin-console"
                data-tip="SaaS Admin & Solution Settings"
                data-tip-desc="Manage users, RBAC, bespoke white-label branding, AI keys, billing, security & POPIA audit logs"
                onClick={() => setAdminOpen(true)}
              >
                <span>Admin &amp; Settings</span><small>⚙</small>
              </button>
            </>
          )}
        </nav>
        <div className="toolbox">
          <p>ELEMENTS</p>
          {tools.map((tool) => <button key={tool} draggable onDragStart={(event) => event.dataTransfer.setData("text/plain", tool)}>{tool}</button>)}
        </div>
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
            <button className="icon-button" aria-label="Toggle inspector" data-tip="Toggle Inspector" data-tip-desc="Show or hide the responsive visual inspector" onClick={() => setRightOpen((value) => !value)}>◫</button>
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
        />

        <div className="prompt-bar" data-tour="prompt-bar">
          <span>✦</span>
          <input value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Describe a section, page or entire website..." onKeyDown={(event) => event.key === "Enter" && void generate()} />
          <button onClick={() => void generate()} disabled={busy}>Generate</button>
        </div>

        <div data-tour="motion-studio">
          <MotionStudio
            website={website}
            selectedNodeId={selected}
            onPatch={applyPatch}
          />
        </div>
      </section>

      <aside className={`right-panel ${rightOpen ? "" : "closed"}`} data-tour="inspector">
        <VisualInspector
          website={website}
          selectedNodeId={selected}
          onSelect={setSelected}
          onPatch={applyPatch}
          onClose={() => setRightOpen((value) => !value)}
        />
      </aside>

      {wizardOpen && (
        <CreationWizard
          figmaEnabled={figmaConnected}
          freshStart={wizardFreshStart}
          onBeforeCreate={archiveAndClearBeforeCreate}
          onClose={() => { setWizardOpen(false); setWizardFreshStart(false); }}
          onProjectCreated={(id, createdSite, msg) => {
            setSavedProjectId(id);
            setWebsite(createdSite);
            const active = getActivePage(createdSite);
            setSelected(active.root.children[0]?.children[0]?.id ?? active.root.children[0]?.id ?? active.root.id);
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
          onClose={() => setIntegrationsOpen(false)}
          onChange={(next, msg) => {
            setHistory((items) => [...items, structuredClone(website)]);
            setFuture([]);
            setWebsite(next);
            setNotice(msg);
          }}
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
