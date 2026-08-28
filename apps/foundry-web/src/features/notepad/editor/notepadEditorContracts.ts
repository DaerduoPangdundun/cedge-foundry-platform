import type { ReactNode } from "react";
import type { NotepadPageRegion } from "#shared/notepad";
import type { NotepadDocumentPatch } from "../model/notepadModel";
import type { NotepadDocument } from "../model/notepadProjectResources";
import type { NotepadCollaborationUser } from "../runtime/useNotepadYjsSession";
import type { NotepadDocumentCommandPort } from "./notepadDocumentCommandPort";

export interface NotepadEditorContextSnapshot {
  revision: {
    editorSchemaVersion: number;
    collaborationProtocolVersion: number;
    yjsStateVector: string;
    capturedAt: string;
  };
  selection: {
    yjsField: string;
    sectionId: string;
    from: number;
    to: number;
    nodeIds: string[];
    selectedText: string;
    truncated: boolean;
  };
  cursor: {
    atTextblockEnd: boolean;
    isComposing: boolean;
    nodeId: string | null;
    nodeType: string | null;
    textOffset: number | null;
  };
  selectionReplacements?: Array<{
    nodeId: string;
    fromOffset: number;
    toOffset: number;
    fromAffinity?: "after";
    toAffinity?: "after";
  }>;
  selectionPolishUnavailableReason?: "structured-inline-content";
  nearbyText: string;
  targetNodes: Array<{ nodeId: string; text: string; truncated: boolean }>;
  outline: Array<{ nodeId: string; level: 1 | 2 | 3; title: string }>;
}

export interface NotepadAiInlineSuggestionPort {
  show(input: {
    id: string;
    keyboardHint: string;
    text: string;
    expectedPosition: number;
    onAccept: () => void;
    onDismiss: () => void;
  }): boolean;
  clear(): void;
}

export interface NotepadEditorProps {
  activeDocument: NotepadDocument;
  bottomAccessory?: ReactNode;
  collaborationUser: NotepadCollaborationUser;
  notice: string | null;
  onBack: () => void;
  onAiInlineSuggestionPortChange?: (port: NotepadAiInlineSuggestionPort | null) => void;
  onContextChange?: (context: NotepadEditorContextSnapshot | null) => void;
  onCommandPortChange?: (port: NotepadDocumentCommandPort | null) => void;
  onUpdateDocument: (patch: NotepadDocumentPatch) => void;
}

export type NotepadRibbonTab =
  | "file"
  | "home"
  | "insert"
  | "design"
  | "layout"
  | "references"
  | "review"
  | "view";

export type NotepadViewMode = "page" | "web";
export type NotepadReferencePanel = "crossReference" | "note" | "caption" | "citation";

export type NotepadPageRegionRibbonTarget = {
  region: NotepadPageRegion;
  focusMode: "editor" | "pageNumber";
};
