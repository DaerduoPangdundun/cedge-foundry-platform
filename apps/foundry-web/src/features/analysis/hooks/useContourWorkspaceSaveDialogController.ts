import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { I18nApi } from "../../../i18n";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import { contourAnalysisTitle } from "../ContourAnalysisModel";
import { loadAnalysisProjectResources } from "../services/analysisService";

export function useContourWorkspaceSaveDialogController({
  analysisResource,
  analysisStartedAt,
  canEdit,
  i18n,
  isNotionalContourDemo,
  notionalTargetName,
  notionalSuggestionResources,
  onNotice,
  workspaceScopeMatches
}: {
  analysisResource: PlatformProjectResourceRecord | null;
  analysisStartedAt: string;
  canEdit: boolean;
  i18n: I18nApi;
  isNotionalContourDemo: boolean;
  notionalTargetName: string;
  notionalSuggestionResources: PlatformProjectResourceRecord[];
  onNotice: (notice: string | null) => void;
  workspaceScopeMatches: (scope: { projectId: string; resourceId: string; requestedAt: string }) => boolean;
}) {
  const saveInputRef = useRef<HTMLInputElement>(null!);
  const saveDialogAbortRef = useRef<AbortController | null>(null);
  const saveDialogRequestRef = useRef(0);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveName, setSaveName] = useState(() => analysisResource?.name ?? contourAnalysisTitle(analysisStartedAt));
  const [saveResources, setSaveResources] = useState<PlatformProjectResourceRecord[]>([]);
  const [saveLocationLoading, setSaveLocationLoading] = useState(false);
  const [saveNameEdited, setSaveNameEdited] = useState(false);
  const [saveNameFocused, setSaveNameFocused] = useState(false);
  const [saving, setSaving] = useState(false);

  const saveNameTrimmed = saveName.trim();
  const normalizedSaveName = saveNameTrimmed.toLowerCase();
  const saveSuggestionResources = useMemo(
    () => isNotionalContourDemo ? notionalSuggestionResources : saveResources,
    [isNotionalContourDemo, notionalSuggestionResources, saveResources]
  );
  const saveNameConflict = Boolean(normalizedSaveName) && saveResources.some((candidate) =>
    candidate.resourceId !== analysisResource?.resourceId &&
    candidate.name.trim().toLowerCase() === normalizedSaveName
  );
  const saveNameSuggestions = useMemo(() => {
    if (!saveNameEdited || !normalizedSaveName || saveNameConflict) return [];
    return saveSuggestionResources
      .filter((candidate) => {
        const candidateName = candidate.name.trim();
        const normalizedCandidateName = candidateName.toLowerCase();
        return (isNotionalContourDemo || normalizedCandidateName !== normalizedSaveName) &&
          normalizedCandidateName.includes(normalizedSaveName);
      })
      .sort((left, right) => {
        const leftStartsWithQuery = left.name.trim().toLowerCase().startsWith(normalizedSaveName);
        const rightStartsWithQuery = right.name.trim().toLowerCase().startsWith(normalizedSaveName);
        if (leftStartsWithQuery !== rightStartsWithQuery) return leftStartsWithQuery ? -1 : 1;
        return left.name.localeCompare(right.name);
      })
      .slice(0, 6);
  }, [isNotionalContourDemo, normalizedSaveName, saveNameConflict, saveNameEdited, saveSuggestionResources]);
  const showSaveNameSuggestions = saveNameFocused && saveNameSuggestions.length > 0;
  const saveNameTooShort = saveNameEdited && saveNameTrimmed.length < 2;
  const notionalSaveNameIncomplete = isNotionalContourDemo &&
    saveNameEdited &&
    normalizedSaveName !== notionalTargetName.toLowerCase();
  const saveNameAccepted = Boolean(saveNameTrimmed) &&
    !saveNameConflict &&
    (!isNotionalContourDemo || !saveNameEdited || !notionalSaveNameIncomplete);
  const saveSubmitDisabled = saving || saveLocationLoading || !saveNameTrimmed || saveNameTooShort || saveNameConflict || notionalSaveNameIncomplete;

  const resetSaveDialog = useCallback((nextName: string) => {
    saveDialogRequestRef.current += 1;
    saveDialogAbortRef.current?.abort();
    saveDialogAbortRef.current = null;
    setSaveName(nextName);
    setSaveResources([]);
    setSaveLocationLoading(false);
    setSaveNameEdited(false);
    setSaveNameFocused(false);
    setSaveDialogOpen(false);
    setSaving(false);
  }, []);

  const loadSaveDialogResources = useCallback((scope: { projectId: string; resourceId: string; requestedAt: string }) => {
    saveDialogAbortRef.current?.abort();
    saveDialogAbortRef.current = null;
    const requestId = saveDialogRequestRef.current + 1;
    saveDialogRequestRef.current = requestId;
    const startedAt = Date.now();
    setSaveLocationLoading(true);
    if (isNotionalContourDemo) {
      setSaveResources([]);
      window.setTimeout(() => {
        if (saveDialogRequestRef.current === requestId && workspaceScopeMatches(scope)) setSaveLocationLoading(false);
      }, 820);
      return;
    }
    const controller = new AbortController();
    saveDialogAbortRef.current = controller;
    loadAnalysisProjectResources(scope.projectId, { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted && saveDialogRequestRef.current === requestId && workspaceScopeMatches(scope)) {
          setSaveResources(response.items ?? []);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && saveDialogRequestRef.current === requestId && workspaceScopeMatches(scope)) {
          setSaveResources([]);
        }
      })
      .finally(() => {
        const finish = () => {
          if (
            !controller.signal.aborted
            && saveDialogAbortRef.current === controller
            && saveDialogRequestRef.current === requestId
            && workspaceScopeMatches(scope)
          ) {
            saveDialogAbortRef.current = null;
            setSaveLocationLoading(false);
          }
        };
        window.setTimeout(finish, Math.max(0, 280 - (Date.now() - startedAt)));
      });
  }, [isNotionalContourDemo, workspaceScopeMatches]);

  const openSaveDialog = useCallback((scope: { projectId: string; resourceId: string; requestedAt: string }) => {
    if (!canEdit) {
      onNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    const nextName = analysisResource?.name ?? contourAnalysisTitle(analysisStartedAt);
    setSaveName(nextName);
    setSaveResources([]);
    setSaveNameEdited(false);
    setSaveNameFocused(true);
    onNotice(null);
    setSaveDialogOpen(true);
    loadSaveDialogResources(scope);
    window.setTimeout(() => saveInputRef.current?.select(), 0);
  }, [analysisResource?.name, analysisStartedAt, canEdit, i18n, loadSaveDialogResources, onNotice]);

  const closeSaveDialog = useCallback(() => {
    if (!saving) {
      saveDialogRequestRef.current += 1;
      saveDialogAbortRef.current?.abort();
      saveDialogAbortRef.current = null;
      setSaveDialogOpen(false);
      setSaveNameFocused(false);
    }
  }, [saving]);

  const cancelPendingSaveDialogRequests = useCallback(() => {
    saveDialogRequestRef.current += 1;
    saveDialogAbortRef.current?.abort();
    saveDialogAbortRef.current = null;
  }, []);

  useEffect(() => () => {
    saveDialogAbortRef.current?.abort();
    saveDialogAbortRef.current = null;
  }, []);

  return {
    cancelPendingSaveDialogRequests,
    closeSaveDialog,
    notionalSaveNameIncomplete,
    openSaveDialog,
    resetSaveDialog,
    saveDialogOpen,
    saveInputRef: saveInputRef as RefObject<HTMLInputElement>,
    saveLocationLoading,
    saveName,
    saveNameAccepted,
    saveNameConflict,
    saveNameEdited,
    saveNameFocused,
    saveNameSuggestions,
    saveNameTrimmed,
    saveSubmitDisabled,
    saving,
    setSaveDialogOpen,
    setSaveName,
    setSaveNameEdited,
    setSaveNameFocused,
    setSaving,
    showSaveNameSuggestions
  };
}
