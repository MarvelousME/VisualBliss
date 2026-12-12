import {
  findNodeById,
  getActivePage,
  type IRPatchOperation,
  type WebsiteIR,
  type WebsiteNode
} from "@visualbliss/shared";

export const VB_DND_MIME = "application/x-visualbliss-dnd";

export type VisualBlissDragPayload =
  | { kind: "node"; nodeId: string }
  | { kind: "palette"; tool: string }
  | { kind: "ui-control"; libraryId: string; controlId: string }
  | { kind: "layout"; layoutId: string }
  | { kind: "transition"; transitionId: string }
  | { kind: "library-entry"; entryId: string };

export type DropPlacement = "before" | "inside" | "after";

export interface ExternalDropLocation {
  targetNodeId: string;
  placement: DropPlacement;
  parentId: string;
  index: number;
}

declare global {
  interface Window {
    __vbActiveDragPayload?: VisualBlissDragPayload | null;
  }
}

export function setActiveDragPayload(payload: VisualBlissDragPayload | null): void {
  if (typeof window !== "undefined") {
    window.__vbActiveDragPayload = payload;
  }
}

export function writeDragPayload(dt: DataTransfer | null, payload: VisualBlissDragPayload): void {
  setActiveDragPayload(payload);
  if (!dt) return;
  try {
    dt.effectAllowed = payload.kind === "node" ? "move" : "copyMove";
    dt.setData(VB_DND_MIME, JSON.stringify(payload));
    dt.setData("text/plain", JSON.stringify(payload));
  } catch {
    // ignore restricted DataTransfer environments
  }
}

export function readDragPayload(dt: DataTransfer | null): VisualBlissDragPayload | null {
  if (dt) {
    const raw = dt.getData(VB_DND_MIME) || dt.getData("text/plain");
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as VisualBlissDragPayload;
        if (parsed && typeof parsed === "object" && typeof parsed.kind === "string") {
          return parsed;
        }
      } catch {
        // plain tool name fallback (e.g. "Heading", "Button")
        if (raw.trim().length > 0 && raw.trim().length < 40) {
          return { kind: "palette", tool: raw.trim() };
        }
      }
    }
  }
  if (typeof window !== "undefined" && window.__vbActiveDragPayload) {
    return window.__vbActiveDragPayload;
  }
  return null;
}

export function findParentAndIndex(
  root: WebsiteNode,
  targetId: string
): { parent: WebsiteNode; index: number } | null {
  for (let i = 0; i < root.children.length; i++) {
    const child = root.children[i];
    if (child.id === targetId) return { parent: root, index: i };
    const deeper = findParentAndIndex(child, targetId);
    if (deeper) return deeper;
  }
  return null;
}

export function isDescendantNode(root: WebsiteNode, ancestorId: string, candidateId: string): boolean {
  if (ancestorId === candidateId) return true;
  const ancestor = findNodeById(root, ancestorId);
  if (!ancestor) return false;
  return Boolean(findNodeById(ancestor, candidateId));
}

const CONTAINER_TYPES = new Set([
  "root",
  "section",
  "container",
  "nav",
  "header",
  "footer",
  "form",
  "list",
  "card",
  "grid"
]);

export function canAcceptChildren(node: WebsiteNode | null): boolean {
  if (!node) return false;
  if (CONTAINER_TYPES.has(node.type)) return true;
  const tag = (node.tagName || "").toLowerCase();
  return ["div", "section", "main", "header", "footer", "nav", "article", "aside", "form", "ul", "ol"].includes(tag);
}

export function computeDropLocation(
  root: WebsiteNode,
  targetNodeId: string,
  placement: DropPlacement
): ExternalDropLocation {
  const targetNode = findNodeById(root, targetNodeId);
  if (!targetNode || targetNode.id === root.id) {
    return {
      targetNodeId: root.id,
      placement: "inside",
      parentId: root.id,
      index: root.children.length
    };
  }
  if (placement === "inside" && canAcceptChildren(targetNode)) {
    return {
      targetNodeId: targetNode.id,
      placement: "inside",
      parentId: targetNode.id,
      index: targetNode.children.length
    };
  }
  const rel = findParentAndIndex(root, targetNode.id);
  if (!rel) {
    return {
      targetNodeId: root.id,
      placement: "inside",
      parentId: root.id,
      index: root.children.length
    };
  }
  const index = placement === "before" ? rel.index : rel.index + 1;
  return {
    targetNodeId: targetNode.id,
    placement,
    parentId: rel.parent.id,
    index
  };
}

function clearDropIndicators(doc: Document): void {
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>("[data-vb-drop-hint]"))) {
    el.removeAttribute("data-vb-drop-hint");
    el.style.boxShadow = "";
    el.style.backgroundColor = el.dataset.vbPrevBg ?? "";
    delete el.dataset.vbPrevBg;
  }
}

function showDropIndicator(el: HTMLElement, placement: DropPlacement): void {
  el.setAttribute("data-vb-drop-hint", placement);
  if (placement === "before") {
    el.style.boxShadow = "inset 0 4px 0 0 #b8cf66";
  } else if (placement === "after") {
    el.style.boxShadow = "inset 0 -4px 0 0 #b8cf66";
  } else {
    if (el.dataset.vbPrevBg === undefined) el.dataset.vbPrevBg = el.style.backgroundColor;
    el.style.boxShadow = "inset 0 0 0 2px #b8cf66";
    el.style.backgroundColor = "rgba(184, 207, 102, 0.14)";
  }
}

export function attachIframeDragAndDrop(
  doc: Document,
  options: {
    website: WebsiteIR;
    selectedNodeId: string;
    onSelect: (nodeId: string) => void;
    onPatch: (op: IRPatchOperation) => void;
    onDropExternal?: (payload: VisualBlissDragPayload, location: ExternalDropLocation) => void;
  }
): void {
  const activePage = getActivePage(options.website);
  const rootId = activePage.root.id;

  // Mark every non-root canonical element as draggable
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>("[data-vb-id]"))) {
    const id = el.getAttribute("data-vb-id") ?? "";
    if (!id) continue;
    if (id !== rootId) {
      el.setAttribute("draggable", "true");
      el.setAttribute("data-vb-draggable", "true");
      el.style.cursor = "grab";
    }
    el.style.outline = id === options.selectedNodeId ? "2px solid #b8cf66" : "";
    el.style.outlineOffset = id === options.selectedNodeId ? "2px" : "";
  }

  let currentHintEl: HTMLElement | null = null;
  let currentPlacement: DropPlacement = "inside";

  doc.ondragstart = (event) => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-vb-id]");
    if (!target) return;
    const nodeId = target.getAttribute("data-vb-id");
    if (!nodeId || nodeId === rootId) {
      event.preventDefault();
      return;
    }
    target.style.opacity = "0.55";
    writeDragPayload(event.dataTransfer, { kind: "node", nodeId });
    options.onSelect(nodeId);
  };

  doc.ondragend = (event) => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-vb-id]");
    if (target) target.style.opacity = "";
    clearDropIndicators(doc);
    setActiveDragPayload(null);
  };

  doc.ondragover = (event) => {
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "move";
    }
    const target =
      (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-vb-id]") ??
      doc.querySelector<HTMLElement>(`[data-vb-id="${rootId}"]`);
    if (!target) return;

    const targetId = target.getAttribute("data-vb-id") ?? rootId;
    const targetNode = findNodeById(activePage.root, targetId);
    const rect = target.getBoundingClientRect();
    const relY = rect.height > 0 ? (event.clientY - rect.top) / rect.height : 0.5;

    let placement: DropPlacement;
    if (targetId === rootId) {
      placement = "inside";
    } else if (relY < 0.28) {
      placement = "before";
    } else if (relY > 0.72) {
      placement = "after";
    } else {
      placement = canAcceptChildren(targetNode ?? null) ? "inside" : relY < 0.5 ? "before" : "after";
    }

    if (currentHintEl !== target || currentPlacement !== placement) {
      clearDropIndicators(doc);
      showDropIndicator(target, placement);
      currentHintEl = target;
      currentPlacement = placement;
    }
  };

  doc.ondragleave = (event) => {
    if (event.target === doc.documentElement || event.target === doc.body) {
      clearDropIndicators(doc);
      currentHintEl = null;
    }
  };

  doc.ondrop = (event) => {
    event.preventDefault();
    const payload = readDragPayload(event.dataTransfer);
    const target =
      (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-vb-id]") ??
      currentHintEl ??
      doc.querySelector<HTMLElement>(`[data-vb-id="${rootId}"]`);
    const placement = currentPlacement;
    clearDropIndicators(doc);
    setActiveDragPayload(null);
    currentHintEl = null;

    if (!payload || !target) return;
    const targetId = target.getAttribute("data-vb-id") ?? rootId;
    const location = computeDropLocation(activePage.root, targetId, placement);

    if (payload.kind === "node") {
      if (payload.nodeId === location.parentId || isDescendantNode(activePage.root, payload.nodeId, location.parentId)) {
        return;
      }
      if (payload.nodeId === targetId) return;
      options.onPatch({
        op: "moveNode",
        pageId: options.website.activePageId,
        nodeId: payload.nodeId,
        newParentId: location.parentId,
        index: location.index
      });
      options.onSelect(payload.nodeId);
      return;
    }

    options.onDropExternal?.(payload, location);
  };
}
