"use client";

import { useEffect, useRef, useState } from "react";
import type { Editor as GrapesEditorInstance } from "grapesjs";
import { grapesjsToIR, irToGrapesJS, type WebsiteIR } from "@visualbliss/shared";

export interface GrapesEditorActions {
  undo(): void;
  redo(): void;
}

interface GrapesEditorProps {
  website: WebsiteIR;
  onChange(website: WebsiteIR): void;
  onSelect(id: string): void;
  onActions(actions: GrapesEditorActions | null): void;
}

export default function GrapesEditor({ website, onChange, onSelect, onActions }: GrapesEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<GrapesEditorInstance | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let disposed = false;
    let instance: GrapesEditorInstance | null = null;
    void import("grapesjs").then(({ default: grapesjs }) => {
      if (disposed || !containerRef.current) return;
      const seed = irToGrapesJS(website);
      instance = grapesjs.init({
        container: containerRef.current,
        height: "100%",
        width: "auto",
        fromElement: false,
        storageManager: false
      });
      editorRef.current = instance;
      instance.setComponents(seed.components);
      instance.setStyle(website.root.styles.base ?? {});
      instance.BlockManager.add("vb-section", {
        label: "Section",
        category: "VisualBliss",
        content: { tagName: "section", components: [{ tagName: "h2", components: [{ type: "text", content: "New section" }] }] }
      });
      instance.BlockManager.add("vb-button", {
        label: "Button",
        category: "VisualBliss",
        content: { tagName: "a", attributes: { href: "#" }, components: [{ type: "text", content: "New button" }] }
      });
      instance.on("update", () => {
        try {
          const result = grapesjsToIR({
            title: website.title,
            rootStyles: website.root.styles.base ?? {},
            components: instance?.getComponents().toJSON() ?? []
          }, website.projectId, website);
          onChange(result.website);
          setError(result.report.warnings.join(" "));
        } catch (conversionError) {
          setError(conversionError instanceof Error ? conversionError.message : "Editor changes could not be converted");
        }
      });
      instance.on("component:selected", (component) => {
        if (component) onSelect(component.getId());
      });
      onActions({
        undo: () => instance?.UndoManager.undo(),
        redo: () => instance?.UndoManager.redo()
      });
    }).catch(() => setError("GrapesJS could not be loaded"));

    return () => {
      disposed = true;
      onActions(null);
      editorRef.current?.destroy();
      editorRef.current = null;
      instance = null;
    };
  }, [website.projectId]);

  return (
    <div className="grapes-editor-shell">
      {error && <p className="grapes-editor-status" role="status">{error}</p>}
      <div className="grapes-editor-host" ref={containerRef} aria-label="GrapesJS visual editor" />
    </div>
  );
}
