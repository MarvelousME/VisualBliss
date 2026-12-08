"use client";

import { useEffect, useMemo, useRef } from "react";
import { renderPageHtml } from "@visualbliss/shared";
import type { EditorHostProps } from "./EditorContract";

/**
 * Interactive freeform iframe editor.
 * Runs in a script-free sandbox ("allow-same-origin" ONLY — no allow-scripts!) so
 * untrusted HTML can never execute scripts, while the parent Studio frame binds
 * click selection, visual selection outlines, and inline text editing via validated IR patches.
 */
export default function FreeformEditorHost({
  website,
  selectedNodeId,
  onPatch,
  onSelect,
  onActions
}: EditorHostProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const html = useMemo(() => renderPageHtml(website, website.activePageId), [website]);

  useEffect(() => {
    onActions(null);
    return () => onActions(null);
  }, [onActions]);

  function attachFrameHandlers() {
    const iframe = iframeRef.current;
    const doc = iframe?.contentDocument;
    if (!doc) return;

    // Highlight currently selected element
    for (const el of Array.from(doc.querySelectorAll<HTMLElement>("[data-vb-id]"))) {
      const id = el.getAttribute("data-vb-id") ?? "";
      el.style.outline = id === selectedNodeId ? "2px solid #b8cf66" : "";
      el.style.outlineOffset = id === selectedNodeId ? "2px" : "";
      el.style.cursor = "pointer";
    }

    doc.onclick = (event) => {
      event.preventDefault();
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-vb-id]");
      if (!target) return;
      const id = target.getAttribute("data-vb-id");
      if (id) onSelect(id);
    };

    doc.ondblclick = (event) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-vb-id]");
      if (!target || target.hasAttribute("data-vb-opaque-engine")) return;
      const id = target.getAttribute("data-vb-id");
      if (!id) return;
      const editableTags = new Set(["H1", "H2", "H3", "H4", "H5", "H6", "P", "SPAN", "A", "BUTTON", "LI"]);
      if (!editableTags.has(target.tagName)) return;
      target.contentEditable = "true";
      target.focus();
      target.onblur = () => {
        target.contentEditable = "false";
        onPatch({
          op: "updateNodeProps",
          pageId: website.activePageId,
          nodeId: id,
          props: { text: target.textContent ?? "" },
          merge: true
        });
      };
    };
  }

  useEffect(() => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    for (const el of Array.from(doc.querySelectorAll<HTMLElement>("[data-vb-id]"))) {
      const id = el.getAttribute("data-vb-id") ?? "";
      el.style.outline = id === selectedNodeId ? "2px solid #b8cf66" : "";
      el.style.outlineOffset = id === selectedNodeId ? "2px" : "";
    }
  }, [selectedNodeId]);

  return (
    <div className="freeform-editor-shell" aria-label="Freeform iframe visual editor">
      <div className="browser-chrome">
        <i /><i /><i />
        <span>Freeform Direct Canvas — Click to select, double-click text to edit</span>
      </div>
      <iframe
        ref={iframeRef}
        className="site-preview-iframe"
        title={`${website.title} freeform editor`}
        sandbox="allow-same-origin"
        srcDoc={html}
        onLoad={attachFrameHandlers}
      />
    </div>
  );
}
