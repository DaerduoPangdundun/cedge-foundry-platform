import type {
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord
} from "../../shared/types";
import type { DatasetPreviewTable } from "../dataset-preview/domain/datasetPreviewModel";
import type { I18nApi } from "../../i18n/core";
import {
  contourDatasetName,
  contourTableSizeCountsLabel,
  RUNTIME_ANALYSIS_RESOURCE_TYPE
} from "./ContourAnalysisModel";
import { metadataString } from "./AnalysisViewModel";
const NOTIONAL_CONTOUR_DEMO_SOURCE = "contour-demo-upload";
const CONTOUR_SAMPLE_DATA_SOURCE = "contour-sample-data";
export const NOTIONAL_CONTOUR_SAVE_TARGET_NAME = "Equipment Analysis";
const NOTIONAL_CONTOUR_SAVE_SUGGESTION_NAMES = [
  "Equipment Analysis",
  "Equipment Analysis Dashboard",
  "Evaluator"
];
const NOTIONAL_CONTOUR_DEMO_UPLOAD_NAMES = [
  "parts.csv",
  "equipment.csv",
  "maintenance.csv"
];

const NOTIONAL_CONTOUR_PARTS_PREVIEW_TABLE: DatasetPreviewTable = {
  columns: [
    { id: "part_id", label: "part_id", type: "string" },
    { id: "eq_id", label: "eq_id", type: "string" },
    { id: "part_production_date", label: "part_production_date", type: "date" },
    { id: "part_type", label: "part_type", type: "string" },
    { id: "part_weight", label: "part_weight", type: "double" },
    { id: "part_material", label: "part_material", type: "string" },
    { id: "part_color", label: "part_color", type: "string" },
    { id: "part_dimensions", label: "part_dimensions", type: "string" },
    { id: "part_cost", label: "part_cost", type: "double" },
    { id: "part_quality_grade", label: "part_quality_grade", type: "string" },
    { id: "part_purity", label: "part_purity", type: "string" }
  ],
  rows: [
    {
      part_id: "PART00001",
      eq_id: "EQUIP001",
      part_production_date: "2023-09-13",
      part_type: "Type A",
      part_weight: "98.850",
      part_material: "Copper",
      part_color: "Red",
      part_dimensions: "10x10x10",
      part_cost: "311.480",
      part_quality_grade: "D",
      part_purity: "p-0.95"
    },
    {
      part_id: "PART00002",
      eq_id: "EQUIP001",
      part_production_date: "2023-07-10",
      part_type: "Type A",
      part_weight: "8.490",
      part_material: "Steel",
      part_color: "Red",
      part_dimensions: "10x10x10",
      part_cost: "365.720",
      part_quality_grade: "C",
      part_purity: "p-0.941"
    },
    {
      part_id: "PART00003",
      eq_id: "EQUIP001",
      part_production_date: "2024-04-22",
      part_type: "Type A",
      part_weight: "1.320",
      part_material: "Steel",
      part_color: "Blue",
      part_dimensions: "25x25x25",
      part_cost: "374.210",
      part_quality_grade: "C",
      part_purity: "p-0.945"
    },
    {
      part_id: "PART00004",
      eq_id: "EQUIP001",
      part_production_date: "2024-03-21",
      part_type: "Type A",
      part_weight: "39.920",
      part_material: "Copper",
      part_color: "Green",
      part_dimensions: "15x15x15",
      part_cost: "411.870",
      part_quality_grade: "C",
      part_purity: "p-0.946"
    },
    {
      part_id: "PART00005",
      eq_id: "EQUIP001",
      part_production_date: "2024-01-21",
      part_type: "Type A",
      part_weight: "49.700",
      part_material: "Aluminum",
      part_color: "Red",
      part_dimensions: "20x20x20",
      part_cost: "210.530",
      part_quality_grade: "B",
      part_purity: "p-0.952"
    },
    {
      part_id: "PART00006",
      eq_id: "EQUIP001",
      part_production_date: "2024-05-24",
      part_type: "Type A",
      part_weight: "34.460",
      part_material: "Steel",
      part_color: "Green",
      part_dimensions: "15x15x15",
      part_cost: "402.960",
      part_quality_grade: "D",
      part_purity: "p-0.954"
    },
    {
      part_id: "PART00007",
      eq_id: "EQUIP001",
      part_production_date: "2024-05-18",
      part_type: "Type A",
      part_weight: "62.030",
      part_material: "Steel",
      part_color: "Black",
      part_dimensions: "25x25x25",
      part_cost: "116.010",
      part_quality_grade: "A",
      part_purity: "p-0.943"
    },
    {
      part_id: "PART00008",
      eq_id: "EQUIP001",
      part_production_date: "2024-03-19",
      part_type: "Type A",
      part_weight: "13.600",
      part_material: "Plastic",
      part_color: "Blue",
      part_dimensions: "15x15x15",
      part_cost: "295.650",
      part_quality_grade: "C",
      part_purity: "p-0.947"
    },
    {
      part_id: "PART00009",
      eq_id: "EQUIP001",
      part_production_date: "2024-01-03",
      part_type: "Type A",
      part_weight: "23.710",
      part_material: "Plastic",
      part_color: "Green",
      part_dimensions: "25x25x25",
      part_cost: "454.070",
      part_quality_grade: "D",
      part_purity: "p-0.949"
    },
    {
      part_id: "PART00010",
      eq_id: "EQUIP001",
      part_production_date: "2023-08-25",
      part_type: "Type A",
      part_weight: "52.210",
      part_material: "Copper",
      part_color: "Black",
      part_dimensions: "10x10x10",
      part_cost: "181.030",
      part_quality_grade: "B",
      part_purity: "p-0.95"
    },
    {
      part_id: "PART00011",
      eq_id: "EQUIP001",
      part_production_date: "2024-01-30",
      part_type: "Type A",
      part_weight: "18.960",
      part_material: "Aluminum",
      part_color: "Blue",
      part_dimensions: "20x20x20",
      part_cost: "119.810",
      part_quality_grade: "C",
      part_purity: "p-0.956"
    },
    {
      part_id: "PART00012",
      eq_id: "EQUIP001",
      part_production_date: "2023-11-23",
      part_type: "Type A",
      part_weight: "64.600",
      part_material: "Plastic",
      part_color: "Black",
      part_dimensions: "15x15x15",
      part_cost: "163.290",
      part_quality_grade: "C",
      part_purity: "p-0.944"
    },
    {
      part_id: "PART00013",
      eq_id: "EQUIP001",
      part_production_date: "2023-11-13",
      part_type: "Type A",
      part_weight: "82.090",
      part_material: "Plastic",
      part_color: "Blue",
      part_dimensions: "10x10x10",
      part_cost: "175.920",
      part_quality_grade: "B",
      part_purity: "p-0.945"
    },
    {
      part_id: "PART00014",
      eq_id: "EQUIP001",
      part_production_date: "2023-09-19",
      part_type: "Type A",
      part_weight: "56.180",
      part_material: "Steel",
      part_color: "Red",
      part_dimensions: "10x10x10",
      part_cost: "31.930",
      part_quality_grade: "A",
      part_purity: "p-0.951"
    },
    {
      part_id: "PART00015",
      eq_id: "EQUIP001",
      part_production_date: "2024-05-07",
      part_type: "Type A",
      part_weight: "72.930",
      part_material: "Aluminum",
      part_color: "Red",
      part_dimensions: "25x25x25",
      part_cost: "496.940",
      part_quality_grade: "C",
      part_purity: "p-0.954"
    },
    {
      part_id: "PART00016",
      eq_id: "EQUIP001",
      part_production_date: "2023-09-23",
      part_type: "Type A",
      part_weight: "95.760",
      part_material: "Aluminum",
      part_color: "Blue",
      part_dimensions: "25x25x25",
      part_cost: "196.260",
      part_quality_grade: "D",
      part_purity: "p-0.945"
    },
    {
      part_id: "PART00017",
      eq_id: "EQUIP001",
      part_production_date: "2023-10-20",
      part_type: "Type A",
      part_weight: "38.990",
      part_material: "Steel",
      part_color: "Red",
      part_dimensions: "25x25x25",
      part_cost: "345.490",
      part_quality_grade: "A",
      part_purity: "p-0.952"
    },
    {
      part_id: "PART00018",
      eq_id: "EQUIP001",
      part_production_date: "2023-09-22",
      part_type: "Type A",
      part_weight: "69.150",
      part_material: "Copper",
      part_color: "Green",
      part_dimensions: "10x10x10",
      part_cost: "191.190",
      part_quality_grade: "D",
      part_purity: "p-0.953"
    }
  ],
  totalRows: 3428
};

const NOTIONAL_CONTOUR_EQUIPMENT_PREVIEW_TABLE: DatasetPreviewTable = {
  columns: [
    { id: "eq_id", label: "eq_id", type: "string" },
    { id: "eq_name", label: "eq_name", type: "string" },
    { id: "eq_type", label: "eq_type", type: "string" },
    { id: "plant", label: "plant", type: "string" },
    { id: "install_date", label: "install_date", type: "date" },
    { id: "rated_capacity", label: "rated_capacity", type: "double" },
    { id: "status", label: "status", type: "string" }
  ],
  rows: [
    {
      eq_id: "EQUIP001",
      eq_name: "Press Line 1",
      eq_type: "Press",
      plant: "Detroit",
      install_date: "2019-03-14",
      rated_capacity: "1250.0",
      status: "Active"
    },
    {
      eq_id: "EQUIP002",
      eq_name: "CNC Cell 4",
      eq_type: "CNC",
      plant: "Detroit",
      install_date: "2020-07-22",
      rated_capacity: "640.0",
      status: "Active"
    },
    {
      eq_id: "EQUIP003",
      eq_name: "Heat Treat A",
      eq_type: "Furnace",
      plant: "Toledo",
      install_date: "2018-11-02",
      rated_capacity: "980.0",
      status: "Maintenance"
    },
    {
      eq_id: "EQUIP004",
      eq_name: "Assembly Robot 2",
      eq_type: "Robot",
      plant: "Toledo",
      install_date: "2021-05-19",
      rated_capacity: "410.0",
      status: "Active"
    }
  ],
  totalRows: 27
};

const NOTIONAL_CONTOUR_MAINTENANCE_PREVIEW_TABLE: DatasetPreviewTable = {
  columns: [
    { id: "maintenance_id", label: "maintenance_id", type: "string" },
    { id: "eq_id", label: "eq_id", type: "string" },
    { id: "maintenance_date", label: "maintenance_date", type: "date" },
    { id: "maintenance_type", label: "maintenance_type", type: "string" },
    { id: "downtime_hours", label: "downtime_hours", type: "double" },
    { id: "technician", label: "technician", type: "string" },
    { id: "work_order_status", label: "work_order_status", type: "string" }
  ],
  rows: [
    {
      maintenance_id: "MX-10001",
      eq_id: "EQUIP001",
      maintenance_date: "2024-05-01",
      maintenance_type: "Inspection",
      downtime_hours: "1.25",
      technician: "A. Singh",
      work_order_status: "Closed"
    },
    {
      maintenance_id: "MX-10002",
      eq_id: "EQUIP003",
      maintenance_date: "2024-05-04",
      maintenance_type: "Corrective",
      downtime_hours: "6.5",
      technician: "M. Chen",
      work_order_status: "In progress"
    },
    {
      maintenance_id: "MX-10003",
      eq_id: "EQUIP002",
      maintenance_date: "2024-05-08",
      maintenance_type: "Preventive",
      downtime_hours: "2.0",
      technician: "R. Taylor",
      work_order_status: "Closed"
    },
    {
      maintenance_id: "MX-10004",
      eq_id: "EQUIP004",
      maintenance_date: "2024-05-11",
      maintenance_type: "Calibration",
      downtime_hours: "0.75",
      technician: "J. Alvarez",
      work_order_status: "Scheduled"
    }
  ],
  totalRows: 186
};

const NOTIONAL_CONTOUR_DEMO_PREVIEW_TABLES: Record<string, DatasetPreviewTable> = {
  equipment: NOTIONAL_CONTOUR_EQUIPMENT_PREVIEW_TABLE,
  maintenance: NOTIONAL_CONTOUR_MAINTENANCE_PREVIEW_TABLE,
  parts: NOTIONAL_CONTOUR_PARTS_PREVIEW_TABLE
};

export function isNotionalContourDemoResource(resource: PlatformProjectResourceRecord): boolean {
  const source = metadataString(resource.metadata, "source");
  return source === NOTIONAL_CONTOUR_DEMO_SOURCE || source === CONTOUR_SAMPLE_DATA_SOURCE;
}

function notionalContourDatasetKey(resource: PlatformProjectResourceRecord): string {
  return contourDatasetName(resource).trim().toLowerCase().replace(/\.[^.]+$/, "");
}

export function contourWorkspaceDatasetName(resource: PlatformProjectResourceRecord): string {
  return metadataString(resource.metadata, "workspaceDatasetName") ?? contourDatasetName(resource);
}

export function notionalContourDemoPreviewTable(resource: PlatformProjectResourceRecord): DatasetPreviewTable | null {
  if (!isNotionalContourDemoResource(resource)) return null;
  if (metadataString(resource.metadata, "source") === CONTOUR_SAMPLE_DATA_SOURCE) return NOTIONAL_CONTOUR_PARTS_PREVIEW_TABLE;
  return NOTIONAL_CONTOUR_DEMO_PREVIEW_TABLES[notionalContourDatasetKey(resource)] ?? null;
}

export function notionalContourDemoUploadResources(
  projectId = "notional-contour-demo-project",
  projectName = "Deep Dive: Data Analysis in Contour"
): PlatformProjectResourceRecord[] {
  const timestamp = "2025-09-08T16:20:00.000Z";
  return NOTIONAL_CONTOUR_DEMO_UPLOAD_NAMES.map((name, index) => ({
    resourceId: `notional-contour-demo-upload-${index}`,
    projectId,
    name,
    kind: "file",
    resourceType: "upload-files",
    status: "active",
    icon: "panel-table",
    createdAt: timestamp,
    createdBy: "Gena Coblentz",
    updatedAt: timestamp,
    updatedBy: "Gena Coblentz",
    tags: ["official-demo"],
    section: "analysis",
    fileCount: 1,
    metadata: {
      source: NOTIONAL_CONTOUR_DEMO_SOURCE,
      projectName,
      parentFolderPath: "Deep Dive: Data Analysis in Contour",
      tutorialFrameGroup: index === 0 ? "contour_0221_0260" : "contour_0298_0338"
    }
  }));
}

export function contourWorkspaceTableSizeLabel(
  resource: PlatformProjectResourceRecord,
  files: readonly PlatformProjectResourceFileRecord[],
  table: DatasetPreviewTable,
  i18n: I18nApi
): string {
  const displayRows = metadataNumber(resource.metadata?.workspaceTableRows);
  const displayColumns = metadataNumber(resource.metadata?.workspaceTableColumns);
  if (displayRows !== undefined && displayColumns !== undefined) {
    return contourTableSizeCountsLabel(displayRows, displayColumns, 0, i18n);
  }
  if (isNotionalContourDemoResource(resource)) {
    const demoTable = notionalContourDemoPreviewTable(resource);
    if (demoTable) return contourTableSizeCountsLabel(demoTable.totalRows, demoTable.columns.length, 0, i18n);
  }
  return contourTableSizeCountsLabel(table.totalRows || table.rows.length, table.columns.length, files.length || resource.fileCount || 1, i18n);
}

export function notionalContourSaveSuggestionResources(projectId: string): PlatformProjectResourceRecord[] {
  const timestamp = "2025-09-08T16:30:44.000Z";
  return NOTIONAL_CONTOUR_SAVE_SUGGESTION_NAMES.map((name, index) => ({
    resourceId: `notional-contour-analysis-suggestion-${index}`,
    projectId,
    name,
    kind: "workspace",
    resourceType: RUNTIME_ANALYSIS_RESOURCE_TYPE,
    status: "active",
    icon: "timeline-line-chart",
    createdAt: timestamp,
    createdBy: "Gena Coblentz",
    updatedAt: timestamp,
    updatedBy: "Gena Coblentz",
    tags: [],
    section: "analysis",
    metadata: {
      source: "contour-analysis-suggestion"
    }
  }));
}

export function waitAtLeast(startedAt: number, minimumMs: number): Promise<void> {
  const remainingMs = minimumMs - (Date.now() - startedAt);
  if (remainingMs <= 0) return Promise.resolve();
  return new Promise((resolve) => window.setTimeout(resolve, remainingMs));
}

function metadataNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
