import type { DatasetPreviewColumn, DatasetPreviewTable } from "../dataset-preview/domain/datasetPreviewModel";
import type { ContourJoinMode } from "./ContourAnalysisCatalogModel";
import type { ContourJoinSaveConfig } from "./components/ContourJoinPanels";

export function buildContourJoinedTable(
  table: DatasetPreviewTable,
  joinedDatasetName: string | null,
  incomingColumns: readonly string[],
  config: ContourJoinSaveConfig | null,
  mode: ContourJoinMode = "addColumns"
): DatasetPreviewTable {
  if (!joinedDatasetName || !incomingColumns.length) return table;
  const columns = joinPreviewColumns(joinedDatasetName, incomingColumns, config);
  const existingColumnIds = new Set(table.columns.map((column) => column.id));
  const appendedColumns = columns.filter((column) => !existingColumnIds.has(column.id));
  if (!appendedColumns.length) return table;

  const incomingRows = config?.removeDuplicateIncomingRows
    ? dedupeJoinPreviewIncomingRows(joinPreviewIncomingRows(joinedDatasetName, incomingColumns, Math.max(table.rows.length, 1)), config)
    : joinPreviewIncomingRows(joinedDatasetName, incomingColumns, Math.max(table.rows.length, 1));
  const usedIncomingRows = new Set<number>();
  const rows = table.rows.flatMap((row, index) => {
    const matches = matchedJoinRows(row, index, incomingRows, config);
    matches.forEach((match) => usedIncomingRows.add(match.index));
    if (!matches.length) {
      if (mode === "intersection" || mode === "switchToDataset") return [];
      return [{
        ...row,
        ...emptyJoinPreviewRow(joinedDatasetName, incomingColumns, config)
      }];
    }
    return matches.map((match) => ({
      ...row,
      ...joinPreviewRow(joinedDatasetName, match.row, incomingColumns, config)
    }));
  });

  if (mode === "switchToDataset" || mode === "fullJoin") {
    incomingRows.forEach((incomingRow, index) => {
      if (usedIncomingRows.has(index)) return;
      rows.push({
        ...emptySourceRow(table),
        ...joinPreviewRow(joinedDatasetName, incomingRow, incomingColumns, config)
      });
    });
  }

  return {
    ...table,
    columns: [...table.columns, ...appendedColumns],
    rows,
    totalRows: rows.length
  };
}

function joinPreviewColumns(
  joinedDatasetName: string,
  incomingColumns: readonly string[],
  config: ContourJoinSaveConfig | null
): DatasetPreviewColumn[] {
  if (joinedDatasetName.toLowerCase().includes("equipment")) {
    return incomingColumns.map((column) => ({
      id: joinOutputColumnId(column, config),
      label: joinOutputColumnId(column, config),
      type: column.includes("capacity") ? "integer" : column.includes("date") ? "date" : "string"
    }));
  }
  const prefix = cleanJoinColumnPrefix(joinedDatasetName);
  return incomingColumns.map((column) => ({
    id: `${prefix}_${cleanJoinColumnPrefix(column)}`,
    label: `${prefix}_${cleanJoinColumnPrefix(column)}`,
    type: column.toLowerCase().includes("date") ? "date" : column.toLowerCase().includes("score") ? "integer" : "string"
  }));
}

function joinPreviewIncomingRows(
  joinedDatasetName: string,
  incomingColumns: readonly string[],
  rowCount: number
): Record<string, string>[] {
  const normalizedDatasetName = joinedDatasetName.toLowerCase();
  if (normalizedDatasetName.includes("equipment duplicates")) {
    return [
      ...CONTOUR_EQUIPMENT_JOIN_ROWS,
      {
        ...CONTOUR_EQUIPMENT_JOIN_ROWS[2],
        equipment_name: "Inspection Cell 03 backup",
        equipment_inspection_id: "INSP-0103-B"
      }
    ];
  }
  if (normalizedDatasetName.includes("equipment")) return CONTOUR_EQUIPMENT_JOIN_ROWS;
  const prefix = cleanJoinColumnPrefix(joinedDatasetName);
  return Array.from({ length: Math.max(rowCount, 4) }, (_, index) => ({
    id: `${prefix}-${index + 1}`,
    name: `${joinedDatasetName} ${String(index + 1).padStart(3, "0")}`,
    status: index % 3 === 0 ? "Active" : "Ready",
    owner: ["Operations", "Engineering", "Planning"][index % 3],
    score: String(70 + (index % 6) * 4),
    ...Object.fromEntries(incomingColumns.map((column) => [
      column,
      `${cleanJoinColumnPrefix(column)}_${String(index + 1).padStart(3, "0")}`
    ]))
  }));
}

function dedupeJoinPreviewIncomingRows(
  incomingRows: readonly Record<string, string>[],
  config: ContourJoinSaveConfig
): Record<string, string>[] {
  const keyColumns = config.matchConditions
    .map((condition) => condition.incomingColumn.trim())
    .filter(Boolean);
  const effectiveKeyColumns = keyColumns.length ? keyColumns : config.incomingColumns;
  const seenKeys = new Set<string>();
  return incomingRows.filter((row) => {
    const key = effectiveKeyColumns.map((column) => row[column] ?? "").join("\u0001");
    if (seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  });
}

function matchedJoinRows(
  row: Record<string, string>,
  index: number,
  incomingRows: readonly Record<string, string>[],
  config: ContourJoinSaveConfig | null
) {
  const conditions = config?.matchConditions.filter((condition) =>
    condition.currentColumn.trim() && condition.incomingColumn.trim()
  ) ?? [];
  if (!conditions.length) {
    const fallback = incomingRows[index % incomingRows.length];
    return fallback ? [{ row: fallback, index: index % incomingRows.length }] : [];
  }
  const matchAll = config?.matchMode !== "any";
  return incomingRows
    .map((incomingRow, incomingIndex) => ({ incomingIndex, incomingRow }))
    .filter(({ incomingRow }) => {
      const results = conditions.map((condition) => {
        const left = String(row[condition.currentColumn] ?? "").trim();
        const right = String(incomingRow[condition.incomingColumn] ?? "").trim();
        return Boolean(left && right && left === right);
      });
      return matchAll ? results.every(Boolean) : results.some(Boolean);
    })
    .map(({ incomingIndex, incomingRow }) => ({ row: incomingRow, index: incomingIndex }));
}

function joinPreviewRow(
  joinedDatasetName: string,
  incomingRow: Record<string, string>,
  incomingColumns: readonly string[],
  config: ContourJoinSaveConfig | null
): Record<string, string> {
  if (joinedDatasetName.toLowerCase().includes("equipment")) {
    return Object.fromEntries(incomingColumns.map((column) => [
      joinOutputColumnId(column, config),
      incomingRow[column] ?? ""
    ]));
  }
  const prefix = cleanJoinColumnPrefix(joinedDatasetName);
  return Object.fromEntries(incomingColumns.map((column) => [
    `${prefix}_${cleanJoinColumnPrefix(column)}`,
    incomingRow[column] ?? ""
  ]));
}

function emptyJoinPreviewRow(
  joinedDatasetName: string,
  incomingColumns: readonly string[],
  config: ContourJoinSaveConfig | null
): Record<string, string> {
  if (joinedDatasetName.toLowerCase().includes("equipment")) {
    return Object.fromEntries(incomingColumns.map((column) => [joinOutputColumnId(column, config), ""]));
  }
  const prefix = cleanJoinColumnPrefix(joinedDatasetName);
  return Object.fromEntries(incomingColumns.map((column) => [`${prefix}_${cleanJoinColumnPrefix(column)}`, ""]));
}

function emptySourceRow(table: DatasetPreviewTable): Record<string, string> {
  return Object.fromEntries(table.columns.map((column) => [column.id, ""]));
}

function joinOutputColumnId(column: string, config: ContourJoinSaveConfig | null): string {
  return config?.incomingPrefixEnabled && config.incomingPrefix.trim()
    ? `${cleanJoinColumnPrefix(config.incomingPrefix)}${column}`
    : column;
}

function cleanJoinColumnPrefix(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    || "joined";
}

const CONTOUR_EQUIPMENT_JOIN_ROWS: Record<string, string>[] = [
  {
    equipment_id: "EQUIP001",
    equipment_name: "CNC Mill 01",
    equipment_model: "HAAS VF-4",
    equipment_type: "Machining",
    equipment_installation_date: "2021-03-15",
    equipment_capacity: "95",
    equipment_inspection_date: "2024-01-15",
    equipment_inspection_id: "INSP-0101"
  },
  {
    equipment_id: "EQUIP002",
    equipment_name: "Assembly Robot 02",
    equipment_model: "FANUC M-20iD",
    equipment_type: "Robotics",
    equipment_installation_date: "2022-06-15",
    equipment_capacity: "110",
    equipment_inspection_date: "2024-01-15",
    equipment_inspection_id: "INSP-0102"
  },
  {
    equipment_id: "EQUIP003",
    equipment_name: "Inspection Cell 03",
    equipment_model: "Keyence IM-8000",
    equipment_type: "Quality",
    equipment_installation_date: "2020-09-15",
    equipment_capacity: "85",
    equipment_inspection_date: "2026-03-15",
    equipment_inspection_id: "INSP-0103"
  },
  {
    equipment_id: "EQUIP004",
    equipment_name: "Paint Booth 04",
    equipment_model: "Nordson Encore",
    equipment_type: "Finishing",
    equipment_installation_date: "2023-01-15",
    equipment_capacity: "120",
    equipment_inspection_date: "2025-02-15",
    equipment_inspection_id: "INSP-0104"
  },
  {
    equipment_id: "EQUIP005",
    equipment_name: "Packaging Line 05",
    equipment_model: "Bosch SVE 3620",
    equipment_type: "Packaging",
    equipment_installation_date: "2021-11-15",
    equipment_capacity: "100",
    equipment_inspection_date: "2023-12-15",
    equipment_inspection_id: "INSP-0105"
  },
  {
    equipment_id: "EQUIP006",
    equipment_name: "Thermal Oven 06",
    equipment_model: "Despatch LAC",
    equipment_type: "Thermal",
    equipment_installation_date: "2019-04-15",
    equipment_capacity: "75",
    equipment_inspection_date: "2026-04-15",
    equipment_inspection_id: "INSP-0106"
  }
];
