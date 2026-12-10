import {loadSourceDatasetResource,contourJoinResultPathName,titleCaseContourPathName} from './ContourWorkspacePathHelpers';
export {contourJoinResultPathName} from './ContourWorkspacePathHelpers';
import { useContourDatasetSource } from "../hooks/useContourDatasetSource";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type Ref } from "react";
import { useI18n } from "../../../i18n/context";
import type {
  FileExplorerRecord,
  PlatformProjectResourceRecord,
  SectionId,
  Selection
} from "../../../shared/types";
import {
  emptyDatasetPreview,
  type DatasetPreviewTable
} from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourAnalysisSelectionId,
  contourAnalysisTitle,
  contourBoardStateFromMetadata,
  contourColumnProfiles,
  contourSourceDatasetForAnalysis,
  type ContourAnalysisBoardState,
  type ContourAnalysisRequest,
  type ContourCalculationConfig,
  type ContourColumnProfile,
  type ContourSuggestedBoardId,
  type ContourVisualizeBoardId
} from "../ContourAnalysisModel";
import {
  formatContourDate,
  metadataString
} from "../AnalysisViewModel";
import { CONTOUR_JOIN_MODES } from "../ContourAnalysisCatalogModel";
import {
  DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG,
  DEFAULT_CONTOUR_FILTER_CONFIG,
  DEFAULT_CONTOUR_FIND_REPLACE_CONFIG,
  metadataAppliedMultiColumnState,
  metadataCombineState,
  metadataConvertTypesConfig,
  metadataDuplicateState,
  metadataExportState,
  metadataExpressionState,
  metadataFilterConfig,
  metadataFilterSaved,
  metadataFindReplaceConfig,
  metadataFindReplaceResultSaved,
  metadataJoinState,
  metadataMacroState,
  metadataObfuscateState,
  metadataRemoveState,
  metadataRemoveDuplicatesState,
  metadataRenameState,
  metadataReorderState,
  metadataUnpivotState,
  metadataSortState,
  metadataSplitState,
  metadataTextState,
  metadataUngroupState,
  metadataUnionState,
  type ContourAnalysisMetadataConfigSnapshot,
  type ContourJoinState
} from "../ContourAnalysisWorkspaceModel";
import {
  NOTIONAL_CONTOUR_SAVE_TARGET_NAME,
  contourWorkspaceDatasetName,
  contourWorkspaceTableSizeLabel,
  isNotionalContourDemoResource,
  notionalContourDemoPreviewTable,
  notionalContourSaveSuggestionResources
} from "../ContourAnalysisWorkspaceFixtures";
import { useContourBoardInsertionController } from "../hooks/useContourBoardInsertionController";
import { useContourBoardPickerController } from "../hooks/useContourBoardPickerController";
import { useContourBoardSelectionController } from "../hooks/useContourBoardSelectionController";
import { useContourCalculationController } from "../hooks/useContourCalculationController";
import { useContourHistogramBoardController } from "../hooks/useContourHistogramBoardController";
import { useContourJoinDatasetController } from "../hooks/useContourJoinDatasetController";
import { useAnalysisProjectResources } from "../hooks/useAnalysisProjectResources";
import { useContourMultiColumnEditorController } from "../hooks/useContourMultiColumnEditorController";
import { useContourTransformBoardActions } from "../hooks/useContourTransformBoardActions";
import { useContourTransformBoardState } from "../hooks/useContourTransformBoardState";
import { useContourWorkspaceAutosaveController } from "../hooks/useContourWorkspaceAutosaveController";
import { useContourWorkspaceDataPanelController } from "../hooks/useContourWorkspaceDataPanelController";
import { useContourWorkspaceDerivedTables } from "../hooks/useContourWorkspaceDerivedTables";
import { useContourWorkspaceDatasetPreview } from "../hooks/useContourWorkspaceDatasetPreview";
import { useContourWorkspaceLifecycleController } from "../hooks/useContourWorkspaceLifecycleController";
import { useContourWorkspacePathController } from "../hooks/useContourWorkspacePathController";
import { useContourWorkspacePersistenceController } from "../hooks/useContourWorkspacePersistenceController";
import { useContourWorkspaceRestoreController } from "../hooks/useContourWorkspaceRestoreController";
import { useContourWorkspaceSaveDialogController } from "../hooks/useContourWorkspaceSaveDialogController";
import {
  useContourWorkspaceShellController,
  useContourWorkspaceShellEffects
} from "../hooks/useContourWorkspaceShellController";
import { useContourWorkspaceTimers } from "../hooks/useContourWorkspaceTimers";
import type { ContourTableBoardPhase } from "./ContourTableBoards";
import { contourPipelineHandoffSelection } from "../../pipeline/integrations/pipelineContourHandoff";
import {
  contourDefaultCombineColumnsState,
  type ContourCombineColumnsState
} from "../models/ContourCombineColumnsModel";
import {
  contourDefaultDuplicateColumnState,
  type ContourDuplicateColumnState
} from "../models/ContourDuplicateColumnModel";
import {
  contourDefaultExportState,
  contourExportPayload,
  type ContourExportState
} from "../models/ContourExportModel";
import {
  contourDefaultMacroState,
  type ContourMacroState
} from "../models/ContourMacroModel";
import {
  contourDefaultObfuscateState,
  type ContourObfuscateState
} from "../models/ContourObfuscateModel";
import {
  contourDefaultRemoveColumnsState,
  type ContourRemoveColumnsState
} from "../models/ContourRemoveColumnsModel";
import {
  contourDefaultRemoveDuplicatesState,
  type ContourRemoveDuplicatesState
} from "../models/ContourRemoveDuplicatesModel";
import {
  contourDefaultRenameColumnsState,
  type ContourRenameColumnsState
} from "../models/ContourRenameColumnsModel";
import {
  contourDefaultReorderColumnsState,
  type ContourReorderColumnsState
} from "../models/ContourReorderColumnsModel";
import {
  contourDefaultSortRowsState,
  type ContourSortRowsState
} from "../models/ContourSortRowsModel";
import {
  contourDefaultUnpivotColumnsState,
  type ContourUnpivotColumnsState
} from "../models/ContourUnpivotColumnsModel";
import {
  contourDefaultSplitColumnState,
  type ContourSplitColumnState
} from "../models/ContourSplitColumnModel";
import {
  contourDefaultUngroupRowsState,
  type ContourUngroupRowsState
} from "../models/ContourUngroupRowsModel";
import {
  contourDefaultTextState,
  type ContourTextState
} from "../models/ContourTextModel";
import {
  contourDefaultUnionRowsState,
  type ContourUnionRowsState
} from "../models/ContourUnionRowsModel";
import {
  DEFAULT_CONTOUR_INSPECTION_EXPRESSION_STATE,
  DEFAULT_CONTOUR_EXPRESSION_STATE,
  type ContourExpressionState
} from "../models/ContourExpressionModel";
import { contourSecondaryBoardViewRequested } from "../models/ContourSecondaryBoardDemandModel";
import { contourTransformBoardViewRequested } from "../models/ContourTransformBoardDemandModel";
import type { ContourJoinSaveConfig } from "./ContourJoinPanels";
import {
  ContourParametersPanel,
  DEFAULT_CONTOUR_PARAMETER_DRAFT,
  saveContourParameterDraft,
  type ContourParameter,
  type ContourParameterDraft
} from "./ContourParametersPanel";
import { ContourWorkspaceBoardPickerArea } from "./ContourWorkspaceBoardPickerArea";
import { ContourWorkspaceLearnPanel } from "./ContourWorkspaceLearnPanel";
import { ContourWorkspaceOverlays } from "./ContourWorkspaceOverlays";
import { ContourWorkspacePrimaryBoards } from "./ContourWorkspacePrimaryBoards";
import "../ContourAnalysisWorkspace.css";
import { ContourWorkspaceResultDataBars } from "./ContourWorkspaceResultDataBars";
import {
  CONTOUR_BOARD_CLIPBOARD_STORAGE_KEY,
  CONTOUR_BOARD_COPY_EVENT,
  type ContourCopiedBoardPayload,
  ContourBoardInsertionLoading,
  ContourFlowArrow,
  ContourWorkspacePathbar,
  ContourWorkspaceRail,
  ContourWorkspaceTopbar
} from "./ContourWorkspaceShell";
import {
  appendAnalysisResultDatasetResourceFile,
  createAnalysisResultDatasetResource,
  loadAnalysisProjectResource
} from "../services/analysisService";

const ContourJoinBoard = lazy(async () => {
  const module = await import("./ContourJoinPanels");
  return { default: module.ContourJoinBoard };
});

const DeferredContourWorkspaceSecondaryBoards = lazy(async () => {
  const module = await import("./ContourWorkspaceSecondaryBoards");
  return { default: module.ContourWorkspaceSecondaryBoards };
});

const DeferredContourWorkspaceTransformBoards = lazy(async () => {
  const module = await import("./ContourWorkspaceTransformBoards");
  return { default: module.ContourWorkspaceTransformBoards };
});

export function ContourAnalysisWorkspace({
  projectContext,
  request,
  onOpenHome,
  onNavigate,
  onSelect
}: {
  projectContext: FileExplorerRecord | null;
  request: ContourAnalysisRequest;
  onOpenHome: () => void;
  onNavigate: (section: SectionId) => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const resource = request.resource;
  const inlinePreviewTable = request.previewTable;
  const isNotionalContourDemo = isNotionalContourDemoResource(resource);
  const notionalPreviewTable = useMemo(() => notionalContourDemoPreviewTable(resource), [resource]);
  const basePreviewTable = useMemo(
    () => notionalPreviewTable ?? inlinePreviewTable ?? emptyDatasetPreview(),
    [inlinePreviewTable, notionalPreviewTable, resource]
  );
  const requestedBoardState = contourBoardStateFromMetadata(request.analysisResource?.metadata);
  const [chartConfig, setChartConfig] = useState(requestedBoardState.chartConfig);
  const requestedAppliedMultiColumnState = metadataAppliedMultiColumnState(request.analysisResource?.metadata);
  const requestedFilterConfig = metadataFilterConfig(request.analysisResource?.metadata);
  const requestedFilterSaved = metadataFilterSaved(request.analysisResource?.metadata, requestedFilterConfig);
  const requestedFindReplaceConfig = metadataFindReplaceConfig(request.analysisResource?.metadata);
  const requestedFindReplaceResultSaved = metadataFindReplaceResultSaved(request.analysisResource?.metadata, requestedFindReplaceConfig);
  const requestedConvertTypesConfig = metadataConvertTypesConfig(request.analysisResource?.metadata, "convertTypesConfig")
    ?? { ...DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG };
  const requestedConvertTypesSavedConfig = metadataConvertTypesConfig(request.analysisResource?.metadata, "convertTypesSavedConfig");
  const requestedConvertTypesTitle = metadataString(request.analysisResource?.metadata, "convertTypesTitle");
  const requestedCombineState = metadataCombineState(request.analysisResource?.metadata, contourDefaultCombineColumnsState(basePreviewTable));
  const requestedDuplicateState = metadataDuplicateState(request.analysisResource?.metadata, contourDefaultDuplicateColumnState(basePreviewTable));
  const requestedSplitState = metadataSplitState(request.analysisResource?.metadata, contourDefaultSplitColumnState(basePreviewTable));
  const requestedUngroupState = metadataUngroupState(request.analysisResource?.metadata, contourDefaultUngroupRowsState(basePreviewTable));
  const requestedRemoveState = metadataRemoveState(request.analysisResource?.metadata, contourDefaultRemoveColumnsState(basePreviewTable));
  const requestedRenameState = metadataRenameState(request.analysisResource?.metadata, contourDefaultRenameColumnsState(basePreviewTable));
  const requestedReorderState = metadataReorderState(request.analysisResource?.metadata, contourDefaultReorderColumnsState(basePreviewTable), basePreviewTable);
  const requestedRemoveDuplicatesState = metadataRemoveDuplicatesState(request.analysisResource?.metadata, contourDefaultRemoveDuplicatesState(basePreviewTable), basePreviewTable);
  const requestedObfuscateState = metadataObfuscateState(request.analysisResource?.metadata, contourDefaultObfuscateState(basePreviewTable));
  const requestedUnpivotState = metadataUnpivotState(request.analysisResource?.metadata, contourDefaultUnpivotColumnsState(basePreviewTable), basePreviewTable);
  const requestedMacroState = metadataMacroState(request.analysisResource?.metadata, contourDefaultMacroState());
  const requestedSortState = metadataSortState(request.analysisResource?.metadata, contourDefaultSortRowsState(basePreviewTable), basePreviewTable);
  const requestedUnionState = metadataUnionState(request.analysisResource?.metadata, contourDefaultUnionRowsState());
  const requestedTextState = metadataTextState(request.analysisResource?.metadata, contourDefaultTextState());
  const requestedExportState = metadataExportState(request.analysisResource?.metadata, contourDefaultExportState(resource.name));
  const requestedJoinState = metadataJoinState(request.analysisResource?.metadata);
  const requestedExpressionState = metadataExpressionState(
    request.analysisResource?.metadata,
    "expressionState",
    { ...DEFAULT_CONTOUR_EXPRESSION_STATE }
  );
  const requestedInspectionExpressionState = metadataExpressionState(
    request.analysisResource?.metadata,
    "inspectionExpressionState",
    { ...DEFAULT_CONTOUR_INSPECTION_EXPRESSION_STATE }
  );
  const [analysisStartedAt, setAnalysisStartedAt] = useState(() =>
    request.requestedAt ?? metadataString(request.analysisResource?.metadata, "requestedAt") ?? new Date().toISOString()
  );
  const [analysisResource, setAnalysisResource] = useState<PlatformProjectResourceRecord | null>(() =>
    request.analysisResource ?? null
  );
  const [learnPanelOpen, setLearnPanelOpen] = useState(false);
  const [learnMenuOpen, setLearnMenuOpen] = useState(false);
  const [parametersPanelOpen, setParametersPanelOpen] = useState(false);
  const [parameterDraft, setParameterDraft] = useState<ContourParameterDraft>({ ...DEFAULT_CONTOUR_PARAMETER_DRAFT });
  const [parameters, setParameters] = useState<ContourParameter[]>([]);
  const [combineBoardOpen, setCombineBoardOpen] = useState(Boolean(requestedBoardState.combineBoardOpen));
  const [combineState, setCombineState] = useState<ContourCombineColumnsState>(() => requestedCombineState);
  const [duplicateBoardOpen, setDuplicateBoardOpen] = useState(Boolean(requestedBoardState.duplicateBoardOpen));
  const [duplicateState, setDuplicateState] = useState<ContourDuplicateColumnState>(() => requestedDuplicateState);
  const [splitBoardOpen, setSplitBoardOpen] = useState(Boolean(requestedBoardState.splitBoardOpen));
  const [splitState, setSplitState] = useState<ContourSplitColumnState>(() => requestedSplitState);
  const [ungroupBoardOpen, setUngroupBoardOpen] = useState(Boolean(requestedBoardState.ungroupBoardOpen));
  const [ungroupState, setUngroupState] = useState<ContourUngroupRowsState>(() => requestedUngroupState);
  const [removeBoardOpen, setRemoveBoardOpen] = useState(Boolean(requestedBoardState.removeBoardOpen));
  const [removeState, setRemoveState] = useState<ContourRemoveColumnsState>(() => requestedRemoveState);
  const [renameBoardOpen, setRenameBoardOpen] = useState(Boolean(requestedBoardState.renameBoardOpen));
  const [renameState, setRenameState] = useState<ContourRenameColumnsState>(() => requestedRenameState);
  const [reorderBoardOpen, setReorderBoardOpen] = useState(Boolean(requestedBoardState.reorderBoardOpen));
  const [reorderState, setReorderState] = useState<ContourReorderColumnsState>(() => requestedReorderState);
  const [removeDuplicatesBoardOpen, setRemoveDuplicatesBoardOpen] = useState(Boolean(requestedBoardState.removeDuplicatesBoardOpen));
  const [removeDuplicatesState, setRemoveDuplicatesState] = useState<ContourRemoveDuplicatesState>(() => requestedRemoveDuplicatesState);
  const [obfuscateBoardOpen, setObfuscateBoardOpen] = useState(Boolean(requestedBoardState.obfuscateBoardOpen));
  const [obfuscateState, setObfuscateState] = useState<ContourObfuscateState>(() => requestedObfuscateState);
  const [unpivotBoardOpen, setUnpivotBoardOpen] = useState(Boolean(requestedBoardState.unpivotBoardOpen));
  const [unpivotState, setUnpivotState] = useState<ContourUnpivotColumnsState>(() => requestedUnpivotState);
  const [macroBoardOpen, setMacroBoardOpen] = useState(Boolean(requestedBoardState.macroBoardOpen));
  const [macroState, setMacroState] = useState<ContourMacroState>(() => requestedMacroState);
  const [sortBoardOpen, setSortBoardOpen] = useState(Boolean(requestedBoardState.sortBoardOpen));
  const [sortState, setSortState] = useState<ContourSortRowsState>(() => requestedSortState);
  const [unionBoardOpen, setUnionBoardOpen] = useState(Boolean(requestedBoardState.unionBoardOpen));
  const [unionState, setUnionState] = useState<ContourUnionRowsState>(() => requestedUnionState);
  const [textBoardOpen, setTextBoardOpen] = useState(Boolean(requestedBoardState.textBoardOpen));
  const [textState, setTextState] = useState<ContourTextState>(() => requestedTextState);
  const [exportBoardOpen, setExportBoardOpen] = useState(Boolean(requestedBoardState.exportBoardOpen));
  const [exportState, setExportState] = useState<ContourExportState>(() => requestedExportState);
  const [savingResultDataset, setSavingResultDataset] = useState(false);
  const isSavedResultDataset = metadataString(resource.metadata, "source") === "contour-result-dataset";
  const savedResultSourceAnalysisResourceId = metadataString(resource.metadata, "sourceAnalysisResourceId");
  const savedResultSourceAnalysisName = metadataString(resource.metadata, "sourceAnalysisName");
  const analysisResourceRef = useRef<PlatformProjectResourceRecord | null>(request.analysisResource ?? null);
  const analysisRevisionRef = useRef(0);
  const closeBoardPickerMenusRef = useRef<() => void>(() => undefined);
  const closePathMenusRef = useRef<() => void>(() => undefined);
  const {
    files,
    loading,
    notice,
    refresh: refreshSource,
    setNotice,
    setTable,
    table
  } = useContourWorkspaceDatasetPreview({
    basePreviewTable,
    i18n,
    inlinePreviewTable,
    notionalPreviewTable,
    resource
  });
  const [autosaving, setAutosaving] = useState(false);
  const {
    canEdit,
    currentWorkspaceScope,
    editMode,
    editModeLabel,
    editModeMenuOpen,
    selectEditMode,
    setEditMode,
    setEditModeMenuOpen,
    workspaceScopeMatches
  } = useContourWorkspaceShellController({
    analysisStartedAt,
    closeBoardPickerMenusRef,
    closePathMenusRef,
    i18n,
    onNotice: setNotice,
    resource
  });
  const [activeBoardInstance, setActiveBoardInstance] = useState<ContourSuggestedBoardId | null>(requestedBoardState.activeBoardInstance);
  const {
    convertTypesBoardOpen,
    convertTypesColumnMenuOpen,
    convertTypesConfig,
    convertTypesSavedConfig,
    convertTypesTitle,
    filterBoardOpen,
    filterColumnMenuOpen,
    filterConfig,
    filterOperatorMenuOpen,
    filterSaved,
    filterSavedConfig,
    findReplaceBoardOpen,
    findReplaceColumnMenuOpen,
    findReplaceConfig,
    findReplaceResultTable,
    findReplaceSavePending,
    findReplaceSaved,
    findReplaceSavedConfig,
    setConvertTypesBoardOpen,
    setConvertTypesColumnMenuOpen,
    setConvertTypesConfig,
    setConvertTypesSavedConfig,
    setConvertTypesTitle,
    setFilterBoardOpen,
    setFilterColumnMenuOpen,
    setFilterConfig,
    setFilterOperatorMenuOpen,
    setFilterSaved,
    setFilterSavedConfig,
    setFindReplaceBoardOpen,
    setFindReplaceColumnMenuOpen,
    setFindReplaceConfig,
    setFindReplaceResultTable,
    setFindReplaceSavePending,
    setFindReplaceSaved,
    setFindReplaceSavedConfig
  } = useContourTransformBoardState({
    basePreviewTable,
    convertTypesBoardRequested: Boolean(requestedBoardState.convertTypesBoardOpen),
    filterBoardRequested: Boolean(requestedBoardState.filterBoardOpen),
    findReplaceBoardRequested: Boolean(requestedBoardState.findReplaceBoardOpen),
    requestedConvertTypesConfig,
    requestedConvertTypesSavedConfig,
    requestedConvertTypesTitle,
    requestedFilterConfig,
    requestedFilterSaved,
    requestedFindReplaceConfig,
    requestedFindReplaceResultSaved
  });
  const [tableBoardPhase, setTableBoardPhase] = useState<ContourTableBoardPhase>("ready");
  const {
    clearFindReplaceSaveTimer,
    clearHistogramTimers,
    clearMultiColumnApplyTimer,
    clearTableBoardPhaseTimers,
    clearTableDataTimer,
    clearWorkspaceTimers,
    findReplaceSaveTimerRef,
    histogramChartTimerRef,
    histogramConfigTimerRef,
    histogramDataTimerRef,
    histogramTransformTimerRef,
    multiColumnApplyTimerRef,
    tableBoardLoadingTimerRef,
    tableBoardReadyTimerRef,
    tableDataTimerRef
  } = useContourWorkspaceTimers();
  const {
    applyDistributionBin,
    applyHistogramFilter,
    closeHistogramColumnConfig,
    closeHistogramData,
    distributionMetricColumnId,
    distributionSelectedBin,
    histogramColumnId,
    histogramColumnMenuOpen,
    histogramDataLoading,
    histogramDataOpen,
    histogramFilterValue,
    histogramPhase,
    histogramUpdatingTransform,
    openHistogramColumnConfig,
    removeDistributionBin,
    removeHistogramFilter,
    resetHistogramBoard,
    resetHistogramBoardForState,
    selectDistributionMetricColumn,
    selectHistogramColumn,
    setHistogramColumnMenuOpen,
    updateHistogramColumnConfig,
    showHistogramData
  } = useContourHistogramBoardController({
    basePreviewTable,
    canEdit: editMode === "editing",
    clearHistogramTimers,
    histogramChartTimerRef,
    histogramConfigTimerRef,
    histogramDataTimerRef,
    histogramTransformTimerRef,
    i18n,
    requestedBoardState,
    setNotice
  });
  const hideHistogramData = closeHistogramData;
  const enqueueAnalysisAutosaveRef = useRef<(
    boardState: ContourAnalysisBoardState,
    reason: string,
    configSnapshot?: ContourAnalysisMetadataConfigSnapshot
  ) => void>(() => undefined);
  const [copiedBoard, setCopiedBoard] = useState<ContourCopiedBoardPayload | null>(null);

  useEffect(() => {
    try {
      const storedPayload = window.localStorage?.getItem(CONTOUR_BOARD_CLIPBOARD_STORAGE_KEY);
      if (storedPayload) {
        const parsed = JSON.parse(storedPayload) as Partial<ContourCopiedBoardPayload>;
        if (typeof parsed.title === "string" && typeof parsed.copiedAt === "string") {
          setCopiedBoard({ copiedAt: parsed.copiedAt, title: parsed.title });
        }
      }
    } catch {
      setCopiedBoard(null);
    }

    function handleBoardCopy(event: Event) {
      const detail = (event as CustomEvent<Partial<ContourCopiedBoardPayload>>).detail;
      if (typeof detail?.title !== "string" || typeof detail.copiedAt !== "string") return;
      setCopiedBoard({ copiedAt: detail.copiedAt, title: detail.title });
    }

    window.addEventListener(CONTOUR_BOARD_COPY_EVENT, handleBoardCopy);
    return () => window.removeEventListener(CONTOUR_BOARD_COPY_EVENT, handleBoardCopy);
  }, []);
  const createNewPathRef = useRef<() => void>(() => undefined);
  const setActiveVisualizeBoardRef = useRef<(boardId: ContourVisualizeBoardId) => void>(() => undefined);
  const {
    beginBoardInsert,
    boardInsertPending,
    boardInsertTarget,
    clearBoardInsertTimer,
    resetBoardInsert,
    scheduleBoardInsert
  } = useContourBoardInsertionController();
  const {
    hideTableData,
    resetTableData,
    selectSourceCard,
    setSourceCardSelected,
    setTableDataTarget,
    showTableData,
    sourceCardSelected,
    tableDataLoading,
    tableDataOpen,
    tableDataTarget,
    toggleTableData
  } = useContourWorkspaceDataPanelController({
    canShowTableData: () => hasTableBoard,
    clearTableDataTimer,
    onCloseSourceCardMenus: () => {
      setEditModeMenuOpen(false);
      closePathMenus();
      setSuggestedBoardOpen(false);
      setFilterToolOpen(false);
      setVisualizeBoardOpen(false);
      setEditColumnsOpen(false);
    },
    onOpenDataPanel: () => {
      setSuggestedBoardOpen(false);
      setFilterToolOpen(false);
      setVisualizeBoardOpen(false);
    },
    tableDataTimerRef
  });
  const findReplaceBoardRef = useRef<HTMLElement | null>(null);
  const convertTypesBoardRef = useRef<HTMLElement | null>(null);
  const filterBoardRef = useRef<HTMLElement | null>(null);
  const joinBoardRef = useRef<HTMLElement | null>(null);
  const datasetName = contourWorkspaceDatasetName(resource);
  const currentPathName = datasetName || analysisResource?.name || i18n.t("contourAnalysis.startAnalysis");
  const currentDatasetName = datasetName || resource.name;
  const sourceDescriptionLabel = isNotionalContourDemo
    ? "Click to add a description"
    : i18n.t("datasetPreview.enterDescription");
  const analysisTitle = analysisResource?.name ?? contourAnalysisTitle(analysisStartedAt);
  const {
    applyCalculationSummary,
    calculationBoardOpen,
    calculationComputing,
    calculationConfig,
    calculationResult,
    clearCalculationComputeTimer,
    computeCalculation,
    prepareCalculationBoard,
    resetCalculationForNewPath,
    resetCalculationState,
    secondCalculationConfig,
    secondCalculationOpen,
    secondCalculationResult,
    setCalculationBoardOpen,
    setCalculationComputing,
    setCalculationConfig,
    setCalculationResult,
    setSecondCalculationConfig,
    setSecondCalculationOpen,
    setSecondCalculationResult,
    updateCalculationConfig,
    updateSecondCalculationState
  } = useContourCalculationController({
    buildBoardState: currentBoardState,
    canEdit,
    enqueueAnalysisAutosaveRef,
    i18n,
    onNotice: setNotice,
    requestedBoardState,
    setActiveBoardInstance,
    setActiveVisualizeBoardRef,
    table
  });
  const {
    appliedMultiColumnState,
    applyMultiColumnEditor,
    calculateMultiColumnSummary,
    multiColumnApplyPending,
    resetMultiColumnEditorState,
    restoreMultiColumnEditorState
  } = useContourMultiColumnEditorController({
    applyCalculationSummary,
    canEdit,
    clearMultiColumnApplyTimer,
    currentBoardState,
    enqueueAnalysisAutosaveRef,
    i18n,
    multiColumnApplyTimerRef,
    requestedAppliedMultiColumnState,
    resetTableData,
    setNotice,
    table
  });
  const profiles = useMemo(() => contourColumnProfiles(table), [table]);
  const joinCurrentColumns = useMemo(
    () => table.columns.slice(0, 11).map((column) => column.id.trim()).filter(Boolean),
    [table]
  );
  const parentFolderName = metadataString(resource.metadata, "parentFolderName");
  const notionalSaveSuggestionResources = useMemo(
    () => notionalContourSaveSuggestionResources(resource.projectId),
    [resource.projectId]
  );
  const {
    cancelPendingSaveDialogRequests,
    closeSaveDialog,
    notionalSaveNameIncomplete,
    openSaveDialog,
    resetSaveDialog,
    saveDialogOpen,
    saveInputRef,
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
  } = useContourWorkspaceSaveDialogController({
    analysisResource,
    analysisStartedAt,
    canEdit,
    i18n,
    isNotionalContourDemo,
    notionalSuggestionResources: notionalSaveSuggestionResources,
    notionalTargetName: NOTIONAL_CONTOUR_SAVE_TARGET_NAME,
    onNotice: setNotice,
    workspaceScopeMatches
  });
  const savedAt = metadataString(analysisResource?.metadata, "savedAt") ?? analysisResource?.updatedAt;
  const saveStatusLabel = isNotionalContourDemo && !analysisResource
    ? i18n.t("contourAnalysis.autosaved")
    : saving || autosaving
      ? i18n.t("contourAnalysis.saving")
      : analysisResource && savedAt
      ? i18n.t("contourAnalysis.savedAt", { time: formatContourDate(savedAt, i18n.locale) })
      : request.source === "files-context-menu"
        ? i18n.t("contourAnalysis.autosaved")
      : i18n.t("contourAnalysis.unsaved");
  const showSaveStatusTag = !isNotionalContourDemo || !analysisResource;
  const roleCounts = useMemo(() => {
    return profiles.reduce(
      (counts, profile) => ({ ...counts, [profile.role]: counts[profile.role] + 1 }),
      { dimension: 0, measure: 0, time: 0 } satisfies Record<ContourColumnProfile["role"], number>
    );
  }, [profiles]);
  const notionalContourDatasetPath = isNotionalContourDemo
    ? `/Ontologize Public-33fd9b/${projectContext?.name ?? metadataString(resource.metadata, "projectName") ?? resource.projectId}/${parentFolderName ?? "Deep Dive: Data Analysis in Contour"}/${resource.name}`
    : null;
  const datasetPath = notionalContourDatasetPath ?? [
    projectContext?.name ?? resource.projectId,
    metadataString(resource.metadata, "parentFolderPath"),
    resource.name
  ].filter((value): value is string => typeof value === "string" && Boolean(value.trim())).join(" / ");
  const joinProjectName = projectContext?.name ?? metadataString(resource.metadata, "projectName") ?? resource.projectId;
  const {
    closeJoinBoard,
    closeJoinDatasetPicker,
    closeJoinMenus,
    filteredJoinDatasetPickerFolderItems,
    filteredJoinDatasetPickerItems,
    joinBoardOpen,
    joinDatasetMenuOpen,
    joinDatasetPickerFolderItems,
    joinDatasetPickerFolderLoading,
    joinDatasetPickerFolderOpen,
    joinDatasetPickerItems,
    joinDatasetPickerLoading,
    joinDatasetPickerOpen,
    joinDatasetPickerSearch,
    joinDatasetPickerSelection,
    joinMode,
    joinModeMenuOpen,
    joinSelectedDatasetName,
    joinSelectedSource,
    openJoinBoard,
    openJoinDatasetPicker,
    openJoinDatasetPickerFolder,
    resetJoinState,
    selectJoinDatasetFromPicker,
    selectJoinDatasetMenuItem,
    selectJoinMode,
    setJoinBoardOpen,
    setJoinMode,
    setJoinDatasetPickerSearch,
    setJoinDatasetPickerSelection,
    setJoinSelectedDatasetName,
    setJoinSelectedSource,
    toggleJoinDatasetMenu,
    toggleJoinModeMenu
  } = useContourJoinDatasetController({
    currentDatasetName,
    datasetPath,
    i18n,
    joinBoardRef,
    onNotice: setNotice,
    parentFolderName,
    projectName: joinProjectName,
    resource
  });
  const {
    resources: sourceAnalysisResources
  } = useAnalysisProjectResources({
    enabled: Boolean(isSavedResultDataset && savedResultSourceAnalysisResourceId),
    projectId: resource.projectId
  });
  const joinSelectedData = useContourDatasetSource(joinSelectedSource);
  const [joinAppliedDatasetName, setJoinAppliedDatasetName] = useState<string | null>(() =>
    requestedJoinState?.selectedDatasetName ?? null
  );
  const [joinAppliedIncomingColumns, setJoinAppliedIncomingColumns] = useState<string[]>(() =>
    requestedJoinState?.incomingColumns ?? []
  );
  const [joinAppliedConfig, setJoinAppliedConfig] = useState<ContourJoinSaveConfig | null>(() =>
    requestedJoinState
      ? {
        source: requestedJoinState.source,
        incomingColumns: requestedJoinState.incomingColumns,
        matchMode: requestedJoinState.matchMode,
        matchConditions: requestedJoinState.matchConditions,
        incomingPrefixEnabled: requestedJoinState.incomingPrefixEnabled,
        incomingPrefix: requestedJoinState.incomingPrefix,
        removeDuplicateIncomingRows: requestedJoinState.removeDuplicateIncomingRows
      }
      : null
  );
  const [joinAppliedResultName, setJoinAppliedResultName] = useState<string | null>(() =>
    requestedJoinState?.resultName ?? null
  );
  const [expressionBoardOpen, setExpressionBoardOpen] = useState(Boolean(requestedBoardState.expressionBoardOpen));
  const [expressionState, setExpressionState] = useState<ContourExpressionState>(() => requestedExpressionState);
  const [inspectionExpressionBoardOpen, setInspectionExpressionBoardOpen] = useState(Boolean(requestedBoardState.inspectionExpressionBoardOpen));
  const [inspectionExpressionState, setInspectionExpressionState] = useState<ContourExpressionState>(() => requestedInspectionExpressionState);
  const {
    activeAnalysisPath,
    addResultingSetPathTag,
    cancelResultingSetPathRename,
    closePathMenus,
    commitResultingSetPathRename,
    copiedPathName,
    createCopiedPathFromMenu,
    createNewPathFromMenu,
    createResultingSetPathFromMenu,
    deleteResultingSetPath,
    duplicateResultingSetPath,
    newPathHoveredMenuItem,
    newPathMenuOpen,
    newPathMenuRef,
    pathActionsMenuOpen,
    pathRenameDraft,
    pathRenameEditing,
    pathRenameInputRef,
    pathTagDraft,
    pathTagMenuOpen,
    pathTabPreviewOpen,
    pathTabPreviewRef,
    resetPathController,
    resetPathTransientState,
    resultingSetPathName,
    resultingSetPathOpen,
    resultingSetPaths,
    removeResultingSetPathTag,
    selectDatasetForNewPath,
    selectResultingSetPath,
    selectSourcePath,
    setNewPathHoveredMenuItem,
    setPathRenameDraft,
    setPathTagDraft,
    stagePathCopy,
    startPathFromResult,
    startResultingSetPathRename,
    tagResultingSetPath,
    toggleNewPathMenu,
    toggleResultingSetPathActionsMenu,
    toggleResultingSetPathPreview
  } = useContourWorkspacePathController({
    canEdit,
    datasetName,
    i18n,
    onClearTableData: hideTableData,
    onCloseBoardPickers: () => closeBoardPickers(),
    onCreateNewPath: () => createNewPathRef.current(),
    onNavigate,
    onNotice: setNotice,
    onResetJoinState: resetJoinState,
    onSetEditModeMenuOpen: setEditModeMenuOpen,
    onSetSourceCardSelected: setSourceCardSelected
  });
  closePathMenusRef.current = closePathMenus;
  const openJoinBoardWithReset = () => {
    setJoinAppliedDatasetName(null);
    setJoinAppliedIncomingColumns([]);
    setJoinAppliedConfig(null);
    setJoinAppliedResultName(null);
    openJoinBoard();
  };
  const hasJoinBoard = joinBoardOpen;
  const isResultingSetPath = activeAnalysisPath !== "source";
  const canEditPath = canEdit && resultingSetPathOpen;
  const canPasteBoard = canEdit && Boolean(copiedBoard);
  const hasSummaryBoard = !isResultingSetPath && activeBoardInstance === "summary";
  const hasGroupByBoard = !isResultingSetPath && activeBoardInstance === "groupBy";
  const hasPivotTableBoard = !isResultingSetPath && activeBoardInstance === "pivotTable";
  const hasChartBoard = !isResultingSetPath && activeBoardInstance === "chart";
  const hasMultiColumnEditorBoard = !isResultingSetPath && (activeBoardInstance === "multiColumnEditor" || Boolean(appliedMultiColumnState));
  const hasFilterBoard = !isResultingSetPath && filterBoardOpen;
  const hasFindReplaceBoard = !isResultingSetPath && findReplaceBoardOpen;
  const hasCalculationBoard = !isResultingSetPath && calculationBoardOpen;
  const hasConvertTypesBoard = !isResultingSetPath && convertTypesBoardOpen;
  const hasUnionBoard = !isResultingSetPath && unionBoardOpen;
  const hasExpressionBoard = !isResultingSetPath && (expressionBoardOpen || inspectionExpressionBoardOpen);
  const hasTableBoard = !isResultingSetPath && (
    activeBoardInstance === "table" ||
    hasGroupByBoard ||
    hasCalculationBoard ||
    hasMultiColumnEditorBoard ||
    hasFindReplaceBoard ||
    hasConvertTypesBoard ||
    hasFilterBoard ||
    hasUnionBoard ||
    hasExpressionBoard
  );
  const {
    activeEditColumnsItem,
    activeEditColumnsTool,
    activeConnectionToolItem,
    activeFilterToolItem,
    activeSuggestedBoard,
    activeSuggestedCatalogItem,
    activeTransformToolItem,
    activeVisualizeBoard,
    closeBoardPickerMenus,
    closeBoardPickers,
    connectionToolItems,
    connectionToolOpen,
    editColumnsOpen,
    editColumnsSearch,
    editColumnsTools,
    filterToolItems,
    filterToolOpen,
    hoveredSuggestedBoard,
    resetBoardPickers,
    setActiveEditColumnsTool,
    setActiveSuggestedBoard,
    setActiveTransformTool,
    setActiveVisualizeBoard,
    setEditColumnsOpen,
    setEditColumnsSearch,
    setConnectionToolOpen,
    setFilterToolOpen,
    setHoveredSuggestedBoard,
    setSuggestedBoardOpen,
    setSuggestedBoardSearch,
    setTransformToolOpen,
    setTransformToolSearch,
    setVisualizeBoardOpen,
    setVisualizeBoardSearch,
    suggestedBoardOpen,
    suggestedBoardSearch,
    suggestedBoards,
    toggleEditColumns,
    toggleConnectionTool,
    toggleFilterTool,
    toggleSuggestedBoards,
    toggleTransformTool,
    toggleVisualizeBoards,
    transformToolOpen,
    transformToolSearch,
    transformTools,
    visualizeBoardOpen,
    visualizeBoardSearch,
    visualizeBoards
  } = useContourBoardPickerController({
    canEdit,
    hasFindReplaceBoard,
    i18n,
    onCloseJoinMenus: closeJoinMenus,
    onClosePathMenus: closePathMenus,
    onNotice: setNotice,
    requestedActiveSuggestedBoard: requestedBoardState.activeSuggestedBoard,
    requestedActiveVisualizeBoard: requestedBoardState.activeVisualizeBoard
  });
  closeBoardPickerMenusRef.current = closeBoardPickerMenus;
  setActiveVisualizeBoardRef.current = setActiveVisualizeBoard;
  const hasHistogramBoard = !isResultingSetPath && activeBoardInstance === "histogram" && activeVisualizeBoard !== "distribution";
  const hasDistributionBoard = !isResultingSetPath && activeBoardInstance === "histogram" && activeVisualizeBoard === "distribution";
  const hasPieBoard = !isResultingSetPath && activeBoardInstance === "table" && activeVisualizeBoard === "pie";
  const hasGridBoard = !isResultingSetPath && activeBoardInstance === "table" && activeVisualizeBoard === "grid";
  const hasHeatmapBoard = !isResultingSetPath && activeBoardInstance === "table" && activeVisualizeBoard === "heatmap";
  const hasMapBoard = !isResultingSetPath && activeBoardInstance === "table" && activeVisualizeBoard === "map";
  const hasTimeSeriesBoard = !isResultingSetPath && activeBoardInstance === "table" && activeVisualizeBoard === "timeSeries";
  const saveLocationLabel = isNotionalContourDemo
    ? parentFolderName ?? "Deep Dive: Data Analysis in Contour"
    : projectContext?.name ?? resource.projectId;
  const tableSizeLabel = contourWorkspaceTableSizeLabel(resource, files, table, i18n);
  const {
    activeDataTitle,
    activePathName,
    activePathTable,
    activePathTableSizeLabel,
    analysisResultTable,
    analysisResultTitle,
    boardPickerTable,
    combineDataTable,
    combineDataTableSizeLabel,
    combineDataTitle,
    combineInputTable,
    convertTypesDataTable,
    convertTypesDataTitle,
    duplicateDataTable,
    duplicateDataTableSizeLabel,
    duplicateDataTitle,
    duplicateInputTable,
    exportInputTable,
    exportInputTitle,
    expressionDataTable,
    expressionDataTableSizeLabel,
    expressionDataTitle,
    expressionInputTable,
    filterDataTable,
    filterInputTable,
    filterDataTitle,
    finalExpressionDataTable,
    findReplaceDataTable,
    findReplaceDataTitle,
    joinDataTable,
    joinSourceError,
    joinSourceLoading,
    filterRuntimeError,
    refreshJoinSource,
    joinDataTableSizeLabel,
    joinDataTitle,
    joinState,
    macroDataTable,
    macroDataTableSizeLabel,
    macroDataTitle,
    macroInputTable,
    multiColumnDataTable,
    multiColumnDataTitle,
    obfuscateColumnLabel,
    obfuscateDataTable,
    obfuscateDataTableSizeLabel,
    obfuscateDataTitle,
    obfuscateInputTable,
    previewColumns,
    removeDataTable,
    removeDataTableSizeLabel,
    removeDataTitle,
    removeDuplicatesDataTable,
    removeDuplicatesDataTableSizeLabel,
    removeDuplicatesDataTitle,
    removeDuplicatesInputTable,
    removeDuplicatesRemovedCount,
    removeInputTable,
    renameCount,
    renameDataTable,
    renameDataTableSizeLabel,
    renameDataTitle,
    renameInputTable,
    reorderDataTable,
    reorderDataTableSizeLabel,
    reorderDataTitle,
    reorderInputTable,
    sortColumnLabel,
    sortDataTable,
    sortDataTableSizeLabel,
    sortDataTitle,
    sortInputTable,
    splitDataTable,
    splitDataTableSizeLabel,
    splitDataTitle,
    splitInputTable,
    tableBoardDataTitle,
    ungroupDataTable,
    ungroupDataTableSizeLabel,
    ungroupDataTitle,
    ungroupInputTable,
    unionDataTable,
    unionDataTableSizeLabel,
    unionDataTitle,
    unionInputTable,
    unpivotDataTable,
    unpivotDataTableSizeLabel,
    unpivotDataTitle,
    unpivotInputTable,
    unpivotValueColumnCount
  } = useContourWorkspaceDerivedTables({
    appliedMultiColumnState,
    combineBoardOpen,
    combineState,
    convertTypesConfig,
    convertTypesSavedConfig,
    convertTypesTitle,
    datasetName,
    duplicateBoardOpen,
    duplicateState,
    expressionState,
    filterConfig,
    findReplaceConfig,
    findReplaceResultTable,
    findReplaceSaved,
    hasConvertTypesBoard,
    hasExpressionBoard,
    hasFilterBoard,
    hasFindReplaceBoard,
    hasJoinBoard,
    hasMultiColumnEditorBoard,
    hasUnionBoard,
    histogramColumnId,
    histogramFilterValue,
    inspectionExpressionBoardOpen,
    inspectionExpressionState,
    isResultingSetPath,
    joinAppliedConfig,
    joinAppliedDatasetName,
    joinAppliedIncomingColumns,
    joinAppliedResultName,
    joinMode,
    macroBoardOpen,
    macroState,
    obfuscateBoardOpen,
    obfuscateState,
    parameters,
    removeBoardOpen,
    removeDuplicatesBoardOpen,
    removeDuplicatesState,
    removeState,
    renameBoardOpen,
    renameState,
    reorderBoardOpen,
    reorderState,
    resultingSetPathName,
    sortBoardOpen,
    sortState,
    splitBoardOpen,
    splitState,
    table,
    tableDataTarget,
    tableSizeLabel,
    ungroupBoardOpen,
    ungroupState,
    unionState,
    unpivotBoardOpen,
    unpivotState
  });
  useEffect(() => { if(joinSourceError) setNotice(joinSourceError); },[joinSourceError]);
  useEffect(() => { if(filterRuntimeError) setNotice(filterRuntimeError); },[filterRuntimeError]);

  function convertResultToPipelineBuilder() {
    onSelect(contourPipelineHandoffSelection({
      source: "contour-analysis",
      createdAt: new Date().toISOString(),
      datasetName: `${datasetName || resource.name} result`,
      projectId: resource.projectId,
      sourceResourceId: resource.resourceId,
      sourceTitle: analysisResultTitle,
      table: analysisResultTable
    }));
    onNavigate("pipeline");
  }
  async function openSavedResultSourceAnalysis() {
    if (!savedResultSourceAnalysisResourceId) {
      setNotice(i18n.t("contourAnalysis.sourceAnalysisUnavailable"));
      return;
    }
    let sourceAnalysisResource = sourceAnalysisResources.find((candidate) =>
      candidate.resourceId === savedResultSourceAnalysisResourceId &&
      candidate.resourceType === "runtime-analysis" &&
      candidate.status !== "archived"
    ) ?? null;
    if (!sourceAnalysisResource) {
      try {
        const response = await loadAnalysisProjectResource(resource.projectId, savedResultSourceAnalysisResourceId);
        sourceAnalysisResource = response.resource.resourceType === "runtime-analysis" && response.resource.status !== "archived"
          ? response.resource
          : null;
      } catch {
        sourceAnalysisResource = null;
      }
    }
    if (!sourceAnalysisResource) {
      setNotice(i18n.t("contourAnalysis.sourceAnalysisUnavailable"));
      return;
    }
    const sourceDatasetResourceId = metadataString(sourceAnalysisResource.metadata, "sourceDatasetResourceId")
      ?? metadataString(resource.metadata, "sourceDatasetResourceId");
    const sourceDatasetProjectId = metadataString(sourceAnalysisResource.metadata, "sourceDatasetProjectId")
      ?? sourceAnalysisResource.projectId;
    const sourceDataset = contourSourceDatasetForAnalysis(sourceAnalysisResources, sourceAnalysisResource, sourceAnalysisResource.projectId)
      ?? sourceAnalysisResources.find((candidate) =>
        candidate.resourceType === "upload-files" &&
        candidate.projectId === sourceDatasetProjectId &&
        candidate.resourceId === sourceDatasetResourceId &&
        candidate.status !== "archived"
      )
      ?? await loadSourceDatasetResource({
        projectId: sourceDatasetProjectId,
        resourceId: sourceDatasetResourceId
      });
    if (!sourceDataset) {
      setNotice(i18n.t("contourHome.missingDataset"));
      return;
    }
    onSelect({
      type: "contourAnalysisDataset",
      id: contourAnalysisSelectionId(sourceDataset, sourceAnalysisResource),
      payload: {
        resource: sourceDataset,
        analysisResource: sourceAnalysisResource,
        requestedAt: metadataString(sourceAnalysisResource.metadata, "requestedAt") ?? sourceAnalysisResource.createdAt,
        source: "contour-result-source-analysis"
      }
    });
    onNavigate("analysis");
  }
  async function saveResultAsDataset() {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    if (savingResultDataset) return;
    const resultDatasetName = `${analysisResultTitle || datasetName || resource.name} result`;
    const scope = currentWorkspaceScope();
    setSavingResultDataset(true);
    setNotice(null);
    try {
      if (isSavedResultDataset) {
        await appendAnalysisResultDatasetResourceFile({
          projectId: scope.projectId,
          resourceId: resource.resourceId,
          sourceTitle: datasetName || resource.name,
          table: analysisResultTable
        });
        if (!workspaceScopeMatches(scope)) return;
        setNotice(i18n.t("contourAnalysis.resultDatasetUpdated", { name: resource.name }));
        return;
      }
      const response = await createAnalysisResultDatasetResource({
        projectId: scope.projectId,
        sourceAnalysisName: analysisResourceRef.current?.name,
        sourceAnalysisResourceId: analysisResourceRef.current?.resourceId,
        sourceDatasetResourceId: resource.resourceId,
        sourceTitle: resultDatasetName,
        table: analysisResultTable
      });
      if (!workspaceScopeMatches(scope)) return;
      setNotice(i18n.t("contourAnalysis.resultDatasetSaved", { name: response.resource.name }));
      onSelect({
        type: "contourAnalysisDataset",
        id: contourAnalysisSelectionId(response.resource),
        payload: {
          resource: response.resource,
          previewTable: analysisResultTable,
          requestedAt: new Date().toISOString(),
          source: "contour-result-dataset"
        }
      });
    } catch {
      if (workspaceScopeMatches(scope)) setNotice(i18n.t("contourAnalysis.saveFailed"));
    } finally {
      if (workspaceScopeMatches(scope)) setSavingResultDataset(false);
    }
  }
  function selectExpressionBoard() {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    setActiveEditColumnsTool("expression");
    closeBoardPickers();
    beginBoardInsert();
    resetTableData("table");
    const insertInspectionExpression = expressionBoardOpen && expressionState.saved;
    if (insertInspectionExpression) {
      setInspectionExpressionBoardOpen(false);
      setInspectionExpressionState({ ...DEFAULT_CONTOUR_INSPECTION_EXPRESSION_STATE });
    } else {
      setExpressionBoardOpen(false);
      setExpressionState({ ...DEFAULT_CONTOUR_EXPRESSION_STATE });
      setInspectionExpressionBoardOpen(false);
      setInspectionExpressionState({ ...DEFAULT_CONTOUR_INSPECTION_EXPRESSION_STATE });
    }
    setNotice(null);
    scheduleBoardInsert({
      delayMs: 650,
      resetTarget: false,
      onComplete: () => {
        if (insertInspectionExpression) {
          setInspectionExpressionBoardOpen(true);
          enqueueAnalysisAutosaveRef.current(
            currentBoardState({ expressionBoardOpen: true, inspectionExpressionBoardOpen: true }),
            "expression-inspection-insert",
            { inspectionExpressionState: { ...DEFAULT_CONTOUR_INSPECTION_EXPRESSION_STATE } }
          );
        } else {
          setExpressionBoardOpen(true);
          enqueueAnalysisAutosaveRef.current(
            currentBoardState({ expressionBoardOpen: true, inspectionExpressionBoardOpen: false }),
            "expression-insert",
            {
              expressionState: { ...DEFAULT_CONTOUR_EXPRESSION_STATE },
              inspectionExpressionState: { ...DEFAULT_CONTOUR_INSPECTION_EXPRESSION_STATE, saved: false }
            }
          );
        }
        setTableDataTarget("table");
      }
    });
  }
  function insertTransformBoard<State>({
    autosaveSource,
    boardState,
    createState,
    delayMs,
    metadata,
    onBeforeInsert,
    setOpen,
    setState
  }: {
    autosaveSource: string;
    boardState: Partial<ContourAnalysisBoardState>;
    createState: () => State;
    delayMs: number;
    metadata: (state: State) => ContourAnalysisMetadataConfigSnapshot;
    onBeforeInsert?: () => void;
    setOpen: (open: boolean) => void;
    setState: (state: State) => void;
  }) {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    onBeforeInsert?.();
    closeBoardPickers();
    beginBoardInsert();
    resetTableData("table");
    const nextState = createState();
    setOpen(false);
    setState(nextState);
    setNotice(null);
    scheduleBoardInsert({
      delayMs,
      resetTarget: false,
      onComplete: () => {
        setOpen(true);
        setTableDataTarget("table");
        enqueueAnalysisAutosaveRef.current(
          currentBoardState(boardState),
          autosaveSource,
          metadata(nextState)
        );
      }
    });
  }

  function selectCombineColumnsBoard() {
    insertTransformBoard({
      autosaveSource: "combine-insert",
      boardState: { combineBoardOpen: true },
      createState: () => contourDefaultCombineColumnsState(combineInputTable),
      delayMs: 620,
      metadata: (combineState) => ({ combineState }),
      onBeforeInsert: () => setActiveEditColumnsTool("combine"),
      setOpen: setCombineBoardOpen,
      setState: setCombineState
    });
  }

  function selectDuplicateColumnBoard() {
    insertTransformBoard({
      autosaveSource: "duplicate-insert",
      boardState: { duplicateBoardOpen: true },
      createState: () => contourDefaultDuplicateColumnState(duplicateInputTable),
      delayMs: 620,
      metadata: (duplicateState) => ({ duplicateState }),
      onBeforeInsert: () => setActiveEditColumnsTool("duplicate"),
      setOpen: setDuplicateBoardOpen,
      setState: setDuplicateState
    });
  }

  function selectSplitColumnBoard() {
    insertTransformBoard({
      autosaveSource: "split-insert",
      boardState: { splitBoardOpen: true },
      createState: () => contourDefaultSplitColumnState(splitInputTable),
      delayMs: 620,
      metadata: (splitState) => ({ splitState }),
      onBeforeInsert: () => setActiveEditColumnsTool("split"),
      setOpen: setSplitBoardOpen,
      setState: setSplitState
    });
  }

  function selectUngroupRowsBoard() {
    insertTransformBoard({
      autosaveSource: "ungroup-insert",
      boardState: { ungroupBoardOpen: true },
      createState: () => contourDefaultUngroupRowsState(ungroupInputTable),
      delayMs: 620,
      metadata: (ungroupState) => ({ ungroupState }),
      onBeforeInsert: () => setActiveEditColumnsTool("split"),
      setOpen: setUngroupBoardOpen,
      setState: setUngroupState
    });
  }

  function selectRemoveColumnsBoard() {
    insertTransformBoard({
      autosaveSource: "remove-insert",
      boardState: { removeBoardOpen: true },
      createState: () => contourDefaultRemoveColumnsState(removeInputTable),
      delayMs: 620,
      metadata: (removeState) => ({ removeState }),
      onBeforeInsert: () => setActiveEditColumnsTool("remove"),
      setOpen: setRemoveBoardOpen,
      setState: setRemoveState
    });
  }

  function selectRenameColumnsBoard() {
    insertTransformBoard({
      autosaveSource: "rename-insert",
      boardState: { renameBoardOpen: true },
      createState: () => contourDefaultRenameColumnsState(renameInputTable),
      delayMs: 620,
      metadata: (renameState) => ({ renameState }),
      onBeforeInsert: () => setActiveEditColumnsTool("rename"),
      setOpen: setRenameBoardOpen,
      setState: setRenameState
    });
  }

  function selectReorderColumnsBoard() {
    insertTransformBoard({
      autosaveSource: "reorder-insert",
      boardState: { reorderBoardOpen: true },
      createState: () => {
        const reorderState = contourDefaultReorderColumnsState(reorderInputTable);
        if (reorderState.columnOrder.length > 1) {
          reorderState.columnOrder = [
            reorderState.columnOrder[1],
            reorderState.columnOrder[0],
            ...reorderState.columnOrder.slice(2)
          ];
        }
        return reorderState;
      },
      delayMs: 620,
      metadata: (reorderState) => ({ reorderState }),
      onBeforeInsert: () => setActiveEditColumnsTool("reorderColumns"),
      setOpen: setReorderBoardOpen,
      setState: setReorderState
    });
  }

  function selectObfuscateBoard() {
    insertTransformBoard({
      autosaveSource: "obfuscate-insert",
      boardState: { obfuscateBoardOpen: true },
      createState: () => contourDefaultObfuscateState(obfuscateInputTable),
      delayMs: 620,
      metadata: (obfuscateState) => ({ obfuscateState }),
      onBeforeInsert: () => setActiveEditColumnsTool("obfuscate"),
      setOpen: setObfuscateBoardOpen,
      setState: setObfuscateState
    });
  }

  function selectUnpivotColumnsBoard() {
    insertTransformBoard({
      autosaveSource: "unpivot-insert",
      boardState: { unpivotBoardOpen: true },
      createState: () => contourDefaultUnpivotColumnsState(unpivotInputTable),
      delayMs: 620,
      metadata: (unpivotState) => ({ unpivotState }),
      onBeforeInsert: () => setActiveEditColumnsTool("unpivot"),
      setOpen: setUnpivotBoardOpen,
      setState: setUnpivotState
    });
  }

  function selectMacroBoard() {
    insertTransformBoard({
      autosaveSource: "macro-insert",
      boardState: { macroBoardOpen: true },
      createState: contourDefaultMacroState,
      delayMs: 620,
      metadata: (macroState) => ({ macroState }),
      setOpen: setMacroBoardOpen,
      setState: setMacroState
    });
  }

  function selectSortBoard() {
    insertTransformBoard({
      autosaveSource: "sort-insert",
      boardState: { sortBoardOpen: true },
      createState: () => contourDefaultSortRowsState(sortInputTable),
      delayMs: 520,
      metadata: (sortState) => ({ sortState }),
      setOpen: setSortBoardOpen,
      setState: setSortState
    });
  }

  function selectRemoveDuplicatesBoard() {
    insertTransformBoard({
      autosaveSource: "remove-duplicates-insert",
      boardState: { removeDuplicatesBoardOpen: true },
      createState: () => contourDefaultRemoveDuplicatesState(removeDuplicatesInputTable),
      delayMs: 560,
      metadata: (removeDuplicatesState) => ({ removeDuplicatesState }),
      onBeforeInsert: () => setActiveEditColumnsTool("removeDuplicates"),
      setOpen: setRemoveDuplicatesBoardOpen,
      setState: setRemoveDuplicatesState
    });
  }

  function selectTextBoard() {
    insertTransformBoard({
      autosaveSource: "text-insert",
      boardState: { textBoardOpen: true },
      createState: contourDefaultTextState,
      delayMs: 520,
      metadata: (textState) => ({ textState }),
      setOpen: setTextBoardOpen,
      setState: setTextState
    });
  }

  function selectUnionBoard(operationFamily: "union" | "setMath" = "union") {
    insertTransformBoard({
      autosaveSource: "union-insert",
      boardState: { unionBoardOpen: true },
      createState: () => ({
        ...contourDefaultUnionRowsState(operationFamily),
        selectedDatasetName: currentDatasetName
      }),
      delayMs: 560,
      metadata: (unionState) => ({ unionState }),
      setOpen: setUnionBoardOpen,
      setState: setUnionState
    });
  }

  function selectExportBoard() {
    insertTransformBoard({
      autosaveSource: "export-insert",
      boardState: { exportBoardOpen: true },
      createState: () => contourDefaultExportState(exportInputTitle || datasetName || resource.name),
      delayMs: 520,
      metadata: (exportState) => ({ exportState }),
      setOpen: setExportBoardOpen,
      setState: setExportState
    });
  }
  function downloadExportBoard() {
    const payload = contourExportPayload(exportInputTable, exportState);
    const blob = new Blob([payload.content], { type: payload.mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = payload.fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    const nextExportState = { ...exportState, fileName: payload.fileName, exported: true };
    setExportState(nextExportState);
    enqueueAnalysisAutosaveRef.current(
      currentBoardState({ exportBoardOpen: true }),
      "export-download",
      { exportState: nextExportState }
    );
    setNotice(i18n.t("contourAnalysis.exportSavedNotice", { name: payload.fileName }));
  }
  const sourceDataOpen = tableDataOpen && tableDataTarget === "source";
  const tableBoardDataOpen = tableDataOpen && tableDataTarget === "table";
  const multiColumnDataOpen = hasMultiColumnEditorBoard && tableDataOpen && tableDataTarget === "multiColumn";
  const findReplaceDataOpen = hasFindReplaceBoard && tableDataOpen && tableDataTarget === "findReplace";
  const convertTypesDataOpen = convertTypesBoardOpen && tableDataOpen && tableDataTarget === "convertTypes";
  const filterDataOpen = filterBoardOpen && tableDataOpen && tableDataTarget === "filter";
  const joinDataOpen = hasJoinBoard && tableDataOpen && tableDataTarget === "join";
  const unionDataOpen = hasUnionBoard && tableDataOpen && tableDataTarget === "union";
  const combineDataOpen = combineBoardOpen && tableDataOpen && tableDataTarget === "combine";
  const duplicateDataOpen = duplicateBoardOpen && tableDataOpen && tableDataTarget === "duplicate";
  const splitDataOpen = splitBoardOpen && tableDataOpen && tableDataTarget === "split";
  const ungroupDataOpen = ungroupBoardOpen && tableDataOpen && tableDataTarget === "ungroup";
  const removeDataOpen = removeBoardOpen && tableDataOpen && tableDataTarget === "remove";
  const renameDataOpen = renameBoardOpen && tableDataOpen && tableDataTarget === "rename";
  const reorderDataOpen = reorderBoardOpen && tableDataOpen && tableDataTarget === "reorder";
  const obfuscateDataOpen = obfuscateBoardOpen && tableDataOpen && tableDataTarget === "obfuscate";
  const unpivotDataOpen = unpivotBoardOpen && tableDataOpen && tableDataTarget === "unpivot";
  const macroDataOpen = macroBoardOpen && tableDataOpen && tableDataTarget === "macro";
  const sortDataOpen = sortBoardOpen && tableDataOpen && tableDataTarget === "sort";
  const removeDuplicatesDataOpen = removeDuplicatesBoardOpen && removeDuplicatesState.saved && tableDataOpen && tableDataTarget === "removeDuplicates";
  const updatedAtLabel = isNotionalContourDemo ? "Mon, Sep 8, 2025" : formatContourDate(resource.updatedAt, i18n.locale);
  useContourWorkspaceRestoreController({
    analysisResourceRef,
    analysisRevisionRef,
    basePreviewTable,
    cancelPendingSaveDialogRequests,
    clearCalculationComputeTimer,
    clearFindReplaceSaveTimer,
    clearMultiColumnApplyTimer,
    clearTableBoardPhaseTimers,
    request,
    resetBoardInsert,
    resetBoardPickers,
    resetCalculationState,
    resetHistogramBoardForState,
    resetJoinState,
    resetPathController,
    resetSaveDialog,
    resetTableData,
    showTableData,
    resource,
    restoreMultiColumnEditorState,
    setActiveBoardInstance,
    setAnalysisResource,
    setAnalysisStartedAt,
    setAutosaving,
    setCombineBoardOpen,
    setCombineState,
    setDuplicateBoardOpen,
    setDuplicateState,
    setSplitBoardOpen,
    setSplitState,
    setUngroupBoardOpen,
    setUngroupState,
    setRemoveBoardOpen,
    setRemoveState,
    setRenameBoardOpen,
    setRenameState,
    setReorderBoardOpen,
    setReorderState,
    setRemoveDuplicatesBoardOpen,
    setRemoveDuplicatesState,
    setObfuscateBoardOpen,
    setObfuscateState,
    setUnpivotBoardOpen,
    setUnpivotState,
    setMacroBoardOpen,
    setMacroState,
    setSortBoardOpen,
    setSortState,
    setUnionBoardOpen,
    setUnionState,
    setTextBoardOpen,
    setTextState,
    setExportBoardOpen,
    setExportState,
    setJoinAppliedDatasetName,
    setJoinAppliedIncomingColumns,
    setJoinAppliedConfig,
    setJoinAppliedResultName,
    setJoinBoardOpen,
    setJoinMode,
    setJoinSelectedDatasetName,
    setJoinSelectedSource,
    setExpressionBoardOpen,
    setExpressionState,
    setInspectionExpressionBoardOpen,
    setInspectionExpressionState,
    setConvertTypesBoardOpen,
    setConvertTypesColumnMenuOpen,
    setConvertTypesConfig,
    setConvertTypesSavedConfig,
    setConvertTypesTitle,
    setEditMode,
    setEditModeMenuOpen,
    setFilterBoardOpen,
    setFilterColumnMenuOpen,
    setFilterConfig,
    setFilterOperatorMenuOpen,
    setFilterSaved,
    setFilterSavedConfig,
    setFindReplaceBoardOpen,
    setFindReplaceColumnMenuOpen,
    setFindReplaceConfig,
    setFindReplaceResultTable,
    setFindReplaceSaved,
    setFindReplaceSavedConfig,
    setFindReplaceSavePending,
    setTableBoardPhase
  });

  useContourWorkspaceShellEffects({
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
    onNotice: setNotice,
    resetJoinState,
    resetPathTransientState,
    resource
  });

  const {
    createNewPath,
    openContourHome,
    openDatasetPreview
  } = useContourWorkspaceLifecycleController({
    analysisResourceRef,
    analysisRevisionRef,
    canEdit,
    clearFindReplaceSaveTimer,
    clearHistogramTimers,
    clearTableBoardPhaseTimers,
    hideTableData,
    i18n,
    onNavigate,
    onOpenHome,
    onSelect,
    resetBoardInsert,
    resetBoardPickers,
    resetCalculationForNewPath,
    resetHistogramBoard,
    resetJoinState,
    resetMultiColumnEditorState,
    resetPathController,
    resetTableData,
    resource,
    setActiveBoardInstance,
    setAnalysisResource,
    setAnalysisStartedAt,
    setAutosaving,
    setCombineBoardOpen,
    setCombineState,
    setDuplicateBoardOpen,
    setDuplicateState,
    setSplitBoardOpen,
    setSplitState,
    setUngroupBoardOpen,
    setUngroupState,
    setRemoveBoardOpen,
    setRemoveState,
    setRenameBoardOpen,
    setRenameState,
    setReorderBoardOpen,
    setReorderState,
    setRemoveDuplicatesBoardOpen,
    setRemoveDuplicatesState,
    setObfuscateBoardOpen,
    setObfuscateState,
    setUnpivotBoardOpen,
    setUnpivotState,
    setMacroBoardOpen,
    setMacroState,
    setSortBoardOpen,
    setSortState,
    setConvertTypesBoardOpen,
    setConvertTypesColumnMenuOpen,
    setConvertTypesConfig,
    setConvertTypesSavedConfig,
    setConvertTypesTitle,
    setUnionBoardOpen,
    setUnionState,
    setTextBoardOpen,
    setTextState,
    setExportBoardOpen,
    setExportState,
    setFilterBoardOpen,
    setFilterColumnMenuOpen,
    setFilterConfig,
    setFilterOperatorMenuOpen,
    setFilterSaved,
    setFilterSavedConfig,
    setFindReplaceBoardOpen,
    setFindReplaceColumnMenuOpen,
    setFindReplaceConfig,
    setFindReplaceResultTable,
    setFindReplaceSaved,
    setFindReplaceSavedConfig,
    setFindReplaceSavePending,
    setNotice,
    setSaveName,
    setTableBoardPhase,
    table
  });
  createNewPathRef.current = createNewPath;

  function currentBoardState(overrides: Partial<ContourAnalysisBoardState> = {}): ContourAnalysisBoardState {
    return {
      chartConfig,
      activeBoardInstance,
      calculationBoardOpen,
      filterBoardOpen,
      findReplaceBoardOpen,
      convertTypesBoardOpen,
      joinBoardOpen,
      unionBoardOpen,
      textBoardOpen,
      exportBoardOpen,
      expressionBoardOpen,
      inspectionExpressionBoardOpen,
      combineBoardOpen,
      duplicateBoardOpen,
      splitBoardOpen,
      ungroupBoardOpen,
      removeBoardOpen,
      renameBoardOpen,
      reorderBoardOpen,
      removeDuplicatesBoardOpen,
      obfuscateBoardOpen,
      unpivotBoardOpen,
      macroBoardOpen,
      sortBoardOpen,
      activeSuggestedBoard,
      activeVisualizeBoard,
      calculationConfig,
      calculationResult,
      secondCalculationOpen,
      secondCalculationConfig,
      secondCalculationResult,
      ...overrides
    };
  }

  function closeFilterBoard() {
    setFilterBoardOpen(false);
    setFilterColumnMenuOpen(false);
    setFilterOperatorMenuOpen(false);
    if (tableDataTarget === "filter") {
      hideTableData();
    }
    setNotice(null);
    enqueueAnalysisAutosave(currentBoardState({ filterBoardOpen: false }), "contour-autosave-close-filter-board", {
      filterConfig,
      filterSaved
    });
  }

  function onInsertBoardFromPath() {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    closePathMenus();
    closeBoardPickerMenus();
    setSuggestedBoardSearch("");
    setHoveredSuggestedBoard(null);
    setNotice(null);
    setSuggestedBoardOpen(true);
  }

  function onPasteBoardFromPath() {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    if (!copiedBoard) return;
    closePathMenus();
    closeBoardPickerMenus();
    setSuggestedBoardSearch("");
    setHoveredSuggestedBoard(null);
    setNotice(i18n.t("contourAnalysis.boardSelected", { name: copiedBoard.title }));
    setSuggestedBoardOpen(true);
  }

  function onEditPathFromPath() {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    closeBoardPickerMenus();
    setNotice(null);
    startResultingSetPathRename();
  }

  const {
    buildAnalysisResourceBody,
    saveAnalysisPath
  } = useContourWorkspacePersistenceController({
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
  });

  const { enqueueAnalysisAutosave } = useContourWorkspaceAutosaveController({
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
  });
  enqueueAnalysisAutosaveRef.current = enqueueAnalysisAutosave;

  const {
    selectConvertTypesBoard,
    selectEditColumnsTool,
    selectFindReplaceBoard,
    selectJoinBoard,
    selectMultiColumnEditorBoard,
    selectParseDateBoard,
    selectSuggestedBoard,
    selectVisualizeBoard
  } = useContourBoardSelectionController({
    beginBoardInsert,
    calculationConfig,
    canEdit,
    clearCalculationComputeTimer,
    clearFindReplaceSaveTimer,
    clearHistogramTimers,
    clearMultiColumnApplyTimer,
    clearTableBoardPhaseTimers,
    closeBoardPickers,
    closeHistogramData,
    closePathMenus,
    currentBoardState,
    enqueueAnalysisAutosave,
    i18n,
    openHistogramColumnConfig,
    openJoinBoard: openJoinBoardWithReset,
    resetBoardInsert,
    resetHistogramBoard,
    resetMultiColumnEditorState,
    resetTableData,
    scheduleBoardInsert,
    setActiveBoardInstance,
    setActiveEditColumnsTool,
    setActiveSuggestedBoard,
    setActiveVisualizeBoard,
    setCalculationBoardOpen,
    setCalculationComputing,
    setCalculationConfig,
    setCalculationResult,
    setConvertTypesBoardOpen,
    setConvertTypesColumnMenuOpen,
    setConvertTypesConfig,
    setConvertTypesSavedConfig,
    setConvertTypesTitle,
    setEditColumnsOpen,
    setFilterBoardOpen,
    setFilterColumnMenuOpen,
    setFilterConfig,
    setFilterOperatorMenuOpen,
    setFilterSaved,
    setFilterSavedConfig,
    setFilterToolOpen,
    setFindReplaceBoardOpen,
    setFindReplaceColumnMenuOpen,
    setFindReplaceConfig,
    setFindReplaceResultTable,
    setFindReplaceSaved,
    setFindReplaceSavedConfig,
    setHoveredSuggestedBoard,
    setNotice,
    setSecondCalculationConfig,
    setSecondCalculationOpen,
    setSecondCalculationResult,
    setSourceCardSelected,
    setSuggestedBoardOpen,
    setTableBoardPhase,
    setTableDataTarget,
    setVisualizeBoardOpen,
    table,
    tableBoardLoadingTimerRef,
    tableBoardReadyTimerRef
  });

  const {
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
  } = useContourTransformBoardActions({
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
  });

  return (
    <section className={[
      "contour-analysis-app",
      canEdit ? "" : "is-viewing",
      isNotionalContourDemo ? "is-notional-contour" : ""
    ].filter(Boolean).join(" ")}>
      <ContourWorkspaceTopbar
        analysisTitle={analysisTitle}
        canEdit={canEdit}
        editModeLabel={editModeLabel}
        editModeMenuOpen={editModeMenuOpen}
        fileCount={files.length || resource.fileCount || 1}
        hasAnalysisResource={Boolean(analysisResource)}
        learnMenuOpen={learnMenuOpen}
        parentFolderName={parentFolderName}
        projectLabel={projectContext?.name ?? resource.projectId}
        saveStatusLabel={saveStatusLabel}
        showSaveStatusTag={showSaveStatusTag}
        onOpenHome={openContourHome}
        onOpenLearn={() => {
          setLearnMenuOpen(false);
          setLearnPanelOpen(true);
        }}
        onOpenSaveDialog={() => openSaveDialog(currentWorkspaceScope())}
        onSelectEditMode={selectEditMode}
        onToggleLearnMenu={() => setLearnMenuOpen((open) => !open)}
        onToggleEditModeMenu={() => setEditModeMenuOpen((open) => !open)}
      />
      <ContourWorkspacePathbar
        onRefresh={() => { refreshSource(); refreshJoinSource(); joinSelectedData.refresh(); }}
        refreshing={loading}
        activeAnalysisPath={activeAnalysisPath}
        activePathTagDraft={pathTagDraft}
        canEdit={canEdit}
        copiedPathName={copiedPathName}
        currentDatasetName={currentDatasetName}
        currentPathName={currentPathName}
        datasetName={datasetName}
        newPathHoveredMenuItem={newPathHoveredMenuItem}
        newPathMenuOpen={newPathMenuOpen}
        newPathMenuRef={newPathMenuRef}
        pathActionsMenuOpen={pathActionsMenuOpen}
        pathRenameDraft={pathRenameDraft}
        pathRenameEditing={pathRenameEditing}
        pathRenameInputRef={pathRenameInputRef}
        pathTagMenuOpen={pathTagMenuOpen}
        pathTabPreviewOpen={pathTabPreviewOpen}
        pathTabPreviewRef={pathTabPreviewRef}
        resultingSetPathName={resultingSetPathName}
        resultingSetPathOpen={resultingSetPathOpen}
        resultingSetPaths={resultingSetPaths}
        onAddResultingSetPathTag={addResultingSetPathTag}
        onCancelResultingSetPathRename={cancelResultingSetPathRename}
        onCommitResultingSetPathRename={commitResultingSetPathRename}
        onCreateCopiedPathFromMenu={createCopiedPathFromMenu}
        onCreateNewPathFromMenu={createNewPathFromMenu}
        onCreateResultingSetPathFromMenu={createResultingSetPathFromMenu}
        onDeleteResultingSetPath={deleteResultingSetPath}
        onDuplicateResultingSetPath={duplicateResultingSetPath}
        onSelectDatasetForNewPath={selectDatasetForNewPath}
        onSelectResultingSetPath={selectResultingSetPath}
        onSelectSourcePath={selectSourcePath}
        onSetNewPathHoveredMenuItem={setNewPathHoveredMenuItem}
        onSetPathRenameDraft={setPathRenameDraft}
        onSetPathTagDraft={setPathTagDraft}
        onStagePathCopy={stagePathCopy}
        onRemoveResultingSetPathTag={removeResultingSetPathTag}
        onStartPathFromResult={startPathFromResult}
        onStartResultingSetPathRename={startResultingSetPathRename}
        onTagResultingSetPath={tagResultingSetPath}
        onToggleNewPathMenu={toggleNewPathMenu}
        onToggleResultingSetPathActionsMenu={toggleResultingSetPathActionsMenu}
        onToggleResultingSetPathPreview={toggleResultingSetPathPreview}
      />
      <ContourWorkspaceRail
        activeProjectLabel={projectContext?.name ?? resource.projectId}
        parametersPanelOpen={parametersPanelOpen}
        onOpenParameters={() => setParametersPanelOpen(true)}
      />
      <main className={[
        "contour-analysis-canvas",
        !isResultingSetPath && appliedMultiColumnState ? "has-applied-multi-column" : "",
        tableDataOpen ? "has-data-drawer" : ""
      ].filter(Boolean).join(" ")}>
        <ContourParametersPanel
          canEdit={canEdit}
          draft={parameterDraft}
          open={parametersPanelOpen}
          parameters={parameters}
          onClose={() => setParametersPanelOpen(false)}
          onCreate={() => {
            setParameterDraft({ ...DEFAULT_CONTOUR_PARAMETER_DRAFT });
            setParametersPanelOpen(true);
          }}
          onDraftChange={setParameterDraft}
          onSave={() => {
            const nextParameter = saveContourParameterDraft(parameterDraft, new Date().toISOString());
            setParameters((current) => [
              nextParameter,
              ...current.filter((parameter) => parameter.id !== nextParameter.id)
            ]);
            setNotice(i18n.t("contourAnalysis.parameterSavedNotice", { name: nextParameter.name }));
          }}
        />
        <ContourWorkspacePrimaryBoards
          activePathName={activePathName}
          activePathTableSizeLabel={activePathTableSizeLabel}
          appliedMultiColumnState={appliedMultiColumnState}
          boardInsertPending={boardInsertPending}
          boardInsertTarget={boardInsertTarget}
          calculationComputing={calculationComputing}
          calculationConfig={calculationConfig}
          calculationResult={calculationResult}
          canEdit={canEdit}
          canEditPath={canEditPath}
          canPasteBoard={canPasteBoard}
          datasetName={datasetName}
          datasetPath={datasetPath}
          distributionMetricColumnId={distributionMetricColumnId}
          distributionSelectedBin={distributionSelectedBin}
          hasCalculationBoard={hasCalculationBoard}
          hasChartBoard={hasChartBoard}
          chartConfig={chartConfig}
          onSaveChartConfig={(config) => {
            setChartConfig(config);
            enqueueAnalysisAutosave(currentBoardState({ chartConfig: config }), "contour-autosave-chart");
          }}
          hasDistributionBoard={hasDistributionBoard}
          hasGridBoard={hasGridBoard}
          hasGroupByBoard={hasGroupByBoard}
          hasHeatmapBoard={hasHeatmapBoard}
          hasHistogramBoard={hasHistogramBoard}
          hasMapBoard={hasMapBoard}
          hasPieBoard={hasPieBoard}
          hasMultiColumnEditorBoard={hasMultiColumnEditorBoard}
          hasPivotTableBoard={hasPivotTableBoard}
          hasSummaryBoard={hasSummaryBoard}
          hasTableBoard={hasTableBoard}
          hasTimeSeriesBoard={hasTimeSeriesBoard}
          histogramColumnId={histogramColumnId}
          histogramColumnMenuOpen={histogramColumnMenuOpen}
          histogramDataLoading={histogramDataLoading}
          histogramDataOpen={histogramDataOpen}
          histogramFilterValue={histogramFilterValue}
          histogramPhase={histogramPhase}
          histogramTable={boardPickerTable}
          histogramUpdatingTransform={histogramUpdatingTransform}
          isResultingSetPath={isResultingSetPath}
          multiColumnApplyPending={multiColumnApplyPending}
          multiColumnDataOpen={multiColumnDataOpen}
          resourceId={resource.resourceId}
          roleCounts={roleCounts}
          secondCalculationConfig={secondCalculationConfig}
          secondCalculationOpen={secondCalculationOpen}
          secondCalculationResult={secondCalculationResult}
          sourceCardSelected={sourceCardSelected}
          sourceDataOpen={sourceDataOpen}
          sourceDescriptionLabel={sourceDescriptionLabel}
          table={table}
          tableBoardDataTitle={tableBoardDataTitle}
          tableBoardPhase={tableBoardPhase}
          tableSizeLabel={tableSizeLabel}
          updatedAtLabel={updatedAtLabel}
          onEditPathFromPath={onEditPathFromPath}
          onInsertBoardFromPath={onInsertBoardFromPath}
          onPasteBoardFromPath={onPasteBoardFromPath}
          onApplyDistributionBin={applyDistributionBin}
          onApplyHistogramFilter={applyHistogramFilter}
          onApplyMultiColumnEditor={applyMultiColumnEditor}
          onCalculateMultiColumnSummary={calculateMultiColumnSummary}
          onCalculationAggregateChange={(aggregate) => updateCalculationConfig({ aggregate })}
          onCalculationColumnChange={(columnId) => updateCalculationConfig({ columnId })}
          onCalculationDescriptionChange={(description) => updateCalculationConfig({ description })}
          onCalculationLabelChange={(label) => updateCalculationConfig({ label })}
          onCloseHistogramConfig={closeHistogramColumnConfig}
          onComputeCalculation={computeCalculation}
          onHideHistogramData={hideHistogramData}
          onHideTableData={hideTableData}
          onOpenChartBoard={() => selectVisualizeBoard("chart")}
          onOpenFilterBoard={() => selectSuggestedBoard("filter")}
          onOpenJoinBoard={selectJoinBoard}
          onRemoveDistributionBin={removeDistributionBin}
          onRemoveHistogramFilter={removeHistogramFilter}
          onSecondCalculationChange={updateSecondCalculationState}
          onSelectDistributionMetricColumn={selectDistributionMetricColumn}
          onSelectHistogramColumn={selectHistogramColumn}
          onSelectSourceCard={selectSourceCard}
          onShowDatasetPreview={openDatasetPreview}
          onShowHistogramData={showHistogramData}
          onShowTableData={(loadingDurationMs) => showTableData("table", loadingDurationMs)}
          onToggleHistogramColumnMenu={() => setHistogramColumnMenuOpen((open) => !open)}
          onUpdateHistogramConfig={updateHistogramColumnConfig}
          onToggleSourceData={() => toggleTableData("source")}
        />

        <ContourWorkspaceBoardPickerArea
          activeEditColumnsItem={activeEditColumnsItem}
          activeConnectionToolItem={activeConnectionToolItem}
          activeFilterToolItem={activeFilterToolItem}
          activeSuggestedCatalogItem={activeSuggestedCatalogItem}
          activeTransformToolItem={activeTransformToolItem}
          activeVisualizeBoard={activeVisualizeBoard}
          canEdit={canEdit}
          editColumnsOpen={editColumnsOpen}
          editColumnsSearch={editColumnsSearch}
          editColumnsTools={editColumnsTools}
          connectionToolItems={connectionToolItems}
          connectionToolOpen={connectionToolOpen}
          filterToolItems={filterToolItems}
          filterToolOpen={filterToolOpen}
          findReplaceSavePending={findReplaceSavePending}
          hasFindReplaceBoard={hasFindReplaceBoard}
          hasHistogramBoard={hasHistogramBoard || hasDistributionBoard}
          hasJoinBoard={hasJoinBoard}
          hasMultiColumnEditorBoard={hasMultiColumnEditorBoard}
          hasTableBoard={hasTableBoard}
          loading={boardInsertPending}
          multiColumnApplied={Boolean(appliedMultiColumnState)}
          multiColumnApplyPending={multiColumnApplyPending}
          notice={notice}
          previewColumns={previewColumns}
          suggestedBoardOpen={suggestedBoardOpen}
          suggestedBoardSearch={suggestedBoardSearch}
          suggestedBoards={suggestedBoards}
          table={boardPickerTable}
          transformToolOpen={transformToolOpen}
          transformToolSearch={transformToolSearch}
          transformTools={transformTools}
          visualizeBoardOpen={visualizeBoardOpen}
          visualizeBoardSearch={visualizeBoardSearch}
          visualizeBoards={visualizeBoards}
          onActivateEditColumnsTool={setActiveEditColumnsTool}
          onCloseBoardPickers={closeBoardPickers}
          onCloseConnectionTool={() => setConnectionToolOpen(false)}
          onCloseEditColumns={() => setEditColumnsOpen(false)}
          onCloseFilterTool={() => setFilterToolOpen(false)}
          onCloseSuggestedBoards={() => setSuggestedBoardOpen(false)}
          onCloseTransformTool={() => setTransformToolOpen(false)}
          onCloseVisualizeBoards={() => setVisualizeBoardOpen(false)}
          onEditColumnsSearchChange={setEditColumnsSearch}
          onConnectionToolFocus={setHoveredSuggestedBoard}
          onFilterToolFocus={setHoveredSuggestedBoard}
          onNotice={setNotice}
          onSelectConvertTypesBoard={selectConvertTypesBoard}
          onSelectEditColumnsTool={(toolId) => {
            if (toolId === "expression") {
              selectExpressionBoard();
              return;
            }
            if (toolId === "combine") {
              selectCombineColumnsBoard();
              return;
            }
            if (toolId === "duplicate") {
              selectDuplicateColumnBoard();
              return;
            }
            if (toolId === "split") {
              selectSplitColumnBoard();
              return;
            }
            if (toolId === "remove") {
              selectRemoveColumnsBoard();
              return;
            }
            if (toolId === "removeDuplicates") {
              selectRemoveDuplicatesBoard();
              return;
            }
            if (toolId === "rename") {
              selectRenameColumnsBoard();
              return;
            }
            if (toolId === "reorderColumns") {
              selectReorderColumnsBoard();
              return;
            }
            if (toolId === "obfuscate") {
              selectObfuscateBoard();
              return;
            }
            if (toolId === "unpivot") {
              selectUnpivotColumnsBoard();
              return;
            }
            selectEditColumnsTool(toolId);
          }}
          onSelectExportBoard={selectExportBoard}
          onSelectFindReplaceBoard={selectFindReplaceBoard}
          onSelectJoinBoard={selectJoinBoard}
          onSelectMacroBoard={selectMacroBoard}
          onSelectMultiColumnEditorBoard={selectMultiColumnEditorBoard}
          onSelectParseDateBoard={selectParseDateBoard}
          onSelectSortBoard={selectSortBoard}
          onSelectTextBoard={selectTextBoard}
          onSelectUngroupRowsBoard={selectUngroupRowsBoard}
          onSelectUnionBoard={selectUnionBoard}
          onSelectSuggestedBoard={selectSuggestedBoard}
          onSelectVisualizeBoard={selectVisualizeBoard}
          onSuggestedBoardFocus={setHoveredSuggestedBoard}
          onSuggestedBoardSearchChange={setSuggestedBoardSearch}
          onTransformToolFocus={setActiveTransformTool}
          onTransformToolSearchChange={setTransformToolSearch}
          onToggleEditColumns={toggleEditColumns}
          onToggleConnectionTool={toggleConnectionTool}
          onToggleFilterTool={toggleFilterTool}
          onToggleSuggestedBoards={toggleSuggestedBoards}
          onToggleTransformTool={toggleTransformTool}
          onToggleVisualizeBoards={toggleVisualizeBoards}
          onVisualizeSearchChange={setVisualizeBoardSearch}
        />

        {hasJoinBoard ? (
          <Suspense fallback={<ContourBoardInsertionLoading label={i18n.t("common.loading")} />}>
            <>
              <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
              <ContourJoinBoard
              boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
              cancelLabel={i18n.t("common.cancel")}
              chooseDatasetLabel={i18n.t("contourAnalysis.chooseDataset")}
              closeLabel={i18n.t("common.close")}
              currentColumns={joinCurrentColumns}
              datasetMenuDatasets={[currentDatasetName]}
              datasetMenuOpen={joinDatasetMenuOpen}
              datasetMenuPaths={[activePathName]}
              datasetsInAnalysisLabel={i18n.t("contourAnalysis.datasetsInAnalysis")}
              joinModeLabel={i18n.t("contourAnalysis.joinMode")}
              menuOpen={joinModeMenuOpen}
              modes={CONTOUR_JOIN_MODES}
              pathsInAnalysisLabel={i18n.t("contourAnalysis.pathsInAnalysis")}
              rootRef={joinBoardRef}
              saveLabel={i18n.t("common.save")}
              availableIncomingColumns={joinSelectedData.data?.table.columns.map(c=>c.id) ?? []}
              savedConfig={joinAppliedConfig}
              selectDatasetLabel={i18n.t("contourAnalysis.selectDatasetTitle")}
              selectedDatasetName={joinSelectedDatasetName}
              selectedMode={joinMode}
              title={joinDataTitle}
              onChangeDataset={openJoinDatasetPicker}
              onClose={closeJoinBoard}
              onDatasetMenuSelect={selectJoinDatasetMenuItem}
              onDatasetMenuToggle={toggleJoinDatasetMenu}
              onModeMenuToggle={toggleJoinModeMenu}
              onModeSelect={selectJoinMode}
              onSave={(config) => {
                if (!joinSelectedDatasetName || !joinSelectedSource || !joinSelectedData.data) {
                  setNotice(joinSelectedData.error ?? i18n.t("contourHome.datasetLoadFailed")); return;
                }
                const resultName = contourJoinResultPathName(activePathName, joinSelectedDatasetName);
                const nextJoinState: ContourJoinState = {
                  source: joinSelectedSource,
                  selectedDatasetName: joinSelectedDatasetName,
                  mode: joinMode,
                  incomingColumns: config.incomingColumns,
                  matchMode: config.matchMode,
                  matchConditions: config.matchConditions,
                  incomingPrefixEnabled: config.incomingPrefixEnabled,
                  incomingPrefix: config.incomingPrefix,
                  removeDuplicateIncomingRows: config.removeDuplicateIncomingRows,
                  resultName
                };
                setJoinAppliedDatasetName(joinSelectedDatasetName);
                setJoinAppliedIncomingColumns(config.incomingColumns);
                setJoinAppliedConfig({...config,source:joinSelectedSource});
                setJoinAppliedResultName(resultName);
                enqueueAnalysisAutosaveRef.current(
                  currentBoardState({ joinBoardOpen: true }),
                  "join-save",
                  { joinState: nextJoinState }
                );
                showTableData("join", 520);
                setNotice(i18n.t("contourAnalysis.joinSaved", {
                  source: activePathName,
                  target: joinSelectedDatasetName
                }));
              }}
              />
            </>
          </Suspense>
        ) : null}

        {contourTransformBoardViewRequested({
          combineBoardOpen,
          duplicateBoardOpen,
          exportBoardOpen,
          expressionBoardOpen,
          inspectionExpressionBoardOpen,
          macroBoardOpen,
          obfuscateBoardOpen,
          removeBoardOpen,
          removeDuplicatesBoardOpen,
          renameBoardOpen,
          reorderBoardOpen,
          sortBoardOpen,
          splitBoardOpen,
          textBoardOpen,
          ungroupBoardOpen,
          unionBoardOpen,
          unpivotBoardOpen
        }) ? (
          <Suspense fallback={<ContourBoardInsertionLoading label={i18n.t("common.loading")} />}>
            <DeferredContourWorkspaceTransformBoards
              combine={{
                open: combineBoardOpen,
                setState: setCombineState,
                state: combineState,
                table: combineInputTable
              }}
              currentBoardState={currentBoardState}
              duplicate={{
                open: duplicateBoardOpen,
                setState: setDuplicateState,
                state: duplicateState,
                table: duplicateInputTable
              }}
              enqueueAnalysisAutosave={enqueueAnalysisAutosave}
              exportBoard={{
                download: downloadExportBoard,
                open: exportBoardOpen,
                setState: setExportState,
                sourceTitle: exportInputTitle,
                state: exportState,
                table: exportInputTable
              }}
              expression={{
                open: expressionBoardOpen,
                parameters,
                setState: setExpressionState,
                state: expressionState,
                table: expressionInputTable
              }}
              flowArrowProps={{
                canEditPath,
                canInsertBoard: canEdit,
                canPasteBoard,
                onEditPath: onEditPathFromPath,
                onInsertBoard: onInsertBoardFromPath,
                onPasteBoard: onPasteBoardFromPath
              }}
              i18n={i18n}
              inspectionExpression={{
                open: inspectionExpressionBoardOpen,
                parameters,
                setState: setInspectionExpressionState,
                state: inspectionExpressionState,
                table: expressionDataTable
              }}
              macro={{
                open: macroBoardOpen,
                setState: setMacroState,
                state: macroState,
                table: macroInputTable
              }}
              obfuscate={{
                columnLabel: obfuscateColumnLabel,
                open: obfuscateBoardOpen,
                setState: setObfuscateState,
                state: obfuscateState,
                table: obfuscateInputTable
              }}
              remove={{
                open: removeBoardOpen,
                setState: setRemoveState,
                state: removeState,
                table: removeInputTable
              }}
              removeDuplicates={{
                open: removeDuplicatesBoardOpen,
                removedCount: removeDuplicatesRemovedCount,
                setState: setRemoveDuplicatesState,
                state: removeDuplicatesState,
                table: removeDuplicatesInputTable
              }}
              rename={{
                open: renameBoardOpen,
                renameCount,
                setState: setRenameState,
                state: renameState,
                table: renameInputTable
              }}
              reorder={{
                open: reorderBoardOpen,
                setState: setReorderState,
                state: reorderState,
                table: reorderInputTable
              }}
              setNotice={setNotice}
              showTableData={showTableData}
              sort={{
                columnLabel: sortColumnLabel,
                open: sortBoardOpen,
                setState: setSortState,
                state: sortState,
                table: sortInputTable
              }}
              split={{
                open: splitBoardOpen,
                setState: setSplitState,
                state: splitState,
                table: splitInputTable
              }}
              text={{
                open: textBoardOpen,
                setState: setTextState,
                state: textState
              }}
              ungroup={{
                open: ungroupBoardOpen,
                setState: setUngroupState,
                state: ungroupState,
                table: ungroupInputTable
              }}
              union={{
                activePathName,
                currentDatasetName,
                open: unionBoardOpen,
                setState: setUnionState,
                state: unionState,
                table: unionInputTable
              }}
              unpivot={{
                open: unpivotBoardOpen,
                setState: setUnpivotState,
                state: unpivotState,
                table: unpivotInputTable,
                valueColumnCount: unpivotValueColumnCount
              }}
            />
          </Suspense>
        ) : null}
        {contourSecondaryBoardViewRequested({
          boardInsertPending,
          boardInsertTarget,
          hasConvertTypesBoard,
          hasFilterBoard,
          hasFindReplaceBoard
        }) ? (
          <Suspense fallback={<ContourBoardInsertionLoading label={i18n.t("common.loading")} />}>
            <DeferredContourWorkspaceSecondaryBoards
              activeSuggestedCatalogItem={activeSuggestedCatalogItem}
              boardInsertPending={boardInsertPending}
              boardInsertTarget={boardInsertTarget}
              canEdit={canEdit}
              convertTypesBoardRef={convertTypesBoardRef}
              convertTypesColumnMenuOpen={convertTypesColumnMenuOpen}
              convertTypesConfig={convertTypesConfig}
              convertTypesDataOpen={convertTypesDataOpen}
              convertTypesDataTable={convertTypesDataTable}
              convertTypesDataTitle={convertTypesDataTitle}
              convertTypesSavedConfig={convertTypesSavedConfig}
              filterBoardRef={filterBoardRef}
              filterColumnMenuOpen={filterColumnMenuOpen}
              filterConfig={filterConfig}
              filterInputTable={filterInputTable}
              joinAvailable={hasJoinBoard}
              filterDataOpen={filterDataOpen}
              filterDataTable={filterDataTable}
              filterDataTitle={filterDataTitle}
              filterOperatorMenuOpen={filterOperatorMenuOpen}
              filterSaved={filterSaved}
              parameters={parameters}
              findReplaceBoardRef={findReplaceBoardRef}
              findReplaceColumnMenuOpen={findReplaceColumnMenuOpen}
              findReplaceConfig={findReplaceConfig}
              findReplaceDataTable={findReplaceDataTable}
              findReplaceSavePending={findReplaceSavePending}
              findReplaceSaved={findReplaceSaved}
              hasConvertTypesBoard={hasConvertTypesBoard}
              hasFilterBoard={hasFilterBoard}
              hasFindReplaceBoard={hasFindReplaceBoard}
              multiColumnDataTable={multiColumnDataTable}
              previewColumns={previewColumns}
              suggestedBoardOpen={suggestedBoardOpen}
              suggestedBoardSearch={suggestedBoardSearch}
              suggestedBoards={suggestedBoards}
              tableDataLoading={tableDataLoading}
              tableDataTarget={tableDataTarget}
              hideTableData={hideTableData}
              cancelConvertTypesBoard={cancelConvertTypesBoard}
              cancelFilterBoard={cancelFilterBoard}
              cancelFindReplaceBoard={cancelFindReplaceBoard}
              canEditPath={canEditPath}
              canPasteBoard={canPasteBoard}
              closeFilterBoard={closeFilterBoard}
              onEditPathFromPath={onEditPathFromPath}
              onInsertBoardFromPath={onInsertBoardFromPath}
              onPasteBoardFromPath={onPasteBoardFromPath}
              saveConvertTypesBoard={saveConvertTypesBoard}
              saveFilterBoard={saveFilterBoard}
              saveFindReplaceBoard={saveFindReplaceBoard}
              selectCombineColumnsBoard={selectCombineColumnsBoard}
              selectConvertTypesBoard={selectConvertTypesBoard}
              selectDuplicateColumnBoard={selectDuplicateColumnBoard}
              selectExpressionBoard={selectExpressionBoard}
              selectExportBoard={selectExportBoard}
              selectFindReplaceBoard={selectFindReplaceBoard}
              selectJoinBoard={selectJoinBoard}
              selectMultiColumnEditorBoard={selectMultiColumnEditorBoard}
              selectObfuscateBoard={selectObfuscateBoard}
              selectParseDateBoard={selectParseDateBoard}
              selectRemoveColumnsBoard={selectRemoveColumnsBoard}
              selectRemoveDuplicatesBoard={selectRemoveDuplicatesBoard}
              selectRenameColumnsBoard={selectRenameColumnsBoard}
              selectReorderColumnsBoard={selectReorderColumnsBoard}
              selectSplitColumnBoard={selectSplitColumnBoard}
              selectSortBoard={selectSortBoard}
              selectTextBoard={selectTextBoard}
              selectUnpivotColumnsBoard={selectUnpivotColumnsBoard}
              selectUngroupRowsBoard={selectUngroupRowsBoard}
              selectUnionBoard={selectUnionBoard}
              selectSuggestedBoard={selectSuggestedBoard}
              selectVisualizeBoard={selectVisualizeBoard}
              setConvertTypesColumnMenuOpen={setConvertTypesColumnMenuOpen}
              setFilterColumnMenuOpen={setFilterColumnMenuOpen}
              setFilterOperatorMenuOpen={setFilterOperatorMenuOpen}
              setFindReplaceColumnMenuOpen={setFindReplaceColumnMenuOpen}
              setHoveredSuggestedBoard={setHoveredSuggestedBoard}
              setNotice={setNotice}
              setSuggestedBoardOpen={setSuggestedBoardOpen}
              setSuggestedBoardSearch={setSuggestedBoardSearch}
              showTableData={showTableData}
              updateConvertTypesConfig={updateConvertTypesConfig}
              updateConvertTypesTitle={updateConvertTypesTitle}
              updateFilterConfig={updateFilterConfig}
              updateFilterRule={updateFilterRule}
              updateFindReplaceConfig={updateFindReplaceConfig}
            />
          </Suspense>
        ) : null}
        <ContourWorkspaceResultDataBars
          activeDataTitle={activeDataTitle}
          activePathTable={activePathTable}
          activePathTableSizeLabel={activePathTableSizeLabel}
          appliedMultiColumnState={appliedMultiColumnState}
          canEdit={canEdit}
          combineDataOpen={combineDataOpen}
          combineDataTable={combineDataTable}
          combineDataTableSizeLabel={combineDataTableSizeLabel}
          combineDataTitle={combineDataTitle}
          duplicateDataOpen={duplicateDataOpen}
          duplicateDataTable={duplicateDataTable}
          duplicateDataTableSizeLabel={duplicateDataTableSizeLabel}
          duplicateDataTitle={duplicateDataTitle}
          splitDataOpen={splitDataOpen}
          splitDataTable={splitDataTable}
          splitDataTableSizeLabel={splitDataTableSizeLabel}
          splitDataTitle={splitDataTitle}
          ungroupDataOpen={ungroupDataOpen}
          ungroupDataTable={ungroupDataTable}
          ungroupDataTableSizeLabel={ungroupDataTableSizeLabel}
          ungroupDataTitle={ungroupDataTitle}
          removeDataOpen={removeDataOpen}
          removeDataTable={removeDataTable}
          removeDataTableSizeLabel={removeDataTableSizeLabel}
          removeDataTitle={removeDataTitle}
          renameDataOpen={renameDataOpen}
          renameDataTable={renameDataTable}
          renameDataTableSizeLabel={renameDataTableSizeLabel}
          renameDataTitle={renameDataTitle}
          reorderDataOpen={reorderDataOpen}
          reorderDataTable={reorderDataTable}
          reorderDataTableSizeLabel={reorderDataTableSizeLabel}
          reorderDataTitle={reorderDataTitle}
          obfuscateDataOpen={obfuscateDataOpen}
          obfuscateDataTable={obfuscateDataTable}
          obfuscateDataTableSizeLabel={obfuscateDataTableSizeLabel}
          obfuscateDataTitle={obfuscateDataTitle}
          unpivotDataOpen={unpivotDataOpen}
          unpivotDataTable={unpivotDataTable}
          unpivotDataTableSizeLabel={unpivotDataTableSizeLabel}
          unpivotDataTitle={unpivotDataTitle}
          macroDataOpen={macroDataOpen}
          macroDataTable={macroDataTable}
          macroDataTableSizeLabel={macroDataTableSizeLabel}
          macroDataTitle={macroDataTitle}
          sortDataOpen={sortDataOpen}
          sortDataTable={sortDataTable}
          sortDataTableSizeLabel={sortDataTableSizeLabel}
          sortDataTitle={sortDataTitle}
          removeDuplicatesDataOpen={removeDuplicatesDataOpen}
          removeDuplicatesDataTable={removeDuplicatesDataTable}
          removeDuplicatesDataTableSizeLabel={removeDuplicatesDataTableSizeLabel}
          removeDuplicatesDataTitle={removeDuplicatesDataTitle}
          convertTypesDataOpen={convertTypesDataOpen}
          convertTypesDataTable={convertTypesDataTable}
          convertTypesDataTitle={convertTypesDataTitle}
          filterDataOpen={filterDataOpen}
          filterDataTable={filterDataTable}
          filterDataTitle={filterDataTitle}
          expressionDataOpen={tableDataOpen && tableDataTarget === "expression"}
          expressionDataTable={finalExpressionDataTable}
          expressionDataTableSizeLabel={expressionDataTableSizeLabel}
          expressionDataTitle={expressionDataTitle}
          findReplaceDataOpen={findReplaceDataOpen}
          findReplaceDataTable={findReplaceDataTable}
          findReplaceDataTitle={findReplaceDataTitle}
          findReplaceSavePending={findReplaceSavePending}
          hasConvertTypesBoard={hasConvertTypesBoard}
          hasCombineBoard={combineBoardOpen}
          hasDuplicateBoard={duplicateBoardOpen}
          hasSplitBoard={splitBoardOpen}
          hasUngroupBoard={ungroupBoardOpen}
          hasRemoveBoard={removeBoardOpen}
          hasRenameBoard={renameBoardOpen}
          hasReorderBoard={reorderBoardOpen}
          hasObfuscateBoard={obfuscateBoardOpen}
          hasUnpivotBoard={unpivotBoardOpen}
          hasMacroBoard={macroBoardOpen}
          hasSortBoard={sortBoardOpen}
          hasRemoveDuplicatesBoard={removeDuplicatesBoardOpen && removeDuplicatesState.saved}
          hasExpressionBoard={hasExpressionBoard}
          hasFilterBoard={hasFilterBoard}
          hasFindReplaceBoard={hasFindReplaceBoard}
          hasJoinBoard={hasJoinBoard}
          hasUnionBoard={hasUnionBoard}
          hasMultiColumnEditorBoard={hasMultiColumnEditorBoard}
          hasTableBoard={hasTableBoard}
          isResultingSetPath={isResultingSetPath}
          joinDataOpen={joinDataOpen}
          joinDataTable={joinDataTable}
          joinDataTableSizeLabel={joinDataTableSizeLabel}
          joinDataTitle={joinDataTitle}
          unionDataOpen={unionDataOpen}
          unionDataTable={unionDataTable}
          unionDataTableSizeLabel={unionDataTableSizeLabel}
          unionDataTitle={unionDataTitle}
          multiColumnApplyPending={multiColumnApplyPending}
          multiColumnDataOpen={multiColumnDataOpen}
          multiColumnDataTable={multiColumnDataTable}
          multiColumnDataTitle={multiColumnDataTitle}
          table={table}
          tableDataLoading={tableDataLoading || (hasJoinBoard && joinSourceLoading)}
          tableDataOpen={tableDataOpen}
          tableDataTarget={tableDataTarget}
          tableSizeLabel={tableSizeLabel}
          onCalculateSummary={() => selectVisualizeBoard("calculation")}
          onConvertToPipelineBuilder={convertResultToPipelineBuilder}
          onHideTableData={hideTableData}
          onOpenSourceAnalysis={isSavedResultDataset ? openSavedResultSourceAnalysis : undefined}
          onSaveAsDataset={saveResultAsDataset}
          saveAsDatasetLabel={isSavedResultDataset ? i18n.t("contourAnalysis.updateDataset") : undefined}
          saveAsDatasetPending={savingResultDataset}
          sourceAnalysisName={isSavedResultDataset ? savedResultSourceAnalysisName ?? undefined : undefined}
          onStartPathFromResult={startPathFromResult}
          onToggleTableData={toggleTableData}
        />
      </main>
      {learnPanelOpen ? (
        <ContourWorkspaceLearnPanel
          datasetName={datasetName}
          tableSizeLabel={tableSizeLabel}
          onClose={() => setLearnPanelOpen(false)}
          onOpenJoin={() => {
            setLearnPanelOpen(false);
            selectJoinBoard();
          }}
          onStartNewPathFromResult={() => {
            setLearnPanelOpen(false);
            startPathFromResult();
          }}
          onOpenSuggested={() => {
            setLearnPanelOpen(false);
            setSuggestedBoardOpen(true);
          }}
          onShowData={() => {
            setLearnPanelOpen(false);
            showTableData("source", 160);
          }}
        />
      ) : null}
      <ContourWorkspaceOverlays
        isNotionalContourDemo={isNotionalContourDemo}
        joinDatasetPickerFolderItems={filteredJoinDatasetPickerFolderItems}
        joinDatasetPickerFolderLoading={joinDatasetPickerFolderLoading}
        joinDatasetPickerFolderOpen={joinDatasetPickerFolderOpen}
        joinDatasetPickerItems={filteredJoinDatasetPickerItems}
        joinDatasetPickerLoading={joinDatasetPickerLoading}
        joinDatasetPickerOpen={joinDatasetPickerOpen}
        joinDatasetPickerSearch={joinDatasetPickerSearch}
        joinDatasetPickerSelection={joinDatasetPickerSelection}
        joinPickerCurrentFolderName={parentFolderName ?? "Deep Dive: Data Analysis in Contour"}
        joinPickerProjectName={projectContext?.name ?? metadataString(resource.metadata, "projectName") ?? resource.projectId}
        saveDialogOpen={saveDialogOpen}
        saveInputRef={saveInputRef}
        saveLocationLabel={saveLocationLabel}
        saveLocationLoading={saveLocationLoading}
        saveName={saveName}
        saveNameAccepted={saveNameAccepted}
        saveNameConflict={saveNameConflict}
        saveNameEdited={saveNameEdited}
        saveNameSuggestions={saveNameSuggestions}
        saveSubmitDisabled={saveSubmitDisabled}
        saving={saving}
        showSaveNameSuggestions={showSaveNameSuggestions}
        onCloseJoinDatasetPicker={closeJoinDatasetPicker}
        onCloseSaveDialog={closeSaveDialog}
        onJoinDatasetPickerSearchChange={setJoinDatasetPickerSearch}
        onJoinDatasetPickerSelectionChange={setJoinDatasetPickerSelection}
        onOpenJoinDatasetPickerFolder={openJoinDatasetPickerFolder}
        onSaveNameChange={(value) => {
          setSaveName(value);
          setSaveNameEdited(true);
        }}
        onSaveNameFocusChange={setSaveNameFocused}
        onSaveNameSuggestionSelect={(candidate) => {
          setSaveName(candidate.name);
          setSaveNameEdited(true);
          setSaveNameFocused(true);
        }}
        onSelectJoinDatasetFromPicker={selectJoinDatasetFromPicker}
        onSubmitSave={saveAnalysisPath}
      />
    </section>
  );
}
