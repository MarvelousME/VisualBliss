"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Puck, type Config, type Data } from "@puckeditor/core";
import "@puckeditor/core/no-external.css";
import { irToPuck, puckToIR, type WebsiteIR } from "@visualbliss/shared";
import type { EditorHostProps } from "./EditorContract";

function toCssReactStyle(styles: unknown): React.CSSProperties {
  if (!styles || typeof styles !== "object") return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(styles as Record<string, unknown>)) {
    if (typeof v !== "string") continue;
    const camel = k.startsWith("--") ? k : k.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
    result[camel] = v;
  }
  return result as React.CSSProperties;
}

function buildPuckConfig(onSelect: (id: string) => void): Config {
  const selectProps = (id: string) => ({
    "data-vb-id": id,
    onClick: (e: React.MouseEvent) => {
      e.stopPropagation();
      onSelect(id);
    }
  });

  return {
    root: {
      fields: {
        title: { type: "text", label: "Page Title" }
      },
      render: ({ children }: { children?: React.ReactNode }) => <div className="vb-puck-root">{children}</div>
    },
    components: {
      Section: {
        fields: {
          text: { type: "text", label: "Text" }
        },
        defaultProps: { text: "" },
        render: ({ id, text, styles, puck }) => (
          <section {...selectProps(String(id))} style={toCssReactStyle(styles)}>
            {text ? <p>{String(text)}</p> : null}
            {puck?.renderDropZone?.({ zone: "children" })}
          </section>
        )
      },
      Container: {
        fields: { text: { type: "text", label: "Text" } },
        defaultProps: { text: "" },
        render: ({ id, text, styles, puck }) => (
          <div {...selectProps(String(id))} style={toCssReactStyle(styles)}>
            {text ? <span>{String(text)}</span> : null}
            {puck?.renderDropZone?.({ zone: "children" })}
          </div>
        )
      },
      Heading: {
        fields: {
          text: { type: "text", label: "Heading text" },
          tagName: {
            type: "select",
            label: "Level",
            options: [
              { label: "H1", value: "h1" },
              { label: "H2", value: "h2" },
              { label: "H3", value: "h3" }
            ]
          }
        },
        defaultProps: { text: "Heading", tagName: "h2" },
        render: ({ id, text, tagName, styles }) => {
          const level = tagName === "h1" || tagName === "h3" ? tagName : "h2";
          if (level === "h1") return <h1 {...selectProps(String(id))} style={toCssReactStyle(styles)}>{String(text ?? "")}</h1>;
          if (level === "h3") return <h3 {...selectProps(String(id))} style={toCssReactStyle(styles)}>{String(text ?? "")}</h3>;
          return <h2 {...selectProps(String(id))} style={toCssReactStyle(styles)}>{String(text ?? "")}</h2>;
        }
      },
      Text: {
        fields: { text: { type: "textarea", label: "Copy" } },
        defaultProps: { text: "Body copy" },
        render: ({ id, text, styles }) => (
          <p {...selectProps(String(id))} style={toCssReactStyle(styles)}>{String(text ?? "")}</p>
        )
      },
      Button: {
        fields: {
          text: { type: "text", label: "Label" },
          href: { type: "text", label: "Link URL" }
        },
        defaultProps: { text: "Click me", href: "#" },
        render: ({ id, text, styles }) => (
          <button type="button" {...selectProps(String(id))} style={toCssReactStyle(styles)}>{String(text ?? "Button")}</button>
        )
      },
      Link: {
        fields: {
          text: { type: "text", label: "Link text" },
          href: { type: "text", label: "Href" }
        },
        defaultProps: { text: "Learn more", href: "#" },
        render: ({ id, text, href, styles }) => (
          <a {...selectProps(String(id))} href={String(href ?? "#")} onClick={(e) => { e.preventDefault(); e.stopPropagation(); onSelect(String(id)); }} style={toCssReactStyle(styles)}>
            {String(text ?? "Link")}
          </a>
        )
      },
      Image: {
        fields: {
          src: { type: "text", label: "Image URL" },
          alt: { type: "text", label: "Alt text" }
        },
        defaultProps: { src: "", alt: "Image" },
        render: ({ id, src, alt, styles }) => (
          src
            ? <img {...selectProps(String(id))} src={String(src)} alt={String(alt ?? "")} style={toCssReactStyle(styles)} />
            : <div {...selectProps(String(id))} style={{ padding: "24px", border: "1px dashed #888", ...toCssReactStyle(styles) }}>Image: {String(alt ?? "No source")}</div>
        )
      },
      Video: {
        fields: { src: { type: "text", label: "Video URL" } },
        defaultProps: { src: "" },
        render: ({ id, src, styles }) => (
          <video {...selectProps(String(id))} src={String(src ?? "")} controls style={toCssReactStyle(styles)} />
        )
      },
      Form: {
        fields: { action: { type: "text", label: "Action" } },
        defaultProps: { action: "" },
        render: ({ id, styles, puck }) => (
          <form {...selectProps(String(id))} onSubmit={(e) => e.preventDefault()} style={toCssReactStyle(styles)}>
            {puck?.renderDropZone?.({ zone: "children" })}
          </form>
        )
      },
      Input: {
        fields: { placeholder: { type: "text", label: "Placeholder" } },
        defaultProps: { placeholder: "Enter value..." },
        render: ({ id, placeholder, styles }) => (
          <input {...selectProps(String(id))} placeholder={String(placeholder ?? "")} style={toCssReactStyle(styles)} readOnly />
        )
      },
      Nav: {
        fields: {},
        defaultProps: {},
        render: ({ id, styles, puck }) => (
          <nav {...selectProps(String(id))} style={toCssReactStyle(styles)}>
            {puck?.renderDropZone?.({ zone: "children" })}
          </nav>
        )
      },
      List: {
        fields: {},
        defaultProps: {},
        render: ({ id, styles, puck }) => (
          <ul {...selectProps(String(id))} style={toCssReactStyle(styles)}>
            {puck?.renderDropZone?.({ zone: "children" })}
          </ul>
        )
      },
      ListItem: {
        fields: { text: { type: "text", label: "Item text" } },
        defaultProps: { text: "List item" },
        render: ({ id, text, styles }) => (
          <li {...selectProps(String(id))} style={toCssReactStyle(styles)}>{String(text ?? "")}</li>
        )
      },
      Opaque: {
        fields: { text: { type: "text", label: "Preserved label" } },
        defaultProps: { text: "[Preserved opaque element]" },
        render: ({ id, text, styles }) => (
          <div
            {...selectProps(String(id))}
            data-vb-opaque-locked="true"
            style={{
              padding: "12px",
              border: "1px dashed #b8cf66",
              background: "rgba(184,207,102,0.08)",
              fontSize: "12px",
              ...toCssReactStyle(styles)
            }}
          >
            {String(text ?? "[Preserved opaque element]")}
          </div>
        )
      }
    }
  };
}

function flattenPuckData(website: WebsiteIR): Data {
  const exported = irToPuck(website);
  const zones: Record<string, Array<{ type: string; props: Record<string, unknown> }>> = {};

  function extractZoneItems(
    items: Array<Record<string, unknown>>
  ): Array<{ type: string; props: Record<string, unknown> }> {
    return items.map((item) => {
      const props = (item.props as Record<string, unknown>) ?? {};
      const id = String(props.id ?? `puck-${Math.random().toString(36).slice(2, 8)}`);
      const children = Array.isArray(item.content) ? (item.content as Array<Record<string, unknown>>) : [];
      if (children.length > 0) {
        zones[`${id}:children`] = extractZoneItems(children);
      }
      return {
        type: String(item.type ?? "Container"),
        props: { ...props, id }
      };
    });
  }

  return {
    root: { props: exported.root.props },
    content: extractZoneItems(exported.content),
    zones
  };
}

function unflattenPuckData(data: Data): Record<string, unknown> {
  const zones = data.zones ?? {};

  function rebuild(items: Array<{ type: string; props: Record<string, unknown> }>): Array<Record<string, unknown>> {
    return items.map((item) => {
      const id = String(item.props?.id ?? "");
      const zoneChildren = id && Array.isArray(zones[`${id}:children`])
        ? rebuild(zones[`${id}:children`] as Array<{ type: string; props: Record<string, unknown> }>)
        : [];
      return {
        type: item.type,
        props: item.props,
        content: zoneChildren
      };
    });
  }

  return {
    title: typeof data.root?.props?.title === "string" ? data.root.props.title : undefined,
    rootProps: data.root?.props ?? {},
    content: rebuild((data.content ?? []) as Array<{ type: string; props: Record<string, unknown> }>)
  };
}

export default function PuckEditorHost({ website, onChange, onSelect, onActions, onReport }: EditorHostProps) {
  const [status, setStatus] = useState("");
  const websiteRef = useRef(website);
  websiteRef.current = website;

  const initialData = useMemo(() => flattenPuckData(website), [website.projectId, website.activePageId]);
  const config = useMemo(() => buildPuckConfig(onSelect), [onSelect]);

  useEffect(() => {
    onActions(null);
    return () => onActions(null);
  }, [onActions]);

  function handleChange(nextData: Data) {
    try {
      const hierarchical = unflattenPuckData(nextData);
      const converted = puckToIR(hierarchical, websiteRef.current.projectId, websiteRef.current);
      onChange(converted.website);
      onReport?.(converted.report.warnings, converted.report.lossItems);
      setStatus(converted.report.warnings.join(" "));
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Puck changes could not be synchronized to IR");
    }
  }

  return (
    <div className="puck-editor-shell" aria-label="Puck visual editor">
      {status && <p className="grapes-editor-status" role="status">{status}</p>}
      <Puck
        config={config}
        data={initialData}
        iframe={{ enabled: false }}
        onChange={handleChange}
        onPublish={handleChange}
        overrides={{
          headerActions: () => <span className="engine-badge">Puck IR Sync</span>
        }}
      />
    </div>
  );
}
