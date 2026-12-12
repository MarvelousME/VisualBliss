import type { EngineName, IRPatchOperation, LossReportItem, WebsiteIR } from "@visualbliss/shared";
import type { ExternalDropLocation, VisualBlissDragPayload } from "./canvas-dnd";

export type StudioEditorMode = "preview" | EngineName;

export interface EditorActions {
  undo(): void;
  redo(): void;
}

export interface EditorHostProps {
  website: WebsiteIR;
  selectedNodeId: string;
  viewport: "desktop" | "tablet" | "mobile";
  onChange(website: WebsiteIR): void;
  onPatch(operation: IRPatchOperation): void;
  onSelect(nodeId: string): void;
  onActions(actions: EditorActions | null): void;
  onDropExternal?(payload: VisualBlissDragPayload, location: ExternalDropLocation): void;
  onReport?(warnings: string[], lossItems: LossReportItem[]): void;
}
