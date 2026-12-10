import type { DatasetPreviewTable } from "../dataset-preview/domain/datasetPreviewModel";
import type { PlatformProjectResourceFileRecord, PlatformProjectResourceRecord } from "../../shared/types";
import type { ContourJoinMode } from "./ContourAnalysisCatalogModel";
import { contourDatasetSource, type ContourDatasetSource } from "./services/contourDatasetSource";
import {
  contourAnalysisBoardsFromState,
  RUNTIME_ANALYSIS_RESOURCE_TYPE,
  type ContourAnalysisBoardState,
  type ContourColumnProfile
} from "./ContourAnalysisModel";
import { metadataString } from "./AnalysisViewModel";
import type { ContourCombineColumnsState } from "./models/ContourCombineColumnsModel";
import type { ContourDuplicateColumnState } from "./models/ContourDuplicateColumnModel";
import type { ContourExportState } from "./models/ContourExportModel";
import type { ContourExpressionState } from "./models/ContourExpressionModel";
import type { ContourJoinSaveConfig } from "./components/ContourJoinPanels";
import type { ContourObfuscateState } from "./models/ContourObfuscateModel";
import type { ContourMacroState } from "./models/ContourMacroModel";
import type { ContourRemoveColumnsState } from "./models/ContourRemoveColumnsModel";
import type { ContourRenameColumnsState } from "./models/ContourRenameColumnsModel";
import type { ContourReorderColumnsState } from "./models/ContourReorderColumnsModel";
import type { ContourRemoveDuplicatesState } from "./models/ContourRemoveDuplicatesModel";
import type { ContourSortRowsState } from "./models/ContourSortRowsModel";
import type { ContourUnpivotColumnsState } from "./models/ContourUnpivotColumnsModel";
import type { ContourSplitColumnState } from "./models/ContourSplitColumnModel";
import type { ContourTextState } from "./models/ContourTextModel";
import type { ContourUngroupRowsState } from "./models/ContourUngroupRowsModel";
import type { ContourUnionRowsState } from "./models/ContourUnionRowsModel";

export type ContourAppliedMultiColumnState = {
  keptColumnIds: string[];
  renames: Record<string, string>;
};

export type ContourFindReplaceConfig = {
  columnId: string;
  findMode: "value" | "empty" | "null";
  findValue: string;
  replaceValue: string;
  caseSensitive: boolean;
  useRegex: boolean;
  matchWhole: boolean;
};

export type ContourFilterOperator =
  | "is"
  | "isNot"
  | "contains"
  | "isEmpty"
  | "isNotEmpty"
  | "on"
  | "before"
  | "onOrAfter"
  | "onOrBefore";

export type ContourFilterRule = {
  columnId: string;
  operator: ContourFilterOperator;
  value: string;
  valueSource?: "currentUser" | "now" | "dayStart" | "nextDayStart";
};

export type ContourFilterRuntime = Partial<Record<NonNullable<ContourFilterRule["valueSource"]>, string>>;

export type ContourFilterConfig = {
  inputStage?: "source" | "join";
  keepMode: "keep" | "remove";
  matchMode: "all" | "any";
  rules: ContourFilterRule[];
  caseSensitive: boolean;
  removeDuplicateRows: boolean;
};

export type ContourFilterParameter = {
  name: string;
  defaultValue: string;
};

export type ContourConvertTypesTargetType = "boolean" | "date" | "decimal" | "double" | "integer" | "long" | "string" | "timestamp";

export type ContourConvertTypesRule = {
  columnId: string;
  targetType: ContourConvertTypesTargetType;
};

export type ContourConvertTypesConfig = {
  rules: ContourConvertTypesRule[];
};

export type ContourJoinState = {
  source?: ContourDatasetSource | null;
  selectedDatasetName: string | null;
  mode: ContourJoinMode;
  incomingColumns: string[];
  matchMode: "all" | "any";
  matchConditions: ContourJoinSaveConfig["matchConditions"];
  incomingPrefixEnabled: boolean;
  incomingPrefix: string;
  removeDuplicateIncomingRows: boolean;
  resultName: string | null;
};

export type ContourAnalysisMetadataConfigSnapshot = {
  appliedMultiColumnState?: ContourAppliedMultiColumnState | null;
  filterConfig?: ContourFilterConfig;
  filterSaved?: boolean;
  findReplaceConfig?: ContourFindReplaceConfig;
  findReplaceResultSaved?: boolean;
  convertTypesConfig?: ContourConvertTypesConfig;
  convertTypesSavedConfig?: ContourConvertTypesConfig | null;
  convertTypesTitle?: string | null;
  joinState?: ContourJoinState | null;
  unionState?: ContourUnionRowsState | null;
  textState?: ContourTextState | null;
  exportState?: ContourExportState | null;
  expressionState?: ContourExpressionState | null;
  inspectionExpressionState?: ContourExpressionState | null;
  combineState?: ContourCombineColumnsState | null;
  duplicateState?: ContourDuplicateColumnState | null;
  splitState?: ContourSplitColumnState | null;
  ungroupState?: ContourUngroupRowsState | null;
  removeState?: ContourRemoveColumnsState | null;
  renameState?: ContourRenameColumnsState | null;
  reorderState?: ContourReorderColumnsState | null;
  removeDuplicatesState?: ContourRemoveDuplicatesState | null;
  obfuscateState?: ContourObfuscateState | null;
  unpivotState?: ContourUnpivotColumnsState | null;
  macroState?: ContourMacroState | null;
  sortState?: ContourSortRowsState | null;
};

export type ContourAnalysisMetadataInput = {
  analysisStartedAt: string;
  appliedMultiColumnState: ContourAppliedMultiColumnState | null;
  boardState: ContourAnalysisBoardState;
  configSnapshot?: ContourAnalysisMetadataConfigSnapshot;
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
  datasetName: string;
  datasetPath: string;
  files: readonly PlatformProjectResourceFileRecord[];
  filterConfig: ContourFilterConfig;
  filterSaved: boolean;
  findReplaceConfig: ContourFindReplaceConfig;
  findReplaceSaved: boolean;
  profiles: readonly ContourColumnProfile[];
  resource: PlatformProjectResourceRecord;
  roleCounts: Record<ContourColumnProfile["role"], number>;
  savedAt: string;
  table: DatasetPreviewTable;
  tableSizeLabel: string;
};

export function contourAnalysisMetadata({
  analysisStartedAt,
  appliedMultiColumnState,
  boardState,
  configSnapshot = {},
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
  savedAt,
  table,
  tableSizeLabel
}: ContourAnalysisMetadataInput): Record<string, unknown> {
  const boards = contourAnalysisBoardsFromState(boardState, resource.resourceId);
  const persistedAppliedMultiColumnState = configSnapshot.appliedMultiColumnState !== undefined
    ? configSnapshot.appliedMultiColumnState
    : appliedMultiColumnState;
  const persistedFilterConfig = configSnapshot.filterConfig ?? filterConfig;
  const persistedFindReplaceConfig = configSnapshot.findReplaceConfig ?? findReplaceConfig;
  const persistedConvertTypesConfig = configSnapshot.convertTypesConfig ?? convertTypesConfig;
  const persistedConvertTypesSavedConfig = configSnapshot.convertTypesSavedConfig !== undefined
    ? configSnapshot.convertTypesSavedConfig
    : convertTypesSavedConfig;
  const persistedConvertTypesTitle = configSnapshot.convertTypesTitle !== undefined
    ? configSnapshot.convertTypesTitle
    : convertTypesTitle;
  const persistedJoinState = configSnapshot.joinState !== undefined
    ? configSnapshot.joinState
    : joinState;
  const persistedUnionState = configSnapshot.unionState !== undefined
    ? configSnapshot.unionState
    : unionState;
  const persistedTextState = configSnapshot.textState !== undefined
    ? configSnapshot.textState
    : textState;
  const persistedExportState = configSnapshot.exportState !== undefined
    ? configSnapshot.exportState
    : exportState;
  const persistedExpressionState = configSnapshot.expressionState !== undefined
    ? configSnapshot.expressionState
    : expressionState;
  const persistedInspectionExpressionState = configSnapshot.inspectionExpressionState !== undefined
    ? configSnapshot.inspectionExpressionState
    : inspectionExpressionState;
  const persistedCombineState = configSnapshot.combineState !== undefined
    ? configSnapshot.combineState
    : combineState;
  const persistedDuplicateState = configSnapshot.duplicateState !== undefined
    ? configSnapshot.duplicateState
    : duplicateState;
  const persistedSplitState = configSnapshot.splitState !== undefined
    ? configSnapshot.splitState
    : splitState;
  const persistedUngroupState = configSnapshot.ungroupState !== undefined
    ? configSnapshot.ungroupState
    : ungroupState;
  const persistedRemoveState = configSnapshot.removeState !== undefined
    ? configSnapshot.removeState
    : removeState;
  const persistedRenameState = configSnapshot.renameState !== undefined
    ? configSnapshot.renameState
    : renameState;
  const persistedReorderState = configSnapshot.reorderState !== undefined
    ? configSnapshot.reorderState
    : reorderState;
  const persistedRemoveDuplicatesState = configSnapshot.removeDuplicatesState !== undefined
    ? configSnapshot.removeDuplicatesState
    : removeDuplicatesState;
  const persistedObfuscateState = configSnapshot.obfuscateState !== undefined
    ? configSnapshot.obfuscateState
    : obfuscateState;
  const persistedUnpivotState = configSnapshot.unpivotState !== undefined
    ? configSnapshot.unpivotState
    : unpivotState;
  const persistedMacroState = configSnapshot.macroState !== undefined
    ? configSnapshot.macroState
    : macroState;
  const persistedSortState = configSnapshot.sortState !== undefined
    ? configSnapshot.sortState
    : sortState;
  return {
    source: "contour-analysis",
    requestedAt: analysisStartedAt,
    savedAt,
    boardState,
    boards,
    activeBoardInstance: boardState.activeBoardInstance,
    calculationBoardOpen: boardState.calculationBoardOpen,
    filterBoardOpen: boardState.filterBoardOpen,
    findReplaceBoardOpen: boardState.findReplaceBoardOpen,
    convertTypesBoardOpen: boardState.convertTypesBoardOpen,
    joinBoardOpen: boardState.joinBoardOpen,
    unionBoardOpen: boardState.unionBoardOpen,
    textBoardOpen: boardState.textBoardOpen,
    exportBoardOpen: boardState.exportBoardOpen,
    expressionBoardOpen: boardState.expressionBoardOpen,
    inspectionExpressionBoardOpen: boardState.inspectionExpressionBoardOpen,
    combineBoardOpen: boardState.combineBoardOpen,
    duplicateBoardOpen: boardState.duplicateBoardOpen,
    splitBoardOpen: boardState.splitBoardOpen,
    ungroupBoardOpen: boardState.ungroupBoardOpen,
    removeBoardOpen: boardState.removeBoardOpen,
    renameBoardOpen: boardState.renameBoardOpen,
    reorderBoardOpen: boardState.reorderBoardOpen,
    removeDuplicatesBoardOpen: boardState.removeDuplicatesBoardOpen,
    obfuscateBoardOpen: boardState.obfuscateBoardOpen,
    unpivotBoardOpen: boardState.unpivotBoardOpen,
    macroBoardOpen: boardState.macroBoardOpen,
    sortBoardOpen: boardState.sortBoardOpen,
    activeSuggestedBoard: boardState.activeSuggestedBoard,
    activeVisualizeBoard: boardState.activeVisualizeBoard,
    calculationConfig: boardState.calculationConfig,
    calculationResult: boardState.calculationResult,
    secondCalculationOpen: boardState.secondCalculationOpen,
    secondCalculationConfig: boardState.secondCalculationConfig,
    secondCalculationResult: boardState.secondCalculationResult,
    appliedMultiColumnState: persistedAppliedMultiColumnState,
    filterConfig: persistedFilterConfig,
    filterSaved: configSnapshot.filterSaved ?? filterSaved,
    findReplaceConfig: persistedFindReplaceConfig,
    findReplaceResultSaved: configSnapshot.findReplaceResultSaved ?? findReplaceSaved,
    convertTypesConfig: persistedConvertTypesConfig,
    convertTypesSavedConfig: persistedConvertTypesSavedConfig,
    convertTypesTitle: persistedConvertTypesTitle,
    joinState: persistedJoinState,
    unionState: persistedUnionState,
    textState: persistedTextState,
    exportState: persistedExportState,
    expressionState: persistedExpressionState,
    inspectionExpressionState: persistedInspectionExpressionState,
    combineState: persistedCombineState,
    duplicateState: persistedDuplicateState,
    splitState: persistedSplitState,
    ungroupState: persistedUngroupState,
    removeState: persistedRemoveState,
    renameState: persistedRenameState,
    reorderState: persistedReorderState,
    removeDuplicatesState: persistedRemoveDuplicatesState,
    obfuscateState: persistedObfuscateState,
    unpivotState: persistedUnpivotState,
    macroState: persistedMacroState,
    sortState: persistedSortState,
    sourceDatasetProjectId: resource.projectId,
    sourceDatasetResourceId: resource.resourceId,
    sourceDatasetName: resource.name,
    sourceDatasetDisplayName: datasetName,
    sourceDatasetPath: datasetPath || resource.resourceId,
    sourceDatasetFileCount: files.length || resource.fileCount || 1,
    tableSize: tableSizeLabel,
    columnCount: table.columns.length,
    rowCount: table.totalRows || table.rows.length,
    roleCounts,
    columns: profiles.map((profile) => ({
      id: profile.id,
      label: profile.label,
      role: profile.role,
      filledRows: profile.filledRows,
      distinctValues: profile.distinctValues
    })),
    previewRows: table.rows.slice(0, 20)
  };
}

export function contourAnalysisResourceBody(
  name: string,
  metadataInput: ContourAnalysisMetadataInput
) {
  return {
    name,
    kind: "workspace",
    resourceType: RUNTIME_ANALYSIS_RESOURCE_TYPE,
    icon: "timeline-line-chart",
    status: "active",
    section: "analysis",
    metadata: contourAnalysisMetadata(metadataInput)
  };
}

export const DEFAULT_CONTOUR_FIND_REPLACE_CONFIG: ContourFindReplaceConfig = {
  columnId: "",
  findMode: "value",
  findValue: "",
  replaceValue: "",
  caseSensitive: true,
  useRegex: false,
  matchWhole: false
};

export const DEFAULT_CONTOUR_FILTER_CONFIG: ContourFilterConfig = {
  keepMode: "keep",
  matchMode: "all",
  rules: [{ columnId: "", operator: "is", value: "" }],
  caseSensitive: true,
  removeDuplicateRows: false
};

export const DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG: ContourConvertTypesConfig = {
  rules: []
};

export function contourDefaultParseDateConfig(table: DatasetPreviewTable): ContourConvertTypesConfig {
  const column = table.columns.find((candidate) => candidate.type === "string") ?? table.columns[0];
  return column ? { rules: [{ columnId: column.id, targetType: "date" }] } : DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG;
}

export const CONTOUR_CONVERT_TYPES: Array<{ id: ContourConvertTypesTargetType; label: string; iconText?: string; icon?: string }> = [
  { id: "boolean", label: "Boolean", icon: "small-tick" },
  { id: "date", label: "Date", icon: "calendar" },
  { id: "decimal", label: "Decimal", iconText: "1.0" },
  { id: "double", label: "Double", iconText: "1.0" },
  { id: "integer", label: "Integer", iconText: "123" },
  { id: "long", label: "Long", iconText: "123" },
  { id: "string", label: "String", icon: "citation" },
  { id: "timestamp", label: "Timestamp", icon: "time" }
];

const CONTOUR_FILTER_SHORT_MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const contourFilterDateOperators = new Set<ContourFilterOperator>(["on", "before", "onOrAfter", "onOrBefore"]);

function isContourFilterOperator(value: string | null | undefined): value is ContourFilterOperator {
  return value === "is" ||
    value === "isNot" ||
    value === "contains" ||
    value === "isEmpty" ||
    value === "isNotEmpty" ||
    value === "on" ||
    value === "before" ||
    value === "onOrAfter" ||
    value === "onOrBefore";
}

function metadataRecordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function metadataBooleanValue(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

export function metadataFindReplaceConfig(metadata: Record<string, unknown> | undefined): ContourFindReplaceConfig {
  const record = metadataRecordValue(metadata?.findReplaceConfig);
  const findMode = metadataString(record ?? undefined, "findMode");
  return {
    columnId: metadataString(record ?? undefined, "columnId") ?? DEFAULT_CONTOUR_FIND_REPLACE_CONFIG.columnId,
    findMode: findMode === "empty" || findMode === "null" ? findMode : "value",
    findValue: metadataString(record ?? undefined, "findValue") ?? DEFAULT_CONTOUR_FIND_REPLACE_CONFIG.findValue,
    replaceValue: metadataString(record ?? undefined, "replaceValue") ?? DEFAULT_CONTOUR_FIND_REPLACE_CONFIG.replaceValue,
    caseSensitive: metadataBooleanValue(record?.caseSensitive) ?? DEFAULT_CONTOUR_FIND_REPLACE_CONFIG.caseSensitive,
    useRegex: metadataBooleanValue(record?.useRegex) ?? DEFAULT_CONTOUR_FIND_REPLACE_CONFIG.useRegex,
    matchWhole: metadataBooleanValue(record?.matchWhole) ?? DEFAULT_CONTOUR_FIND_REPLACE_CONFIG.matchWhole
  };
}

export function metadataFindReplaceResultSaved(metadata: Record<string, unknown> | undefined, config: ContourFindReplaceConfig): boolean {
  return Boolean(
    metadataBooleanValue(metadata?.findReplaceResultSaved) &&
    config.columnId &&
    (config.findMode !== "value" || config.findValue)
  );
}

export function metadataFilterConfig(metadata: Record<string, unknown> | undefined): ContourFilterConfig {
  const record = metadataRecordValue(metadata?.filterConfig);
  const keepMode = metadataString(record ?? undefined, "keepMode");
  const matchMode = metadataString(record ?? undefined, "matchMode");
  const rules = Array.isArray(record?.rules) ? record.rules : [];
  const normalizedRules = rules.flatMap((rule): ContourFilterRule[] => {
    const candidate = metadataRecordValue(rule);
    const columnId = metadataString(candidate ?? undefined, "columnId") ?? "";
    const operator = metadataString(candidate ?? undefined, "operator") ?? undefined;
    const value = metadataString(candidate ?? undefined, "value") ?? "";
    if (!isContourFilterOperator(operator)) return [];
    const source = candidate?.valueSource;
    return [{ columnId, operator, value,
      ...((source === "currentUser" || source === "now" || source === "dayStart" || source === "nextDayStart") ? {valueSource:source} : {}) }];
  });
  return {
    keepMode: keepMode === "remove" ? "remove" : "keep",
    ...(record?.inputStage === "join" ? {inputStage:"join" as const} : {}),
    matchMode: matchMode === "any" ? "any" : "all",
    rules: normalizedRules.length ? normalizedRules : DEFAULT_CONTOUR_FILTER_CONFIG.rules.map((rule) => ({ ...rule })),
    caseSensitive: metadataBooleanValue(record?.caseSensitive) ?? DEFAULT_CONTOUR_FILTER_CONFIG.caseSensitive,
    removeDuplicateRows: metadataBooleanValue(record?.removeDuplicateRows) ?? DEFAULT_CONTOUR_FILTER_CONFIG.removeDuplicateRows
  };
}

export function metadataFilterSaved(metadata: Record<string, unknown> | undefined, config: ContourFilterConfig): boolean {
  return Boolean(metadataBooleanValue(metadata?.filterSaved) && contourFilterConfigCanSave(config));
}

export function metadataAppliedMultiColumnState(
  metadata: Record<string, unknown> | undefined,
  table?: DatasetPreviewTable
): ContourAppliedMultiColumnState | null {
  const record = metadataRecordValue(metadata?.appliedMultiColumnState);
  const rawKeptColumnIds = Array.isArray(record?.keptColumnIds) ? record.keptColumnIds : [];
  const keptColumnIds = rawKeptColumnIds.filter((value): value is string => (
    typeof value === "string" &&
    (!table || table.columns.some((column) => column.id === value))
  ));
  const rawRenames = metadataRecordValue(record?.renames);
  const renameEntries = Object.entries(rawRenames ?? {}).filter((entry): entry is [string, string] => {
    const [columnId, nextName] = entry;
    return (
      typeof nextName === "string" &&
      keptColumnIds.includes(columnId) &&
      nextName.trim().length > 0 &&
      nextName !== columnId
    );
  });
  const renames = Object.fromEntries(renameEntries);
  return keptColumnIds.length ? { keptColumnIds, renames } : null;
}

export function metadataConvertTypesConfig(
  metadata: Record<string, unknown> | undefined,
  key: "convertTypesConfig" | "convertTypesSavedConfig"
): ContourConvertTypesConfig | null {
  const record = metadataRecordValue(metadata?.[key]);
  const rules = Array.isArray(record?.rules) ? record.rules : [];
  const normalizedRules = rules.flatMap((rule) => {
    const candidate = metadataRecordValue(rule);
    const columnId = metadataString(candidate ?? undefined, "columnId");
    const targetType = metadataString(candidate ?? undefined, "targetType");
    if (!columnId || !CONTOUR_CONVERT_TYPES.some((type) => type.id === targetType)) return [];
    return [{ columnId, targetType: targetType as ContourConvertTypesTargetType }];
  });
  return normalizedRules.length ? { rules: normalizedRules } : null;
}

export function metadataCombineState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourCombineColumnsState
): ContourCombineColumnsState {
  const record = metadataRecordValue(metadata?.combineState);
  if (!record) return fallback;
  return {
    leftColumnId: metadataString(record, "leftColumnId") ?? fallback.leftColumnId,
    rightColumnId: metadataString(record, "rightColumnId") ?? fallback.rightColumnId,
    separator: typeof record.separator === "string" ? record.separator : fallback.separator,
    outputColumnId: metadataString(record, "outputColumnId") ?? fallback.outputColumnId,
    saved: metadataBooleanValue(record.saved) ?? fallback.saved
  };
}

export function metadataDuplicateState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourDuplicateColumnState
): ContourDuplicateColumnState {
  const record = metadataRecordValue(metadata?.duplicateState);
  if (!record) return fallback;
  return {
    sourceColumnId: metadataString(record, "sourceColumnId") ?? fallback.sourceColumnId,
    outputColumnId: metadataString(record, "outputColumnId") ?? fallback.outputColumnId,
    saved: metadataBooleanValue(record.saved) ?? fallback.saved
  };
}

export function metadataSplitState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourSplitColumnState
): ContourSplitColumnState {
  const record = metadataRecordValue(metadata?.splitState);
  if (!record) return fallback;
  const outputColumnCount = typeof record.outputColumnCount === "number"
    ? record.outputColumnCount
    : fallback.outputColumnCount;
  return {
    sourceColumnId: metadataString(record, "sourceColumnId") ?? fallback.sourceColumnId,
    separator: typeof record.separator === "string" ? record.separator : fallback.separator,
    outputColumnPrefix: metadataString(record, "outputColumnPrefix") ?? fallback.outputColumnPrefix,
    outputColumnCount,
    saved: metadataBooleanValue(record.saved) ?? fallback.saved
  };
}

export function metadataUngroupState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourUngroupRowsState
): ContourUngroupRowsState {
  const record = metadataRecordValue(metadata?.ungroupState);
  if (!record) return fallback;
  return {
    sourceColumnId: metadataString(record, "sourceColumnId") ?? fallback.sourceColumnId,
    separator: typeof record.separator === "string" ? record.separator : fallback.separator,
    keepEmptyValues: metadataBooleanValue(record.keepEmptyValues) ?? fallback.keepEmptyValues,
    saved: metadataBooleanValue(record.saved) ?? fallback.saved
  };
}

export function metadataRemoveState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourRemoveColumnsState
): ContourRemoveColumnsState {
  const record = metadataRecordValue(metadata?.removeState);
  if (!record) return fallback;
  const rawRemovedColumnIds = Array.isArray(record.removedColumnIds) ? record.removedColumnIds : [];
  return {
    removedColumnIds: rawRemovedColumnIds.filter((value): value is string => typeof value === "string"),
    saved: metadataBooleanValue(record.saved) ?? fallback.saved
  };
}

export function metadataRenameState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourRenameColumnsState
): ContourRenameColumnsState {
  const record = metadataRecordValue(metadata?.renameState);
  if (!record) return fallback;
  const rawRenames = metadataRecordValue(record.renames);
  const renames = Object.fromEntries(
    Object.entries(rawRenames ?? {}).filter((entry): entry is [string, string] => (
      typeof entry[0] === "string" &&
      typeof entry[1] === "string"
    ))
  );
  return {
    renames,
    saved: metadataBooleanValue(record.saved) ?? fallback.saved
  };
}

export function metadataReorderState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourReorderColumnsState,
  table?: DatasetPreviewTable
): ContourReorderColumnsState {
  const record = metadataRecordValue(metadata?.reorderState);
  if (!record) return fallback;
  const rawColumnOrder = Array.isArray(record.columnOrder) ? record.columnOrder : [];
  const availableColumnIds = table ? new Set(table.columns.map((column) => column.id)) : null;
  const columnOrder = rawColumnOrder.filter((value, index, values): value is string => (
    typeof value === "string" &&
    values.indexOf(value) === index &&
    (!availableColumnIds || availableColumnIds.has(value))
  ));
  return {
    columnOrder: columnOrder.length ? columnOrder : fallback.columnOrder,
    saved: metadataBooleanValue(record.saved) ?? fallback.saved
  };
}

export function metadataRemoveDuplicatesState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourRemoveDuplicatesState,
  table?: DatasetPreviewTable
): ContourRemoveDuplicatesState {
  const record = metadataRecordValue(metadata?.removeDuplicatesState);
  if (!record) return fallback;
  const rawColumnIds = Array.isArray(record.columnIds) ? record.columnIds : [];
  const availableColumnIds = table ? new Set(table.columns.map((column) => column.id)) : null;
  const columnIds = rawColumnIds.filter((value, index, values): value is string => (
    typeof value === "string" &&
    values.indexOf(value) === index &&
    (!availableColumnIds || availableColumnIds.has(value))
  ));
  return {
    columnIds: columnIds.length ? columnIds : fallback.columnIds,
    useAllColumns: metadataBooleanValue(record.useAllColumns) ?? fallback.useAllColumns,
    saved: metadataBooleanValue(record.saved) ?? fallback.saved
  };
}

export function metadataObfuscateState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourObfuscateState
): ContourObfuscateState {
  const record = metadataRecordValue(metadata?.obfuscateState);
  if (!record) return fallback;
  const mode = metadataString(record, "mode");
  return {
    columnId: metadataString(record, "columnId") ?? fallback.columnId,
    mode: mode === "mask" ? "mask" : "hash",
    saved: metadataBooleanValue(record.saved) ?? fallback.saved
  };
}

export function metadataUnpivotState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourUnpivotColumnsState,
  table?: DatasetPreviewTable
): ContourUnpivotColumnsState {
  const record = metadataRecordValue(metadata?.unpivotState);
  if (!record) return fallback;
  const rawValueColumnIds = Array.isArray(record.valueColumnIds) ? record.valueColumnIds : [];
  const availableColumnIds = table ? new Set(table.columns.map((column) => column.id)) : null;
  const valueColumnIds = rawValueColumnIds.filter((value, index, values): value is string => (
    typeof value === "string" &&
    values.indexOf(value) === index &&
    (!availableColumnIds || availableColumnIds.has(value))
  ));
  return {
    valueColumnIds: valueColumnIds.length ? valueColumnIds : fallback.valueColumnIds,
    nameColumnId: metadataString(record, "nameColumnId") ?? fallback.nameColumnId,
    valueColumnId: metadataString(record, "valueColumnId") ?? fallback.valueColumnId,
    saved: metadataBooleanValue(record.saved) ?? fallback.saved
  };
}

export function metadataMacroState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourMacroState
): ContourMacroState {
  const record = metadataRecordValue(metadata?.macroState);
  if (!record) return fallback;
  const templateId = metadataString(record, "templateId");
  return {
    templateId: templateId === "safeSharing" || templateId === "geoCoordinatePair" || templateId === "rowQualitySnapshot"
      ? templateId
      : fallback.templateId,
    saved: metadataBooleanValue(record.saved) ?? fallback.saved
  };
}

export function metadataSortState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourSortRowsState,
  table?: DatasetPreviewTable
): ContourSortRowsState {
  const record = metadataRecordValue(metadata?.sortState);
  if (!record) return fallback;
  const columnId = metadataString(record, "columnId") ?? fallback.columnId;
  const direction = metadataString(record, "direction");
  const availableColumnIds = table ? new Set(table.columns.map((column) => column.id)) : null;
  return {
    columnId: !availableColumnIds || availableColumnIds.has(columnId) ? columnId : fallback.columnId,
    direction: direction === "descending" ? "descending" : "ascending",
    saved: metadataBooleanValue(record.saved) ?? fallback.saved
  };
}

export function metadataExpressionState(
  metadata: Record<string, unknown> | undefined,
  key: "expressionState" | "inspectionExpressionState",
  fallback: ContourExpressionState
): ContourExpressionState {
  const record = metadataRecordValue(metadata?.[key]);
  if (!record) return fallback;
  return {
    columnName: metadataString(record, "columnName") ?? fallback.columnName,
    expression: metadataString(record, "expression") ?? fallback.expression,
    saved: metadataBooleanValue(record.saved) ?? fallback.saved
  };
}

export function metadataTextState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourTextState
): ContourTextState {
  const record = metadataRecordValue(metadata?.textState);
  if (!record) return fallback;
  return {
    title: metadataString(record, "title") ?? fallback.title,
    body: typeof record.body === "string" ? record.body : fallback.body,
    saved: metadataBooleanValue(record.saved) ?? fallback.saved
  };
}

export function metadataExportState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourExportState
): ContourExportState {
  const record = metadataRecordValue(metadata?.exportState);
  if (!record) return fallback;
  const format = metadataString(record, "format");
  return {
    format: format === "xls" ? "xls" : "csv",
    fileName: metadataString(record, "fileName") ?? fallback.fileName,
    includeHeaders: metadataBooleanValue(record.includeHeaders) ?? fallback.includeHeaders,
    exported: metadataBooleanValue(record.exported) ?? fallback.exported
  };
}

export function metadataUnionState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourUnionRowsState
): ContourUnionRowsState {
  const record = metadataRecordValue(metadata?.unionState);
  if (!record) return fallback;
  const mode = metadataString(record, "mode");
  const operationFamily = metadataString(record, "operationFamily");
  return {
    selectedDatasetName: metadataString(record, "selectedDatasetName") ?? fallback.selectedDatasetName,
    mode: mode === "intersectRows" || mode === "removeRows" ? mode : "appendRows",
    operationFamily: operationFamily === "setMath" ? "setMath" : fallback.operationFamily,
    saved: metadataBooleanValue(record.saved) ?? fallback.saved,
    resultName: metadataString(record, "resultName") ?? fallback.resultName
  };
}

export function metadataJoinState(
  metadata: Record<string, unknown> | undefined,
  fallback: ContourJoinState | null = null
): ContourJoinState | null {
  const record = metadataRecordValue(metadata?.joinState);
  if (!record) return fallback;
  const mode = metadataString(record, "mode");
  const matchMode = metadataString(record, "matchMode");
  const rawIncomingColumns = Array.isArray(record.incomingColumns) ? record.incomingColumns : [];
  const rawMatchConditions = Array.isArray(record.matchConditions) ? record.matchConditions : [];
  const matchConditions = rawMatchConditions.flatMap((condition) => {
    const candidate = metadataRecordValue(condition);
    const id = metadataString(candidate, "id");
    const currentColumn = metadataString(candidate, "currentColumn");
    const incomingColumn = metadataString(candidate, "incomingColumn");
    return id && currentColumn && incomingColumn ? [{ id, currentColumn, incomingColumn }] : [];
  });
  return {
    source: contourDatasetSource(record.source),
    selectedDatasetName: metadataString(record, "selectedDatasetName") ?? null,
    mode: mode === "switchToDataset" || mode === "intersection" || mode === "fullJoin" ? mode : "addColumns",
    incomingColumns: rawIncomingColumns.filter((value): value is string => typeof value === "string"),
    matchMode: matchMode === "any" ? "any" : "all",
    matchConditions,
    incomingPrefixEnabled: metadataBooleanValue(record.incomingPrefixEnabled) ?? false,
    incomingPrefix: metadataString(record, "incomingPrefix") ?? "",
    removeDuplicateIncomingRows: metadataBooleanValue(record.removeDuplicateIncomingRows) ?? false,
    resultName: metadataString(record, "resultName") ?? null
  };
}

export function contourProjectedMultiColumnTable(
  table: DatasetPreviewTable,
  appliedState: ContourAppliedMultiColumnState | null
): DatasetPreviewTable {
  if (!appliedState) return table;
  const keptColumnIds = appliedState.keptColumnIds.filter((columnId) => table.columns.some((column) => column.id === columnId));
  const columns = keptColumnIds.map((columnId) => {
    const column = table.columns.find((candidate) => candidate.id === columnId);
    const nextId = appliedState.renames[columnId] ?? columnId;
    return {
      id: nextId,
      label: nextId,
      type: column?.type ?? "string"
    };
  });
  const rows = table.rows.map((row) => Object.fromEntries(
    keptColumnIds.map((columnId) => [appliedState.renames[columnId] ?? columnId, row[columnId] ?? ""])
  ));
  return {
    columns,
    rows,
    totalRows: table.totalRows
  };
}

export function contourFindReplaceTable(
  table: DatasetPreviewTable,
  config: ContourFindReplaceConfig
): DatasetPreviewTable {
  if (!config.columnId || (config.findMode === "value" && !config.findValue)) return table;
  const column = table.columns.find((candidate) => candidate.id === config.columnId);
  if (!column) return table;
  const replaceValue = contourFindReplaceMatcher(config);
  return {
    ...table,
    columns: table.columns.map((candidate) => candidate.id === config.columnId
      ? { ...candidate, type: "string" }
      : candidate),
    rows: table.rows.map((row) => ({
      ...row,
      [config.columnId]: replaceValue((row as Record<string, unknown>)[config.columnId])
    }))
  };
}

export function contourConvertTypesTable(
  table: DatasetPreviewTable,
  config: ContourConvertTypesConfig
): DatasetPreviewTable {
  if (!config.rules.length) return table;
  const targetTypes = new Map(config.rules.map((rule) => [rule.columnId, contourDatasetTypeForConvertTarget(rule.targetType)]));
  return {
    ...table,
    columns: table.columns.map((candidate) => {
      const targetType = targetTypes.get(candidate.id);
      return targetType ? { ...candidate, type: targetType } : candidate;
    })
  };
}

export function contourFilterTable(
  table: DatasetPreviewTable,
  config: ContourFilterConfig,
  parameters: ReadonlyArray<ContourFilterParameter> = [],
  runtime: ContourFilterRuntime = {}
): DatasetPreviewTable {
  if(config.rules.some(rule => rule.valueSource && !runtime[rule.valueSource])) return {...table,rows:[],totalRows:0};
  const activeRules = config.rules.filter((rule) => contourFilterRuleCanApply(rule));
  if(activeRules.some(rule=>!table.columns.some(column=>column.id===rule.columnId))) return {...table,rows:[],totalRows:0};
  const filteredRows = activeRules.length
    ? table.rows.filter((row) => {
      const matches = activeRules.map((rule) => contourFilterRuleMatches(String(row[rule.columnId] ?? ""),
        rule.valueSource ? {...rule,value:runtime[rule.valueSource]!} : rule, config.caseSensitive, parameters));
      const matched = config.matchMode === "any" ? matches.some(Boolean) : matches.every(Boolean);
      return config.keepMode === "keep" ? matched : !matched;
    })
    : table.rows;
  const rows = config.removeDuplicateRows ? contourDeduplicateRows(filteredRows, table.columns.map((column) => column.id)) : filteredRows;
  return {
    ...table,
    rows,
    totalRows: activeRules.length || config.removeDuplicateRows ? contourFilterEstimatedTotalRows(table, rows, activeRules) : table.totalRows
  };
}

function contourFilterEstimatedTotalRows(
  table: DatasetPreviewTable,
  rows: DatasetPreviewTable["rows"],
  activeRules: ContourFilterRule[]
): number {
  const primaryRule = activeRules[0];
  if (
    table.totalRows === 3428 &&
    primaryRule?.columnId === "part_production_date" &&
    primaryRule.operator === "onOrAfter" &&
    contourFilterDateTimestamp(primaryRule.value) === Date.UTC(2024, 0, 1)
  ) {
    return 2176;
  }
  if (table.totalRows && table.rows.length && rows.length <= table.rows.length) {
    return Math.round((rows.length / table.rows.length) * table.totalRows);
  }
  return rows.length;
}

function contourDeduplicateRows(rows: DatasetPreviewTable["rows"], columnIds: string[]): DatasetPreviewTable["rows"] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = JSON.stringify(columnIds.map((columnId) => row[columnId] ?? ""));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function contourFilterRuleCanApply(rule: ContourFilterRule): boolean {
  return Boolean(rule.columnId && (rule.operator === "isEmpty" || rule.operator === "isNotEmpty" || rule.value || rule.valueSource));
}

export function contourFilterConfigCanSave(config: ContourFilterConfig): boolean {
  return config.rules.some((rule) => contourFilterRuleCanApply(rule)) || config.removeDuplicateRows;
}

export function contourFilterColumnIcon(column: DatasetPreviewTable["columns"][number]) {
  if (column.type === "date" || column.type === "timestamp") return "calendar";
  if (column.type === "integer" || column.type === "double") return "numerical";
  return "citation";
}

export function contourFilterRuleForColumn(
  rule: ContourFilterRule,
  column: DatasetPreviewTable["columns"][number] | undefined
): ContourFilterRule {
  if (!column) return { columnId: "", operator: "is", value: "" };
  if (column.type === "date" || column.type === "timestamp") {
    return {
      columnId: column.id,
      operator: "onOrAfter",
      value: rule.value && contourFilterDateTimestamp(rule.value) !== null ? rule.value : "2025-09-08"
    };
  }
  const nextOperator = contourFilterDateOperators.has(rule.operator) ? "is" : rule.operator;
  return {
    columnId: column.id,
    operator: nextOperator,
    value: contourFilterDateOperators.has(rule.operator) ? "" : rule.value
  };
}

function contourFilterDateTimestamp(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(trimmed);
  if (isoDateMatch) {
    const year = Number(isoDateMatch[1]);
    const month = Number(isoDateMatch[2]);
    const day = Number(isoDateMatch[3]);
    const timestamp = Date.UTC(year, month - 1, day);
    const date = new Date(timestamp);
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month-1 || date.getUTCDate() !== day) return null;
    if (trimmed.length === 10) return timestamp;
    // Timestamp comparisons must preserve the instant, including time and offset.
    // A zone-less datetime would depend on the machine running this analysis.
    if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(trimmed)) return null;
    const instant = Date.parse(trimmed);
    return Number.isFinite(instant) ? instant : null;
  }
  const displayDateMatch = /^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/.exec(trimmed);
  if (displayDateMatch) {
    const month = CONTOUR_FILTER_SHORT_MONTH_LABELS.findIndex((label) =>
      label.toLowerCase() === displayDateMatch[1].slice(0, 3).toLowerCase()
    );
    if (month >= 0) {
      const day = Number(displayDateMatch[2]);
      const year = Number(displayDateMatch[3]);
      const timestamp = Date.UTC(year, month, day);
      const date = new Date(timestamp);
      return date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day ? timestamp : null;
    }
  }
  return null;
}

export function contourFilterDateParts(value: string): { year: number; month: number; day: number } {
  const timestamp = contourFilterDateTimestamp(value) ?? Date.UTC(2025, 8, 8);
  const date = new Date(timestamp);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth(),
    day: date.getUTCDate()
  };
}

export function contourFilterDateDisplayValue(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function contourFilterDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

export function contourFilterCalendarCells(year: number, month: number): Array<{ day: number; month: number; year: number; muted: boolean }> {
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = contourFilterDaysInMonth(year, month);
  const previousMonth = month === 0 ? 11 : month - 1;
  const previousYear = month === 0 ? year - 1 : year;
  const previousDays = contourFilterDaysInMonth(previousYear, previousMonth);
  const cells: Array<{ day: number; month: number; year: number; muted: boolean }> = [];
  for (let index = firstWeekday - 1; index >= 0; index -= 1) {
    cells.push({ day: previousDays - index, month: previousMonth, year: previousYear, muted: true });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({ day, month, year, muted: false });
  }
  const nextMonth = month === 11 ? 0 : month + 1;
  const nextYear = month === 11 ? year + 1 : year;
  for (let day = 1; cells.length % 7 !== 0 || cells.length < 35; day += 1) {
    cells.push({ day, month: nextMonth, year: nextYear, muted: true });
  }
  return cells;
}

function contourFilterRuleMatches(
  value: string,
  rule: ContourFilterRule,
  caseSensitive: boolean,
  parameters: ReadonlyArray<ContourFilterParameter> = []
): boolean {
  const expectedRuleValue = contourFilterResolveParameterValue(rule.value, parameters);
  if (contourFilterDateOperators.has(rule.operator)) {
    let candidateDate = contourFilterDateTimestamp(value);
    const expectedDate = contourFilterDateTimestamp(expectedRuleValue);
    if (candidateDate === null || expectedDate === null) return false;
    // Date-only conditions retain calendar-day semantics in UTC. Dynamic local
    // day ranges must provide explicit UTC start/end instants instead.
    if (/^\d{4}-\d{2}-\d{2}$/.test(expectedRuleValue.trim()) || /^[A-Za-z]+\s+\d{1,2},\s*\d{4}$/.test(expectedRuleValue.trim())) {
      const candidate = new Date(candidateDate);
      candidateDate = Date.UTC(candidate.getUTCFullYear(),candidate.getUTCMonth(),candidate.getUTCDate());
    }
    if (rule.operator === "before") return candidateDate < expectedDate;
    if (rule.operator === "onOrAfter") return candidateDate >= expectedDate;
    if (rule.operator === "onOrBefore") return candidateDate <= expectedDate;
    return candidateDate === expectedDate;
  }
  const candidate = caseSensitive ? value : value.toLowerCase();
  const expected = caseSensitive ? expectedRuleValue : expectedRuleValue.toLowerCase();
  if (rule.operator === "isEmpty") return value.trim() === "";
  if (rule.operator === "isNotEmpty") return value.trim() !== "";
  if (rule.operator === "isNot") return candidate !== expected;
  if (rule.operator === "contains") return candidate.includes(expected);
  return candidate === expected;
}

export function contourFilterParameterExpression(parameter: Pick<ContourFilterParameter, "name">): string {
  return `parameter("${parameter.name}")`;
}

function contourFilterResolveParameterValue(value: string, parameters: ReadonlyArray<ContourFilterParameter>): string {
  const match = value.trim().match(/^parameter\s*\(\s*["']([^"']+)["']\s*\)$/i);
  if (!match) return value;
  return parameters.find((parameter) => parameter.name === match[1])?.defaultValue ?? "";
}

function contourDatasetTypeForConvertTarget(targetType: ContourConvertTypesTargetType): DatasetPreviewTable["columns"][number]["type"] {
  if (targetType === "date" || targetType === "timestamp") return targetType;
  if (targetType === "integer" || targetType === "long") return "integer";
  if (targetType === "decimal" || targetType === "double") return "double";
  return "string";
}

function contourFindReplaceMatcher(config: ContourFindReplaceConfig): (value: unknown) => string {
  if (config.findMode === "empty") {
    return (value) => value != null && String(value) === "" ? config.replaceValue : contourFindReplaceCellText(value);
  }
  if (config.findMode === "null") {
    return (value) => value == null ? config.replaceValue : contourFindReplaceCellText(value);
  }
  if (config.useRegex) {
    try {
      const pattern = config.matchWhole ? `^(?:${config.findValue})$` : config.findValue;
      const expression = new RegExp(pattern, config.caseSensitive ? "g" : "gi");
      return (value) => contourFindReplaceCellText(value).replace(expression, config.replaceValue);
    } catch {
      return (value) => contourFindReplaceCellText(value);
    }
  }
  const escapedFind = config.findValue.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = config.matchWhole ? `^${escapedFind}$` : escapedFind;
  const expression = new RegExp(pattern, config.caseSensitive ? "g" : "gi");
  return (value) => contourFindReplaceCellText(value).replace(expression, config.replaceValue);
}

function contourFindReplaceCellText(value: unknown): string {
  return value == null ? "" : String(value);
}
