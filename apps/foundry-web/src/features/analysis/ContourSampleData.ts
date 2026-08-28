import type { PlatformProjectResourceRecord } from "../../shared/types";
import type { DatasetPreviewTable } from "../dataset-preview/domain/datasetPreviewModel";

export const CONTOUR_SAMPLE_DATASET_FILE_NAME = "contour-equipment-output-sample.csv";
export const CONTOUR_SAMPLE_DATASET_RESOURCE_ID = "contour-sample-equipment-output";
export const CONTOUR_SAMPLE_DATASET_UPDATED_AT = "2026-06-15T08:00:00.000Z";
export const CONTOUR_TUTORIAL_UPLOAD_FILE_NAMES = [
  CONTOUR_SAMPLE_DATASET_FILE_NAME,
  "contour-equipment-reference.xlsx"
] as const;

export const CONTOUR_SAMPLE_DATASET_CSV = [
  "asset_id,production_line,shift,operator,units_produced,defect_count,cycle_time_seconds,temperature_c,status,recorded_at",
  "MX-1001,Line A,Morning,Gena,1240,11,42.8,67.1,Running,2026-06-15T08:00:00Z",
  "MX-1002,Line A,Evening,Taylor,1188,18,45.3,69.4,Review,2026-06-15T16:00:00Z",
  "MX-2001,Line B,Morning,Ben,1325,7,39.9,65.8,Running,2026-06-15T08:00:00Z",
  "MX-2002,Line B,Evening,Riley,1204,14,43.1,68.6,Running,2026-06-15T16:00:00Z",
  "MX-3001,Line C,Morning,Avery,1098,31,51.2,74.2,Investigate,2026-06-15T08:00:00Z",
  "MX-3002,Line C,Evening,Gena,1162,22,48.5,72.9,Review,2026-06-15T16:00:00Z"
].join("\n");

export const CONTOUR_SAMPLE_DATASET_TABLE: DatasetPreviewTable = {
  columns: [
    { id: "asset_id", label: "asset_id", type: "string" },
    { id: "production_line", label: "production_line", type: "string" },
    { id: "shift", label: "shift", type: "string" },
    { id: "operator", label: "operator", type: "string" },
    { id: "units_produced", label: "units_produced", type: "integer" },
    { id: "defect_count", label: "defect_count", type: "integer" },
    { id: "cycle_time_seconds", label: "cycle_time_seconds", type: "double" },
    { id: "temperature_c", label: "temperature_c", type: "double" },
    { id: "status", label: "status", type: "string" },
    { id: "recorded_at", label: "recorded_at", type: "date" }
  ],
  rows: [
    {
      asset_id: "MX-1001",
      production_line: "Line A",
      shift: "Morning",
      operator: "Gena",
      units_produced: "1240",
      defect_count: "11",
      cycle_time_seconds: "42.8",
      temperature_c: "67.1",
      status: "Running",
      recorded_at: "2026-06-15T08:00:00Z"
    },
    {
      asset_id: "MX-1002",
      production_line: "Line A",
      shift: "Evening",
      operator: "Taylor",
      units_produced: "1188",
      defect_count: "18",
      cycle_time_seconds: "45.3",
      temperature_c: "69.4",
      status: "Review",
      recorded_at: "2026-06-15T16:00:00Z"
    },
    {
      asset_id: "MX-2001",
      production_line: "Line B",
      shift: "Morning",
      operator: "Ben",
      units_produced: "1325",
      defect_count: "7",
      cycle_time_seconds: "39.9",
      temperature_c: "65.8",
      status: "Running",
      recorded_at: "2026-06-15T08:00:00Z"
    },
    {
      asset_id: "MX-2002",
      production_line: "Line B",
      shift: "Evening",
      operator: "Riley",
      units_produced: "1204",
      defect_count: "14",
      cycle_time_seconds: "43.1",
      temperature_c: "68.6",
      status: "Running",
      recorded_at: "2026-06-15T16:00:00Z"
    },
    {
      asset_id: "MX-3001",
      production_line: "Line C",
      shift: "Morning",
      operator: "Avery",
      units_produced: "1098",
      defect_count: "31",
      cycle_time_seconds: "51.2",
      temperature_c: "74.2",
      status: "Investigate",
      recorded_at: "2026-06-15T08:00:00Z"
    },
    {
      asset_id: "MX-3002",
      production_line: "Line C",
      shift: "Evening",
      operator: "Gena",
      units_produced: "1162",
      defect_count: "22",
      cycle_time_seconds: "48.5",
      temperature_c: "72.9",
      status: "Review",
      recorded_at: "2026-06-15T16:00:00Z"
    }
  ],
  totalRows: 6
};

export function contourSampleDatasetResource(
  projectId: string | null | undefined = "contour-sample-project",
  projectName = "[Gena] Contour Analysis Project",
  fileNames: readonly string[] = CONTOUR_TUTORIAL_UPLOAD_FILE_NAMES
): PlatformProjectResourceRecord {
  const resolvedProjectId = projectId?.trim() || "contour-sample-project";
  const selectedFileNames = fileNames.length ? [...fileNames] : [CONTOUR_SAMPLE_DATASET_FILE_NAME];
  return {
    resourceId: CONTOUR_SAMPLE_DATASET_RESOURCE_ID,
    projectId: resolvedProjectId,
    name: CONTOUR_SAMPLE_DATASET_FILE_NAME,
    kind: "file",
    resourceType: "upload-files",
    status: "active",
    icon: "panel-table",
    fileCount: selectedFileNames.length,
    fileNames: selectedFileNames,
    createdAt: CONTOUR_SAMPLE_DATASET_UPDATED_AT,
    createdBy: "contour-tutorial",
    updatedAt: CONTOUR_SAMPLE_DATASET_UPDATED_AT,
    updatedBy: "contour-tutorial",
    tags: ["uploaded", "sample"],
    metadata: {
      source: "contour-sample-data",
      projectName,
      parentFolderPath: "Deep Dive: Data Analysis in Contour",
      tutorial: "contour-301-320",
      selectedFiles: selectedFileNames,
      workspaceDatasetName: "parts",
      workspaceTableRows: 3428,
      workspaceTableColumns: 11
    }
  };
}

export function downloadContourSampleDataset(documentRef: Document = document): void {
  const blob = new Blob([CONTOUR_SAMPLE_DATASET_CSV], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = documentRef.createElement("a");
  link.href = url;
  link.download = CONTOUR_SAMPLE_DATASET_FILE_NAME;
  link.style.display = "none";
  documentRef.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
