import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourMacroTemplateId = "rowQualitySnapshot" | "safeSharing" | "geoCoordinatePair";

export type ContourMacroState = {
  templateId: ContourMacroTemplateId;
  saved: boolean;
};

export const CONTOUR_MACRO_TEMPLATES: Array<{
  id: ContourMacroTemplateId;
  icon: string;
  labelKey: "contourAnalysis.macro.rowQualitySnapshot" | "contourAnalysis.macro.safeSharing" | "contourAnalysis.macro.geoCoordinatePair";
  descriptionKey:
    | "contourAnalysis.macro.rowQualitySnapshotDescription"
    | "contourAnalysis.macro.safeSharingDescription"
    | "contourAnalysis.macro.geoCoordinatePairDescription";
}> = [
  {
    id: "rowQualitySnapshot",
    icon: "properties",
    labelKey: "contourAnalysis.macro.rowQualitySnapshot",
    descriptionKey: "contourAnalysis.macro.rowQualitySnapshotDescription"
  },
  {
    id: "safeSharing",
    icon: "shield",
    labelKey: "contourAnalysis.macro.safeSharing",
    descriptionKey: "contourAnalysis.macro.safeSharingDescription"
  },
  {
    id: "geoCoordinatePair",
    icon: "map",
    labelKey: "contourAnalysis.macro.geoCoordinatePair",
    descriptionKey: "contourAnalysis.macro.geoCoordinatePairDescription"
  }
];

export function contourDefaultMacroState(): ContourMacroState {
  return {
    templateId: "rowQualitySnapshot",
    saved: false
  };
}

export function contourMacroTable(
  table: DatasetPreviewTable,
  state: ContourMacroState
): DatasetPreviewTable {
  if (!state.saved) return table;
  if (state.templateId === "safeSharing") return contourSafeSharingMacroTable(table);
  if (state.templateId === "geoCoordinatePair") return contourGeoCoordinatePairMacroTable(table);
  return contourRowQualitySnapshotMacroTable(table);
}

export function contourMacroResultColumns(table: DatasetPreviewTable, state: ContourMacroState) {
  const result = contourMacroTable(table, { ...state, saved: true });
  return result.columns.filter((column) => !table.columns.some((sourceColumn) => sourceColumn.id === column.id));
}

function contourRowQualitySnapshotMacroTable(table: DatasetPreviewTable): DatasetPreviewTable {
  const rowNumberColumnId = uniqueColumnId(table, "row_number");
  const filledCellsColumnId = uniqueColumnId(
    { ...table, columns: [...table.columns, { id: rowNumberColumnId, label: rowNumberColumnId, type: "integer" }] },
    "filled_cells"
  );
  return {
    columns: [
      ...table.columns,
      { id: rowNumberColumnId, label: rowNumberColumnId, type: "integer" },
      { id: filledCellsColumnId, label: filledCellsColumnId, type: "integer" }
    ],
    rows: table.rows.map((row, index) => ({
      ...row,
      [rowNumberColumnId]: String(index + 1),
      [filledCellsColumnId]: String(table.columns.filter((column) => String(row[column.id] ?? "").trim()).length)
    })),
    totalRows: table.totalRows || table.rows.length
  };
}

function contourSafeSharingMacroTable(table: DatasetPreviewTable): DatasetPreviewTable {
  const identifierColumns = table.columns.filter((column) => /(^|_)(id|code|name)$/i.test(column.id) || /id|code|name/i.test(column.label));
  if (!identifierColumns.length) return contourRowQualitySnapshotMacroTable(table);
  const identifierColumnIds = new Set(identifierColumns.map((column) => column.id));
  return {
    ...table,
    rows: table.rows.map((row) => Object.fromEntries(table.columns.map((column) => [
      column.id,
      identifierColumnIds.has(column.id) ? maskValue(row[column.id]) : String(row[column.id] ?? "")
    ]))),
    totalRows: table.totalRows || table.rows.length
  };
}

function contourGeoCoordinatePairMacroTable(table: DatasetPreviewTable): DatasetPreviewTable {
  const latitudeColumn = table.columns.find((column) => /^(lat|latitude)$/i.test(column.id) || /latitude/i.test(column.label));
  const longitudeColumn = table.columns.find((column) => /^(lng|lon|longitude)$/i.test(column.id) || /longitude/i.test(column.label));
  if (!latitudeColumn || !longitudeColumn) return contourRowQualitySnapshotMacroTable(table);
  const coordinateColumnId = uniqueColumnId(table, "coordinate_pair");
  return {
    columns: [
      ...table.columns,
      { id: coordinateColumnId, label: coordinateColumnId, type: "string" }
    ],
    rows: table.rows.map((row) => ({
      ...row,
      [coordinateColumnId]: `${String(row[latitudeColumn.id] ?? "").trim()}, ${String(row[longitudeColumn.id] ?? "").trim()}`
    })),
    totalRows: table.totalRows || table.rows.length
  };
}

function maskValue(value: unknown): string {
  const text = String(value ?? "");
  if (!text) return "";
  if (text.length <= 4) return "*".repeat(text.length);
  return `${text.slice(0, 2)}${"*".repeat(Math.min(8, text.length - 4))}${text.slice(-2)}`;
}

function uniqueColumnId(table: DatasetPreviewTable, requestedId: string): string {
  const existing = new Set(table.columns.map((column) => column.id));
  if (!existing.has(requestedId)) return requestedId;
  let suffix = 2;
  while (existing.has(`${requestedId}_${suffix}`)) suffix += 1;
  return `${requestedId}_${suffix}`;
}
