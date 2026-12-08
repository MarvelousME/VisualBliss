"use client";

import { useMemo, useState } from "react";
import {
  collectAllNodes,
  findNodeById,
  getActivePage,
  type BreakpointKey,
  type IRPatchOperation,
  type NodeInteraction,
  type WebsiteIR,
  type WebsiteNode
} from "@visualbliss/shared";

interface VisualInspectorProps {
  website: WebsiteIR;
  selectedNodeId: string;
  onSelect(nodeId: string): void;
  onPatch(operation: IRPatchOperation): void;
  onClose(): void;
}

type InspectorTab = "content" | "style" | "a11y" | "interactions";

function flattenNodesWithDepth(node: WebsiteNode, depth = 0): Array<{ node: WebsiteNode; depth: number }> {
  const rows: Array<{ node: WebsiteNode; depth: number }> = [{ node, depth }];
  for (const child of node.children) {
    rows.push(...flattenNodesWithDepth(child, depth + 1));
  }
  return rows;
}

export default function VisualInspector({
  website,
  selectedNodeId,
  onSelect,
  onPatch,
  onClose
}: VisualInspectorProps) {
  const [tab, setTab] = useState<InspectorTab>("content");
  const [breakpoint, setBreakpoint] = useState<BreakpointKey>("base");
  const [newEvent, setNewEvent] = useState<NodeInteraction["event"]>("click");
  const [newAction, setNewAction] = useState<NodeInteraction["action"]>("scrollTo");
  const [newTarget, setNewTarget] = useState("");

  const activePage = getActivePage(website);
  const allNodes = useMemo(() => flattenNodesWithDepth(activePage.root), [activePage]);
  const selectedNode = findNodeById(activePage.root, selectedNodeId) ?? activePage.root;

  const activeStyles = (selectedNode.styles[breakpoint] ?? {}) as Record<string, string>;
  const effectiveStyle = (prop: string): string => {
    const camel = prop.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
    return activeStyles[prop] ?? activeStyles[camel] ?? "";
  };

  function patchStyle(property: string, value: string) {
    onPatch({
      op: "updateNodeStyles",
      pageId: activePage.id,
      nodeId: selectedNode.id,
      breakpoint,
      styles: { [property]: value },
      merge: true
    });
  }

  function patchProp(key: string, value: unknown) {
    onPatch({
      op: "updateNodeProps",
      pageId: activePage.id,
      nodeId: selectedNode.id,
      props: { [key]: value },
      merge: true
    });
  }

  function patchA11y(updates: Record<string, string | number | undefined>) {
    onPatch({
      op: "updateNodeAccessibility",
      pageId: activePage.id,
      nodeId: selectedNode.id,
      accessibility: updates
    });
  }

  function handleAddInteraction() {
    const id = `int-${selectedNode.id}-${Date.now().toString(36)}`;
    const interaction: NodeInteraction = {
      id,
      event: newEvent,
      action: newAction,
      ...(newAction === "navigate" ? { href: newTarget || "/" } : {}),
      ...(newAction === "scrollTo" || newAction === "toggleVisibility" || newAction === "toggleClass"
        ? { targetId: newTarget || activePage.root.id }
        : {}),
      ...(newAction === "triggerTimeline" && website.motion.timelines[0]
        ? { timelineId: newTarget || website.motion.timelines[0].id }
        : {})
    };
    onPatch({
      op: "upsertNodeInteraction",
      pageId: activePage.id,
      nodeId: selectedNode.id,
      interaction
    });
    setNewTarget("");
  }

  const colorTokens = website.tokens.filter((t) => t.category === "color");
  const allPageNodeIds = collectAllNodes(activePage.root).map((n) => n.id);

  return (
    <div className="visual-inspector" aria-label="Advanced Visual Inspector">
      <div className="inspector-header">
        <strong>Inspector</strong>
        <button type="button" onClick={onClose} aria-label="Toggle inspector">×</button>
      </div>

      <label>
        SELECT ELEMENT
        <select
          aria-label="Select element"
          value={selectedNode.id}
          onChange={(e) => onSelect(e.target.value)}
        >
          {allNodes.map(({ node, depth }) => (
            <option key={node.id} value={node.id}>
              {`${"— ".repeat(Math.min(depth, 5))}${node.name || node.type} (#${node.id})`}
            </option>
          ))}
        </select>
      </label>

      <div className="inspector-tabs" role="tablist" aria-label="Inspector sections">
        {(
          [
            ["content", "Content"],
            ["style", "Design"],
            ["a11y", "A11y"],
            ["interactions", "Events"]
          ] as Array<[InspectorTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? "active" : ""}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "content" && (
        <div className="inspector-section" role="tabpanel" aria-label="Content properties">
          <label>
            TEXT CONTENT
            <textarea
              aria-label="Selected text content"
              value={String(selectedNode.props.text ?? "")}
              onChange={(e) => patchProp("text", e.target.value)}
              rows={4}
            />
          </label>
          {(selectedNode.type === "link" || selectedNode.type === "button") && (
            <label>
              LINK HREF
              <input
                aria-label="Link href"
                value={String(selectedNode.props.href ?? "")}
                placeholder="/about or https://..."
                onChange={(e) => patchProp("href", e.target.value)}
              />
            </label>
          )}
          {(selectedNode.type === "image" || selectedNode.type === "video") && (
            <>
              <label>
                MEDIA SOURCE URL
                <input
                  aria-label="Media source URL"
                  value={String(selectedNode.props.src ?? "")}
                  placeholder="/api/assets/..."
                  onChange={(e) => patchProp("src", e.target.value)}
                />
              </label>
              <label>
                ALT TEXT
                <input
                  aria-label="Image alt text"
                  value={String(selectedNode.props.alt ?? "")}
                  onChange={(e) => patchProp("alt", e.target.value)}
                />
              </label>
            </>
          )}
        </div>
      )}

      {tab === "style" && (
        <div className="inspector-section" role="tabpanel" aria-label="Design and responsive properties">
          <div className="breakpoint-bar" role="group" aria-label="Responsive breakpoint scope">
            {(["base", "desktop", "tablet", "mobile"] as BreakpointKey[]).map((bp) => (
              <button
                key={bp}
                type="button"
                aria-pressed={breakpoint === bp}
                className={breakpoint === bp ? "active" : ""}
                onClick={() => setBreakpoint(bp)}
              >
                {bp}
              </button>
            ))}
          </div>

          <label>
            DISPLAY
            <select aria-label="Display" value={effectiveStyle("display")} onChange={(e) => patchStyle("display", e.target.value)}>
              <option value="">Inherit</option>
              <option value="block">block</option>
              <option value="flex">flex</option>
              <option value="grid">grid</option>
              <option value="inline-block">inline-block</option>
              <option value="none">none</option>
            </select>
          </label>

          <label>
            LAYOUT (GRID / FLEX GAP)
            <div className="quad">
              <input aria-label="Grid columns" placeholder="grid cols" value={effectiveStyle("grid-template-columns")} onChange={(e) => patchStyle("grid-template-columns", e.target.value)} />
              <input aria-label="Gap" placeholder="gap (16px)" value={effectiveStyle("gap")} onChange={(e) => patchStyle("gap", e.target.value)} />
            </div>
          </label>

          <label>
            TYPOGRAPHY
            <div className="quad">
              <input aria-label="Font size" placeholder="font-size" value={effectiveStyle("font-size")} onChange={(e) => patchStyle("font-size", e.target.value)} />
              <input aria-label="Font weight" placeholder="weight (600)" value={effectiveStyle("font-weight")} onChange={(e) => patchStyle("font-weight", e.target.value)} />
              <input aria-label="Line height" placeholder="line-height" value={effectiveStyle("line-height")} onChange={(e) => patchStyle("line-height", e.target.value)} />
              <select aria-label="Text align" value={effectiveStyle("text-align")} onChange={(e) => patchStyle("text-align", e.target.value)}>
                <option value="">align</option>
                <option value="left">left</option>
                <option value="center">center</option>
                <option value="right">right</option>
              </select>
            </div>
          </label>

          <label>
            SPACING & RADIUS
            <div className="quad">
              <input aria-label="Padding" placeholder="padding" value={effectiveStyle("padding")} onChange={(e) => patchStyle("padding", e.target.value)} />
              <input aria-label="Margin" placeholder="margin" value={effectiveStyle("margin")} onChange={(e) => patchStyle("margin", e.target.value)} />
              <input aria-label="Border radius" placeholder="radius" value={effectiveStyle("border-radius")} onChange={(e) => patchStyle("border-radius", e.target.value)} />
              <input aria-label="Max width" placeholder="max-width" value={effectiveStyle("max-width")} onChange={(e) => patchStyle("max-width", e.target.value)} />
            </div>
          </label>

          <label>
            COLORS
            <div className="quad">
              <input aria-label="Text color" placeholder="color (#18201b)" value={effectiveStyle("color")} onChange={(e) => patchStyle("color", e.target.value)} />
              <input aria-label="Background color" placeholder="background" value={effectiveStyle("background-color") || effectiveStyle("background")} onChange={(e) => patchStyle("background-color", e.target.value)} />
            </div>
            {colorTokens.length > 0 && (
              <div className="token-swatches" aria-label="Design token colors">
                {colorTokens.map((tok) => (
                  <button
                    key={tok.name}
                    type="button"
                    title={`Apply ${tok.name} (${tok.value})`}
                    style={{ background: tok.value }}
                    onClick={() => patchStyle("color", tok.value)}
                  />
                ))}
              </div>
            )}
          </label>
        </div>
      )}

      {tab === "a11y" && (
        <div className="inspector-section" role="tabpanel" aria-label="Accessibility properties">
          <label>
            ARIA LABEL
            <input
              aria-label="ARIA label"
              value={selectedNode.accessibility?.ariaLabel ?? ""}
              onChange={(e) => patchA11y({ ariaLabel: e.target.value || undefined })}
            />
          </label>
          <label>
            ARIA ROLE
            <input
              aria-label="ARIA role"
              value={selectedNode.accessibility?.role ?? ""}
              placeholder="region, navigation, banner..."
              onChange={(e) => patchA11y({ role: e.target.value || undefined })}
            />
          </label>
          <label>
            LANDMARK
            <input
              aria-label="Landmark"
              value={selectedNode.accessibility?.landmark ?? ""}
              onChange={(e) => patchA11y({ landmark: e.target.value || undefined })}
            />
          </label>
          <label>
            TAB INDEX
            <input
              aria-label="Tab index"
              type="number"
              min={-1}
              max={32767}
              value={selectedNode.accessibility?.tabIndex ?? ""}
              onChange={(e) => patchA11y({ tabIndex: e.target.value === "" ? undefined : Number(e.target.value) })}
            />
          </label>
        </div>
      )}

      {tab === "interactions" && (
        <div className="inspector-section" role="tabpanel" aria-label="Node interactions">
          <div className="interaction-list">
            {(selectedNode.interactions ?? []).map((item) => (
              <div key={item.id} className="interaction-chip">
                <span>{item.event} → {item.action} {item.targetId || item.href || item.timelineId || ""}</span>
                <button
                  type="button"
                  aria-label={`Remove interaction ${item.id}`}
                  onClick={() => onPatch({ op: "removeNodeInteraction", pageId: activePage.id, nodeId: selectedNode.id, interactionId: item.id })}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <label>
            ADD INTERACTION
            <select aria-label="Interaction event" value={newEvent} onChange={(e) => setNewEvent(e.target.value as NodeInteraction["event"])}>
              <option value="click">on click</option>
              <option value="hover">on hover</option>
              <option value="focus">on focus</option>
              <option value="submit">on submit</option>
              <option value="toggle">on toggle</option>
            </select>
            <select aria-label="Interaction action" value={newAction} onChange={(e) => setNewAction(e.target.value as NodeInteraction["action"])}>
              <option value="scrollTo">Scroll to node</option>
              <option value="navigate">Navigate URL</option>
              <option value="toggleVisibility">Toggle visibility</option>
              <option value="toggleClass">Toggle class</option>
              <option value="triggerTimeline">Trigger timeline</option>
            </select>
            <input
              aria-label="Interaction target"
              placeholder={newAction === "navigate" ? "/about" : `Target ID (e.g. ${allPageNodeIds[0] ?? "hero"})`}
              value={newTarget}
              onChange={(e) => setNewTarget(e.target.value)}
            />
            <button type="button" onClick={handleAddInteraction}>Add interaction</button>
          </label>
        </div>
      )}

      <p className="source-map">
        Source: {selectedNode.source?.engine ?? "visualbliss"} / {selectedNode.source?.sourceId ?? selectedNode.id}
        {selectedNode.source?.originMode ? ` (${selectedNode.source.originMode})` : ""}
      </p>
    </div>
  );
}
