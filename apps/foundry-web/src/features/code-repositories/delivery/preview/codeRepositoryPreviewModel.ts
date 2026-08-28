import type { I18nApi } from "../../../../i18n";
import type { FoundryCodeBuildRecord, FoundryCodePreview, PlatformProjectResourceRecord } from "../../../../shared/types";
import type { DatasetPreviewTable } from "../../../dataset-preview/domain/datasetPreviewModel";

type CodePreviewDatasetPayload = PlatformProjectResourceRecord & {
  previewTable: DatasetPreviewTable;
};

const codePreviewPlantTutorialRows = [
  { color: "silver", id: "1", name: "Glimmerleaf", sunlight: "partial shade", type: "flower" },
  { color: "blue", id: "2", name: "Dazzlepetal", sunlight: "full sun", type: "flower" },
  { color: "green", id: "3", name: "Aether Fern", sunlight: "indirect light", type: "houseplant" },
  { color: "rainbow", id: "4", name: "Prism Cactus", sunlight: "full sun", type: "succulent" },
  { color: "green", id: "5", name: "Whispering Palm", sunlight: "full sun", type: "tree" },
  { color: "blue", id: "16", name: "Cosmic Snake Plant", sunlight: "low light", type: "houseplant" },
  { color: "green", id: "17", name: "Stardust Echeveria", sunlight: "full sun", type: "succulent" },
  { color: "green", id: "18", name: "Aurora Daffodil", sunlight: "full sun", type: "flower" },
  { color: "blue", id: "19", name: "Celestial Oak", sunlight: "full sun", type: "tree" },
  { color: "green", id: "20", name: "Mystic Ficus", sunlight: "indirect light", type: "houseplant" },
  { color: "golden", id: "6", name: "Sparkle Rose", sunlight: "full sun", type: "flower" },
  { color: "purple", id: "7", name: "Dreamberry Tree", sunlight: "full sun", type: "tree" },
  { color: "violet", id: "8", name: "Nebula Orchid", sunlight: "indirect light", type: "flower" },
  { color: "green", id: "9", name: "Glowvine", sunlight: "low light", type: "houseplant" },
  { color: "orange", id: "10", name: "Meteor Cactus", sunlight: "full sun", type: "succulent" },
  { color: "white", id: "11", name: "Moonflower", sunlight: "partial shade", type: "flower" },
  { color: "green", id: "12", name: "Star Bamboo", sunlight: "partial shade", type: "tree" },
  { color: "multicolor", id: "13", name: "Galaxy Ivy", sunlight: "partial shade", type: "houseplant" },
  { color: "yellow", id: "14", name: "Solar Sunflower", sunlight: "full sun", type: "flower" },
  { color: "purple", id: "15", name: "Twilight Maple", sunlight: "full sun", type: "tree" }
];

const codePreviewPlantTutorialColumns: DatasetPreviewTable["columns"] = [
  { id: "color", label: "color", type: "string" },
  { id: "id", label: "id", type: "integer" },
  { id: "name", label: "name", type: "string" },
  { id: "sunlight", label: "sunlight", type: "string" },
  { id: "type", label: "type", type: "string" }
];

function codePreviewDatasetName(preview: FoundryCodePreview): string {
  if (preview.columns.some((column) => /plant/i.test(column)) || /plant/i.test(preview.dataset)) return "plants";
  const tail = preview.dataset.split("/").filter(Boolean).pop() ?? "dataset";
  return tail.replace(/^source[-_]/i, "").replace(/[-_]output$/i, "") || "dataset";
}

function isPlantTutorialPreview(preview: FoundryCodePreview): boolean {
  return codePreviewDatasetName(preview) === "plants";
}

function codePreviewTable(preview: FoundryCodePreview, limit = 20): DatasetPreviewTable {
  if (isPlantTutorialPreview(preview)) {
    return {
      columns: codePreviewPlantTutorialColumns,
      rows: codePreviewPlantTutorialRows,
      totalRows: codePreviewPlantTutorialRows.length
    };
  }
  const columns = preview.columns.length ? preview.columns : Object.keys(preview.rows[0] ?? {});
  const rows = Array.from({ length: limit }, (_, index) => {
    const sourceRow = preview.rows[index % Math.max(1, preview.rows.length)] ?? {};
    return Object.fromEntries(columns.map((column) => {
      const value = sourceRow[column];
      return [column, value === null || value === undefined ? "" : String(value)];
    }));
  });
  return {
    columns: columns.map((column) => ({
      id: column,
      label: column,
      type: codePreviewColumnType(column, rows)
    })),
    rows,
    totalRows: limit
  };
}

function codePreviewColumnType(column: string, rows: Array<Record<string, string>>): DatasetPreviewTable["columns"][number]["type"] {
  const normalized = column.toLowerCase();
  if (normalized.endsWith("_count") || normalized === "operator_count") return "integer";
  const samples = rows.map((row) => row[column]).filter(Boolean).slice(0, 20);
  if (samples.length && samples.every((sample) => /^-?\d+$/.test(sample))) return "integer";
  if (samples.length && samples.every((sample) => /^-?\d+(\.\d+)?$/.test(sample))) return "double";
  if (samples.length && samples.every((sample) => /^\d{4}-\d{2}-\d{2}/.test(sample))) return "date";
  return "string";
}

export function buildCodePreviewDatasetPayload({
  branch,
  build,
  codeContext,
  i18n,
  preview,
  repoId
}: {
  branch: string;
  build: FoundryCodeBuildRecord | null;
  codeContext?: { projectId: string; name: string; portfolio: string; location: string };
  i18n: I18nApi;
  preview: FoundryCodePreview;
  repoId: string;
}): CodePreviewDatasetPayload | null {
  if (!codeContext) return null;
  const datasetName = codePreviewDatasetName(preview);
  const table = codePreviewTable(preview);
  const now = build?.completedAt ?? build?.requestedAt ?? new Date().toISOString();
  const projectId = codeContext.projectId;
  const projectName = codeContext.name;
  const baseLocation = codeContext.location;
  const sourceName = i18n.t("code.checksRunner.inputDatasetDisplay");
  const resourceId = `code-preview-${repoId}-${datasetName}`.replace(/[^a-zA-Z0-9_.:-]+/g, "-");
  const fileName = `${datasetName}.csv`;
  const fileNames = [`${datasetName}.csv`, "colors.csv", "sunlight.csv", "types.csv", "plant_aliases.csv"];
  const folderName = i18n.t("code.checksRunner.parentFolderName");
  const sourceLocation = i18n.t("code.checksRunner.inputLocationDisplay");
  const totalSizeBytes = 406 * 1024;
  return {
    resourceId,
    projectId,
    name: datasetName,
    kind: "file",
    resourceType: "pipeline-output",
    status: "active",
    icon: "panel-table",
    createdAt: now,
    createdBy: "Platform",
    updatedAt: now,
    updatedBy: "Platform",
    tags: ["Code Repository", "REST API", "Tutorial"],
    section: "datasetPreview",
    sourceUrl: preview.dataset,
    fileCount: fileNames.length,
    fileNames,
    files: fileNames.map((name, index) => ({
      projectId,
      resourceId,
      fileId: `${resourceId}-file-${index + 1}`,
      fileName: name,
      mimeType: "text/csv",
      sizeBytes: Math.round(totalSizeBytes / fileNames.length),
      sha256: `preview-${resourceId}-${index + 1}`,
      createdAt: now,
      createdBy: "Platform"
    })),
    metadata: {
      source: "pipeline-output",
      parentFolderName: folderName,
      parentFolderPath: `${projectName} / ${folderName}`,
      projectDisplayName: projectName,
      locationDisplay: `${baseLocation}/${folderName}/${datasetName}`,
      typeDisplay: "Dataset",
      sizeDisplay: i18n.t("code.checksRunner.datasetSizeDisplay", { rows: table.totalRows, columns: table.columns.length, files: fileNames.length }),
      updatedDisplay: i18n.t("code.checksRunner.updatedDisplay"),
      createdDisplay: i18n.t("code.checksRunner.createdDisplay"),
      updatedViaDisplay: i18n.t("code.checksRunner.updatedViaDisplay"),
      inputDatasetDisplay: sourceName,
      inputLocationDisplay: sourceLocation,
      inputModelDisplay: i18n.t("code.checksRunner.inputModelDisplay"),
      calculatedRowCount: table.totalRows,
      buildId: build?.buildId,
      repoId,
      branch
    },
    previewTable: table
  };
}
