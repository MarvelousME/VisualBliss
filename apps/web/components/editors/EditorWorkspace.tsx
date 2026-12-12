"use client";

import dynamic from "next/dynamic";
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  analyzeEngineSwitchLoss,
  getActivePage,
  renderPageHtml,
  type EngineName,
  type IRPatchOperation,
  type LossReportItem,
  type WebsiteIR
} from "@visualbliss/shared";
import GrapesEditor from "../../app/GrapesEditor";
import FreeformEditorHost from "./FreeformEditorHost";
import type { EditorActions, StudioEditorMode } from "./EditorContract";
import { attachIframeDragAndDrop, type ExternalDropLocation, type VisualBlissDragPayload } from "./canvas-dnd";

const PuckEditorHost = dynamic(() => import("./PuckEditorHost"), { ssr: false });
const CraftEditorHost = dynamic(() => import("./CraftEditorHost"), { ssr: false });

class EditorErrorBoundary extends Component<
  { engine: string; onFallback: () => void; children: ReactNode },
  { error: string | null }
> {
  state: { error: string | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error: error?.message || "Editor failed to initialize" };
  }

  componentDidUpdate(prevProps: { engine: string }) {
    if (prevProps.engine !== this.props.engine && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="loss-report-banner" role="alert">
          <div>
            <strong>{this.props.engine} editor error:</strong> {this.state.error}
          </div>
          <div className="loss-report-actions">
            <button type="button" onClick={() => this.setState({ error: null })}>Retry</button>
            <button type="button" className="primary" onClick={this.props.onFallback}>Return to Preview</button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface EditorWorkspaceProps {
  mode: StudioEditorMode;
  onModeChange(mode: StudioEditorMode): void;
  enabledEditors?: StudioEditorMode[];
  onOpenFullPage?: () => void;
  website: WebsiteIR;
  savedProjectId: string | null;
  workspaceEpoch?: number;
  selectedNodeId: string;
  viewport: "desktop" | "tablet" | "mobile";
  onChange(website: WebsiteIR): void;
  onPatch(op: IRPatchOperation): void;
  onSelect(nodeId: string): void;
  onActions(actions: EditorActions | null): void;
  onDropExternal?(payload: VisualBlissDragPayload, location: ExternalDropLocation): void;
}

export default function EditorWorkspace({
  mode,
  onModeChange,
  enabledEditors,
  onOpenFullPage,
  website,
  savedProjectId,
  workspaceEpoch = 0,
  selectedNodeId,
  viewport,
  onChange,
  onPatch,
  onSelect,
  onActions,
  onDropExternal
}: EditorWorkspaceProps) {
  const [pendingSwitch, setPendingSwitch] = useState<{ target: EngineName; losses: LossReportItem[] } | null>(null);
  const [conversionWarnings, setConversionWarnings] = useState<string[]>([]);
  const previewIframeRef = useRef<HTMLIFrameElement>(null);
  const previewHtml = useMemo(() => renderPageHtml(website, website.activePageId), [website]);

  function bindPreviewInteractions() {
    const doc = previewIframeRef.current?.contentDocument;
    if (!doc) return;
    attachIframeDragAndDrop(doc, {
      website,
      selectedNodeId,
      onSelect,
      onPatch,
      onDropExternal
    });
    doc.onclick = (event) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-vb-id]");
      if (!target) return;
      event.preventDefault();
      const id = target.getAttribute("data-vb-id");
      if (id) onSelect(id);
    };
  }

  useEffect(() => {
    if (mode !== "preview") return;
    bindPreviewInteractions();
  }, [mode, website, selectedNodeId, onSelect, onPatch, onDropExternal]);

  useEffect(() => {
    setPendingSwitch(null);
    setConversionWarnings([]);
  }, [workspaceEpoch]);

  function requestModeSwitch(nextMode: StudioEditorMode) {
    if (nextMode === mode) return;
    if (nextMode === "preview") {
      setPendingSwitch(null);
      onModeChange("preview");
      return;
    }
    const losses = analyzeEngineSwitchLoss(website, nextMode);
    const hasWarnings = losses.some((item) => item.severity === "warning");
    if (hasWarnings) {
      setPendingSwitch({ target: nextMode, losses });
      return;
    }
    setPendingSwitch(null);
    onModeChange(nextMode);
  }

  const activePage = getActivePage(website);
  const editorKey = `${workspaceEpoch}:${savedProjectId ?? "unsaved"}:${website.projectId}:${website.activePageId}`;

  return (
    <div className="editor-workspace-root">
      <div className="engine-switcher-bar" data-tour="engine-switcher" role="tablist" aria-label="Editing engines">
        <div className="engine-tabs-group">
          {(
            [
              ["preview", "Preview"],
              ["freeform", "Freeform"],
              ["grapesjs", "GrapesJS"],
              ["puck", "Puck"],
              ["craftjs", "Craft.js"]
            ] as Array<[StudioEditorMode, string]>
          ).filter(([engineKey]) => !enabledEditors || enabledEditors.includes(engineKey)).map(([engineKey, label]) => (
            <button
              key={engineKey}
              type="button"
              role="tab"
              aria-selected={mode === engineKey}
              className={mode === engineKey ? "active" : ""}
              data-tip={`${label} Engine`}
              data-tip-desc={
                engineKey === "preview"
                  ? "Pixel-accurate reconstructed preview"
                  : engineKey === "freeform"
                    ? "Direct inline click & double-click canvas editing"
                    : `Live ${label} visual editor synced to Website IR`
              }
              onClick={() => requestModeSwitch(engineKey)}
            >
              {label}
            </button>
          ))}
        </div>
        {onOpenFullPage && (
          <button
            type="button"
            className="engine-fullpage-btn"
            data-tour="full-page"
            data-tip="Full Page Preview"
            data-tip-desc="Expand website edge-to-edge or open in a standalone tab"
            onClick={onOpenFullPage}
          >
            ⛶ Full Page
          </button>
        )}
      </div>

      {pendingSwitch && (
        <div className="loss-report-banner" role="alertdialog" aria-label="Engine conversion loss report">
          <div>
            <strong>Pre-conversion report for {pendingSwitch.target}:</strong>
            <ul>
              {pendingSwitch.losses.map((item, idx) => (
                <li key={`${item.nodeId}-${idx}`}>{item.reason}</li>
              ))}
            </ul>
          </div>
          <div className="loss-report-actions">
            <button type="button" onClick={() => setPendingSwitch(null)}>Cancel</button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                const target = pendingSwitch.target;
                setPendingSwitch(null);
                onModeChange(target);
              }}
            >
              Switch & preserve opaque data
            </button>
          </div>
        </div>
      )}

      {conversionWarnings.length > 0 && (
        <div className="conversion-warning-strip" role="status">
          {conversionWarnings[0]}
          <button type="button" onClick={() => setConversionWarnings([])} aria-label="Dismiss warning">×</button>
        </div>
      )}

      <div className="canvas-area">
        <EditorErrorBoundary engine={mode} onFallback={() => onModeChange("preview")}>
        {mode === "grapesjs" ? (
          <div className={`grapes-editor-frame ${viewport}`}>
            <GrapesEditor
              key={editorKey}
              website={website}
              onChange={onChange}
              onSelect={onSelect}
              onActions={onActions}
            />
          </div>
        ) : mode === "puck" ? (
          <div className={`grapes-editor-frame ${viewport}`}>
            <PuckEditorHost
              key={editorKey}
              website={website}
              selectedNodeId={selectedNodeId}
              viewport={viewport}
              onChange={onChange}
              onPatch={onPatch}
              onSelect={onSelect}
              onActions={onActions}
              onReport={(warnings) => setConversionWarnings(warnings)}
            />
          </div>
        ) : mode === "craftjs" ? (
          <div className={`grapes-editor-frame ${viewport}`}>
            <CraftEditorHost
              key={editorKey}
              website={website}
              selectedNodeId={selectedNodeId}
              viewport={viewport}
              onChange={onChange}
              onPatch={onPatch}
              onSelect={onSelect}
              onActions={onActions}
              onReport={(warnings) => setConversionWarnings(warnings)}
            />
          </div>
        ) : mode === "freeform" ? (
          <div className={`canvas-frame ${viewport}`}>
            <FreeformEditorHost
              key={editorKey}
              website={website}
              selectedNodeId={selectedNodeId}
              viewport={viewport}
              onChange={onChange}
              onPatch={onPatch}
              onSelect={onSelect}
              onActions={onActions}
              onDropExternal={onDropExternal}
            />
          </div>
        ) : (
          <div className={`canvas-frame ${viewport}`}>
            <div className="browser-chrome">
              <i /><i /><i />
              <span>{website.title} {activePage.route} · Drag &amp; Drop elements enabled</span>
            </div>
            <iframe
              ref={previewIframeRef}
              className="site-preview-iframe"
              title={`${website.title} responsive preview`}
              sandbox="allow-same-origin"
              srcDoc={previewHtml}
              onLoad={bindPreviewInteractions}
            />
          </div>
        )}
        </EditorErrorBoundary>
      </div>
    </div>
  );
}
