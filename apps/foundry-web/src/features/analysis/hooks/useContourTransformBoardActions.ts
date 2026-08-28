import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import type { ContourAnalysisBoardState } from "../ContourAnalysisModel";
import {
  DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG,
  DEFAULT_CONTOUR_FILTER_CONFIG,
  DEFAULT_CONTOUR_FIND_REPLACE_CONFIG,
  contourFilterConfigCanSave,
  contourFindReplaceTable,
  type ContourAnalysisMetadataConfigSnapshot,
  type ContourConvertTypesConfig,
  type ContourFilterConfig,
  type ContourFilterRule,
  type ContourFindReplaceConfig
} from "../ContourAnalysisWorkspaceModel";
import type { ContourTableDataTarget } from "./useContourWorkspaceDataPanelController";

export function useContourTransformBoardActions({
  canEdit,
  clearFindReplaceSaveTimer,
  convertTypesConfig,
  convertTypesSavedConfig,
  convertTypesTitle,
  currentBoardState,
  enqueueAnalysisAutosave,
  filterConfig,
  filterSavedConfig,
  findReplaceConfig,
  findReplaceSavedConfig,
  findReplaceSaveTimerRef,
  hideTableData,
  i18n,
  multiColumnDataTable,
  setConvertTypesColumnMenuOpen,
  setConvertTypesConfig,
  setConvertTypesSavedConfig,
  setConvertTypesTitle,
  setFilterColumnMenuOpen,
  setFilterConfig,
  setFilterOperatorMenuOpen,
  setFilterSaved,
  setFilterSavedConfig,
  setFindReplaceColumnMenuOpen,
  setFindReplaceConfig,
  setFindReplaceResultTable,
  setFindReplaceSaved,
  setFindReplaceSavedConfig,
  setFindReplaceSavePending,
  setNotice,
  setTableDataTarget,
  tableDataTarget
}: {
  canEdit: boolean;
  clearFindReplaceSaveTimer: () => void;
  convertTypesConfig: ContourConvertTypesConfig;
  convertTypesSavedConfig: ContourConvertTypesConfig | null;
  convertTypesTitle: string | null;
  currentBoardState: (overrides?: Partial<ContourAnalysisBoardState>) => ContourAnalysisBoardState;
  enqueueAnalysisAutosave: (
    boardState: ContourAnalysisBoardState,
    source: string,
    configSnapshot?: ContourAnalysisMetadataConfigSnapshot
  ) => void;
  filterConfig: ContourFilterConfig;
  filterSavedConfig: ContourFilterConfig | null;
  findReplaceConfig: ContourFindReplaceConfig;
  findReplaceSavedConfig: ContourFindReplaceConfig | null;
  findReplaceSaveTimerRef: MutableRefObject<number | null>;
  hideTableData: () => void;
  i18n: I18nApi;
  multiColumnDataTable: DatasetPreviewTable;
  setConvertTypesColumnMenuOpen: Dispatch<SetStateAction<boolean>>;
  setConvertTypesConfig: Dispatch<SetStateAction<ContourConvertTypesConfig>>;
  setConvertTypesSavedConfig: Dispatch<SetStateAction<ContourConvertTypesConfig | null>>;
  setConvertTypesTitle: Dispatch<SetStateAction<string | null>>;
  setFilterColumnMenuOpen: Dispatch<SetStateAction<boolean>>;
  setFilterConfig: Dispatch<SetStateAction<ContourFilterConfig>>;
  setFilterOperatorMenuOpen: Dispatch<SetStateAction<boolean>>;
  setFilterSaved: Dispatch<SetStateAction<boolean>>;
  setFilterSavedConfig: Dispatch<SetStateAction<ContourFilterConfig | null>>;
  setFindReplaceColumnMenuOpen: Dispatch<SetStateAction<boolean>>;
  setFindReplaceConfig: Dispatch<SetStateAction<ContourFindReplaceConfig>>;
  setFindReplaceResultTable: Dispatch<SetStateAction<DatasetPreviewTable | null>>;
  setFindReplaceSaved: Dispatch<SetStateAction<boolean>>;
  setFindReplaceSavedConfig: Dispatch<SetStateAction<ContourFindReplaceConfig | null>>;
  setFindReplaceSavePending: Dispatch<SetStateAction<boolean>>;
  setNotice: (notice: string | null) => void;
  setTableDataTarget: Dispatch<SetStateAction<ContourTableDataTarget>>;
  tableDataTarget: ContourTableDataTarget;
}) {
  function updateFindReplaceConfig(patch: Partial<ContourFindReplaceConfig>) {
    setFindReplaceConfig((current) => ({
      ...current,
      ...patch
    }));
    setFindReplaceResultTable(null);
    setFindReplaceSaved(false);
    setFindReplaceSavePending(false);
    if (tableDataTarget === "findReplace") {
      hideTableData();
    }
    clearFindReplaceSaveTimer();
  }

  function updateFilterConfig(patch: Partial<ContourFilterConfig>) {
    setFilterConfig((current) => ({
      ...current,
      ...patch,
      rules: patch.rules ? patch.rules.map((rule) => ({ ...rule })) : current.rules
    }));
    setFilterSaved(false);
    if (tableDataTarget === "filter") {
      hideTableData();
    }
  }

  function updateFilterRule(ruleIndex: number, patch: Partial<ContourFilterRule>) {
    const nextRules = filterConfig.rules.map((rule, index) => index === ruleIndex ? { ...rule, ...patch } : rule);
    updateFilterConfig({ rules: nextRules });
  }

  function saveFilterBoard() {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    if (!contourFilterConfigCanSave(filterConfig)) return;
    const nextConfig = {
      ...filterConfig,
      rules: filterConfig.rules.map((rule) => ({ ...rule }))
    };
    setFilterColumnMenuOpen(false);
    setFilterOperatorMenuOpen(false);
    setFilterSavedConfig(nextConfig);
    setFilterSaved(true);
    setTableDataTarget("filter");
    setNotice(null);
    enqueueAnalysisAutosave(currentBoardState({
      filterBoardOpen: true
    }), "contour-autosave-filter-config", {
      filterConfig: nextConfig,
      filterSaved: true
    });
  }

  function cancelFilterBoard() {
    const nextConfig = filterSavedConfig ?? DEFAULT_CONTOUR_FILTER_CONFIG;
    setFilterColumnMenuOpen(false);
    setFilterOperatorMenuOpen(false);
    setFilterConfig({
      ...nextConfig,
      rules: nextConfig.rules.map((rule) => ({ ...rule }))
    });
    setFilterSaved(Boolean(filterSavedConfig));
    if (tableDataTarget === "filter") {
      hideTableData();
    }
  }

  function saveFindReplaceBoard() {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    if (!findReplaceConfig.columnId || (findReplaceConfig.findMode === "value" && !findReplaceConfig.findValue)) return;
    const nextResultTable = contourFindReplaceTable(multiColumnDataTable, findReplaceConfig);
    setFindReplaceSavePending(true);
    setFindReplaceColumnMenuOpen(false);
    if (tableDataTarget === "findReplace") {
      hideTableData();
    }
    setNotice(null);
    clearFindReplaceSaveTimer();
    findReplaceSaveTimerRef.current = window.setTimeout(() => {
      findReplaceSaveTimerRef.current = null;
      setFindReplaceSavePending(false);
      setFindReplaceResultTable(nextResultTable);
      setFindReplaceSaved(true);
      setFindReplaceSavedConfig({ ...findReplaceConfig });
      enqueueAnalysisAutosave(currentBoardState({
        findReplaceBoardOpen: true
      }), "contour-autosave-find-replace-config", {
        findReplaceConfig,
        findReplaceResultSaved: true
      });
    }, 1100);
  }

  function cancelFindReplaceBoard() {
    const nextConfig = findReplaceSavedConfig ?? DEFAULT_CONTOUR_FIND_REPLACE_CONFIG;
    clearFindReplaceSaveTimer();
    setFindReplaceColumnMenuOpen(false);
    setFindReplaceConfig({ ...nextConfig });
    setFindReplaceSavePending(false);
    if (findReplaceSavedConfig) {
      setFindReplaceResultTable(contourFindReplaceTable(multiColumnDataTable, findReplaceSavedConfig));
      setFindReplaceSaved(true);
    } else {
      setFindReplaceResultTable(null);
      setFindReplaceSaved(false);
    }
    if (tableDataTarget === "findReplace") {
      hideTableData();
    }
  }

  function updateConvertTypesConfig(patch: Partial<ContourConvertTypesConfig>) {
    setConvertTypesConfig((current) => ({
      ...current,
      ...patch
    }));
    setConvertTypesSavedConfig(null);
    if (tableDataTarget === "convertTypes") {
      hideTableData();
    }
  }

  function cancelConvertTypesBoard() {
    setConvertTypesColumnMenuOpen(false);
    setConvertTypesConfig({
      rules: (convertTypesSavedConfig ?? DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG).rules.map((rule) => ({ ...rule }))
    });
    if (tableDataTarget === "convertTypes") {
      hideTableData();
    }
  }

  function saveConvertTypesBoard() {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    if (!convertTypesConfig.rules.length) return;
    const nextSavedConfig = {
      rules: convertTypesConfig.rules.map((rule) => ({ ...rule }))
    };
    setConvertTypesColumnMenuOpen(false);
    setConvertTypesSavedConfig(nextSavedConfig);
    setTableDataTarget("convertTypes");
    setNotice(null);
    enqueueAnalysisAutosave(currentBoardState({
      findReplaceBoardOpen: true,
      convertTypesBoardOpen: true
    }), "contour-autosave-convert-types-config", {
      convertTypesConfig,
      convertTypesSavedConfig: nextSavedConfig,
      convertTypesTitle
    });
  }

  function updateConvertTypesTitle(nextTitle: string) {
    const normalizedTitle = nextTitle.trim() ? nextTitle.trim() : null;
    setConvertTypesTitle(normalizedTitle);
    enqueueAnalysisAutosave(currentBoardState({
      findReplaceBoardOpen: true,
      convertTypesBoardOpen: true
    }), "contour-autosave-convert-types-title", {
      convertTypesTitle: normalizedTitle
    });
  }

  return {
    cancelConvertTypesBoard,
    cancelFilterBoard,
    cancelFindReplaceBoard,
    saveConvertTypesBoard,
    saveFilterBoard,
    saveFindReplaceBoard,
    updateConvertTypesConfig,
    updateConvertTypesTitle,
    updateFilterConfig,
    updateFilterRule,
    updateFindReplaceConfig
  };
}
