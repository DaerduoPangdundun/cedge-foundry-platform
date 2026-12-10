import type { FormEvent, MutableRefObject } from "react";
import type { I18nApi } from "../../../i18n";
import type {
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord,
  Selection
} from "../../../shared/types";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourAnalysisSelectionId,
  type ContourAnalysisBoardState,
  type ContourColumnProfile
} from "../ContourAnalysisModel";
import type { ContourWorkspaceScope } from "../AnalysisViewModel";
import {
  contourAnalysisResourceBody,
  type ContourAnalysisMetadataConfigSnapshot,
  type ContourAppliedMultiColumnState,
  type ContourConvertTypesConfig,
  type ContourFilterConfig,
  type ContourFindReplaceConfig,
  type ContourJoinState
} from "../ContourAnalysisWorkspaceModel";
import type { ContourCombineColumnsState } from "../models/ContourCombineColumnsModel";
import type { ContourDuplicateColumnState } from "../models/ContourDuplicateColumnModel";
import type { ContourExportState } from "../models/ContourExportModel";
import type { ContourExpressionState } from "../models/ContourExpressionModel";
import type { ContourMacroState } from "../models/ContourMacroModel";
import type { ContourObfuscateState } from "../models/ContourObfuscateModel";
import type { ContourRemoveColumnsState } from "../models/ContourRemoveColumnsModel";
import type { ContourRenameColumnsState } from "../models/ContourRenameColumnsModel";
import type { ContourReorderColumnsState } from "../models/ContourReorderColumnsModel";
import type { ContourRemoveDuplicatesState } from "../models/ContourRemoveDuplicatesModel";
import type { ContourSortRowsState } from "../models/ContourSortRowsModel";
import type { ContourSplitColumnState } from "../models/ContourSplitColumnModel";
import type { ContourTextState } from "../models/ContourTextModel";
import type { ContourUngroupRowsState } from "../models/ContourUngroupRowsModel";
import type { ContourUnpivotColumnsState } from "../models/ContourUnpivotColumnsModel";
import type { ContourUnionRowsState } from "../models/ContourUnionRowsModel";
import { createAnalysisResource, updateAnalysisResource } from "../services/analysisService";
import { waitAtLeast } from "../ContourAnalysisWorkspaceFixtures";

export function useContourWorkspacePersistenceController({
  analysisResourceRef,
  analysisStartedAt,
  appliedMultiColumnState,
  canEdit,
  convertTypesConfig,
  convertTypesSavedConfig,
  convertTypesTitle,
  joinState,
  unionState,
  textState,
  exportState,
  expressionState,
  inspectionExpressionState,
  combineState,
  duplicateState,
  splitState,
  ungroupState,
  removeState,
  renameState,
  reorderState,
  removeDuplicatesState,
  obfuscateState,
  unpivotState,
  macroState,
  sortState,
  currentBoardState,
  currentWorkspaceScope,
  datasetName,
  datasetPath,
  files,
  filterConfig,
  filterSaved,
  findReplaceConfig,
  findReplaceSaved,
  i18n,
  isNotionalContourDemo,
  notionalSaveNameIncomplete,
  onSelect,
  profiles,
  resource,
  roleCounts,
  saveName,
  saveNameConflict,
  setAnalysisResource,
  setNotice,
  setSaveDialogOpen,
  setSaveName,
  setSaving,
  table,
  tableSizeLabel,
  workspaceScopeMatches
}: {
  analysisResourceRef: MutableRefObject<PlatformProjectResourceRecord | null>;
  analysisStartedAt: string;
  appliedMultiColumnState: ContourAppliedMultiColumnState | null;
  canEdit: boolean;
  convertTypesConfig: ContourConvertTypesConfig;
  convertTypesSavedConfig: ContourConvertTypesConfig | null;
  convertTypesTitle: string | null;
  joinState: ContourJoinState | null;
  unionState: ContourUnionRowsState | null;
  textState: ContourTextState | null;
  exportState: ContourExportState | null;
  expressionState: ContourExpressionState | null;
  inspectionExpressionState: ContourExpressionState | null;
  combineState: ContourCombineColumnsState | null;
  duplicateState: ContourDuplicateColumnState | null;
  splitState: ContourSplitColumnState | null;
  ungroupState: ContourUngroupRowsState | null;
  removeState: ContourRemoveColumnsState | null;
  renameState: ContourRenameColumnsState | null;
  reorderState: ContourReorderColumnsState | null;
  removeDuplicatesState: ContourRemoveDuplicatesState | null;
  obfuscateState: ContourObfuscateState | null;
  unpivotState: ContourUnpivotColumnsState | null;
  macroState: ContourMacroState | null;
  sortState: ContourSortRowsState | null;
  currentBoardState: (overrides?: Partial<ContourAnalysisBoardState>) => ContourAnalysisBoardState;
  currentWorkspaceScope: () => ContourWorkspaceScope;
  datasetName: string;
  datasetPath: string;
  files: readonly PlatformProjectResourceFileRecord[];
  filterConfig: ContourFilterConfig;
  filterSaved: boolean;
  findReplaceConfig: ContourFindReplaceConfig;
  findReplaceSaved: boolean;
  i18n: I18nApi;
  isNotionalContourDemo: boolean;
  notionalSaveNameIncomplete: boolean;
  onSelect: (selection: Selection) => void;
  profiles: readonly ContourColumnProfile[];
  resource: PlatformProjectResourceRecord;
  roleCounts: Record<ContourColumnProfile["role"], number>;
  saveName: string;
  saveNameConflict: boolean;
  setAnalysisResource: (resource: PlatformProjectResourceRecord | null) => void;
  setNotice: (notice: string | null) => void;
  setSaveDialogOpen: (open: boolean) => void;
  setSaveName: (name: string) => void;
  setSaving: (saving: boolean) => void;
  table: DatasetPreviewTable;
  tableSizeLabel: string;
  workspaceScopeMatches: (scope: ContourWorkspaceScope) => boolean;
}) {
  function buildAnalysisResourceBody(
    name: string,
    savedAtIso: string,
    boardState = currentBoardState(),
    configSnapshot: ContourAnalysisMetadataConfigSnapshot = {}
  ) {
    return contourAnalysisResourceBody(name, {
      analysisStartedAt,
      appliedMultiColumnState,
      boardState,
      configSnapshot,
      convertTypesConfig,
      convertTypesSavedConfig,
      convertTypesTitle,
      joinState,
      unionState,
      textState,
      exportState,
      expressionState,
      inspectionExpressionState,
      combineState,
      duplicateState,
      splitState,
      ungroupState,
      removeState,
      renameState,
      reorderState,
      removeDuplicatesState,
      obfuscateState,
      unpivotState,
      macroState,
      sortState,
      datasetName,
      datasetPath,
      files,
      filterConfig,
      filterSaved,
      findReplaceConfig,
      findReplaceSaved,
      profiles,
      resource,
      roleCounts,
      savedAt: savedAtIso,
      table,
      tableSizeLabel
    });
  }

  async function saveAnalysisPath(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      setSaveDialogOpen(false);
      return;
    }
    const name = saveName.trim();
    if (!name) {
      setNotice(i18n.t("contourAnalysis.nameRequired"));
      return;
    }
    if (saveNameConflict) {
      setNotice(i18n.t("contourAnalysis.nameExists"));
      return;
    }
    if (notionalSaveNameIncomplete) return;
    const savedAtIso = new Date().toISOString();
    const scope = currentWorkspaceScope();
    const saveStartedAt = Date.now();
    setSaving(true);
    setNotice(null);
    try {
      const body = buildAnalysisResourceBody(name, savedAtIso);
      const existing = analysisResourceRef.current;
      const response = existing
        ? await updateAnalysisResource(existing.projectId, existing.resourceId, body)
        : await createAnalysisResource(scope.projectId, body);
      if (!workspaceScopeMatches(scope)) return;
      if (isNotionalContourDemo) await waitAtLeast(saveStartedAt, 720);
      if (!workspaceScopeMatches(scope)) return;
      analysisResourceRef.current = response.resource;
      setAnalysisResource(response.resource);
      setSaveName(response.resource.name);
      setSaveDialogOpen(false);
      setNotice(null);
      onSelect({
        type: "contourAnalysisDataset",
        id: contourAnalysisSelectionId(resource, response.resource),
        payload: {
          resource,
          analysisResource: response.resource,
          previewTable: table,
          requestedAt: analysisStartedAt,
          source: "contour-save"
        }
      });
    } catch {
      if (workspaceScopeMatches(scope)) setNotice(i18n.t("contourAnalysis.saveFailed"));
    } finally {
      if (workspaceScopeMatches(scope)) setSaving(false);
    }
  }

  return {
    buildAnalysisResourceBody,
    saveAnalysisPath
  };
}
