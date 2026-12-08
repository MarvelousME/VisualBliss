"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Editor, Frame, useEditor, useNode } from "@craftjs/core";
import { craftjsToIR, irToCraftjs } from "@visualbliss/shared";
import type { EditorHostProps } from "./EditorContract";

function toStyle(style: unknown): React.CSSProperties {
  if (!style || typeof style !== "object") return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(style as Record<string, unknown>)) {
    if (typeof v !== "string") continue;
    const camel = k.startsWith("--") ? k : k.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
    result[camel] = v;
  }
  return result as React.CSSProperties;
}

interface CraftBlockProps {
  text?: string;
  href?: string;
  src?: string;
  alt?: string;
  placeholder?: string;
  tagName?: string;
  style?: Record<string, string>;
  children?: React.ReactNode;
}

function CraftSection({ text, style, children }: CraftBlockProps) {
  const { connectors: { connect, drag }, selected } = useNode((node) => ({ selected: node.events.selected }));
  return (
    <section
      ref={(ref) => { if (ref) connect(drag(ref)); }}
      style={{ outline: selected ? "2px solid #b8cf66" : undefined, ...toStyle(style) }}
    >
      {text ? <p>{text}</p> : null}
      {children}
    </section>
  );
}
CraftSection.craft = { displayName: "Section" };

function CraftContainer({ text, style, children }: CraftBlockProps) {
  const { connectors: { connect, drag }, selected } = useNode((node) => ({ selected: node.events.selected }));
  return (
    <div
      ref={(ref) => { if (ref) connect(drag(ref)); }}
      style={{ outline: selected ? "2px solid #b8cf66" : undefined, ...toStyle(style) }}
    >
      {text ? <span>{text}</span> : null}
      {children}
    </div>
  );
}
CraftContainer.craft = { displayName: "Container" };

function CraftHeading({ text, tagName, style }: CraftBlockProps) {
  const { connectors: { connect, drag }, selected, actions: { setProp } } = useNode((node) => ({ selected: node.events.selected }));
  const props = {
    ref: (ref: HTMLElement | null) => { if (ref) connect(drag(ref)); },
    contentEditable: true,
    suppressContentEditableWarning: true,
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      const value = e.currentTarget.textContent ?? "";
      setProp((p: CraftBlockProps) => { p.text = value; });
    },
    style: { outline: selected ? "2px solid #b8cf66" : undefined, ...toStyle(style) }
  };
  if (tagName === "h1") return <h1 {...props}>{text ?? "Heading"}</h1>;
  if (tagName === "h3") return <h3 {...props}>{text ?? "Heading"}</h3>;
  return <h2 {...props}>{text ?? "Heading"}</h2>;
}
CraftHeading.craft = { displayName: "Heading" };

function CraftText({ text, style }: CraftBlockProps) {
  const { connectors: { connect, drag }, selected, actions: { setProp } } = useNode((node) => ({ selected: node.events.selected }));
  return (
    <p
      ref={(ref) => { if (ref) connect(drag(ref)); }}
      contentEditable
      suppressContentEditableWarning
      onBlur={(e) => {
        const value = e.currentTarget.textContent ?? "";
        setProp((p: CraftBlockProps) => { p.text = value; });
      }}
      style={{ outline: selected ? "2px solid #b8cf66" : undefined, ...toStyle(style) }}
    >
      {text ?? "Paragraph text"}
    </p>
  );
}
CraftText.craft = { displayName: "Text" };

function CraftButton({ text, style }: CraftBlockProps) {
  const { connectors: { connect, drag }, selected } = useNode((node) => ({ selected: node.events.selected }));
  return (
    <button
      type="button"
      ref={(ref) => { if (ref) connect(drag(ref)); }}
      style={{ outline: selected ? "2px solid #b8cf66" : undefined, ...toStyle(style) }}
    >
      {text ?? "Button"}
    </button>
  );
}
CraftButton.craft = { displayName: "Button" };

function CraftLink({ text, href, style }: CraftBlockProps) {
  const { connectors: { connect, drag }, selected } = useNode((node) => ({ selected: node.events.selected }));
  return (
    <a
      ref={(ref) => { if (ref) connect(drag(ref)); }}
      href={href ?? "#"}
      onClick={(e) => e.preventDefault()}
      style={{ outline: selected ? "2px solid #b8cf66" : undefined, ...toStyle(style) }}
    >
      {text ?? "Link"}
    </a>
  );
}
CraftLink.craft = { displayName: "Link" };

function CraftImage({ src, alt, style }: CraftBlockProps) {
  const { connectors: { connect, drag }, selected } = useNode((node) => ({ selected: node.events.selected }));
  if (!src) {
    return (
      <div ref={(ref) => { if (ref) connect(drag(ref)); }} style={{ padding: "16px", border: "1px dashed #888", outline: selected ? "2px solid #b8cf66" : undefined, ...toStyle(style) }}>
        Image ({alt ?? "no src"})
      </div>
    );
  }
  return <img ref={(ref) => { if (ref) connect(drag(ref)); }} src={src} alt={alt ?? ""} style={{ outline: selected ? "2px solid #b8cf66" : undefined, ...toStyle(style) }} />;
}
CraftImage.craft = { displayName: "Image" };

function CraftVideo({ src, style }: CraftBlockProps) {
  const { connectors: { connect, drag }, selected } = useNode((node) => ({ selected: node.events.selected }));
  return <video ref={(ref) => { if (ref) connect(drag(ref)); }} src={src} controls style={{ outline: selected ? "2px solid #b8cf66" : undefined, ...toStyle(style) }} />;
}
CraftVideo.craft = { displayName: "Video" };

function CraftForm({ style, children }: CraftBlockProps) {
  const { connectors: { connect, drag }, selected } = useNode((node) => ({ selected: node.events.selected }));
  return <form ref={(ref) => { if (ref) connect(drag(ref)); }} onSubmit={(e) => e.preventDefault()} style={{ outline: selected ? "2px solid #b8cf66" : undefined, ...toStyle(style) }}>{children}</form>;
}
CraftForm.craft = { displayName: "Form" };

function CraftInput({ placeholder, style }: CraftBlockProps) {
  const { connectors: { connect, drag }, selected } = useNode((node) => ({ selected: node.events.selected }));
  return <input ref={(ref) => { if (ref) connect(drag(ref)); }} placeholder={placeholder ?? "Input"} readOnly style={{ outline: selected ? "2px solid #b8cf66" : undefined, ...toStyle(style) }} />;
}
CraftInput.craft = { displayName: "Input" };

function CraftNav({ style, children }: CraftBlockProps) {
  const { connectors: { connect, drag }, selected } = useNode((node) => ({ selected: node.events.selected }));
  return <nav ref={(ref) => { if (ref) connect(drag(ref)); }} style={{ outline: selected ? "2px solid #b8cf66" : undefined, ...toStyle(style) }}>{children}</nav>;
}
CraftNav.craft = { displayName: "Nav" };

function CraftList({ style, children }: CraftBlockProps) {
  const { connectors: { connect, drag }, selected } = useNode((node) => ({ selected: node.events.selected }));
  return <ul ref={(ref) => { if (ref) connect(drag(ref)); }} style={{ outline: selected ? "2px solid #b8cf66" : undefined, ...toStyle(style) }}>{children}</ul>;
}
CraftList.craft = { displayName: "List" };

function CraftListItem({ text, style }: CraftBlockProps) {
  const { connectors: { connect, drag }, selected } = useNode((node) => ({ selected: node.events.selected }));
  return <li ref={(ref) => { if (ref) connect(drag(ref)); }} style={{ outline: selected ? "2px solid #b8cf66" : undefined, ...toStyle(style) }}>{text ?? "Item"}</li>;
}
CraftListItem.craft = { displayName: "ListItem" };

function CraftOpaque({ text, style }: CraftBlockProps) {
  const { connectors: { connect, drag }, selected } = useNode((node) => ({ selected: node.events.selected }));
  return (
    <div
      ref={(ref) => { if (ref) connect(drag(ref)); }}
      data-vb-opaque-locked="true"
      style={{
        padding: "12px",
        border: "1px dashed #b8cf66",
        background: "rgba(184,207,102,0.08)",
        fontSize: "12px",
        outline: selected ? "2px solid #b8cf66" : undefined,
        ...toStyle(style)
      }}
    >
      {text ?? "[Preserved opaque element]"}
    </div>
  );
}
CraftOpaque.craft = { displayName: "Opaque" };

const CRAFT_RESOLVER = {
  Section: CraftSection,
  Container: CraftContainer,
  Heading: CraftHeading,
  Text: CraftText,
  Button: CraftButton,
  Link: CraftLink,
  Image: CraftImage,
  Video: CraftVideo,
  Form: CraftForm,
  Input: CraftInput,
  Nav: CraftNav,
  List: CraftList,
  ListItem: CraftListItem,
  Opaque: CraftOpaque
};

function CraftBridge({
  onSelect,
  onActions
}: {
  onSelect: (id: string) => void;
  onActions: EditorHostProps["onActions"];
}) {
  const { actions, selectedId, connectors } = useEditor((state) => {
    const firstSelected = state.events.selected.values().next().value as string | undefined;
    return { selectedId: firstSelected };
  });

  useEffect(() => {
    if (selectedId) onSelect(selectedId);
  }, [selectedId, onSelect]);

  useEffect(() => {
    onActions({
      undo: () => { if (actions.history) actions.history.undo(); },
      redo: () => { if (actions.history) actions.history.redo(); }
    });
    return () => onActions(null);
  }, [actions, onActions]);

  return (
    <div className="craft-toolbar" aria-label="Craft.js block palette">
      <button type="button" ref={(ref) => { if (ref) connectors.create(ref, <CraftHeading text="New Heading" tagName="h2" />); }}>+ Heading</button>
      <button type="button" ref={(ref) => { if (ref) connectors.create(ref, <CraftText text="New paragraph copy" />); }}>+ Text</button>
      <button type="button" ref={(ref) => { if (ref) connectors.create(ref, <CraftButton text="Call to action" />); }}>+ Button</button>
      <button type="button" ref={(ref) => { if (ref) connectors.create(ref, <CraftSection />); }}>+ Section</button>
    </div>
  );
}

export default function CraftEditorHost({ website, onChange, onSelect, onActions, onReport }: EditorHostProps) {
  const [status, setStatus] = useState("");
  const websiteRef = useRef(website);
  websiteRef.current = website;

  const serializedInitial = useMemo(() => {
    const exported = irToCraftjs(website);
    // Craft.js Frame expects ROOT as root key
    const remapped: Record<string, Record<string, unknown>> = {};
    for (const [id, rawNode] of Object.entries(exported.nodes)) {
      const key = id === exported.rootNodeId ? "ROOT" : id;
      const copy = structuredClone(rawNode) as Record<string, unknown>;
      if (copy.parent === exported.rootNodeId) copy.parent = "ROOT";
      remapped[key] = copy;
    }
    return JSON.stringify(remapped);
  }, [website.projectId, website.activePageId]);

  return (
    <div className="craft-editor-shell" aria-label="Craft.js visual editor">
      {status && <p className="grapes-editor-status" role="status">{status}</p>}
      <Editor
        resolver={CRAFT_RESOLVER}
        onNodesChange={(query) => {
          try {
            const raw = JSON.parse(query.serialize()) as Record<string, unknown>;
            const converted = craftjsToIR(
              { nodes: raw, rootNodeId: "ROOT" },
              websiteRef.current.projectId,
              websiteRef.current
            );
            onChange(converted.website);
            onReport?.(converted.report.warnings, converted.report.lossItems);
            setStatus(converted.report.warnings.join(" "));
          } catch (err) {
            setStatus(err instanceof Error ? err.message : "Craft.js state could not be synchronized to IR");
          }
        }}
      >
        <CraftBridge onSelect={onSelect} onActions={onActions} />
        <div className="craft-canvas-scroll">
          <Frame data={serializedInitial} />
        </div>
      </Editor>
    </div>
  );
}
