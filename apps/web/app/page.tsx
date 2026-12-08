"use client";

import { useEffect, useState } from "react";
import { demoWebsite, getActivePage, renderPageHtml, type WebsiteIR, type WebsiteNode } from "@visualbliss/shared";
import GrapesEditor, { type GrapesEditorActions } from "./GrapesEditor";
import PageManager from "../components/pages/PageManager";

const tools = ["Select", "Section", "Container", "Text", "Image", "Button", "Form"];
type ProjectSummary = { id: string; name: string };

function findNode(node: WebsiteNode, id: string): WebsiteNode | undefined {
  if (node.id === id) return node;
  for (const child of node.children) {
    const found = findNode(child, id);
    if (found) return found;
  }
}

function updateNodeText(node: WebsiteNode, id: string, value: string): boolean {
  if (node.id === id) {
    node.props.text = value;
    return true;
  }
  return node.children.some((child) => updateNodeText(child, id, value));
}

export default function StudioPage() {
  const [website, setWebsite] = useState<WebsiteIR>(demoWebsite);
  const [selected, setSelected] = useState("heading");
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [preview, setPreview] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [prompt, setPrompt] = useState("");
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<WebsiteIR[]>([]);
  const [future, setFuture] = useState<WebsiteIR[]>([]);
  const [savedProjectId, setSavedProjectId] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [publishStatus, setPublishStatus] = useState<"draft" | "publish">("draft");
  const [busy, setBusy] = useState(false);
  const [editorMode, setEditorMode] = useState<"preview" | "grapesjs">("preview");
  const [grapesActions, setGrapesActions] = useState<GrapesEditorActions | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    void (async () => {
      try {
        const session = await fetch("/api/auth/session");
        if (session.status === 401) {
          window.location.replace("/login");
          return;
        }
        if (!session.ok) throw new Error("Unable to validate your session");
        await refreshProjects();
      } catch {
        setNotice("Unable to validate your session");
      }
    })();
  }, []);

  async function refreshProjects() {
    const response = await fetch("/api/projects");
    if (!response.ok) throw new Error("Projects could not be loaded");
    const data = await response.json();
    setProjects(data.projects.map((project: ProjectSummary) => ({ id: project.id, name: project.name })));
  }

  function updateText(value: string) {
    setHistory((items) => [...items, structuredClone(website)]);
    setFuture([]);
    setWebsite((current) => {
      const copy = structuredClone(current);
      updateNodeText(copy.root, selected, value);
      return copy;
    });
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
    setWebsite(demoWebsite());
    setSavedProjectId(null);
    setSelected("heading");
    setHistory([]);
    setFuture([]);
    setNotice("New project started");
  }

  function undo() {
    if (editorMode === "grapesjs" && grapesActions) {
      grapesActions.undo();
      return;
    }
    if (!history.length) return;
    const prior = history.at(-1)!;
    setFuture((items) => [structuredClone(website), ...items]);
    setHistory((items) => items.slice(0, -1));
    setWebsite(prior);
  }

  function redo() {
    if (editorMode === "grapesjs" && grapesActions) {
      grapesActions.redo();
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

  const selectedNode = findNode(website.root, selected);
  const textNodes: WebsiteNode[] = [];
  function collectTextNodes(node: WebsiteNode) {
    if (typeof node.props.text === "string") textNodes.push(node);
    node.children.forEach(collectTextNodes);
  }
  collectTextNodes(website.root);

  return (
    <main className="studio-shell">
      <aside className={`left-panel ${leftOpen ? "" : "closed"}`}>
        <div className="brand"><span className="brand-mark">V</span><strong>VISUALBLISS</strong></div>
        <nav aria-label="Primary navigation">
          <button className="nav-row" onClick={newProject}><span>New project</span><small>+</small></button>
          <p className="sidebar-label">PROJECTS</p>
          <div className="project-list">
            {projects.map((project) => (
              <button className={`nav-row ${project.id === savedProjectId ? "active" : ""}`} key={project.id} onClick={() => void openProject(project.id)} disabled={busy}>
                <span>{project.name}</span>
              </button>
            ))}
          </div>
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
          <button className="nav-row" onClick={() => setNotice("Template library is not available yet")}><span>Templates</span><small>—</small></button>
          <button className="nav-row" onClick={() => setNotice("Component library is not available yet")}><span>Components</span><small>—</small></button>
          <button className="nav-row" onClick={() => setNotice("Asset vault is available from project imports")}><span>Assets</span><small>—</small></button>
          <button className="nav-row" onClick={() => setNotice("Motion timeline editing is not available yet")}><span>Motion</span><small>—</small></button>
        </nav>
        <div className="toolbox">
          <p>ELEMENTS</p>
          {tools.map((tool) => <button key={tool} draggable onDragStart={(event) => event.dataTransfer.setData("text/plain", tool)}>{tool}</button>)}
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <button className="icon-button" aria-label="Toggle navigation" onClick={() => setLeftOpen((value) => !value)}>☰</button>
          <div className="project-name"><span className="status-dot" />{website.title} <small>{savedProjectId ? "/ Saved project" : "/ Unsaved project"}</small></div>
          <div className="top-actions">
            <button className="icon-button" aria-label="Undo" onClick={undo}>↶</button>
            <button className="icon-button" aria-label="Redo" onClick={redo}>↷</button>
            <button className={editorMode === "grapesjs" ? "active" : ""} onClick={() => setEditorMode("grapesjs")}>GrapesJS</button>
            <button className={editorMode === "preview" ? "active" : ""} onClick={() => setEditorMode("preview")}>Preview</button>
            {(["desktop", "tablet", "mobile"] as const).map((size) => (
              <button key={size} className={preview === size ? "active" : ""} onClick={() => setPreview(size)} aria-label={`${size} preview`}>{size[0].toUpperCase()}</button>
            ))}
            <button className="icon-button" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label="Toggle theme">◐</button>
            <button className="icon-button" aria-label="Sign out" onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.replace("/login"); }}>↪</button>
            <button onClick={exportHtml} disabled={busy}>Export HTML</button>
            <button onClick={() => void saveProject()} disabled={busy}>Save</button>
            <select aria-label="WordPress publishing status" value={publishStatus} onChange={(event) => setPublishStatus(event.target.value as "draft" | "publish")}>
              <option value="draft">Draft</option><option value="publish">Publish now</option>
            </select>
            <button className="publish" onClick={() => void publishProject()} disabled={busy}>Publish to WordPress</button>
          </div>
        </header>

        <div className="canvas-area">
          {editorMode === "grapesjs" ? (
            <div className={`grapes-editor-frame ${preview}`}>
              <GrapesEditor
                key={`${savedProjectId ?? "unsaved"}:${website.projectId}`}
                website={website}
                onChange={setWebsite}
                onSelect={setSelected}
                onActions={setGrapesActions}
              />
            </div>
          ) : (
            <div className={`canvas-frame ${preview}`}>
              <div className="browser-chrome"><i /><i /><i /><span>{website.title} {getActivePage(website).route}</span></div>
              <iframe className="site-preview-iframe" title={`${website.title} responsive preview`} sandbox="" srcDoc={renderPageHtml(website, website.activePageId)} />
            </div>
          )}
        </div>

        <div className="prompt-bar">
          <span>✦</span>
          <input value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Describe a section, page or entire website..." onKeyDown={(event) => event.key === "Enter" && void generate()} />
          <button onClick={() => void generate()} disabled={busy}>Generate</button>
        </div>

        <footer className="timeline">
          <div><strong>Timeline</strong><small>Hero entrance</small></div>
          <div className="tracks">
            <div className="track"><span style={{ left: "12%", width: "42%" }} /></div>
            <div className="track"><span style={{ left: "32%", width: "54%" }} /></div>
          </div>
        </footer>
      </section>

      <aside className={`right-panel ${rightOpen ? "" : "closed"}`}>
        <div className="inspector-header"><strong>Inspector</strong><button onClick={() => setRightOpen((value) => !value)} aria-label="Toggle inspector">×</button></div>
        <label>SELECT ELEMENT
          <select value={selected} onChange={(event) => setSelected(event.target.value)}>
            {textNodes.map((node) => <option key={node.id} value={node.id}>{node.type}: {String(node.props.text).slice(0, 40)}</option>)}
          </select>
        </label>
        <label>TEXT CONTENT <textarea aria-label="Selected text content" value={String(selectedNode?.props.text ?? "")} onChange={(event) => updateText(event.target.value)} rows={5} /></label>
        <p className="source-map">Source: {selectedNode?.source?.engine ?? "visualbliss"} / {selectedNode?.source?.sourceId ?? selectedNode?.id}</p>
      </aside>

      {notice && <div className="toast" role="status" aria-live="polite" onClick={() => setNotice("")}>{notice}</div>}
    </main>
  );
}
