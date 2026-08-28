import { useEffect, useState } from "react";
import type {
  NotepadPageRegionRibbonTarget,
  NotepadReferencePanel,
  NotepadRibbonTab,
  NotepadViewMode
} from "./notepadEditorContracts";

export type NotepadNavigationSearchTarget = {
  target: "find" | "replace";
  request: number;
} | null;

/**
 * Owns presentation state that is independent from ProseMirror and Yjs.
 *
 * View preferences survive document switches, while panels that point at
 * document-local selections and records are closed when the document changes.
 */
export function useNotepadEditorWorkspaceState(documentId: string) {
  const [ribbonTab, setRibbonTab] = useState<NotepadRibbonTab>("home");
  const [showFormattingMarks, setShowFormattingMarks] = useState(false);
  const [showRuler, setShowRuler] = useState(false);
  const [viewMode, setViewMode] = useState<NotepadViewMode>("page");
  const [zoom, setZoom] = useState(100);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [navigationSearchFocus, setNavigationSearchFocus] =
    useState<NotepadNavigationSearchTarget>(null);
  const [activeReferencePanel, setActiveReferencePanel] =
    useState<NotepadReferencePanel | null>(null);
  const [referencePanelFocusRequest, setReferencePanelFocusRequest] = useState(0);
  const [activePageRegionTarget, setActivePageRegionTarget] =
    useState<NotepadPageRegionRibbonTarget | null>(null);
  const [pageRegionFocusRequest, setPageRegionFocusRequest] = useState(0);
  const [reviewOpen, setReviewOpen] = useState(false);

  useEffect(() => {
    setNavigationOpen(false);
    setNavigationSearchFocus(null);
    setActiveReferencePanel(null);
    setReferencePanelFocusRequest(0);
    setActivePageRegionTarget(null);
    setPageRegionFocusRequest(0);
    setReviewOpen(false);
  }, [documentId]);

  useEffect(() => {
    if (ribbonTab !== "insert") setActivePageRegionTarget(null);
  }, [ribbonTab]);

  return {
    ribbonTab,
    setRibbonTab,
    showFormattingMarks,
    setShowFormattingMarks,
    showRuler,
    setShowRuler,
    viewMode,
    setViewMode,
    zoom,
    setZoom,
    navigationOpen,
    setNavigationOpen,
    navigationSearchFocus,
    setNavigationSearchFocus,
    activeReferencePanel,
    setActiveReferencePanel,
    referencePanelFocusRequest,
    setReferencePanelFocusRequest,
    activePageRegionTarget,
    setActivePageRegionTarget,
    pageRegionFocusRequest,
    setPageRegionFocusRequest,
    reviewOpen,
    setReviewOpen
  };
}

export type NotepadEditorWorkspaceState = ReturnType<typeof useNotepadEditorWorkspaceState>;
