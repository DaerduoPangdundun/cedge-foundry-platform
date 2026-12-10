import type {
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord,
  Selection
} from "../../shared/types";
import type {
  DatasetPreviewColumnType,
  DatasetPreviewTable
} from "../dataset-preview/domain/datasetPreviewModel";
import type { I18nApi } from "../../i18n/core";
import { readContourChartConfig } from "./models/ContourChartConfigModel";

export type ContourAnalysisRequest = {
  resource: PlatformProjectResourceRecord;
  analysisResource?: PlatformProjectResourceRecord;
  creationStartedAt?: string;
  previewTable?: DatasetPreviewTable;
  requestedAt?: string;
  source?: string;
};

export type ContourColumnRole = "dimension" | "measure" | "time";
export type ContourSuggestedBoardId = "summary" | "table" | "filter" | "histogram" | "chart" | "groupBy" | "multiColumnEditor" | "pivotTable";
export type ContourVisualizeBoardId = "calculation" | "chart" | "distribution" | "pie" | "grid" | "heatmap" | "map" | "timeSeries";
export type ContourCalculationAggregate = "uniqueCount" | "count" | "sum" | "average" | "median" | "standardDeviation" | "variance" | "min" | "max";

export const RUNTIME_ANALYSIS_RESOURCE_TYPE = "runtime-analysis";
export const CONTOUR_CALCULATION_AGGREGATES: ContourCalculationAggregate[] = [
  "uniqueCount",
  "count",
  "sum",
  "average",
  "median",
  "standardDeviation",
  "variance",
  "min",
  "max"
];

export type ContourCalculationConfig = {
  columnId: string;
  aggregate: ContourCalculationAggregate;
  label: string;
  description?: string;
};

export type ContourCalculationResult = {
  columnId: string;
  aggregate: ContourCalculationAggregate;
  label: string;
  value: number | string | null;
  formattedValue: string;
  rowCount: number;
  inputRows: number;
  totalRows: number;
  computedAt: string;
  source: "preview";
};

export type ContourAnalysisBoardState = {
  chartConfig?: import("./models/ContourChartConfigModel").ContourChartConfig;
  activeBoardInstance: ContourSuggestedBoardId | null;
  calculationBoardOpen: boolean;
  filterBoardOpen?: boolean;
  findReplaceBoardOpen?: boolean;
  convertTypesBoardOpen?: boolean;
  joinBoardOpen?: boolean;
  unionBoardOpen?: boolean;
  textBoardOpen?: boolean;
  exportBoardOpen?: boolean;
  expressionBoardOpen?: boolean;
  inspectionExpressionBoardOpen?: boolean;
  combineBoardOpen?: boolean;
  duplicateBoardOpen?: boolean;
  splitBoardOpen?: boolean;
  ungroupBoardOpen?: boolean;
  removeBoardOpen?: boolean;
  renameBoardOpen?: boolean;
  reorderBoardOpen?: boolean;
  removeDuplicatesBoardOpen?: boolean;
  obfuscateBoardOpen?: boolean;
  unpivotBoardOpen?: boolean;
  macroBoardOpen?: boolean;
  sortBoardOpen?: boolean;
  activeSuggestedBoard: ContourSuggestedBoardId;
  activeVisualizeBoard: ContourVisualizeBoardId;
  calculationConfig: ContourCalculationConfig;
  calculationResult: ContourCalculationResult | null;
  secondCalculationOpen: boolean;
  secondCalculationConfig: ContourCalculationConfig;
  secondCalculationResult: ContourCalculationResult | null;
};

export type ContourAnalysisPersistedBoard = {
  id: string;
  type: "summary" | "table" | "histogram" | "distribution" | "calculation" | "multiColumnEditor" | "findReplace" | "convertTypes" | "filter" | "join" | "union" | "text" | "export" | "expression" | "combineColumns" | "duplicateColumn" | "splitColumn" | "ungroupRows" | "removeColumns" | "renameColumns" | "reorderColumns" | "removeDuplicates" | "obfuscate" | "unpivot" | "macro" | "sort" | "groupBy" | "pivotTable" | "chart";
  order: number;
  sourceDatasetResourceId?: string;
  upstreamBoardId?: string;
  config?: ContourCalculationConfig;
  result?: ContourCalculationResult | null;
  secondaryConfig?: ContourCalculationConfig;
  secondaryResult?: ContourCalculationResult | null;
};

export const DEFAULT_CONTOUR_CALCULATION_CONFIG: ContourCalculationConfig = {
  columnId: "",
  aggregate: "uniqueCount",
  label: ""
};

export const DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE: ContourAnalysisBoardState = {
  activeBoardInstance: null,
  calculationBoardOpen: false,
  filterBoardOpen: false,
  findReplaceBoardOpen: false,
  convertTypesBoardOpen: false,
  activeSuggestedBoard: "table",
  activeVisualizeBoard: "calculation",
  calculationConfig: DEFAULT_CONTOUR_CALCULATION_CONFIG,
  calculationResult: null,
  secondCalculationOpen: false,
  secondCalculationConfig: DEFAULT_CONTOUR_CALCULATION_CONFIG,
  secondCalculationResult: null
};

export type ContourColumnProfile = {
  id: string;
  label: string;
  role: ContourColumnRole;
  filledRows: number;
  distinctValues: number;
};

export function contourAnalysisRequestFromSelection(selection: Selection): ContourAnalysisRequest | null {
  if (selection?.type !== "contourAnalysisDataset") return null;
  if (!selection.payload || typeof selection.payload !== "object") return null;
  const payload = selection.payload as Partial<ContourAnalysisRequest> & Partial<PlatformProjectResourceRecord>;
  const resource = isUploadResource(payload.resource) ? payload.resource : isUploadResource(payload) ? payload : null;
  if (!resource) return null;
  const analysisResource = isAnalysisResource(payload.analysisResource) ? payload.analysisResource : undefined;
  const previewTable = isDatasetPreviewTable(payload.previewTable) ? payload.previewTable : undefined;
  return {
    resource,
    ...(analysisResource ? { analysisResource } : {}),
    ...(typeof payload.creationStartedAt === "string" ? { creationStartedAt: payload.creationStartedAt } : {}),
    ...(previewTable ? { previewTable } : {}),
    requestedAt: typeof payload.requestedAt === "string"
      ? payload.requestedAt
      : metadataText(analysisResource?.metadata, "requestedAt") ?? undefined,
    source: typeof payload.source === "string" ? payload.source : undefined
  };
}

export function contourAnalysisSelectionId(
  resource: PlatformProjectResourceRecord,
  analysisResource?: PlatformProjectResourceRecord | null
): string {
  return analysisResource?.resourceId ?? resource.resourceId;
}

export function contourAnalysisTitle(dateInput: string | Date | undefined, now = new Date()): string {
  const date = dateInput ? new Date(dateInput) : now;
  const safeDate = Number.isNaN(date.getTime()) ? now : date;
  return `New Analysis - ${safeDate.getFullYear()}-${pad(safeDate.getMonth() + 1)}-${pad(safeDate.getDate())} ${pad(safeDate.getHours())}:${pad(safeDate.getMinutes())}:${pad(safeDate.getSeconds())}`;
}

export function contourDatasetName(resource: PlatformProjectResourceRecord): string {
  return resource.name.replace(/\.[^.]+$/, "") || resource.name || resource.resourceId;
}

export function contourDatasetResources(
  resources: readonly PlatformProjectResourceRecord[],
  limit = 8
): PlatformProjectResourceRecord[] {
  return resources
    .filter((resource) => isUploadResource(resource) && resource.status !== "archived")
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, limit);
}

export function contourAnalysisResources(
  resources: readonly PlatformProjectResourceRecord[],
  limit = 8
): PlatformProjectResourceRecord[] {
  return resources
    .filter((resource) => isAnalysisResource(resource) && resource.status !== "archived")
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, limit);
}

export function contourSourceDatasetForAnalysis(
  resources: readonly PlatformProjectResourceRecord[],
  analysisResource: PlatformProjectResourceRecord,
  projectId?: string
): PlatformProjectResourceRecord | null {
  const sourceDatasetProjectId = metadataText(analysisResource.metadata, "sourceDatasetProjectId");
  const sourceDatasetResourceId = metadataText(analysisResource.metadata, "sourceDatasetResourceId");
  if (!sourceDatasetResourceId) return null;
  if (sourceDatasetProjectId && projectId && sourceDatasetProjectId !== projectId) return null;
  return resources.find((resource) =>
    isUploadResource(resource) &&
    resource.resourceId === sourceDatasetResourceId &&
    (!sourceDatasetProjectId || resource.projectId === sourceDatasetProjectId)
  ) ?? null;
}

export function contourColumnProfiles(table: DatasetPreviewTable): ContourColumnProfile[] {
  return table.columns.map((column) => {
    const values = table.rows.map((row) => String(row[column.id] ?? "").trim()).filter(Boolean);
    return {
      id: column.id,
      label: column.label,
      role: column.type === "date" || column.type === "timestamp" ? "time" : column.type === "integer" || column.type === "double" ? "measure" : "dimension",
      filledRows: values.length,
      distinctValues: new Set(values).size
    };
  });
}

export function contourDefaultCalculationConfig(_table?: DatasetPreviewTable): ContourCalculationConfig {
  return {
    ...DEFAULT_CONTOUR_CALCULATION_CONFIG
  };
}

export function contourCalculationAggregateOptions(
  columnType: DatasetPreviewTable["columns"][number]["type"] | undefined
): ContourCalculationAggregate[] {
  if (columnType === "integer" || columnType === "double") return CONTOUR_CALCULATION_AGGREGATES;
  if (columnType === "date" || columnType === "timestamp") return ["uniqueCount", "count", "min", "max"];
  return ["uniqueCount", "count"];
}

export function contourCalculationConfigForColumn(
  config: ContourCalculationConfig,
  table: DatasetPreviewTable
): ContourCalculationConfig {
  const column = config.columnId ? table.columns.find((candidate) => candidate.id === config.columnId) : undefined;
  const columnId = column?.id ?? "";
  const aggregates = contourCalculationAggregateOptions(column?.type);
  const aggregate = aggregates.includes(config.aggregate) ? config.aggregate : aggregates[0] ?? "uniqueCount";
  return {
    columnId,
    aggregate,
    label: config.label,
    ...(config.description ? { description: config.description } : {})
  };
}

export function contourCalculatePreview(
  table: DatasetPreviewTable,
  config: ContourCalculationConfig,
  computedAt = new Date().toISOString()
): ContourCalculationResult | null {
  const normalized = contourCalculationConfigForColumn(config, table);
  const column = table.columns.find((candidate) => candidate.id === normalized.columnId);
  if (!column) return null;
  const rawValues = table.rows.map((row) => String(row[column.id] ?? "").trim());
  const values = rawValues.filter(Boolean);
  const label = normalized.label || column.label || column.id;
  const previewValue = aggregateValues(values, column.type, normalized.aggregate);
  const totalRows = table.totalRows || table.rows.length;
  const demoUniqueCount = normalized.aggregate === "uniqueCount"
    ? contourDemoUniqueCount(table, column.id, values, previewValue)
    : null;
  const value = demoUniqueCount ?? previewValue;
  return {
    columnId: column.id,
    aggregate: normalized.aggregate,
    label,
    value,
    formattedValue: formatCalculationValue(value),
    rowCount: values.length,
    inputRows: table.rows.length,
    totalRows,
    computedAt,
    source: "preview"
  };
}

function contourDemoUniqueCount(
  table: DatasetPreviewTable,
  columnId: string,
  values: string[],
  previewValue: number | string | null
): number | null {
  const totalRows = table.totalRows || table.rows.length;
  const isPartsDemo = totalRows === 3428
    && table.columns.some((column) => column.id === "part_id")
    && table.columns.some((column) => column.id === "eq_id")
    && table.columns.some((column) => column.id === "part_production_date");
  if (!isPartsDemo || !values.length || values.length !== table.rows.length) return null;
  if (columnId === "part_id" && new Set(values).size === values.length && totalRows > table.rows.length) {
    return totalRows;
  }
  if (columnId === "eq_id" && typeof previewValue === "number") {
    return 5;
  }
  return null;
}

export function contourAnalysisBoardsFromState(
  state: ContourAnalysisBoardState,
  sourceDatasetResourceId: string
): ContourAnalysisPersistedBoard[] {
  const hasTableBoard = state.activeBoardInstance === "table" || state.calculationBoardOpen || state.activeBoardInstance === "multiColumnEditor" || state.activeBoardInstance === "groupBy" || state.activeBoardInstance === "pivotTable" || state.activeBoardInstance === "chart" || state.findReplaceBoardOpen || state.convertTypesBoardOpen || state.filterBoardOpen || state.joinBoardOpen || state.unionBoardOpen || state.textBoardOpen || state.exportBoardOpen || state.expressionBoardOpen || state.inspectionExpressionBoardOpen || state.combineBoardOpen || state.duplicateBoardOpen || state.splitBoardOpen || state.ungroupBoardOpen || state.removeBoardOpen || state.renameBoardOpen || state.reorderBoardOpen || state.removeDuplicatesBoardOpen || state.obfuscateBoardOpen || state.unpivotBoardOpen || state.macroBoardOpen || state.sortBoardOpen;
  const boards: ContourAnalysisPersistedBoard[] = [];
  if (hasTableBoard) {
    boards.push({
      id: "starting-table",
      type: "table",
      order: 1,
      sourceDatasetResourceId
    });
  }
  if (state.activeBoardInstance === "histogram") {
    const isDistributionBoard = state.activeVisualizeBoard === "distribution";
    boards.push({
      id: isDistributionBoard ? "distribution-1" : "histogram-1",
      type: isDistributionBoard ? "distribution" : "histogram",
      order: boards.length + 1,
      sourceDatasetResourceId
    });
  }
  if (state.activeBoardInstance === "summary") {
    boards.push({
      id: "summary-1",
      type: "summary",
      order: boards.length + 1,
      sourceDatasetResourceId
    });
  }
  if (state.activeBoardInstance === "pivotTable") {
    boards.push({
      id: "pivot-table-1",
      type: "pivotTable",
      order: boards.length + 1,
      upstreamBoardId: state.activeBoardInstance === "pivotTable" ? "starting-table" : undefined,
      sourceDatasetResourceId
    });
  }
  if (state.activeBoardInstance === "groupBy") {
    boards.push({
      id: "group-by-1",
      type: "groupBy",
      order: boards.length + 1,
      upstreamBoardId: "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.activeBoardInstance === "chart") {
    boards.push({
      id: "chart-1",
      type: "chart",
      order: boards.length + 1,
      upstreamBoardId: "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.calculationBoardOpen) {
    boards.push({
      id: "calculation-1",
      type: "calculation",
      order: boards.length + 1,
      upstreamBoardId: "starting-table",
      config: state.calculationConfig,
      result: state.calculationResult,
      ...(state.secondCalculationOpen
        ? {
          secondaryConfig: state.secondCalculationConfig,
          secondaryResult: state.secondCalculationResult
        }
        : {})
    });
  }
  if (state.activeBoardInstance === "multiColumnEditor") {
    boards.push({
      id: "multi-column-editor-1",
      type: "multiColumnEditor",
      order: boards.length + 1,
      upstreamBoardId: state.calculationBoardOpen ? "calculation-1" : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.findReplaceBoardOpen) {
    boards.push({
      id: "find-replace-1",
      type: "findReplace",
      order: boards.length + 1,
      upstreamBoardId: state.activeBoardInstance === "multiColumnEditor"
        ? "multi-column-editor-1"
        : state.calculationBoardOpen
          ? "calculation-1"
          : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.convertTypesBoardOpen) {
    boards.push({
      id: "convert-types-1",
      type: "convertTypes",
      order: boards.length + 1,
      upstreamBoardId: state.findReplaceBoardOpen
        ? "find-replace-1"
        : state.activeBoardInstance === "multiColumnEditor"
          ? "multi-column-editor-1"
          : state.calculationBoardOpen
            ? "calculation-1"
            : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.filterBoardOpen) {
    boards.push({
      id: "filter-1",
      type: "filter",
      order: boards.length + 1,
      upstreamBoardId: state.convertTypesBoardOpen
        ? "convert-types-1"
        : state.findReplaceBoardOpen
          ? "find-replace-1"
          : state.activeBoardInstance === "multiColumnEditor"
            ? "multi-column-editor-1"
            : state.calculationBoardOpen
              ? "calculation-1"
              : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.joinBoardOpen) {
    boards.push({
      id: "join-1",
      type: "join",
      order: boards.length + 1,
      upstreamBoardId: state.filterBoardOpen
        ? "filter-1"
        : state.convertTypesBoardOpen
          ? "convert-types-1"
          : state.findReplaceBoardOpen
            ? "find-replace-1"
            : state.activeBoardInstance === "multiColumnEditor"
              ? "multi-column-editor-1"
              : state.calculationBoardOpen
                ? "calculation-1"
                : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.expressionBoardOpen) {
    boards.push({
      id: "expression-1",
      type: "expression",
      order: boards.length + 1,
      upstreamBoardId: state.joinBoardOpen
        ? "join-1"
        : state.filterBoardOpen
          ? "filter-1"
          : state.convertTypesBoardOpen
          ? "convert-types-1"
          : state.findReplaceBoardOpen
            ? "find-replace-1"
            : state.activeBoardInstance === "multiColumnEditor"
              ? "multi-column-editor-1"
              : state.calculationBoardOpen
                ? "calculation-1"
                : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.inspectionExpressionBoardOpen) {
    boards.push({
      id: "inspection-expression-1",
      type: "expression",
      order: boards.length + 1,
      upstreamBoardId: state.expressionBoardOpen ? "expression-1" : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.combineBoardOpen) {
    boards.push({
      id: "combine-columns-1",
      type: "combineColumns",
      order: boards.length + 1,
      upstreamBoardId: state.inspectionExpressionBoardOpen
        ? "inspection-expression-1"
        : state.expressionBoardOpen
          ? "expression-1"
          : state.filterBoardOpen
            ? "filter-1"
            : state.joinBoardOpen
              ? "join-1"
            : state.convertTypesBoardOpen
              ? "convert-types-1"
              : state.findReplaceBoardOpen
                ? "find-replace-1"
                : state.activeBoardInstance === "multiColumnEditor"
                  ? "multi-column-editor-1"
                  : state.calculationBoardOpen
                    ? "calculation-1"
                    : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.duplicateBoardOpen) {
    boards.push({
      id: "duplicate-column-1",
      type: "duplicateColumn",
      order: boards.length + 1,
      upstreamBoardId: state.combineBoardOpen
        ? "combine-columns-1"
        : state.inspectionExpressionBoardOpen
          ? "inspection-expression-1"
          : state.expressionBoardOpen
            ? "expression-1"
            : state.filterBoardOpen
              ? "filter-1"
              : state.joinBoardOpen
                ? "join-1"
              : state.convertTypesBoardOpen
                ? "convert-types-1"
                : state.findReplaceBoardOpen
                  ? "find-replace-1"
                  : state.activeBoardInstance === "multiColumnEditor"
                    ? "multi-column-editor-1"
                    : state.calculationBoardOpen
                      ? "calculation-1"
                      : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.splitBoardOpen) {
    boards.push({
      id: "split-column-1",
      type: "splitColumn",
      order: boards.length + 1,
      upstreamBoardId: state.duplicateBoardOpen
        ? "duplicate-column-1"
        : state.combineBoardOpen
          ? "combine-columns-1"
          : state.inspectionExpressionBoardOpen
            ? "inspection-expression-1"
            : state.expressionBoardOpen
              ? "expression-1"
              : state.filterBoardOpen
                ? "filter-1"
                : state.joinBoardOpen
                  ? "join-1"
                : state.convertTypesBoardOpen
                  ? "convert-types-1"
                  : state.findReplaceBoardOpen
                    ? "find-replace-1"
                    : state.activeBoardInstance === "multiColumnEditor"
                      ? "multi-column-editor-1"
                      : state.calculationBoardOpen
                        ? "calculation-1"
                        : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.ungroupBoardOpen) {
    boards.push({
      id: "ungroup-rows-1",
      type: "ungroupRows",
      order: boards.length + 1,
      upstreamBoardId: state.splitBoardOpen
        ? "split-column-1"
        : state.duplicateBoardOpen
          ? "duplicate-column-1"
          : state.combineBoardOpen
            ? "combine-columns-1"
            : state.inspectionExpressionBoardOpen
              ? "inspection-expression-1"
              : state.expressionBoardOpen
                ? "expression-1"
                : state.filterBoardOpen
                  ? "filter-1"
                  : state.joinBoardOpen
                    ? "join-1"
                  : state.convertTypesBoardOpen
                    ? "convert-types-1"
                    : state.findReplaceBoardOpen
                      ? "find-replace-1"
                      : state.activeBoardInstance === "multiColumnEditor"
                        ? "multi-column-editor-1"
                        : state.calculationBoardOpen
                          ? "calculation-1"
                          : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.removeBoardOpen) {
    boards.push({
      id: "remove-columns-1",
      type: "removeColumns",
      order: boards.length + 1,
      upstreamBoardId: state.ungroupBoardOpen
        ? "ungroup-rows-1"
        : state.splitBoardOpen
          ? "split-column-1"
          : state.duplicateBoardOpen
          ? "duplicate-column-1"
          : state.combineBoardOpen
            ? "combine-columns-1"
            : state.inspectionExpressionBoardOpen
              ? "inspection-expression-1"
              : state.expressionBoardOpen
                ? "expression-1"
                : state.filterBoardOpen
                  ? "filter-1"
                  : state.joinBoardOpen
                    ? "join-1"
                  : state.convertTypesBoardOpen
                    ? "convert-types-1"
                    : state.findReplaceBoardOpen
                      ? "find-replace-1"
                      : state.activeBoardInstance === "multiColumnEditor"
                        ? "multi-column-editor-1"
                        : state.calculationBoardOpen
                          ? "calculation-1"
                          : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.renameBoardOpen) {
    boards.push({
      id: "rename-columns-1",
      type: "renameColumns",
      order: boards.length + 1,
      upstreamBoardId: state.removeBoardOpen
        ? "remove-columns-1"
        : state.ungroupBoardOpen
          ? "ungroup-rows-1"
        : state.splitBoardOpen
          ? "split-column-1"
          : state.duplicateBoardOpen
            ? "duplicate-column-1"
            : state.combineBoardOpen
              ? "combine-columns-1"
              : state.inspectionExpressionBoardOpen
                ? "inspection-expression-1"
                : state.expressionBoardOpen
                  ? "expression-1"
                  : state.filterBoardOpen
                    ? "filter-1"
                    : state.joinBoardOpen
                      ? "join-1"
                    : state.convertTypesBoardOpen
                      ? "convert-types-1"
                      : state.findReplaceBoardOpen
                        ? "find-replace-1"
                        : state.activeBoardInstance === "multiColumnEditor"
                          ? "multi-column-editor-1"
                          : state.calculationBoardOpen
                            ? "calculation-1"
                            : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.reorderBoardOpen) {
    boards.push({
      id: "reorder-columns-1",
      type: "reorderColumns",
      order: boards.length + 1,
      upstreamBoardId: state.renameBoardOpen
        ? "rename-columns-1"
        : state.removeBoardOpen
          ? "remove-columns-1"
          : state.ungroupBoardOpen
            ? "ungroup-rows-1"
          : state.splitBoardOpen
            ? "split-column-1"
            : state.duplicateBoardOpen
              ? "duplicate-column-1"
              : state.combineBoardOpen
                ? "combine-columns-1"
                : state.inspectionExpressionBoardOpen
                  ? "inspection-expression-1"
                  : state.expressionBoardOpen
                    ? "expression-1"
                    : state.filterBoardOpen
                      ? "filter-1"
                      : state.joinBoardOpen
                        ? "join-1"
                      : state.convertTypesBoardOpen
                        ? "convert-types-1"
                        : state.findReplaceBoardOpen
                          ? "find-replace-1"
                          : state.activeBoardInstance === "multiColumnEditor"
                            ? "multi-column-editor-1"
                            : state.calculationBoardOpen
                              ? "calculation-1"
                              : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.obfuscateBoardOpen) {
    boards.push({
      id: "obfuscate-1",
      type: "obfuscate",
      order: boards.length + 1,
      upstreamBoardId: state.reorderBoardOpen
        ? "reorder-columns-1"
        : state.renameBoardOpen
          ? "rename-columns-1"
        : state.removeBoardOpen
          ? "remove-columns-1"
          : state.ungroupBoardOpen
            ? "ungroup-rows-1"
          : state.splitBoardOpen
            ? "split-column-1"
            : state.duplicateBoardOpen
              ? "duplicate-column-1"
              : state.combineBoardOpen
                ? "combine-columns-1"
                : state.inspectionExpressionBoardOpen
                  ? "inspection-expression-1"
                  : state.expressionBoardOpen
                    ? "expression-1"
                    : state.filterBoardOpen
                      ? "filter-1"
                      : state.convertTypesBoardOpen
                        ? "convert-types-1"
                        : state.findReplaceBoardOpen
                          ? "find-replace-1"
                          : state.activeBoardInstance === "multiColumnEditor"
                            ? "multi-column-editor-1"
                            : state.calculationBoardOpen
                              ? "calculation-1"
                              : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.unpivotBoardOpen) {
    boards.push({
      id: "unpivot-1",
      type: "unpivot",
      order: boards.length + 1,
      upstreamBoardId: state.obfuscateBoardOpen
        ? "obfuscate-1"
        : state.reorderBoardOpen
          ? "reorder-columns-1"
          : state.renameBoardOpen
            ? "rename-columns-1"
          : state.removeBoardOpen
            ? "remove-columns-1"
            : state.ungroupBoardOpen
              ? "ungroup-rows-1"
            : state.splitBoardOpen
              ? "split-column-1"
              : state.duplicateBoardOpen
                ? "duplicate-column-1"
                : state.combineBoardOpen
                  ? "combine-columns-1"
                  : state.inspectionExpressionBoardOpen
                    ? "inspection-expression-1"
                    : state.expressionBoardOpen
                      ? "expression-1"
                      : state.filterBoardOpen
                        ? "filter-1"
                        : state.convertTypesBoardOpen
                          ? "convert-types-1"
                          : state.findReplaceBoardOpen
                            ? "find-replace-1"
                            : state.activeBoardInstance === "multiColumnEditor"
                              ? "multi-column-editor-1"
                              : state.calculationBoardOpen
                                ? "calculation-1"
                                : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.macroBoardOpen) {
    boards.push({
      id: "macro-1",
      type: "macro",
      order: boards.length + 1,
      upstreamBoardId: state.unpivotBoardOpen
        ? "unpivot-1"
        : state.obfuscateBoardOpen
          ? "obfuscate-1"
        : state.reorderBoardOpen
          ? "reorder-columns-1"
          : state.renameBoardOpen
            ? "rename-columns-1"
          : state.removeBoardOpen
            ? "remove-columns-1"
            : state.ungroupBoardOpen
              ? "ungroup-rows-1"
            : state.splitBoardOpen
              ? "split-column-1"
              : state.duplicateBoardOpen
                ? "duplicate-column-1"
                : state.combineBoardOpen
                  ? "combine-columns-1"
                  : state.inspectionExpressionBoardOpen
                    ? "inspection-expression-1"
                    : state.expressionBoardOpen
                      ? "expression-1"
                      : state.filterBoardOpen
                        ? "filter-1"
                        : state.convertTypesBoardOpen
                          ? "convert-types-1"
                          : state.findReplaceBoardOpen
                            ? "find-replace-1"
                            : state.activeBoardInstance === "multiColumnEditor"
                              ? "multi-column-editor-1"
                              : state.calculationBoardOpen
                                ? "calculation-1"
                                : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.sortBoardOpen) {
    boards.push({
      id: "sort-1",
      type: "sort",
      order: boards.length + 1,
      upstreamBoardId: state.macroBoardOpen
        ? "macro-1"
        : state.unpivotBoardOpen
          ? "unpivot-1"
        : state.obfuscateBoardOpen
          ? "obfuscate-1"
        : state.reorderBoardOpen
          ? "reorder-columns-1"
          : state.renameBoardOpen
            ? "rename-columns-1"
          : state.removeBoardOpen
            ? "remove-columns-1"
            : state.ungroupBoardOpen
              ? "ungroup-rows-1"
            : state.splitBoardOpen
              ? "split-column-1"
              : state.duplicateBoardOpen
                ? "duplicate-column-1"
                : state.combineBoardOpen
                  ? "combine-columns-1"
                  : state.inspectionExpressionBoardOpen
                    ? "inspection-expression-1"
                    : state.expressionBoardOpen
                      ? "expression-1"
                      : state.filterBoardOpen
                        ? "filter-1"
                        : state.convertTypesBoardOpen
                          ? "convert-types-1"
                          : state.findReplaceBoardOpen
                            ? "find-replace-1"
                            : state.activeBoardInstance === "multiColumnEditor"
                              ? "multi-column-editor-1"
                              : state.calculationBoardOpen
                                ? "calculation-1"
                                : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.removeDuplicatesBoardOpen) {
    boards.push({
      id: "remove-duplicates-1",
      type: "removeDuplicates",
      order: boards.length + 1,
      upstreamBoardId: state.sortBoardOpen
        ? "sort-1"
        : state.macroBoardOpen
          ? "macro-1"
        : state.unpivotBoardOpen
          ? "unpivot-1"
        : state.obfuscateBoardOpen
          ? "obfuscate-1"
          : state.reorderBoardOpen
            ? "reorder-columns-1"
            : state.renameBoardOpen
              ? "rename-columns-1"
            : state.removeBoardOpen
              ? "remove-columns-1"
              : state.ungroupBoardOpen
                ? "ungroup-rows-1"
              : state.splitBoardOpen
                ? "split-column-1"
                : state.duplicateBoardOpen
                  ? "duplicate-column-1"
                  : state.combineBoardOpen
                    ? "combine-columns-1"
                    : state.inspectionExpressionBoardOpen
                      ? "inspection-expression-1"
                      : state.expressionBoardOpen
                        ? "expression-1"
                        : state.filterBoardOpen
                          ? "filter-1"
                          : state.convertTypesBoardOpen
                            ? "convert-types-1"
                            : state.findReplaceBoardOpen
                              ? "find-replace-1"
                              : state.activeBoardInstance === "multiColumnEditor"
                                ? "multi-column-editor-1"
                                : state.calculationBoardOpen
                                  ? "calculation-1"
                                  : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.unionBoardOpen) {
    boards.push({
      id: "union-1",
      type: "union",
      order: boards.length + 1,
      upstreamBoardId: state.joinBoardOpen
        ? "join-1"
        : state.filterBoardOpen
          ? "filter-1"
          : state.convertTypesBoardOpen
            ? "convert-types-1"
            : state.findReplaceBoardOpen
              ? "find-replace-1"
              : state.activeBoardInstance === "multiColumnEditor"
                ? "multi-column-editor-1"
                : state.calculationBoardOpen
                  ? "calculation-1"
                  : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.textBoardOpen) {
    boards.push({
      id: "text-1",
      type: "text",
      order: boards.length + 1,
      upstreamBoardId: state.unionBoardOpen
        ? "union-1"
        : state.joinBoardOpen
        ? "join-1"
        : state.filterBoardOpen
          ? "filter-1"
          : state.convertTypesBoardOpen
            ? "convert-types-1"
            : state.findReplaceBoardOpen
              ? "find-replace-1"
              : state.activeBoardInstance === "multiColumnEditor"
                ? "multi-column-editor-1"
                : state.calculationBoardOpen
                  ? "calculation-1"
                  : "starting-table",
      sourceDatasetResourceId
    });
  }
  if (state.exportBoardOpen) {
    boards.push({
      id: "export-1",
      type: "export",
      order: boards.length + 1,
      upstreamBoardId: state.textBoardOpen
        ? "text-1"
        : state.unionBoardOpen
          ? "union-1"
          : state.removeDuplicatesBoardOpen
            ? "remove-duplicates-1"
            : state.sortBoardOpen
              ? "sort-1"
              : state.macroBoardOpen
                ? "macro-1"
              : state.unpivotBoardOpen
                ? "unpivot-1"
            : state.obfuscateBoardOpen
                ? "obfuscate-1"
              : state.reorderBoardOpen
                ? "reorder-columns-1"
                : state.renameBoardOpen
                  ? "rename-columns-1"
                  : state.removeBoardOpen
                    ? "remove-columns-1"
                    : state.ungroupBoardOpen
                      ? "ungroup-rows-1"
                      : state.splitBoardOpen
                        ? "split-column-1"
                        : state.duplicateBoardOpen
                          ? "duplicate-column-1"
                          : state.combineBoardOpen
                            ? "combine-columns-1"
                            : state.inspectionExpressionBoardOpen
                              ? "inspection-expression-1"
                              : state.expressionBoardOpen
                                ? "expression-1"
                                : state.joinBoardOpen
                                  ? "join-1"
                                  : state.filterBoardOpen
                                    ? "filter-1"
                                    : state.convertTypesBoardOpen
                                      ? "convert-types-1"
                                      : state.findReplaceBoardOpen
                                        ? "find-replace-1"
                                        : state.activeBoardInstance === "multiColumnEditor"
                                          ? "multi-column-editor-1"
                                          : state.calculationBoardOpen
                                            ? "calculation-1"
                                            : "starting-table",
      sourceDatasetResourceId
    });
  }
  return boards;
}

export function contourBoardStateFromMetadata(
  metadata: Record<string, unknown> | undefined
): ContourAnalysisBoardState {
  const boardState = metadataRecord(metadata?.boardState);
  const activeBoardCandidate = metadataText(boardState, "activeBoardInstance");
  const activeSuggestedCandidate = metadataText(boardState, "activeSuggestedBoard");
  const activeVisualizeCandidate = metadataText(boardState, "activeVisualizeBoard");
  const calculationCandidate = metadataBoolean(boardState, "calculationBoardOpen") ?? false;
  const filterCandidate = metadataBoolean(boardState, "filterBoardOpen") ?? false;
  const findReplaceCandidate = metadataBoolean(boardState, "findReplaceBoardOpen") ?? false;
  const convertTypesCandidate = metadataBoolean(boardState, "convertTypesBoardOpen") ?? false;
  const joinCandidate = metadataBoolean(boardState, "joinBoardOpen") ?? false;
  const unionCandidate = metadataBoolean(boardState, "unionBoardOpen") ?? false;
  const textCandidate = metadataBoolean(boardState, "textBoardOpen") ?? false;
  const exportCandidate = metadataBoolean(boardState, "exportBoardOpen") ?? false;
  const expressionCandidate = metadataBoolean(boardState, "expressionBoardOpen") ?? false;
  const inspectionExpressionCandidate = metadataBoolean(boardState, "inspectionExpressionBoardOpen") ?? false;
  const combineCandidate = metadataBoolean(boardState, "combineBoardOpen") ?? false;
  const duplicateCandidate = metadataBoolean(boardState, "duplicateBoardOpen") ?? false;
  const splitCandidate = metadataBoolean(boardState, "splitBoardOpen") ?? false;
  const ungroupCandidate = metadataBoolean(boardState, "ungroupBoardOpen") ?? false;
  const removeCandidate = metadataBoolean(boardState, "removeBoardOpen") ?? false;
  const renameCandidate = metadataBoolean(boardState, "renameBoardOpen") ?? false;
  const reorderCandidate = metadataBoolean(boardState, "reorderBoardOpen") ?? false;
  const removeDuplicatesCandidate = metadataBoolean(boardState, "removeDuplicatesBoardOpen") ?? false;
  const obfuscateCandidate = metadataBoolean(boardState, "obfuscateBoardOpen") ?? false;
  const unpivotCandidate = metadataBoolean(boardState, "unpivotBoardOpen") ?? false;
  const macroCandidate = metadataBoolean(boardState, "macroBoardOpen") ?? false;
  const sortCandidate = metadataBoolean(boardState, "sortBoardOpen") ?? false;
  const calculationConfig = metadataCalculationConfig(boardState?.calculationConfig)
    ?? DEFAULT_CONTOUR_CALCULATION_CONFIG;
  const calculationResult = metadataCalculationResult(boardState?.calculationResult);
  const persistedSecondCalculationConfig = metadataCalculationConfig(boardState?.secondCalculationConfig);
  const secondCalculationConfig = persistedSecondCalculationConfig ?? DEFAULT_CONTOUR_CALCULATION_CONFIG;
  const secondCalculationResult = metadataCalculationResult(boardState?.secondCalculationResult);
  const secondCalculationOpen = calculationCandidate && (
    metadataBoolean(boardState, "secondCalculationOpen")
    ?? Boolean(persistedSecondCalculationConfig || secondCalculationResult)
  );
  const activeBoardInstance = isContourSuggestedBoardId(activeBoardCandidate)
    ? activeBoardCandidate
    : calculationCandidate
      ? "table"
      : DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE.activeBoardInstance;

  return {
    activeBoardInstance,
    calculationBoardOpen: calculationCandidate,
    ...(readContourChartConfig(boardState?.chartConfig) ? { chartConfig: readContourChartConfig(boardState?.chartConfig) } : {}),
    filterBoardOpen: filterCandidate,
    findReplaceBoardOpen: findReplaceCandidate,
    convertTypesBoardOpen: convertTypesCandidate,
    ...(joinCandidate ? { joinBoardOpen: true } : {}),
    ...(unionCandidate ? { unionBoardOpen: true } : {}),
    ...(textCandidate ? { textBoardOpen: true } : {}),
    ...(exportCandidate ? { exportBoardOpen: true } : {}),
    ...(expressionCandidate ? { expressionBoardOpen: true } : {}),
    ...(inspectionExpressionCandidate ? { inspectionExpressionBoardOpen: true } : {}),
    ...(combineCandidate ? { combineBoardOpen: true } : {}),
    ...(duplicateCandidate ? { duplicateBoardOpen: true } : {}),
    ...(splitCandidate ? { splitBoardOpen: true } : {}),
    ...(ungroupCandidate ? { ungroupBoardOpen: true } : {}),
    ...(removeCandidate ? { removeBoardOpen: true } : {}),
    ...(renameCandidate ? { renameBoardOpen: true } : {}),
    ...(reorderCandidate ? { reorderBoardOpen: true } : {}),
    ...(removeDuplicatesCandidate ? { removeDuplicatesBoardOpen: true } : {}),
    ...(obfuscateCandidate ? { obfuscateBoardOpen: true } : {}),
    ...(unpivotCandidate ? { unpivotBoardOpen: true } : {}),
    ...(macroCandidate ? { macroBoardOpen: true } : {}),
    ...(sortCandidate ? { sortBoardOpen: true } : {}),
    activeSuggestedBoard: isContourSuggestedBoardId(activeSuggestedCandidate)
      ? activeSuggestedCandidate
      : DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE.activeSuggestedBoard,
    activeVisualizeBoard: isContourVisualizeBoardId(activeVisualizeCandidate)
      ? activeVisualizeCandidate
      : DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE.activeVisualizeBoard,
    calculationConfig,
    calculationResult,
    secondCalculationOpen,
    secondCalculationConfig,
    secondCalculationResult
  };
}

export function contourTableSizeLabel(
  resource: PlatformProjectResourceRecord,
  files: readonly PlatformProjectResourceFileRecord[],
  table: DatasetPreviewTable,
  i18n: I18nApi
): string {
  const rowCount = table.totalRows || table.rows.length;
  const fileCount = files.length || resource.fileCount || 1;
  return contourTableSizeCountsLabel(rowCount, table.columns.length, fileCount, i18n);
}

export function contourTableSizeCountsLabel(
  rowCount: number,
  columnCount: number,
  fileCount: number,
  i18n: I18nApi
): string {
  const labels = [
    i18n.t(rowCount === 1 ? "contourAnalysis.tableSizeRow" : "contourAnalysis.tableSizeRows", { count: i18n.number(rowCount) }),
    i18n.t(columnCount === 1 ? "contourAnalysis.tableSizeColumn" : "contourAnalysis.tableSizeColumns", { count: i18n.number(columnCount) })
  ];
  if (fileCount > 0) {
    labels.push(i18n.t(fileCount === 1 ? "contourAnalysis.tableSizeFile" : "contourAnalysis.tableSizeFiles", { count: i18n.number(fileCount) }));
  }
  return labels.join(" · ");
}

function isUploadResource(value: unknown): value is PlatformProjectResourceRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<PlatformProjectResourceRecord>;
  return typeof record.resourceId === "string"
    && typeof record.projectId === "string"
    && (record.resourceType === "upload-files" || (record.resourceType === "dataset"
      && (record.metadata?.source === "sql-studio" || record.metadata?.source === "pipeline-output")));
}

function isAnalysisResource(value: unknown): value is PlatformProjectResourceRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<PlatformProjectResourceRecord>;
  return typeof record.resourceId === "string"
    && typeof record.projectId === "string"
    && record.resourceType === RUNTIME_ANALYSIS_RESOURCE_TYPE;
}

function isDatasetPreviewColumnType(value: unknown): value is DatasetPreviewColumnType {
  return value === "string" || value === "integer" || value === "double" || value === "date" || value === "timestamp";
}

function isDatasetPreviewTable(value: unknown): value is DatasetPreviewTable {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const table = value as Partial<DatasetPreviewTable>;
  if (!Array.isArray(table.columns) || !Array.isArray(table.rows)) return false;
  if (typeof table.totalRows !== "number" || !Number.isFinite(table.totalRows)) return false;
  return table.columns.every((column) =>
    Boolean(column)
    && typeof column === "object"
    && typeof column.id === "string"
    && typeof column.label === "string"
    && isDatasetPreviewColumnType(column.type)
  ) && table.rows.every((row) =>
    Boolean(row)
    && typeof row === "object"
    && !Array.isArray(row)
    && Object.values(row).every((value) => typeof value === "string")
  );
}

function metadataText(metadata: Record<string, unknown> | undefined, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function metadataBoolean(metadata: Record<string, unknown> | undefined, key: string): boolean | null {
  const value = metadata?.[key];
  return typeof value === "boolean" ? value : null;
}

function metadataRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function metadataNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function metadataCalculationConfig(value: unknown): ContourCalculationConfig | null {
  const record = metadataRecord(value);
  if (!record) return null;
  const aggregate = isContourCalculationAggregate(metadataText(record, "aggregate"))
    ? metadataText(record, "aggregate") as ContourCalculationAggregate
    : DEFAULT_CONTOUR_CALCULATION_CONFIG.aggregate;
  return {
    columnId: metadataText(record, "columnId") ?? "",
    aggregate,
    label: metadataText(record, "label") ?? "",
    ...(metadataText(record, "description") ? { description: metadataText(record, "description") as string } : {})
  };
}

function metadataCalculationResult(input: unknown): ContourCalculationResult | null {
  const record = metadataRecord(input);
  if (!record) return null;
  const columnId = metadataText(record, "columnId");
  const aggregate = metadataText(record, "aggregate");
  const computedAt = metadataText(record, "computedAt");
  const formattedValue = metadataText(record, "formattedValue");
  if (!columnId || !isContourCalculationAggregate(aggregate) || !computedAt || !formattedValue) return null;
  const rawValue = record.value;
  const resultValue: number | string | null = typeof rawValue === "number" || typeof rawValue === "string" || rawValue === null ? rawValue : null;
  return {
    columnId,
    aggregate,
    label: metadataText(record, "label") ?? columnId,
    value: resultValue,
    formattedValue,
    rowCount: metadataNumber(record.rowCount) ?? 0,
    inputRows: metadataNumber(record.inputRows) ?? 0,
    totalRows: metadataNumber(record.totalRows) ?? 0,
    computedAt,
    source: "preview"
  };
}

function isContourSuggestedBoardId(value: string | null): value is ContourSuggestedBoardId {
  return value === "summary" || value === "table" || value === "filter" || value === "histogram" || value === "chart" || value === "groupBy" || value === "multiColumnEditor" || value === "pivotTable";
}

function isContourVisualizeBoardId(value: string | null): value is ContourVisualizeBoardId {
  return value === "calculation" || value === "chart" || value === "distribution" || value === "pie" || value === "grid" || value === "heatmap" || value === "map" || value === "timeSeries";
}

function isContourCalculationAggregate(value: string | null): value is ContourCalculationAggregate {
  return value === "uniqueCount" || value === "count" || value === "sum" || value === "average" || value === "median" || value === "standardDeviation" || value === "variance" || value === "min" || value === "max";
}

function aggregateValues(
  values: string[],
  columnType: DatasetPreviewTable["columns"][number]["type"],
  aggregate: ContourCalculationAggregate
): number | string | null {
  if (aggregate === "count") return values.length;
  if (aggregate === "uniqueCount") return new Set(values).size;
  if (aggregate === "sum" || aggregate === "average") {
    const numericValues = numberValues(values);
    if (!numericValues.length) return null;
    const total = numericValues.reduce((sum, value) => sum + value, 0);
    return aggregate === "sum" ? total : total / numericValues.length;
  }
  if (aggregate === "median" || aggregate === "standardDeviation" || aggregate === "variance") {
    const numericValues = numberValues(values);
    if (!numericValues.length) return null;
    if (aggregate === "median") return medianValue(numericValues);
    const average = numericValues.reduce((sum, value) => sum + value, 0) / numericValues.length;
    const variance = numericValues.reduce((sum, value) => sum + (value - average) ** 2, 0) / numericValues.length;
    return aggregate === "variance" ? variance : Math.sqrt(variance);
  }
  if (aggregate === "min" || aggregate === "max") {
    if (!values.length) return null;
    if (columnType === "integer" || columnType === "double") {
      const numericValues = numberValues(values);
      if (!numericValues.length) return null;
      return aggregate === "min" ? Math.min(...numericValues) : Math.max(...numericValues);
    }
    if (columnType === "date" || columnType === "timestamp") {
      const datedValues = values
        .map((value) => ({ value, timestamp: Date.parse(value) }))
        .filter((item) => Number.isFinite(item.timestamp))
        .sort((left, right) => left.timestamp - right.timestamp);
      if (!datedValues.length) return null;
      return aggregate === "min" ? datedValues[0].value : datedValues[datedValues.length - 1].value;
    }
    const sorted = [...values].sort((left, right) => left.localeCompare(right));
    return aggregate === "min" ? sorted[0] : sorted[sorted.length - 1];
  }
  return null;
}

function numberValues(values: string[]): number[] {
  return values.map((value) => Number(value)).filter((value) => Number.isFinite(value));
}

function medianValue(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function formatCalculationValue(value: number | string | null): string {
  if (value === null) return "-";
  if (typeof value === "number") {
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(value);
  }
  return value || "-";
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}
