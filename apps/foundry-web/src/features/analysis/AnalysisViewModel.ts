import type { AnalysisObjectMetric as BackendAnalysisObjectMetric, AnalysisWorkspaceResponse } from "#shared/analysis";
import type { MessageKey } from "../../i18n";
import { isRelatedLink } from "../../shared/ontology-relations";
import type { AiDesignResponse, OntologyRegistryResponse } from "../../shared/types";
import type { DatasetPreviewTable } from "../dataset-preview/domain/datasetPreviewModel";
import { objectTypeProperties, scenarioDisplayName } from "../../shared/foundry-model";

export type ObjectType = NonNullable<OntologyRegistryResponse["objectTypes"]>[number];
export type LinkType = NonNullable<OntologyRegistryResponse["links"]>[number];
export type QueryPattern = NonNullable<OntologyRegistryResponse["queryPatterns"]>[number];
export type AnalysisPropertyRow = ObjectType["properties"][number];
export type Scenario = NonNullable<AiDesignResponse["scenarios"]>[number];
export type AnalysisTab = "objects" | "metrics" | "scenarios";
export type ContourEditMode = "editing" | "viewing";
export type ContourHistogramPhase = "configuring" | "configUpdating" | "loading" | "ready";
export type ContourWorkspaceScope = {
  projectId: string;
  resourceId: string;
  requestedAt: string;
};

export const CONTOUR_SUGGESTED_BOARDS = [
  {
    id: "summary",
    icon: "properties",
    labelKey: "contourAnalysis.board.summary",
    descriptionKey: "contourAnalysis.board.summaryDescription",
    capabilityIcons: ["panel-table"]
  },
  {
    id: "table",
    icon: "th",
    labelKey: "contourAnalysis.board.table",
    descriptionKey: "contourAnalysis.board.tableDescription",
    capabilityIcons: ["timeline-bar-chart"]
  },
  {
    id: "filter",
    icon: "filter",
    labelKey: "contourAnalysis.board.filter",
    descriptionKey: "contourAnalysis.board.filterDescription",
    supportLabelKey: "contourAnalysis.supportsParameters",
    capabilityIcons: ["filter", "timeline-bar-chart"]
  },
  {
    id: "histogram",
    icon: "horizontal-bar-chart",
    labelKey: "contourAnalysis.board.histogram",
    descriptionKey: "contourAnalysis.board.histogramDescription",
    capabilityIcons: ["filter", "timeline-bar-chart", "flows"]
  },
  {
    id: "chart",
    icon: "timeline-area-chart",
    labelKey: "contourAnalysis.board.chart",
    descriptionKey: "contourAnalysis.board.chartDescription",
    capabilityIcons: ["filter", "timeline-bar-chart"],
    searchAliases: ["multi", "multi layered", "multi-layered"]
  },
  {
    id: "groupBy",
    icon: "drag-handle-vertical",
    labelKey: "contourAnalysis.board.groupBy",
    descriptionKey: "contourAnalysis.board.groupByDescription",
    capabilityIcons: ["flows"],
    searchAliases: ["multi", "multiple columns"]
  }
] as const;

export type ContourSuggestedBoard = (typeof CONTOUR_SUGGESTED_BOARDS)[number];

export const CONTOUR_VISUALIZE_BOARDS = [
  {
    id: "calculation",
    icon: "calculator",
    labelKey: "contourAnalysis.visualize.calculation",
    descriptionKey: "contourAnalysis.visualize.calculationDescription",
    capabilityIcons: ["endorsed"]
  },
  {
    id: "chart",
    icon: "timeline-area-chart",
    labelKey: "contourAnalysis.visualize.chart",
    descriptionKey: "contourAnalysis.visualize.chartDescription",
    capabilityIcons: ["endorsed", "filter"]
  },
  {
    id: "distribution",
    icon: "timeline-bar-chart",
    labelKey: "contourAnalysis.visualize.distribution",
    descriptionKey: "contourAnalysis.visualize.distributionDescription",
    capabilityIcons: ["filter"]
  },
  {
    id: "pie",
    icon: "pie-chart",
    labelKey: "contourAnalysis.visualize.pie",
    descriptionKey: "contourAnalysis.visualize.pieDescription",
    capabilityIcons: ["filter"]
  },
  {
    id: "grid",
    icon: "grid",
    labelKey: "contourAnalysis.visualize.grid",
    descriptionKey: "contourAnalysis.visualize.gridDescription",
    capabilityIcons: []
  },
  {
    id: "heatmap",
    icon: "layout-grid",
    labelKey: "contourAnalysis.visualize.heatmap",
    descriptionKey: "contourAnalysis.visualize.heatmapDescription",
    capabilityIcons: ["filter"]
  },
  {
    id: "map",
    icon: "map",
    labelKey: "contourAnalysis.visualize.map",
    descriptionKey: "contourAnalysis.visualize.mapDescription",
    capabilityIcons: ["filter"]
  },
  {
    id: "timeSeries",
    icon: "timeline-line-chart",
    labelKey: "contourAnalysis.visualize.timeSeries",
    descriptionKey: "contourAnalysis.visualize.timeSeriesDescription",
    capabilityIcons: ["filter", "timeline-events"]
  }
] as const;

export type ObjectMetric = {
  object: ObjectType;
  backendMetric?: BackendAnalysisObjectMetric;
  linkCount: number;
  propertyCount: number;
  sourceCount: number;
  sampleCount: number;
  savedObjectSetId?: string;
  sourceObjectSetId?: string;
  objectSetTotal?: number;
  membershipVersion?: string;
  objectSetSavedAt?: string;
};

export function scenarioLabel(scenario: Scenario): string {
  return scenarioDisplayName(scenario);
}

export function metricWidth(value: number, max: number): string {
  if (!max) return "4%";
  return `${Math.max(4, Math.round((value / max) * 100))}%`;
}

export function analysisPropertyRows(object: ObjectType): AnalysisPropertyRow[] {
  if (object.properties?.length) return object.properties;
  return objectTypeProperties(object).map((id) => ({
    id,
    label: id,
    type: "string",
    required: true
  }));
}

export function buildObjectMetrics(
  ontology: OntologyRegistryResponse | null,
  analysisWorkspace: AnalysisWorkspaceResponse | null
): ObjectMetric[] {
  const objects = ontology?.objectTypes ?? [];
  const links = ontology?.links ?? [];
  const backendMetrics = new Map(
    (analysisWorkspace?.objectMetrics ?? []).map((metric) => [metric.objectTypeId, metric])
  );
  return objects.map((object) => ({
    object,
    ...objectMetricCounts(object, links, backendMetrics.get(object.id))
  }));
}

export function objectMetricCounts(
  object: ObjectType,
  links: LinkType[],
  backendMetric?: BackendAnalysisObjectMetric
): Omit<ObjectMetric, "object"> {
  const objectSet = backendMetric?.objectSet;
  return {
    backendMetric,
    linkCount: backendMetric?.linkCount
      ?? links.filter((link) => isRelatedLink(object, link)).length,
    propertyCount: backendMetric?.propertyCount ?? analysisPropertyRows(object).length,
    sourceCount: backendMetric?.sourceCount ?? object.dataSources?.length ?? 0,
    sampleCount: objectSet?.total ?? backendMetric?.sampleCount ?? object.sampleCount ?? object.sampleIds?.length ?? 0,
    savedObjectSetId: objectSet?.savedObjectSetId,
    sourceObjectSetId: objectSet?.sourceObjectSetId,
    objectSetTotal: objectSet?.total,
    membershipVersion: objectSet?.membershipVersion,
    objectSetSavedAt: objectSet?.savedAt
  };
}

export function formatContourDate(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(locale, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function contourTableColumnTypeLabel(type: DatasetPreviewTable["columns"][number]["type"]): string {
  if (type === "integer") return "Integer";
  if (type === "double") return "Double";
  if (type === "date") return "Date";
  if (type === "timestamp") return "Timestamp";
  return "String";
}

export function contourCellText(value: unknown): string {
  return value === undefined || value === null ? "" : String(value);
}

export function contourSuggestedPreviewColumns(table: DatasetPreviewTable): string[] {
  const columns = table.columns.slice(0, 4).map((column) => column.id.trim()).filter(Boolean);
  return columns.length ? columns : ["fruit", "price", "weight", "vendor"];
}

export function contourVisibleTableColumns(
  table: DatasetPreviewTable,
  query: string,
  limit = 11
): DatasetPreviewTable["columns"] {
  const normalizedQuery = query.trim().toLowerCase();
  const columns = normalizedQuery
    ? table.columns.filter((column) => (
      column.id.toLowerCase().includes(normalizedQuery) ||
      column.label.toLowerCase().includes(normalizedQuery)
    ))
    : table.columns;
  return columns.slice(0, limit);
}

export function contourSuggestedCellWidth(value: unknown, rowIndex: number, columnIndex: number): string {
  const text = typeof value === "string" ? value.trim() : value === undefined || value === null ? "" : String(value);
  const width = text
    ? Math.min(86, Math.max(26, text.length * 5 + 18))
    : 24 + ((rowIndex * 17 + columnIndex * 11) % 52);
  return `${width}%`;
}

export function contourDefaultHistogramColumnId(table: DatasetPreviewTable): string | null {
  return table.columns.find((column) => column.id === "inspection_alert")?.id
    ?? table.columns.find((column) => column.id === "transaction_id")?.id
    ?? table.columns.find((column) => column.type === "string")?.id
    ?? table.columns[0]?.id
    ?? null;
}

export type ContourDistributionAggregate = "count" | "sum" | "average";

export type ContourDistributionBin = {
  label: string;
  start: number;
  end: number;
  count: number;
  aggregate: number;
  percentage: number;
};

export function contourNumericColumns(table: DatasetPreviewTable): DatasetPreviewTable["columns"] {
  return table.columns.filter((column) => column.type === "integer" || column.type === "double");
}

export function contourDefaultDistributionColumnId(table: DatasetPreviewTable): string | null {
  const numericColumns = contourNumericColumns(table);
  return numericColumns.find((column) => /amount|price|cost|score|purity|rate|value|count/i.test(column.id))?.id
    ?? numericColumns[0]?.id
    ?? null;
}

export function contourDistributionRows(
  table: DatasetPreviewTable,
  xColumnId: string | null,
  yColumnId: string | null,
  aggregate: ContourDistributionAggregate,
  bucketCount = 8
): ContourDistributionBin[] {
  if (!xColumnId) return [];
  const values = table.rows
    .map((row) => ({
      row,
      x: Number(row[xColumnId])
    }))
    .filter((row) => Number.isFinite(row.x));
  if (!values.length) return [];
  const min = Math.min(...values.map((row) => row.x));
  const max = Math.max(...values.map((row) => row.x));
  const bins = Math.max(1, Math.min(20, Math.floor(bucketCount)));
  const step = max > min ? (max - min) / bins : 1;
  const bucketRows = Array.from({ length: bins }, (_, index) => {
    const start = max > min ? min + step * index : min - 0.5 + index;
    const end = max > min ? (index === bins - 1 ? max : start + step) : start + 1;
    return {
      label: contourDistributionRangeLabel(start, end),
      start,
      end,
      count: 0,
      aggregate: 0,
      percentage: 0
    };
  });

  values.forEach(({ row, x }) => {
    const bucketIndex = max > min
      ? Math.min(bins - 1, Math.max(0, Math.floor((x - min) / step)))
      : Math.floor(bins / 2);
    const bucket = bucketRows[bucketIndex];
    if (!bucket) return;
    bucket.count += 1;
    if (aggregate === "count") {
      bucket.aggregate = bucket.count;
      return;
    }
    const y = yColumnId ? Number(row[yColumnId]) : Number.NaN;
    if (Number.isFinite(y)) {
      bucket.aggregate += y;
    }
  });

  if (aggregate === "average") {
    bucketRows.forEach((bucket) => {
      bucket.aggregate = bucket.count ? bucket.aggregate / bucket.count : 0;
    });
  }

  const maxAggregate = Math.max(1, ...bucketRows.map((bucket) => bucket.aggregate));
  return bucketRows.map((bucket) => ({
    ...bucket,
    percentage: bucket.aggregate > 0 ? Math.max(6, (bucket.aggregate / maxAggregate) * 100) : 0
  }));
}

export function contourDistributionFilteredRows(
  table: DatasetPreviewTable,
  xColumnId: string | null,
  bin: Pick<ContourDistributionBin, "start" | "end"> | null
): DatasetPreviewTable["rows"] {
  if (!xColumnId || !bin) return table.rows;
  return table.rows.filter((row) => {
    const value = Number(row[xColumnId]);
    return Number.isFinite(value) && value >= bin.start && value <= bin.end;
  });
}

function contourDistributionRangeLabel(start: number, end: number): string {
  return `${formatDistributionNumber(start)}-${formatDistributionNumber(end)}`;
}

function formatDistributionNumber(value: number): string {
  if (!Number.isFinite(value)) return "";
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

export function contourHistogramRows(table: DatasetPreviewTable, columnId: string | null): Array<{ value: string; count: number; percentage: number }> {
  if (!columnId) return [];
  const counts = new Map<string, number>();
  table.rows.forEach((row) => {
    const value = contourCellText(row[columnId]).trim() || "(blank)";
    counts.set(value, (counts.get(value) ?? 0) + 1);
  });
  const rows = Array.from(counts.entries())
    .map(([value, count]) => ({ value, count }))
    .sort((left, right) => right.count - left.count || left.value.localeCompare(right.value))
    .slice(0, 10);
  const maxCount = Math.max(1, ...rows.map((row) => row.count));
  return rows.map((row) => ({
    ...row,
    percentage: Math.max(8, (row.count / maxCount) * 100)
  }));
}

export function contourFilteredRows(
  table: DatasetPreviewTable,
  columnId: string | null,
  filterValue: string | null
): DatasetPreviewTable["rows"] {
  if (!columnId || !filterValue) return table.rows;
  return table.rows.filter((row) => contourCellText(row[columnId]) === filterValue);
}

export function contourHistogramHandoffTable(
  table: DatasetPreviewTable,
  columnId: string | null,
  filterValue: string | null
): DatasetPreviewTable {
  if (!columnId || !filterValue) return table;
  const rows = contourFilteredRows(table, columnId, filterValue);
  return {
    ...table,
    rows,
    totalRows: rows.length
  };
}

export function contourHistogramDataColumns(table: DatasetPreviewTable): DatasetPreviewTable["columns"] {
  const preferredColumnIds = [
    "units",
    "transaction_date",
    "transaction_id",
    "customer_id",
    "variation_id",
    "product_id",
    "products_price",
    "products_product_name",
    "products_category",
    "products_variation_id"
  ];
  const columnsById = new Map(table.columns.map((column) => [column.id, column]));
  const preferredColumns = preferredColumnIds
    .map((columnId) => columnsById.get(columnId))
    .filter((column): column is DatasetPreviewTable["columns"][number] => Boolean(column));
  const remainingColumns = table.columns.filter((column) => !preferredColumnIds.includes(column.id));
  return [...preferredColumns, ...remainingColumns].slice(0, 10);
}

export function contourPivotTable(table: DatasetPreviewTable): DatasetPreviewTable {
  const rowColumnIds = preferredExistingColumnIds(table, ["equipment_plant", "equipment_id"]);
  const fallbackRowColumnIds = table.columns
    .filter((column) => column.type === "string")
    .map((column) => column.id)
    .slice(0, 2);
  const groupColumnIds = rowColumnIds.length ? rowColumnIds : fallbackRowColumnIds;
  const aggregateColumnId = table.columns.some((column) => column.id === "part_id")
    ? "part_id"
    : table.columns[0]?.id ?? "";
  const aggregateId = aggregateColumnId ? `count_distinct_of_${aggregateColumnId}` : "count";
  const groups = new Map<string, { values: Record<string, string>; aggregateValues: Set<string> }>();

  table.rows.forEach((row) => {
    const values = Object.fromEntries(groupColumnIds.map((columnId) => [columnId, contourCellText(row[columnId]).trim() || "(blank)"]));
    const key = groupColumnIds.map((columnId) => values[columnId]).join("\u001f");
    const group = groups.get(key) ?? { values, aggregateValues: new Set<string>() };
    group.aggregateValues.add(contourCellText(row[aggregateColumnId]).trim());
    groups.set(key, group);
  });

  const rows: DatasetPreviewTable["rows"] = Array.from(groups.values())
    .map((group) => ({
      ...group.values,
      [aggregateId]: String(group.aggregateValues.size)
    }))
    .sort((left, right) => groupColumnIds
      .map((columnId) => contourCellText(left[columnId]).localeCompare(contourCellText(right[columnId])))
      .find((comparison) => comparison !== 0) ?? 0);

  return {
    columns: [
      ...groupColumnIds.map((columnId) => {
        const column = table.columns.find((candidate) => candidate.id === columnId);
        return {
          id: columnId,
          label: column?.label || columnId,
          type: "string" as const
        };
      }),
      {
        id: aggregateId,
        label: aggregateId,
        type: "integer" as const
      }
    ],
    rows,
    totalRows: rows.length
  };
}

export type ContourChartColumnOption = {
  id: string;
  label: string;
  type: DatasetPreviewTable["columns"][number]["type"];
  role: "dimension" | "measure" | "time";
};

export type ContourChartRow = {
  value: string;
  count: number;
  percentage: number;
};

export type ContourDashboardTileDraft = {
  id: string;
  title: string;
  kind: "chart" | "table" | "metric";
  sourceBoardId: string;
};

export type ContourDashboardDraft = {
  id: string;
  title: string;
  pageTitle: string;
  status: "draft" | "ready";
  sourceAnalysis: string;
  tiles: ContourDashboardTileDraft[];
};

export type ContourDashboardTileDetails = ContourDashboardTileDraft & {
  binding: string;
  layout: string;
  propertySections: string[];
};

export type ContourDashboardPublishedTile = ContourDashboardTileDraft & {
  region: "hero" | "side" | "bottom" | "empty";
  width: number;
  height: number;
  selected: boolean;
};

export type ContourDashboardPublishedLayout = {
  title: string;
  mode: "published-preview";
  tiles: ContourDashboardPublishedTile[];
};

export type ContourDashboardPublishedTileInteraction = {
  selectedTileId: string;
  selectedTileTitle: string;
  toolbarActions: Array<"inspect" | "edit" | "more">;
  dataStatus: "synced";
  interactionSummary: string;
};

export type ContourDashboardExportPage = {
  id: string;
  title: string;
  tileIds: string[];
};

export type ContourDashboardExportPreview = {
  title: string;
  format: "PDF";
  pages: ContourDashboardExportPage[];
};

export type ContourDashboardWorkshopHandoff = {
  appName: string;
  sourceDashboard: string;
  commandQuery: string;
  commandResults: Array<{
    id: string;
    title: string;
    titleKey: MessageKey;
    description: string;
    descriptionKey: MessageKey;
  }>;
  creationFields: Array<{
    id: string;
    label: string;
    labelKey: MessageKey;
    value: string;
    valueKey?: MessageKey;
  }>;
  seededComponents: Array<{
    id: string;
    title: string;
    titleKey: MessageKey;
    kind: "chart" | "table" | "placeholder";
    sourceTileId: string;
    status: "synced" | "loading";
    statusKey: MessageKey;
  }>;
};

export type ContourDashboardDeliveryFlow = {
  sourceDashboard: string;
  publishActions: Array<{
    id: string;
    label: string;
    labelKey: MessageKey;
    status: "available" | "selected";
  }>;
  applicationConfiguration: Array<{
    id: string;
    label: string;
    labelKey: MessageKey;
    value: string;
    valueKey?: MessageKey;
  }>;
  viewerSections: Array<{
    id: string;
    title: string;
    surface: "chart" | "table" | "supporting-chart";
    surfaceKey: MessageKey;
  }>;
  documentationTopics: string[];
  documentationTopicKeys: MessageKey[];
  feedbackTitle: string;
  feedbackTitleKey: MessageKey;
  closeoutBrand: string;
};

export function contourChartColumnOptions(table: DatasetPreviewTable): ContourChartColumnOption[] {
  const preferredColumnIds = [
    "inspection_alert",
    "avg_purity",
    "part_id",
    "equipment_id",
    "part_production_date",
    "part_type"
  ];
  const columnsById = new Map(table.columns.map((column) => [column.id, column]));
  const orderedColumns = [
    ...preferredColumnIds
      .map((columnId) => columnsById.get(columnId))
      .filter((column): column is DatasetPreviewTable["columns"][number] => Boolean(column)),
    ...table.columns.filter((column) => !preferredColumnIds.includes(column.id))
  ];

  return orderedColumns.map((column) => ({
    id: column.id,
    label: column.label || column.id,
    type: column.type,
    role: column.type === "integer" || column.type === "double"
      ? "measure"
      : column.type === "date" || column.type === "timestamp"
        ? "time"
        : "dimension"
  }));
}

export function contourDefaultChartXAxisColumnId(table: DatasetPreviewTable): string | null {
  return table.columns.find((column) => column.id === "avg_purity")?.id
    ?? table.columns.find((column) => column.id === "inspection_alert")?.id
    ?? table.columns.find((column) => column.type === "integer" || column.type === "double")?.id
    ?? table.columns.find((column) => column.type === "string")?.id
    ?? table.columns[0]?.id
    ?? null;
}

export function contourChartRows(table: DatasetPreviewTable, xColumnId: string | null): ContourChartRow[] {
  if (!xColumnId) return [];
  const column = table.columns.find((candidate) => candidate.id === xColumnId);
  const counts = new Map<string, number>();

  table.rows.forEach((row) => {
    const value = contourCellText(row[xColumnId]).trim() || "(blank)";
    counts.set(value, (counts.get(value) ?? 0) + 1);
  });

  const rows = Array.from(counts.entries())
    .map(([value, count]) => ({ value, count }))
    .sort((left, right) => {
      if (column?.type === "integer" || column?.type === "double") {
        const leftNumber = Number(left.value);
        const rightNumber = Number(right.value);
        if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
          return leftNumber - rightNumber;
        }
      }
      return right.count - left.count || left.value.localeCompare(right.value);
    })
    .slice(0, 12);
  const maxCount = Math.max(1, ...rows.map((row) => row.count));
  return rows.map((row) => ({
    ...row,
    percentage: Math.max(8, (row.count / maxCount) * 100)
  }));
}

export function contourDefaultChartYColumnId(table: DatasetPreviewTable): "row-count" | string {
  return table.columns.find((column) => column.id === "equipment_id")?.id
    ?? table.columns.find((column) => column.id === "part_id")?.id
    ?? "row-count";
}

export function contourChartSeriesRows(
  table: DatasetPreviewTable,
  xColumnId: string | null,
  yColumnId: "row-count" | string
): ContourChartRow[] {
  if (!xColumnId) return [];
  if (yColumnId === "row-count") return contourChartRows(table, xColumnId);
  const xColumn = table.columns.find((candidate) => candidate.id === xColumnId);
  const groups = new Map<string, Set<string>>();

  table.rows.forEach((row) => {
    const xValue = contourCellText(row[xColumnId]).trim() || "(blank)";
    const yValue = contourCellText(row[yColumnId]).trim();
    const group = groups.get(xValue) ?? new Set<string>();
    if (yValue) group.add(yValue);
    groups.set(xValue, group);
  });

  const rows = Array.from(groups.entries())
    .map(([value, values]) => ({ value, count: values.size }))
    .sort((left, right) => {
      if (xColumn?.type === "integer" || xColumn?.type === "double") {
        const leftNumber = Number(left.value);
        const rightNumber = Number(right.value);
        if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
          return leftNumber - rightNumber;
        }
      }
      return right.count - left.count || left.value.localeCompare(right.value);
    })
    .slice(0, 12);
  const maxCount = Math.max(1, ...rows.map((row) => row.count));
  return rows.map((row) => ({
    ...row,
    percentage: Math.max(8, (row.count / maxCount) * 100)
  }));
}

export function contourDashboardDraftFromChart({
  table,
  xAxisLabel,
  yAxisLabel
}: {
  table: DatasetPreviewTable;
  xAxisLabel: string;
  yAxisLabel: string;
}): ContourDashboardDraft {
  const hasRows = table.totalRows > 0 || table.rows.length > 0;
  const metricTitle = table.columns.some((column) => column.id === "equipment_id")
    ? "Unique count of equipment_id"
    : "Row count";

  return {
    id: "dashboard-draft-equipment-analysis",
    title: "Equipment Analysis Dashboard",
    pageTitle: "Overview",
    status: hasRows ? "ready" : "draft",
    sourceAnalysis: "Untitled chart board",
    tiles: [
      {
        id: "chart-tile",
        title: `${xAxisLabel} by ${yAxisLabel}`,
        kind: "chart",
        sourceBoardId: "chart-1"
      },
      {
        id: "data-table-tile",
        title: "Data for Untitled chart board",
        kind: "table",
        sourceBoardId: "chart-1"
      },
      {
        id: "metric-tile",
        title: metricTitle,
        kind: "metric",
        sourceBoardId: "source-dataset"
      }
    ]
  };
}

export function contourDashboardTileDetails(
  draft: ContourDashboardDraft,
  selectedTileId: string | null
): ContourDashboardTileDetails {
  const tile = draft.tiles.find((candidate) => candidate.id === selectedTileId) ?? draft.tiles[0];
  const fallback = tile ?? {
    id: "empty",
    title: "Dashboard",
    kind: "metric" as const,
    sourceBoardId: draft.id
  };
  const detailsByKind: Record<ContourDashboardTileDraft["kind"], Pick<ContourDashboardTileDetails, "binding" | "layout" | "propertySections">> = {
    chart: {
      binding: "Computed chart result",
      layout: "12 columns x 8 rows",
      propertySections: ["Data", "Axes", "Legend", "Interactions"]
    },
    table: {
      binding: "Chart result rows",
      layout: "12 columns x 5 rows",
      propertySections: ["Columns", "Sorting", "Pagination", "Export"]
    },
    metric: {
      binding: "Source dataset profile",
      layout: "4 columns x 3 rows",
      propertySections: ["Value", "Formatting", "Thresholds", "Refresh"]
    }
  };
  const detail = detailsByKind[fallback.kind];

  return {
    ...fallback,
    binding: detail.binding,
    layout: detail.layout,
    propertySections: detail.propertySections
  };
}

export function contourDashboardPublishedLayout(
  draft: ContourDashboardDraft,
  selectedTileId: string | null
): ContourDashboardPublishedLayout {
  const chartTile = draft.tiles.find((tile) => tile.kind === "chart") ?? draft.tiles[0];
  const tableTile = draft.tiles.find((tile) => tile.kind === "table");
  const metricTile = draft.tiles.find((tile) => tile.kind === "metric");
  const tiles: ContourDashboardPublishedTile[] = [];

  if (chartTile) {
    tiles.push({
      ...chartTile,
      region: "hero" as const,
      width: 8,
      height: 6,
      selected: selectedTileId === chartTile.id || !selectedTileId
    });
  }

  if (tableTile) {
    tiles.push({
      ...tableTile,
      region: "side" as const,
      width: 4,
      height: 3,
      selected: selectedTileId === tableTile.id
    });
  }

  if (metricTile) {
    tiles.push({
      ...metricTile,
      region: "bottom" as const,
      width: 6,
      height: 4,
      selected: selectedTileId === metricTile.id
    });
  }

  tiles.push({
    id: "empty-drop-zone",
    title: "Drop tile here",
    kind: "metric",
    sourceBoardId: draft.id,
    region: "empty",
    width: 6,
    height: 4,
    selected: false
  });

  return {
    title: "Inspection Prioritization Dashboard",
    mode: "published-preview",
    tiles
  };
}

export function contourDashboardExportPreview(layout: ContourDashboardPublishedLayout): ContourDashboardExportPreview {
  const contentTiles = layout.tiles.filter((tile) => tile.region !== "empty");
  const firstPageTiles = contentTiles.filter((tile) => tile.region === "hero" || tile.region === "side").map((tile) => tile.id);
  const secondPageTiles = contentTiles.filter((tile) => tile.region === "bottom").map((tile) => tile.id);

  return {
    title: layout.title,
    format: "PDF",
    pages: [
      {
        id: "page-1",
        title: "Overview",
        tileIds: firstPageTiles.length ? firstPageTiles : contentTiles.slice(0, 1).map((tile) => tile.id)
      },
      {
        id: "page-2",
        title: "Supporting charts",
        tileIds: secondPageTiles.length ? secondPageTiles : contentTiles.slice(1).map((tile) => tile.id)
      }
    ]
  };
}

export function contourDashboardPublishedTileInteraction(
  layout: ContourDashboardPublishedLayout,
  selectedTileId: string | null
): ContourDashboardPublishedTileInteraction {
  const selectedTile = layout.tiles.find((tile) => tile.id === selectedTileId)
    ?? layout.tiles.find((tile) => tile.selected)
    ?? layout.tiles.find((tile) => tile.region !== "empty")
    ?? layout.tiles[0];
  const fallbackTitle = selectedTile?.title ?? layout.title;

  return {
    selectedTileId: selectedTile?.id ?? "dashboard",
    selectedTileTitle: fallbackTitle,
    toolbarActions: ["inspect", "edit", "more"],
    dataStatus: "synced",
    interactionSummary: selectedTile?.region === "side"
      ? "Result table tile is selected with row inspection controls."
      : selectedTile?.region === "hero"
        ? "Main chart tile is selected with hover controls for inspect, edit, and more actions."
        : "Published dashboard tile is selected with layout-safe controls."
  };
}

export function contourDashboardWorkshopHandoff(layout: ContourDashboardPublishedLayout): ContourDashboardWorkshopHandoff {
  return {
    appName: "Inspection Prioritization Workshop",
    sourceDashboard: layout.title,
    commandQuery: "workshop",
    commandResults: [
      {
        id: "open-workshop",
        title: "Open Workshop",
        titleKey: "contourWorkshop.command.openTitle",
        description: "Build an operational app from dashboard context",
        descriptionKey: "contourWorkshop.command.openDescription"
      },
      {
        id: "create-workshop-app",
        title: "Create Workshop application",
        titleKey: "contourWorkshop.command.createTitle",
        description: "Start with selected dashboard charts and table tiles",
        descriptionKey: "contourWorkshop.command.createDescription"
      },
      {
        id: "manage-workshop",
        title: "Manage Workshop resources",
        titleKey: "contourWorkshop.command.manageTitle",
        description: "Review templates, examples, and saved apps",
        descriptionKey: "contourWorkshop.command.manageDescription"
      }
    ],
    creationFields: [
      { id: "name", label: "Name", labelKey: "contourWorkshop.field.name", value: "Inspection Prioritization Workshop" },
      {
        id: "description",
        label: "Description",
        labelKey: "contourWorkshop.field.description",
        value: "Operational review app generated from the published dashboard.",
        valueKey: "contourWorkshop.generatedAppDescription"
      },
      { id: "location", label: "Location", labelKey: "contourWorkshop.field.location", value: "[Demo] Manufacturing Operations" }
    ],
    seededComponents: [
      {
        id: "workshop-chart",
        title: "Inspection alert histogram",
        titleKey: "contourWorkshop.component.alertHistogram",
        kind: "chart",
        sourceTileId: "chart-tile",
        status: "synced",
        statusKey: "contourWorkshop.status.synced"
      },
      {
        id: "workshop-table",
        title: "Critical parts table",
        titleKey: "contourWorkshop.component.criticalPartsTable",
        kind: "table",
        sourceTileId: "data-table-tile",
        status: "synced",
        statusKey: "contourWorkshop.status.synced"
      },
      {
        id: "workshop-placeholder",
        title: "Configure interaction target",
        titleKey: "contourWorkshop.component.configureInteractionTarget",
        kind: "placeholder",
        sourceTileId: "empty-drop-zone",
        status: "loading",
        statusKey: "contourWorkshop.status.loading"
      }
    ]
  };
}

export function contourDashboardDeliveryFlow(layout: ContourDashboardPublishedLayout): ContourDashboardDeliveryFlow {
  const contentTiles = layout.tiles.filter((tile) => tile.region !== "empty");

  return {
    sourceDashboard: layout.title,
    publishActions: [
      { id: "share-link", label: "Share published dashboard", labelKey: "contourDelivery.action.shareDashboard", status: "available" },
      { id: "configure-app", label: "Configure application shell", labelKey: "contourDelivery.action.configureApplication", status: "selected" },
      { id: "open-viewer", label: "Open published viewer", labelKey: "contourDelivery.action.openViewer", status: "available" },
      { id: "open-documentation", label: "Open related documentation", labelKey: "contourDelivery.action.openDocumentation", status: "available" }
    ],
    applicationConfiguration: [
      { id: "name", label: "Application name", labelKey: "contourDelivery.field.applicationName", value: "Inspection Prioritization Dashboard" },
      { id: "source", label: "Source", labelKey: "contourDelivery.field.source", value: layout.title },
      { id: "default-view", label: "Default view", labelKey: "contourDelivery.field.defaultView", value: "Overview", valueKey: "contourDelivery.value.overview" },
      { id: "permissions", label: "Permissions", labelKey: "contourDelivery.field.permissions", value: "Project viewers", valueKey: "contourDelivery.value.projectViewers" }
    ],
    viewerSections: contentTiles.map((tile) => ({
      id: tile.id,
      title: tile.title,
      surface: tile.region === "side" ? "table" : tile.region === "bottom" ? "supporting-chart" : "chart",
      surfaceKey: tile.region === "side"
        ? "contourDelivery.surface.table"
        : tile.region === "bottom"
          ? "contourDelivery.surface.supportingChart"
          : "contourDelivery.surface.chart"
    })),
    documentationTopics: [
      "Sharing derived dashboards",
      "Configuring published application views",
      "Opening dashboard charts from documentation",
      "Collecting operational feedback"
    ],
    documentationTopicKeys: [
      "contourDelivery.doc.sharingDashboards",
      "contourDelivery.doc.configuringViews",
      "contourDelivery.doc.openingCharts",
      "contourDelivery.doc.collectingFeedback"
    ],
    feedbackTitle: "Palantir Learning Course Feedback",
    feedbackTitleKey: "contourDelivery.feedbackTitle",
    closeoutBrand: "ontologize"
  };
}

function preferredExistingColumnIds(table: DatasetPreviewTable, columnIds: string[]): string[] {
  const available = new Set(table.columns.map((column) => column.id));
  return columnIds.filter((columnId) => available.has(columnId));
}

export function metadataString(metadata: Record<string, unknown> | undefined, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
