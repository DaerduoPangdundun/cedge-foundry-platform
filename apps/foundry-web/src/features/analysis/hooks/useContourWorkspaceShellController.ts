import { useEffect, useRef, useState, type MutableRefObject, type RefObject } from "react";
import type { I18nApi } from "../../../i18n";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import type { ContourEditMode, ContourWorkspaceScope } from "../AnalysisViewModel";

export function useContourWorkspaceShellController({
  analysisStartedAt,
  closeBoardPickerMenusRef,
  closePathMenusRef,
  i18n,
  onNotice,
  resource
}: {
  analysisStartedAt: string;
  closeBoardPickerMenusRef: MutableRefObject<() => void>;
  closePathMenusRef: MutableRefObject<() => void>;
  i18n: I18nApi;
  onNotice: (notice: string | null) => void;
  resource: PlatformProjectResourceRecord;
}) {
  const workspaceScopeRef = useRef<ContourWorkspaceScope>({
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    requestedAt: analysisStartedAt
  });
  const [editMode, setEditMode] = useState<ContourEditMode>("editing");
  const [editModeMenuOpen, setEditModeMenuOpen] = useState(false);
  const canEdit = editMode === "editing";
  const editModeLabel = canEdit
    ? i18n.t("contourAnalysis.editingMode")
    : i18n.t("contourAnalysis.viewingMode");

  workspaceScopeRef.current = {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    requestedAt: analysisStartedAt
  };

  function currentWorkspaceScope(): ContourWorkspaceScope {
    return { ...workspaceScopeRef.current };
  }

  function workspaceScopeMatches(scope: ContourWorkspaceScope): boolean {
    const current = workspaceScopeRef.current;
    return current.projectId === scope.projectId &&
      current.resourceId === scope.resourceId &&
      current.requestedAt === scope.requestedAt;
  }

  function selectEditMode(nextMode: ContourEditMode) {
    setEditMode(nextMode);
    setEditModeMenuOpen(false);
    closePathMenusRef.current();
    if (nextMode === "viewing") {
      closeBoardPickerMenusRef.current();
    }
    onNotice(nextMode === "editing"
      ? i18n.t("contourAnalysis.editingModeNotice")
      : i18n.t("contourAnalysis.viewingModeNotice"));
  }

  return {
    canEdit,
    currentWorkspaceScope,
    editMode,
    editModeLabel,
    editModeMenuOpen,
    selectEditMode,
    setEditMode,
    setEditModeMenuOpen,
    workspaceScopeMatches
  };
}

export function useContourWorkspaceShellEffects({
  analysisResource,
  analysisResourceRef,
  cancelPendingSaveDialogRequests,
  clearBoardInsertTimer,
  clearWorkspaceTimers,
  convertTypesBoardOpen,
  convertTypesBoardRef,
  filterBoardOpen,
  filterBoardRef,
  findReplaceBoardOpen,
  findReplaceBoardRef,
  onNotice,
  resetJoinState,
  resetPathTransientState,
  resource
}: {
  analysisResource: PlatformProjectResourceRecord | null;
  analysisResourceRef: MutableRefObject<PlatformProjectResourceRecord | null>;
  cancelPendingSaveDialogRequests: () => void;
  clearBoardInsertTimer: () => void;
  clearWorkspaceTimers: () => void;
  convertTypesBoardOpen: boolean;
  convertTypesBoardRef: RefObject<HTMLElement | null>;
  filterBoardOpen: boolean;
  filterBoardRef: RefObject<HTMLElement | null>;
  findReplaceBoardOpen: boolean;
  findReplaceBoardRef: RefObject<HTMLElement | null>;
  onNotice: (notice: string | null) => void;
  resetJoinState: () => void;
  resetPathTransientState: () => void;
  resource: PlatformProjectResourceRecord;
}) {
  useEffect(() => {
    return () => {
      cancelPendingSaveDialogRequests();
      clearBoardInsertTimer();
      clearWorkspaceTimers();
    };
  }, [cancelPendingSaveDialogRequests, clearBoardInsertTimer, clearWorkspaceTimers]);

  useEffect(() => {
    analysisResourceRef.current = analysisResource;
  }, [analysisResource, analysisResourceRef]);

  useEffect(() => {
    onNotice(null);
    resetPathTransientState();
    // Persisted join state is owned by the restore controller. Resetting it here
    // runs after restore on mount and hides the saved join board and source.
  }, [resource, resetPathTransientState, onNotice]);

  useEffect(() => {
    if (!findReplaceBoardOpen) return;
    window.setTimeout(() => {
      findReplaceBoardRef.current?.scrollIntoView({ block: "center" });
    }, 50);
  }, [findReplaceBoardOpen, findReplaceBoardRef]);

  useEffect(() => {
    if (!convertTypesBoardOpen) return;
    window.setTimeout(() => {
      convertTypesBoardRef.current?.scrollIntoView({ block: "center" });
    }, 50);
  }, [convertTypesBoardOpen, convertTypesBoardRef]);

  useEffect(() => {
    if (!filterBoardOpen) return;
    window.setTimeout(() => {
      filterBoardRef.current?.scrollIntoView({ block: "center" });
    }, 50);
  }, [filterBoardOpen, filterBoardRef]);
}
