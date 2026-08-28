import { describe, expect, it } from "vitest";
import type { PlatformProjectResourceRecord } from "../../shared/types";
import {
  DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE,
  RUNTIME_ANALYSIS_RESOURCE_TYPE,
  contourCalculatePreview,
  contourAnalysisBoardsFromState,
  contourAnalysisRequestFromSelection,
  contourAnalysisResources,
  contourAnalysisSelectionId,
  contourAnalysisTitle,
  contourBoardStateFromMetadata,
  contourCalculationAggregateOptions,
  contourCalculationConfigForColumn,
  contourColumnProfiles,
  contourDatasetResources,
  contourDatasetName,
  contourSourceDatasetForAnalysis,
  contourTableSizeLabel
} from "./ContourAnalysisModel";
import {
  contourChartColumnOptions,
  contourDashboardDraftFromChart,
  contourDashboardExportPreview,
  contourDashboardPublishedLayout,
  contourDashboardPublishedTileInteraction,
  contourDashboardTileDetails,
  contourDashboardWorkshopHandoff,
  contourChartRows,
  contourChartSeriesRows,
  contourDefaultDistributionColumnId,
  contourDefaultChartYColumnId,
  contourDefaultChartXAxisColumnId,
  contourDefaultHistogramColumnId,
  contourDistributionFilteredRows,
  contourDistributionRows,
  contourHistogramHandoffTable,
  contourHistogramRows,
  contourPivotTable,
  contourDashboardDeliveryFlow,
  contourVisibleTableColumns
} from "./AnalysisViewModel";
import {
  contourWorkspaceDatasetName,
  contourWorkspaceTableSizeLabel,
  isNotionalContourDemoResource,
  notionalContourDemoPreviewTable,
  notionalContourDemoUploadResources
} from "./ContourAnalysisWorkspaceFixtures";
import { contourSampleDatasetResource } from "./ContourSampleData";
import {
  contourFilterParameterExpression,
  contourFilterRuleForColumn,
  contourFilterTable,
  contourFindReplaceTable,
  metadataCombineState,
  metadataDuplicateState,
  metadataExpressionState,
  metadataJoinState,
  metadataObfuscateState,
  metadataRemoveState,
  metadataRenameState,
  metadataSplitState,
  contourProjectedMultiColumnTable
} from "./ContourAnalysisWorkspaceModel";

describe("ContourAnalysisModel", () => {
  it("extracts Contour analysis requests from dataset selections", () => {
    const resource = resourceRecord();
    const analysisResource = resourceRecord({
      resourceId: "analysis-1",
      kind: "workspace",
      resourceType: RUNTIME_ANALYSIS_RESOURCE_TYPE,
      metadata: { requestedAt: "2026-05-28T10:11:12.000Z" }
    });
    const previewTable = {
      columns: [{ id: "part_id", label: "part_id", type: "string" as const }],
      rows: [{ part_id: "P-100" }],
      totalRows: 1
    };

    expect(contourAnalysisRequestFromSelection({
      type: "contourAnalysisDataset",
      id: resource.resourceId,
      payload: { resource, requestedAt: "2026-05-27T10:11:12.000Z", source: "files-context-menu" }
    })).toEqual({
      resource,
      requestedAt: "2026-05-27T10:11:12.000Z",
      source: "files-context-menu"
    });
    expect(contourAnalysisRequestFromSelection({
      type: "contourAnalysisDataset",
      id: resource.resourceId,
      payload: { resource, previewTable, requestedAt: "2026-05-29T10:11:12.000Z", source: "pipeline-output" }
    })).toEqual({
      resource,
      previewTable,
      requestedAt: "2026-05-29T10:11:12.000Z",
      source: "pipeline-output"
    });
    expect(contourAnalysisRequestFromSelection({
      type: "contourAnalysisDataset",
      id: resource.resourceId,
      payload: { resource, analysisResource }
    })).toEqual({
      resource,
      analysisResource,
      requestedAt: "2026-05-28T10:11:12.000Z",
      source: undefined
    });
    expect(contourAnalysisRequestFromSelection({ type: "projectfile", id: resource.resourceId, payload: resource })).toBeNull();
  });

  it("formats Foundry-style analysis titles", () => {
    expect(contourAnalysisTitle("2025-09-08T16:31:10.000")).toBe("New Analysis - 2025-09-08 16:31:10");
  });

  it("profiles table columns for Contour suggestions", () => {
    const profiles = contourColumnProfiles({
      columns: [
        { id: "part", label: "part", type: "string" },
        { id: "quantity", label: "quantity", type: "integer" },
        { id: "business_date", label: "business_date", type: "date" },
        { id: "updated_at", label: "updated_at", type: "timestamp" }
      ],
      rows: [
        { part: "A", quantity: "10", business_date: "2026-05-27", updated_at: "2026-05-27T08:00:00Z" },
        { part: "B", quantity: "15", business_date: "2026-05-28", updated_at: "2026-05-28T08:00:00Z" },
        { part: "A", quantity: "", business_date: "", updated_at: "" }
      ],
      totalRows: 3
    });

    expect(profiles).toEqual([
      { id: "part", label: "part", role: "dimension", filledRows: 3, distinctValues: 2 },
      { id: "quantity", label: "quantity", role: "measure", filledRows: 2, distinctValues: 2 },
      { id: "business_date", label: "business_date", role: "time", filledRows: 2, distinctValues: 2 },
      { id: "updated_at", label: "updated_at", role: "time", filledRows: 2, distinctValues: 2 }
    ]);
  });

  it("filters visible Contour table columns by search text", () => {
    const table = {
      columns: [
        { id: "part_id", label: "Part ID", type: "string" as const },
        { id: "supplier_name", label: "Supplier", type: "string" as const },
        { id: "lead_time_days", label: "Lead time", type: "integer" as const }
      ],
      rows: [],
      totalRows: 0
    };

    expect(contourVisibleTableColumns(table, "part").map((column) => column.id)).toEqual(["part_id"]);
    expect(contourVisibleTableColumns(table, "lead").map((column) => column.id)).toEqual(["lead_time_days"]);
    expect(contourVisibleTableColumns(table, "").map((column) => column.id)).toEqual(["part_id", "supplier_name", "lead_time_days"]);
  });

  it("summarizes inspection alert expression values for histogram boards", () => {
    const table = {
      columns: [
        { id: "part_id", label: "part_id", type: "string" as const },
        { id: "inspection_alert", label: "inspection_alert", type: "string" as const }
      ],
      rows: [
        { part_id: "PART-001", inspection_alert: "high" },
        { part_id: "PART-002", inspection_alert: "medium" },
        { part_id: "PART-003", inspection_alert: "high" },
        { part_id: "PART-004", inspection_alert: "low" }
      ],
      totalRows: 4
    };

    expect(contourDefaultHistogramColumnId(table)).toBe("inspection_alert");
    expect(contourHistogramRows(table, "inspection_alert")).toEqual([
      { value: "high", count: 2, percentage: 100 },
      { value: "low", count: 1, percentage: 50 },
      { value: "medium", count: 1, percentage: 50 }
    ]);
  });

  it("hands histogram bucket filters to downstream board suggestions", () => {
    const table = {
      columns: [
        { id: "part_id", label: "part_id", type: "string" as const },
        { id: "inspection_alert", label: "inspection_alert", type: "string" as const },
        { id: "equipment_id", label: "equipment_id", type: "string" as const }
      ],
      rows: [
        { part_id: "PART-001", inspection_alert: "high", equipment_id: "EQ-1" },
        { part_id: "PART-002", inspection_alert: "low", equipment_id: "EQ-2" },
        { part_id: "PART-003", inspection_alert: "low", equipment_id: "EQ-3" }
      ],
      totalRows: 3
    };

    expect(contourHistogramHandoffTable(table, "inspection_alert", "low")).toMatchObject({
      rows: [
        { part_id: "PART-002", inspection_alert: "low", equipment_id: "EQ-2" },
        { part_id: "PART-003", inspection_alert: "low", equipment_id: "EQ-3" }
      ],
      totalRows: 2
    });
  });

  it("builds numeric distribution buckets with aggregate metrics", () => {
    const table = {
      columns: [
        { id: "part_id", label: "part_id", type: "string" as const },
        { id: "average_purity", label: "average_purity", type: "double" as const },
        { id: "defect_count", label: "defect_count", type: "integer" as const }
      ],
      rows: [
        { part_id: "PART-001", average_purity: "10", defect_count: "2" },
        { part_id: "PART-002", average_purity: "20", defect_count: "4" },
        { part_id: "PART-003", average_purity: "30", defect_count: "6" },
        { part_id: "PART-004", average_purity: "40", defect_count: "8" }
      ],
      totalRows: 4
    };

    expect(contourDefaultDistributionColumnId(table)).toBe("average_purity");
    expect(contourDistributionRows(table, "average_purity", "defect_count", "average", 2)).toEqual([
      { label: "10-25", start: 10, end: 25, count: 2, aggregate: 3, percentage: 42.857142857142854 },
      { label: "25-40", start: 25, end: 40, count: 2, aggregate: 7, percentage: 100 }
    ]);
  });

  it("filters source rows by a distribution bucket range", () => {
    const table = {
      columns: [
        { id: "part_id", label: "part_id", type: "string" as const },
        { id: "average_purity", label: "average_purity", type: "double" as const }
      ],
      rows: [
        { part_id: "PART-001", average_purity: "8" },
        { part_id: "PART-002", average_purity: "12" },
        { part_id: "PART-003", average_purity: "20" }
      ],
      totalRows: 3
    };

    expect(contourDistributionFilteredRows(table, "average_purity", { start: 10, end: 18 })).toEqual([
      { part_id: "PART-002", average_purity: "12" }
    ]);
  });

  it("builds a pivot table from filtered histogram handoff rows", () => {
    const filtered = contourHistogramHandoffTable({
      columns: [
        { id: "part_id", label: "part_id", type: "string" as const },
        { id: "inspection_alert", label: "inspection_alert", type: "string" as const },
        { id: "equipment_plant", label: "equipment_plant", type: "string" as const },
        { id: "equipment_id", label: "equipment_id", type: "string" as const }
      ],
      rows: [
        { part_id: "PART-001", inspection_alert: "high", equipment_plant: "Plant 1", equipment_id: "EQUIP001" },
        { part_id: "PART-002", inspection_alert: "low", equipment_plant: "Plant 1", equipment_id: "EQUIP001" },
        { part_id: "PART-003", inspection_alert: "low", equipment_plant: "Plant 2", equipment_id: "EQUIP002" },
        { part_id: "PART-004", inspection_alert: "low", equipment_plant: "Plant 2", equipment_id: "EQUIP002" }
      ],
      totalRows: 4
    }, "inspection_alert", "low");

    expect(contourPivotTable(filtered)).toEqual({
      columns: [
        { id: "equipment_plant", label: "equipment_plant", type: "string" },
        { id: "equipment_id", label: "equipment_id", type: "string" },
        { id: "count_distinct_of_part_id", label: "count_distinct_of_part_id", type: "integer" }
      ],
      rows: [
        { equipment_plant: "Plant 1", equipment_id: "EQUIP001", count_distinct_of_part_id: "1" },
        { equipment_plant: "Plant 2", equipment_id: "EQUIP002", count_distinct_of_part_id: "2" }
      ],
      totalRows: 2
    });
  });

  it("builds chart axis options and row-count series from filtered handoff rows", () => {
    const filtered = contourHistogramHandoffTable({
      columns: [
        { id: "part_id", label: "part_id", type: "string" as const },
        { id: "inspection_alert", label: "inspection_alert", type: "string" as const },
        { id: "avg_purity", label: "avg_purity", type: "double" as const },
        { id: "equipment_id", label: "equipment_id", type: "string" as const }
      ],
      rows: [
        { part_id: "PART-001", inspection_alert: "high", avg_purity: "98.2", equipment_id: "EQUIP001" },
        { part_id: "PART-002", inspection_alert: "low", avg_purity: "97.1", equipment_id: "EQUIP001" },
        { part_id: "PART-003", inspection_alert: "low", avg_purity: "97.1", equipment_id: "EQUIP002" },
        { part_id: "PART-004", inspection_alert: "low", avg_purity: "99.3", equipment_id: "EQUIP002" }
      ],
      totalRows: 4
    }, "inspection_alert", "low");

    expect(contourChartColumnOptions(filtered).slice(0, 4).map((option) => option.id)).toEqual([
      "inspection_alert",
      "avg_purity",
      "part_id",
      "equipment_id"
    ]);
    expect(contourDefaultChartXAxisColumnId(filtered)).toBe("avg_purity");
    expect(contourDefaultChartYColumnId(filtered)).toBe("equipment_id");
    expect(contourChartRows(filtered, "avg_purity")).toEqual([
      { value: "97.1", count: 2, percentage: 100 },
      { value: "99.3", count: 1, percentage: 50 }
    ]);
    expect(contourChartSeriesRows(filtered, "avg_purity", "equipment_id")).toEqual([
      { value: "97.1", count: 2, percentage: 100 },
      { value: "99.3", count: 1, percentage: 50 }
    ]);
    const dashboardDraft = contourDashboardDraftFromChart({
      table: filtered,
      xAxisLabel: "avg_purity",
      yAxisLabel: "Unique count of equipment_id"
    });

    expect(dashboardDraft).toMatchObject({
      title: "Equipment Analysis Dashboard",
      pageTitle: "Overview",
      status: "ready",
      sourceAnalysis: "Untitled chart board",
      tiles: [
        { id: "chart-tile", kind: "chart", sourceBoardId: "chart-1" },
        { id: "data-table-tile", kind: "table", sourceBoardId: "chart-1" },
        { id: "metric-tile", kind: "metric", sourceBoardId: "source-dataset" }
      ]
    });
    expect(contourDashboardTileDetails(dashboardDraft, "chart-tile")).toMatchObject({
      id: "chart-tile",
      binding: "Computed chart result",
      layout: "12 columns x 8 rows",
      propertySections: ["Data", "Axes", "Legend", "Interactions"]
    });
    expect(contourDashboardTileDetails(dashboardDraft, "data-table-tile")).toMatchObject({
      id: "data-table-tile",
      binding: "Chart result rows",
      propertySections: ["Columns", "Sorting", "Pagination", "Export"]
    });
    const publishedLayout = contourDashboardPublishedLayout(dashboardDraft, "data-table-tile");
    expect(publishedLayout).toMatchObject({
      title: "Inspection Prioritization Dashboard",
      mode: "published-preview",
      tiles: [
        { id: "chart-tile", region: "hero", width: 8, height: 6, selected: false },
        { id: "data-table-tile", region: "side", width: 4, height: 3, selected: true },
        { id: "metric-tile", region: "bottom", width: 6, height: 4, selected: false },
        { id: "empty-drop-zone", region: "empty", width: 6, height: 4, selected: false }
      ]
    });
    expect(contourDashboardExportPreview(publishedLayout)).toEqual({
      title: "Inspection Prioritization Dashboard",
      format: "PDF",
      pages: [
        { id: "page-1", title: "Overview", tileIds: ["chart-tile", "data-table-tile"] },
        { id: "page-2", title: "Supporting charts", tileIds: ["metric-tile"] }
      ]
    });
    expect(contourDashboardPublishedTileInteraction(publishedLayout, "chart-tile")).toEqual({
      selectedTileId: "chart-tile",
      selectedTileTitle: "avg_purity by Unique count of equipment_id",
      toolbarActions: ["inspect", "edit", "more"],
      dataStatus: "synced",
      interactionSummary: "Main chart tile is selected with hover controls for inspect, edit, and more actions."
    });
    expect(contourDashboardPublishedTileInteraction(publishedLayout, "data-table-tile")).toMatchObject({
      selectedTileId: "data-table-tile",
      interactionSummary: "Result table tile is selected with row inspection controls."
    });
    expect(contourDashboardWorkshopHandoff(publishedLayout)).toMatchObject({
      appName: "Inspection Prioritization Workshop",
      sourceDashboard: "Inspection Prioritization Dashboard",
      commandQuery: "workshop",
      commandResults: [
        { id: "open-workshop" },
        { id: "create-workshop-app" },
        { id: "manage-workshop" }
      ],
      creationFields: [
        { id: "name", value: "Inspection Prioritization Workshop" },
        { id: "description" },
        { id: "location", value: "[Demo] Manufacturing Operations" }
      ],
      seededComponents: [
        { id: "workshop-chart", kind: "chart", sourceTileId: "chart-tile", status: "synced" },
        { id: "workshop-table", kind: "table", sourceTileId: "data-table-tile", status: "synced" },
        { id: "workshop-placeholder", kind: "placeholder", sourceTileId: "empty-drop-zone", status: "loading" }
      ]
    });
    expect(contourDashboardDeliveryFlow(publishedLayout)).toMatchObject({
      sourceDashboard: "Inspection Prioritization Dashboard",
      publishActions: [
        { id: "share-link", status: "available" },
        { id: "configure-app", status: "selected" },
        { id: "open-viewer", status: "available" },
        { id: "open-documentation", status: "available" }
      ],
      applicationConfiguration: [
        { id: "name", value: "Inspection Prioritization Dashboard" },
        { id: "source", value: "Inspection Prioritization Dashboard" },
        { id: "default-view", value: "Overview" },
        { id: "permissions", value: "Project viewers" }
      ],
      viewerSections: [
        { id: "chart-tile", surface: "chart" },
        { id: "data-table-tile", surface: "table" },
        { id: "metric-tile", surface: "supporting-chart" }
      ],
      feedbackTitle: "Palantir Learning Course Feedback",
      closeoutBrand: "ontologize"
    });
  });

  it("applies multiple Contour filter rules", () => {
    const table = {
      columns: [
        { id: "status", label: "status", type: "string" as const },
        { id: "region", label: "region", type: "string" as const }
      ],
      rows: [
        { status: "released", region: "north" },
        { status: "released", region: "south" },
        { status: "draft", region: "north" }
      ],
      totalRows: 3
    };

    expect(contourFilterTable(table, {
      keepMode: "keep",
      matchMode: "all",
      rules: [
        { columnId: "status", operator: "is", value: "released" },
        { columnId: "region", operator: "is", value: "north" }
      ],
      caseSensitive: true,
      removeDuplicateRows: false
    }).rows).toEqual([{ status: "released", region: "north" }]);

    expect(contourFilterTable(table, {
      keepMode: "keep",
      matchMode: "any",
      rules: [
        { columnId: "status", operator: "is", value: "draft" },
        { columnId: "region", operator: "is", value: "south" }
      ],
      caseSensitive: true,
      removeDuplicateRows: false
    }).rows).toEqual([
      { status: "released", region: "south" },
      { status: "draft", region: "north" }
    ]);
  });

  it("resolves saved parameters when filtering Contour rows", () => {
    const table = {
      columns: [
        { id: "part_id", label: "part_id", type: "string" as const },
        { id: "plant", label: "plant", type: "string" as const }
      ],
      rows: [
        { part_id: "PART-001", plant: "Austin" },
        { part_id: "PART-002", plant: "Detroit" }
      ],
      totalRows: 2
    };

    expect(contourFilterTable(table, {
      keepMode: "keep",
      matchMode: "all",
      rules: [{ columnId: "plant", operator: "is", value: contourFilterParameterExpression({ name: "Plant" }) }],
      caseSensitive: true,
      removeDuplicateRows: false
    }, [{ name: "Plant", defaultValue: "Austin" }]).rows).toEqual([
      { part_id: "PART-001", plant: "Austin" }
    ]);
  });

  it("distinguishes empty cells from Null cells in Contour find and replace", () => {
    const table = {
      columns: [
        { id: "part_id", label: "part_id", type: "string" as const },
        { id: "plant", label: "plant", type: "string" as const }
      ],
      rows: [
        { part_id: "PART-001", plant: "" },
        { part_id: "PART-002", plant: null },
        { part_id: "PART-003", plant: "null" },
        { part_id: "PART-004" }
      ],
      totalRows: 4
    } as unknown as Parameters<typeof contourFindReplaceTable>[0];

    expect(contourFindReplaceTable(table, {
      columnId: "plant",
      findMode: "empty",
      findValue: "",
      replaceValue: "EMPTY",
      caseSensitive: true,
      useRegex: false,
      matchWhole: false
    }).rows.map((row) => row.plant)).toEqual(["EMPTY", "", "null", ""]);

    expect(contourFindReplaceTable(table, {
      columnId: "plant",
      findMode: "null",
      findValue: "",
      replaceValue: "NULL_CELL",
      caseSensitive: true,
      useRegex: false,
      matchWhole: false
    }).rows.map((row) => row.plant)).toEqual(["", "NULL_CELL", "null", "NULL_CELL"]);
  });

  it("applies Contour date filters with the tutorial parts estimate", () => {
    const table = {
      columns: [
        { id: "part_id", label: "part_id", type: "string" as const },
        { id: "part_production_date", label: "part_production_date", type: "date" as const }
      ],
      rows: [
        { part_id: "PART00001", part_production_date: "2023-09-13" },
        { part_id: "PART00002", part_production_date: "2024-01-01" },
        { part_id: "PART00003", part_production_date: "2024-05-24" }
      ],
      totalRows: 3428
    };
    const dateRule = contourFilterRuleForColumn(
      { columnId: "", operator: "is", value: "" },
      table.columns[1]
    );

    expect(dateRule).toEqual({
      columnId: "part_production_date",
      operator: "onOrAfter",
      value: "2025-09-08"
    });
    expect(contourFilterTable(table, {
      keepMode: "keep",
      matchMode: "all",
      rules: [{ ...dateRule, value: "Jan 1, 2024" }],
      caseSensitive: true,
      removeDuplicateRows: false
    })).toMatchObject({
      rows: [
        { part_id: "PART00002", part_production_date: "2024-01-01" },
        { part_id: "PART00003", part_production_date: "2024-05-24" }
      ],
      totalRows: 2176
    });
  });

  it("projects multi-column editor output to kept columns and renamed labels", () => {
    const table = {
      columns: [
        { id: "part_id", label: "part_id", type: "string" as const },
        { id: "eq_id", label: "eq_id", type: "string" as const },
        { id: "part_material", label: "part_material", type: "string" as const },
        { id: "part_cost", label: "part_cost", type: "double" as const }
      ],
      rows: [
        { part_id: "P-100", eq_id: "EQ-1", part_material: "steel", part_cost: "12.50" }
      ],
      totalRows: 3428
    };

    const projected = contourProjectedMultiColumnTable(table, {
      keptColumnIds: ["part_id", "eq_id", "part_cost"],
      renames: { part_cost: "cost_usd" }
    });

    expect(projected.columns.map((column) => column.id)).toEqual(["part_id", "eq_id", "cost_usd"]);
    expect(projected.rows).toEqual([{ part_id: "P-100", eq_id: "EQ-1", cost_usd: "12.50" }]);
    expect(projected.totalRows).toBe(3428);
  });

  it("builds stable dataset labels", () => {
    const resource = resourceRecord({ name: "parts.csv", fileCount: 2 });
    const table = { columns: [{ id: "part_id", label: "part_id", type: "string" as const }], rows: [], totalRows: 48 };

    expect(contourDatasetName(resource)).toBe("parts");
    expect(contourTableSizeLabel(resource, [], table)).toBe("48 rows, 1 columns, 2 files");
  });

  it("selects recent uploaded datasets for the Contour home", () => {
    const archived = resourceRecord({
      resourceId: "archived",
      name: "archived.csv",
      status: "archived",
      updatedAt: "2026-05-28T00:00:00.000Z"
    });
    const folder = resourceRecord({
      resourceId: "folder",
      name: "folder",
      resourceType: "folder",
      kind: "folder",
      updatedAt: "2026-05-29T00:00:00.000Z"
    });
    const older = resourceRecord({
      resourceId: "older",
      name: "older.csv",
      updatedAt: "2026-05-26T00:00:00.000Z"
    });
    const newer = resourceRecord({
      resourceId: "newer",
      name: "newer.csv",
      updatedAt: "2026-05-27T00:00:00.000Z"
    });

    expect(contourDatasetResources([archived, folder, older, newer]).map((resource) => resource.resourceId))
      .toEqual(["newer", "older"]);
  });

  it("selects recent saved analysis paths for the Contour home", () => {
    const dataset = resourceRecord({ resourceId: "dataset", updatedAt: "2026-05-30T00:00:00.000Z" });
    const older = resourceRecord({
      resourceId: "analysis-older",
      kind: "workspace",
      resourceType: RUNTIME_ANALYSIS_RESOURCE_TYPE,
      updatedAt: "2026-05-27T00:00:00.000Z"
    });
    const newer = resourceRecord({
      resourceId: "analysis-newer",
      kind: "workspace",
      resourceType: RUNTIME_ANALYSIS_RESOURCE_TYPE,
      updatedAt: "2026-05-28T00:00:00.000Z"
    });

    expect(contourAnalysisResources([dataset, older, newer]).map((resource) => resource.resourceId))
      .toEqual(["analysis-newer", "analysis-older"]);
  });

  it("resolves saved analysis source datasets from the full project resource list", () => {
    const hiddenDataset = resourceRecord({
      resourceId: "dataset-hidden",
      projectId: "project-1",
      name: "hidden.csv",
      updatedAt: "2026-05-20T00:00:00.000Z"
    });
    const newerDatasets = Array.from({ length: 6 }, (_, index) => resourceRecord({
      resourceId: `dataset-newer-${index}`,
      projectId: "project-1",
      name: `newer-${index}.csv`,
      updatedAt: `2026-05-2${index + 1}T00:00:00.000Z`
    }));
    const analysis = resourceRecord({
      resourceId: "analysis-hidden",
      projectId: "project-1",
      kind: "workspace",
      resourceType: RUNTIME_ANALYSIS_RESOURCE_TYPE,
      metadata: {
        sourceDatasetProjectId: "project-1",
        sourceDatasetResourceId: hiddenDataset.resourceId
      }
    });

    expect(contourDatasetResources([...newerDatasets, hiddenDataset], 6).map((resource) => resource.resourceId))
      .not.toContain(hiddenDataset.resourceId);
    expect(contourSourceDatasetForAnalysis([...newerDatasets, hiddenDataset, analysis], analysis, "project-1"))
      .toBe(hiddenDataset);
    expect(contourSourceDatasetForAnalysis([...newerDatasets, hiddenDataset, analysis], analysis, "other-project"))
      .toBeNull();
  });

  it("uses the saved runtime analysis resource as the active selection identity", () => {
    const dataset = resourceRecord({ resourceId: "dataset-1" });
    const analysis = resourceRecord({
      resourceId: "analysis-1",
      kind: "workspace",
      resourceType: RUNTIME_ANALYSIS_RESOURCE_TYPE
    });

    expect(contourAnalysisSelectionId(dataset)).toBe("dataset-1");
    expect(contourAnalysisSelectionId(dataset, analysis)).toBe("analysis-1");
  });

  it("serializes and restores saved Contour board state", () => {
    const state = {
      activeBoardInstance: "table" as const,
      calculationBoardOpen: true,
      filterBoardOpen: false,
      findReplaceBoardOpen: false,
      convertTypesBoardOpen: false,
      activeSuggestedBoard: "table" as const,
      activeVisualizeBoard: "calculation" as const,
      calculationConfig: { columnId: "quantity", aggregate: "sum" as const, label: "Total quantity", description: "Approved quantity summary" },
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      secondCalculationResult: null
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      { id: "starting-table", type: "table", order: 1, sourceDatasetResourceId: "dataset-1" },
      {
        id: "calculation-1",
        type: "calculation",
        order: 2,
        upstreamBoardId: "starting-table",
        config: { columnId: "quantity", aggregate: "sum", label: "Total quantity", description: "Approved quantity summary" },
        result: null
      }
    ]);
    expect(contourBoardStateFromMetadata({
      boardState: state,
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(state);
  });

  it("serializes and restores a Contour text annotation board", () => {
    const state = {
      activeBoardInstance: "table" as const,
      calculationBoardOpen: false,
      filterBoardOpen: false,
      findReplaceBoardOpen: false,
      convertTypesBoardOpen: false,
      textBoardOpen: true,
      activeSuggestedBoard: "table" as const,
      activeVisualizeBoard: "calculation" as const,
      calculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      secondCalculationResult: null
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      { id: "starting-table", type: "table", order: 1, sourceDatasetResourceId: "dataset-1" },
      {
        id: "text-1",
        type: "text",
        order: 2,
        upstreamBoardId: "starting-table",
        sourceDatasetResourceId: "dataset-1"
      }
    ]);
    expect(contourBoardStateFromMetadata({
      boardState: state,
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(state);
  });

  it("serializes and restores a Contour union rows board", () => {
    const state = {
      activeBoardInstance: "table" as const,
      calculationBoardOpen: false,
      filterBoardOpen: false,
      findReplaceBoardOpen: false,
      convertTypesBoardOpen: false,
      unionBoardOpen: true,
      activeSuggestedBoard: "table" as const,
      activeVisualizeBoard: "calculation" as const,
      calculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      secondCalculationResult: null
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      { id: "starting-table", type: "table", order: 1, sourceDatasetResourceId: "dataset-1" },
      {
        id: "union-1",
        type: "union",
        order: 2,
        upstreamBoardId: "starting-table",
        sourceDatasetResourceId: "dataset-1"
      }
    ]);
    expect(contourBoardStateFromMetadata({
      boardState: state,
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(state);
  });

  it("serializes and restores secondary calculation state", () => {
    const state = {
      activeBoardInstance: "multiColumnEditor" as const,
      calculationBoardOpen: true,
      filterBoardOpen: false,
      findReplaceBoardOpen: false,
      convertTypesBoardOpen: false,
      activeSuggestedBoard: "multiColumnEditor" as const,
      activeVisualizeBoard: "calculation" as const,
      calculationConfig: { columnId: "part_id", aggregate: "uniqueCount" as const, label: "Unique count of part_id" },
      calculationResult: {
        columnId: "part_id",
        aggregate: "uniqueCount" as const,
        label: "Unique count of part_id",
        value: 3428,
        formattedValue: "3,428",
        rowCount: 108,
        inputRows: 108,
        totalRows: 3428,
        computedAt: "2026-06-06T00:00:00.000Z",
        source: "preview" as const
      },
      secondCalculationOpen: true,
      secondCalculationConfig: { columnId: "eq_id", aggregate: "uniqueCount" as const, label: "Unique count of eq_id" },
      secondCalculationResult: {
        columnId: "eq_id",
        aggregate: "uniqueCount" as const,
        label: "Unique count of eq_id",
        value: 5,
        formattedValue: "5",
        rowCount: 108,
        inputRows: 108,
        totalRows: 3428,
        computedAt: "2026-06-06T00:00:00.000Z",
        source: "preview" as const
      }
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      { id: "starting-table", type: "table", order: 1, sourceDatasetResourceId: "dataset-1" },
      {
        id: "calculation-1",
        type: "calculation",
        order: 2,
        upstreamBoardId: "starting-table",
        config: state.calculationConfig,
        result: state.calculationResult,
        secondaryConfig: state.secondCalculationConfig,
        secondaryResult: state.secondCalculationResult
      },
      {
        id: "multi-column-editor-1",
        type: "multiColumnEditor",
        order: 3,
        upstreamBoardId: "calculation-1",
        sourceDatasetResourceId: "dataset-1"
      }
    ]);
    expect(contourBoardStateFromMetadata({
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE);
    expect(contourBoardStateFromMetadata({
      boardState: state,
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(state);
  });

  it("serializes and restores histogram board state", () => {
    const state = {
      activeBoardInstance: "histogram" as const,
      calculationBoardOpen: false,
      filterBoardOpen: false,
      findReplaceBoardOpen: false,
      convertTypesBoardOpen: false,
      activeSuggestedBoard: "histogram" as const,
      activeVisualizeBoard: "calculation" as const,
      calculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      secondCalculationResult: null
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      { id: "histogram-1", type: "histogram", order: 1, sourceDatasetResourceId: "dataset-1" }
    ]);
    expect(contourBoardStateFromMetadata({
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE);
    expect(contourBoardStateFromMetadata({
      boardState: state,
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(state);
  });

  it("serializes distribution visualizations as distribution boards", () => {
    const state = {
      activeBoardInstance: "histogram" as const,
      calculationBoardOpen: false,
      filterBoardOpen: false,
      findReplaceBoardOpen: false,
      convertTypesBoardOpen: false,
      activeSuggestedBoard: "histogram" as const,
      activeVisualizeBoard: "distribution" as const,
      calculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      secondCalculationResult: null
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      { id: "distribution-1", type: "distribution", order: 1, sourceDatasetResourceId: "dataset-1" }
    ]);
  });

  it("serializes chart board state with a starting table dependency", () => {
    const state = {
      activeBoardInstance: "chart" as const,
      calculationBoardOpen: false,
      filterBoardOpen: false,
      findReplaceBoardOpen: false,
      convertTypesBoardOpen: false,
      activeSuggestedBoard: "table" as const,
      activeVisualizeBoard: "chart" as const,
      calculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      secondCalculationResult: null
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      { id: "starting-table", type: "table", order: 1, sourceDatasetResourceId: "dataset-1" },
      {
        id: "chart-1",
        type: "chart",
        order: 2,
        upstreamBoardId: "starting-table",
        sourceDatasetResourceId: "dataset-1"
      }
    ]);
    expect(contourBoardStateFromMetadata({
      boardState: state,
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(state);
  });

  it("serializes group by board state with a starting table dependency", () => {
    const state = {
      activeBoardInstance: "groupBy" as const,
      calculationBoardOpen: false,
      filterBoardOpen: false,
      findReplaceBoardOpen: false,
      convertTypesBoardOpen: false,
      activeSuggestedBoard: "groupBy" as const,
      activeVisualizeBoard: "calculation" as const,
      calculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      secondCalculationResult: null
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      { id: "starting-table", type: "table", order: 1, sourceDatasetResourceId: "dataset-1" },
      {
        id: "group-by-1",
        type: "groupBy",
        order: 2,
        upstreamBoardId: "starting-table",
        sourceDatasetResourceId: "dataset-1"
      }
    ]);
    expect(contourBoardStateFromMetadata({
      boardState: state,
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(state);
  });

  it("serializes and restores join board state before expression boards", () => {
    const state = {
      activeBoardInstance: "multiColumnEditor" as const,
      calculationBoardOpen: false,
      filterBoardOpen: true,
      findReplaceBoardOpen: true,
      convertTypesBoardOpen: true,
      joinBoardOpen: true,
      expressionBoardOpen: true,
      activeSuggestedBoard: "filter" as const,
      activeVisualizeBoard: "calculation" as const,
      calculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      secondCalculationResult: null
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      { id: "starting-table", type: "table", order: 1, sourceDatasetResourceId: "dataset-1" },
      {
        id: "multi-column-editor-1",
        type: "multiColumnEditor",
        order: 2,
        upstreamBoardId: "starting-table",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "find-replace-1",
        type: "findReplace",
        order: 3,
        upstreamBoardId: "multi-column-editor-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "convert-types-1",
        type: "convertTypes",
        order: 4,
        upstreamBoardId: "find-replace-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "filter-1",
        type: "filter",
        order: 5,
        upstreamBoardId: "convert-types-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "join-1",
        type: "join",
        order: 6,
        upstreamBoardId: "filter-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "expression-1",
        type: "expression",
        order: 7,
        upstreamBoardId: "join-1",
        sourceDatasetResourceId: "dataset-1"
      }
    ]);
    expect(contourBoardStateFromMetadata({
      boardState: state,
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(state);
    expect(metadataJoinState({
      joinState: {
        selectedDatasetName: "equipment",
        mode: "addColumns",
        incomingColumns: ["equipment_id", "equipment_name"],
        matchMode: "all",
        matchConditions: [{ id: "condition-1", currentColumn: "eq_id", incomingColumn: "equipment_id" }],
        incomingPrefixEnabled: true,
        incomingPrefix: "equipment_",
        removeDuplicateIncomingRows: true,
        resultName: "Parts and Equipment Join"
      }
    })).toEqual({
      selectedDatasetName: "equipment",
      mode: "addColumns",
      incomingColumns: ["equipment_id", "equipment_name"],
      matchMode: "all",
      matchConditions: [{ id: "condition-1", currentColumn: "eq_id", incomingColumn: "equipment_id" }],
      incomingPrefixEnabled: true,
      incomingPrefix: "equipment_",
      removeDuplicateIncomingRows: true,
      resultName: "Parts and Equipment Join"
    });
  });

  it("serializes and restores expression board state before edit-column transforms", () => {
    const state = {
      activeBoardInstance: "multiColumnEditor" as const,
      calculationBoardOpen: false,
      filterBoardOpen: true,
      findReplaceBoardOpen: true,
      convertTypesBoardOpen: true,
      expressionBoardOpen: true,
      inspectionExpressionBoardOpen: true,
      duplicateBoardOpen: true,
      activeSuggestedBoard: "filter" as const,
      activeVisualizeBoard: "calculation" as const,
      calculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      secondCalculationResult: null
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      { id: "starting-table", type: "table", order: 1, sourceDatasetResourceId: "dataset-1" },
      {
        id: "multi-column-editor-1",
        type: "multiColumnEditor",
        order: 2,
        upstreamBoardId: "starting-table",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "find-replace-1",
        type: "findReplace",
        order: 3,
        upstreamBoardId: "multi-column-editor-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "convert-types-1",
        type: "convertTypes",
        order: 4,
        upstreamBoardId: "find-replace-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "filter-1",
        type: "filter",
        order: 5,
        upstreamBoardId: "convert-types-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "expression-1",
        type: "expression",
        order: 6,
        upstreamBoardId: "filter-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "inspection-expression-1",
        type: "expression",
        order: 7,
        upstreamBoardId: "expression-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "duplicate-column-1",
        type: "duplicateColumn",
        order: 8,
        upstreamBoardId: "inspection-expression-1",
        sourceDatasetResourceId: "dataset-1"
      }
    ]);
    expect(contourBoardStateFromMetadata({
      boardState: state,
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(state);
    expect(metadataExpressionState({
      expressionState: {
        columnName: "average_purity",
        expression: "(part_purity + equipment_capacity) / 2",
        saved: true
      }
    }, "expressionState", {
      columnName: "fallback",
      expression: "fallback",
      saved: false
    })).toEqual({
      columnName: "average_purity",
      expression: "(part_purity + equipment_capacity) / 2",
      saved: true
    });
  });

  it("serializes and restores combine columns board state", () => {
    const state = {
      activeBoardInstance: "multiColumnEditor" as const,
      calculationBoardOpen: false,
      filterBoardOpen: true,
      findReplaceBoardOpen: true,
      convertTypesBoardOpen: true,
      combineBoardOpen: true,
      duplicateBoardOpen: true,
      splitBoardOpen: true,
      removeBoardOpen: true,
      renameBoardOpen: true,
      obfuscateBoardOpen: true,
      activeSuggestedBoard: "filter" as const,
      activeVisualizeBoard: "calculation" as const,
      calculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      secondCalculationResult: null
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      { id: "starting-table", type: "table", order: 1, sourceDatasetResourceId: "dataset-1" },
      {
        id: "multi-column-editor-1",
        type: "multiColumnEditor",
        order: 2,
        upstreamBoardId: "starting-table",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "find-replace-1",
        type: "findReplace",
        order: 3,
        upstreamBoardId: "multi-column-editor-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "convert-types-1",
        type: "convertTypes",
        order: 4,
        upstreamBoardId: "find-replace-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "filter-1",
        type: "filter",
        order: 5,
        upstreamBoardId: "convert-types-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "combine-columns-1",
        type: "combineColumns",
        order: 6,
        upstreamBoardId: "filter-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "duplicate-column-1",
        type: "duplicateColumn",
        order: 7,
        upstreamBoardId: "combine-columns-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "split-column-1",
        type: "splitColumn",
        order: 8,
        upstreamBoardId: "duplicate-column-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "remove-columns-1",
        type: "removeColumns",
        order: 9,
        upstreamBoardId: "split-column-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "rename-columns-1",
        type: "renameColumns",
        order: 10,
        upstreamBoardId: "remove-columns-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "obfuscate-1",
        type: "obfuscate",
        order: 11,
        upstreamBoardId: "rename-columns-1",
        sourceDatasetResourceId: "dataset-1"
      }
    ]);
    expect(contourBoardStateFromMetadata({
      boardState: state,
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(state);
    expect(metadataCombineState({
      combineState: {
        leftColumnId: "house_id",
        rightColumnId: "name",
        separator: " ",
        outputColumnId: "house_id_name",
        saved: true
      }
    }, {
      leftColumnId: "fallback_left",
      rightColumnId: "fallback_right",
      separator: "-",
      outputColumnId: "fallback_output",
      saved: false
    })).toEqual({
      leftColumnId: "house_id",
      rightColumnId: "name",
      separator: " ",
      outputColumnId: "house_id_name",
      saved: true
    });
    expect(metadataDuplicateState({
      duplicateState: {
        sourceColumnId: "house_id_name",
        outputColumnId: "house_id_name_copy",
        saved: true
      }
    }, {
      sourceColumnId: "fallback_source",
      outputColumnId: "fallback_output",
      saved: false
    })).toEqual({
      sourceColumnId: "house_id_name",
      outputColumnId: "house_id_name_copy",
      saved: true
    });
    expect(metadataSplitState({
      splitState: {
        sourceColumnId: "house_id_name_copy",
        separator: " ",
        outputColumnPrefix: "house_label_part",
        outputColumnCount: 2,
        saved: true
      }
    }, {
      sourceColumnId: "fallback_source",
      separator: "-",
      outputColumnPrefix: "fallback_part",
      outputColumnCount: 3,
      saved: false
    })).toEqual({
      sourceColumnId: "house_id_name_copy",
      separator: " ",
      outputColumnPrefix: "house_label_part",
      outputColumnCount: 2,
      saved: true
    });
    expect(metadataRemoveState({
      removeState: {
        removedColumnIds: ["capacity", "legacy_status"],
        saved: true
      }
    }, {
      removedColumnIds: ["fallback_column"],
      saved: false
    })).toEqual({
      removedColumnIds: ["capacity", "legacy_status"],
      saved: true
    });
    expect(metadataRenameState({
      renameState: {
        renames: { house_id: "house_key", name: "house_name" },
        saved: true
      }
    }, {
      renames: { fallback: "fallback_renamed" },
      saved: false
    })).toEqual({
      renames: { house_id: "house_key", name: "house_name" },
      saved: true
    });
    expect(metadataObfuscateState({
      obfuscateState: {
        columnId: "house_key",
        mode: "mask",
        saved: true
      }
    }, {
      columnId: "fallback_column",
      mode: "hash",
      saved: false
    })).toEqual({
      columnId: "house_key",
      mode: "mask",
      saved: true
    });
  });

  it("serializes and restores find and replace board state", () => {
    const state = {
      activeBoardInstance: "multiColumnEditor" as const,
      calculationBoardOpen: true,
      filterBoardOpen: false,
      findReplaceBoardOpen: true,
      convertTypesBoardOpen: false,
      activeSuggestedBoard: "multiColumnEditor" as const,
      activeVisualizeBoard: "calculation" as const,
      calculationConfig: { columnId: "part_id", aggregate: "uniqueCount" as const, label: "Unique count of part_id" },
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      secondCalculationResult: null
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      { id: "starting-table", type: "table", order: 1, sourceDatasetResourceId: "dataset-1" },
      {
        id: "calculation-1",
        type: "calculation",
        order: 2,
        upstreamBoardId: "starting-table",
        config: state.calculationConfig,
        result: null
      },
      {
        id: "multi-column-editor-1",
        type: "multiColumnEditor",
        order: 3,
        upstreamBoardId: "calculation-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "find-replace-1",
        type: "findReplace",
        order: 4,
        upstreamBoardId: "multi-column-editor-1",
        sourceDatasetResourceId: "dataset-1"
      }
    ]);
    expect(contourBoardStateFromMetadata({
      boardState: state,
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(state);
    expect(contourBoardStateFromMetadata({
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE);
  });

  it("serializes and restores convert types board state", () => {
    const state = {
      activeBoardInstance: "multiColumnEditor" as const,
      calculationBoardOpen: false,
      filterBoardOpen: false,
      findReplaceBoardOpen: true,
      convertTypesBoardOpen: true,
      activeSuggestedBoard: "multiColumnEditor" as const,
      activeVisualizeBoard: "calculation" as const,
      calculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      secondCalculationResult: null
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      { id: "starting-table", type: "table", order: 1, sourceDatasetResourceId: "dataset-1" },
      {
        id: "multi-column-editor-1",
        type: "multiColumnEditor",
        order: 2,
        upstreamBoardId: "starting-table",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "find-replace-1",
        type: "findReplace",
        order: 3,
        upstreamBoardId: "multi-column-editor-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "convert-types-1",
        type: "convertTypes",
        order: 4,
        upstreamBoardId: "find-replace-1",
        sourceDatasetResourceId: "dataset-1"
      }
    ]);
    expect(contourBoardStateFromMetadata({
      boardState: state,
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(state);
    expect(contourBoardStateFromMetadata({
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE);
  });

  it("serializes and restores filter board state", () => {
    const state = {
      activeBoardInstance: "multiColumnEditor" as const,
      calculationBoardOpen: false,
      filterBoardOpen: true,
      findReplaceBoardOpen: true,
      convertTypesBoardOpen: true,
      activeSuggestedBoard: "filter" as const,
      activeVisualizeBoard: "calculation" as const,
      calculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationConfig: { columnId: "", aggregate: "uniqueCount" as const, label: "" },
      secondCalculationResult: null
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      { id: "starting-table", type: "table", order: 1, sourceDatasetResourceId: "dataset-1" },
      {
        id: "multi-column-editor-1",
        type: "multiColumnEditor",
        order: 2,
        upstreamBoardId: "starting-table",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "find-replace-1",
        type: "findReplace",
        order: 3,
        upstreamBoardId: "multi-column-editor-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "convert-types-1",
        type: "convertTypes",
        order: 4,
        upstreamBoardId: "find-replace-1",
        sourceDatasetResourceId: "dataset-1"
      },
      {
        id: "filter-1",
        type: "filter",
        order: 5,
        upstreamBoardId: "convert-types-1",
        sourceDatasetResourceId: "dataset-1"
      }
    ]);
    expect(contourBoardStateFromMetadata({
      boardState: state,
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(state);
    expect(contourBoardStateFromMetadata({
      boards: contourAnalysisBoardsFromState(state, "dataset-1")
    })).toEqual(DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE);
  });

  it("does not restore board state from persisted board records without boardState", () => {
    expect(contourBoardStateFromMetadata({
      boards: [
        { id: "starting-table", type: "table", order: 1 },
        { id: "calculation-1", type: "calculation", order: 2 }
      ]
    })).toEqual(DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE);
  });

  it("persists and restores the Contour summary board state", () => {
    const state = {
      ...DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE,
      activeBoardInstance: "summary" as const,
      activeSuggestedBoard: "summary" as const
    };

    expect(contourAnalysisBoardsFromState(state, "dataset-1")).toEqual([
      {
        id: "summary-1",
        type: "summary",
        order: 1,
        sourceDatasetResourceId: "dataset-1"
      }
    ]);
    expect(contourBoardStateFromMetadata({ boardState: state })).toEqual(state);
  });

  it("restores the time series visualize board state", () => {
    const state = {
      ...DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE,
      activeBoardInstance: "table" as const,
      activeVisualizeBoard: "timeSeries" as const
    };

    expect(contourBoardStateFromMetadata({ boardState: state })).toEqual(state);
  });

  it("restores the map visualize board state", () => {
    const state = {
      ...DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE,
      activeBoardInstance: "table" as const,
      activeVisualizeBoard: "map" as const
    };

    expect(contourBoardStateFromMetadata({ boardState: state })).toEqual(state);
  });

  it("restores the pie visualize board state", () => {
    const state = {
      ...DEFAULT_CONTOUR_ANALYSIS_BOARD_STATE,
      activeBoardInstance: "table" as const,
      activeVisualizeBoard: "pie" as const
    };

    expect(contourBoardStateFromMetadata({ boardState: state })).toEqual(state);
  });

  it("normalizes calculation aggregate options by column type", () => {
    expect(contourCalculationAggregateOptions("string")).toEqual(["uniqueCount", "count"]);
    expect(contourCalculationAggregateOptions("date")).toEqual(["uniqueCount", "count", "min", "max"]);
    expect(contourCalculationAggregateOptions("timestamp")).toEqual(["uniqueCount", "count", "min", "max"]);
    expect(contourCalculationAggregateOptions("double")).toEqual([
      "uniqueCount",
      "count",
      "sum",
      "average",
      "median",
      "standardDeviation",
      "variance",
      "min",
      "max"
    ]);
  });

  it("computes calculation board preview aggregates", () => {
    const table = {
      columns: [
        { id: "part", label: "part", type: "string" as const },
        { id: "quantity", label: "quantity", type: "double" as const }
      ],
      rows: [
        { part: "A", quantity: "10" },
        { part: "B", quantity: "15.5" },
        { part: "A", quantity: "" }
      ],
      totalRows: 3
    };

    expect(contourCalculationConfigForColumn({ columnId: "part", aggregate: "sum", label: "" }, table))
      .toEqual({ columnId: "part", aggregate: "uniqueCount", label: "" });
    expect(contourCalculatePreview(table, { columnId: "part", aggregate: "uniqueCount", label: "" }, "2026-05-31T00:00:00.000Z"))
      .toMatchObject({
        columnId: "part",
        aggregate: "uniqueCount",
        label: "part",
        value: 2,
        formattedValue: "2",
        rowCount: 3,
        inputRows: 3,
        totalRows: 3,
        source: "preview"
      });
    expect(contourCalculatePreview(table, { columnId: "quantity", aggregate: "sum", label: "Total quantity" }, "2026-05-31T00:00:00.000Z"))
      .toMatchObject({
        columnId: "quantity",
        aggregate: "sum",
        label: "Total quantity",
        value: 25.5,
        formattedValue: "25.5",
        rowCount: 2
      });
    expect(contourCalculatePreview(table, { columnId: "quantity", aggregate: "median", label: "" }, "2026-05-31T00:00:00.000Z"))
      .toMatchObject({ value: 12.75, formattedValue: "12.75" });
    expect(contourCalculatePreview(table, { columnId: "quantity", aggregate: "variance", label: "" }, "2026-05-31T00:00:00.000Z"))
      .toMatchObject({ value: 7.5625, formattedValue: "7.563" });
    expect(contourCalculatePreview(table, { columnId: "quantity", aggregate: "standardDeviation", label: "" }, "2026-05-31T00:00:00.000Z"))
      .toMatchObject({ value: 2.75, formattedValue: "2.75" });
  });

  it("provides official Contour demo upload resources for the first walkthrough slice", () => {
    const resources = notionalContourDemoUploadResources("project-demo", "Deep Dive Demo");

    expect(resources.map((resource) => resource.name)).toEqual([
      "parts.csv",
      "equipment.csv",
      "maintenance.csv"
    ]);
    expect(contourDatasetResources(resources).map((resource) => resource.name)).toEqual([
      "parts.csv",
      "equipment.csv",
      "maintenance.csv"
    ]);
    expect(resources.every(isNotionalContourDemoResource)).toBe(true);
    expect(notionalContourDemoPreviewTable(resources[0])?.totalRows).toBe(3428);
    expect(notionalContourDemoPreviewTable(resources[1])?.columns.map((column) => column.id)).toEqual([
      "eq_id",
      "eq_name",
      "eq_type",
      "plant",
      "install_date",
      "rated_capacity",
      "status"
    ]);
    expect(notionalContourDemoPreviewTable(resources[2])?.columns.map((column) => column.id)).toContain("maintenance_id");
    expect(notionalContourDemoPreviewTable(resources[2])?.totalRows).toBe(186);
  });

  it("treats the guided sample upload as a Contour tutorial resource for the save flow", () => {
    const resource = contourSampleDatasetResource("project-demo", "Deep Dive Demo");

    expect(isNotionalContourDemoResource(resource)).toBe(true);
    expect(notionalContourDemoPreviewTable(resource)?.totalRows).toBe(3428);
    expect(notionalContourDemoPreviewTable(resource)?.columns.map((column) => column.id)).toContain("part_id");
    expect(contourWorkspaceDatasetName(resource)).toBe("parts");
    expect(contourWorkspaceTableSizeLabel(resource, [], { columns: [], rows: [], totalRows: 0 })).toBe("3,428 rows \u2022 11 columns");
  });
});

function resourceRecord(patch: Partial<PlatformProjectResourceRecord> = {}): PlatformProjectResourceRecord {
  return {
    resourceId: "resource-1",
    projectId: "project-1",
    name: "parts.csv",
    kind: "file",
    resourceType: "upload-files",
    status: "draft",
    icon: "panel-table",
    createdAt: "2026-05-27T00:00:00.000Z",
    createdBy: "foundry-web",
    updatedAt: "2026-05-27T00:00:00.000Z",
    updatedBy: "foundry-web",
    tags: [],
    ...patch
  };
}
