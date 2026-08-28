import { useRef, type MutableRefObject } from "react";
import type { I18nApi } from "../../../i18n";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import { contourAnalysisTitle, type ContourAnalysisBoardState } from "../ContourAnalysisModel";
import {
  contourAnalysisSessionSelection,
  rememberContourAnalysisSelection
} from "../ContourAnalysisSelectionSession";
import type { ContourAnalysisMetadataConfigSnapshot } from "../ContourAnalysisWorkspaceModel";
import type { ContourWorkspaceScope } from "../AnalysisViewModel";
import { createAnalysisResource, updateAnalysisResource } from "../services/analysisService";

export function useContourWorkspaceAutosaveController({
  analysisResourceRef,
  analysisRevisionRef,
  analysisStartedAt,
  buildAnalysisResourceBody,
  canEdit,
  currentWorkspaceScope,
  i18n,
  resource,
  saveName,
  setAnalysisResource,
  setAutosaving,
  setNotice,
  setSaveName,
  workspaceScopeMatches
}: {
  analysisResourceRef: MutableRefObject<PlatformProjectResourceRecord | null>;
  analysisRevisionRef: MutableRefObject<number>;
  analysisStartedAt: string;
  buildAnalysisResourceBody: (
    name: string,
    savedAtIso: string,
    boardState: ContourAnalysisBoardState,
    configSnapshot?: ContourAnalysisMetadataConfigSnapshot
  ) => unknown;
  canEdit: boolean;
  currentWorkspaceScope: () => ContourWorkspaceScope;
  i18n: I18nApi;
  resource: PlatformProjectResourceRecord;
  saveName: string;
  setAnalysisResource: (resource: PlatformProjectResourceRecord | null) => void;
  setAutosaving: (autosaving: boolean) => void;
  setNotice: (notice: string | null) => void;
  setSaveName: (name: string) => void;
  workspaceScopeMatches: (scope: ContourWorkspaceScope) => boolean;
}) {
  const autosaveQueueRef = useRef<Promise<void>>(Promise.resolve());

  async function persistAnalysisState(
    boardState: ContourAnalysisBoardState,
    _source: string,
    revision = analysisRevisionRef.current,
    configSnapshot: ContourAnalysisMetadataConfigSnapshot = {}
  ) {
    if (!canEdit || revision !== analysisRevisionRef.current) return;
    const scope = currentWorkspaceScope();
    const currentAnalysisResource = analysisResourceRef.current;
    const name = currentAnalysisResource?.name ?? (saveName.trim() || contourAnalysisTitle(analysisStartedAt));
    const savedAtIso = new Date().toISOString();
    setAutosaving(true);
    try {
      const body = buildAnalysisResourceBody(name, savedAtIso, boardState, configSnapshot);
      const response = currentAnalysisResource
        ? await updateAnalysisResource(currentAnalysisResource.projectId, currentAnalysisResource.resourceId, body)
        : await createAnalysisResource(resource.projectId, body);
      if (revision !== analysisRevisionRef.current || !workspaceScopeMatches(scope)) return;
      analysisResourceRef.current = response.resource;
      setAnalysisResource(response.resource);
      setSaveName(response.resource.name);
      rememberContourAnalysisSelection(contourAnalysisSessionSelection({
        analysisResource: response.resource,
        requestedAt: analysisStartedAt,
        resource,
        source: "contour-autosave"
      }));
      setNotice(null);
    } catch {
      if (revision === analysisRevisionRef.current && workspaceScopeMatches(scope)) setNotice(i18n.t("contourAnalysis.saveFailed"));
    } finally {
      if (revision === analysisRevisionRef.current && workspaceScopeMatches(scope)) setAutosaving(false);
    }
  }

  function enqueueAnalysisAutosave(
    boardState: ContourAnalysisBoardState,
    source: string,
    configSnapshot: ContourAnalysisMetadataConfigSnapshot = {}
  ) {
    const revision = analysisRevisionRef.current;
    autosaveQueueRef.current = autosaveQueueRef.current
      .catch(() => undefined)
      .then(() => persistAnalysisState(boardState, source, revision, configSnapshot));
  }

  return {
    enqueueAnalysisAutosave
  };
}
