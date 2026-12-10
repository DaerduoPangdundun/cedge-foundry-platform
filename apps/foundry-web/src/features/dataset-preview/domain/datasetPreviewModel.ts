import type {
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord,
  Selection
} from "../../../shared/types";

export type DatasetPreviewColumnType = "string" | "boolean" | "integer" | "double" | "date" | "timestamp";

export type DatasetPreviewColumn = {
  id: string;
  label: string;
  type: DatasetPreviewColumnType;
};

export type DatasetPreviewTable = {
  columns: DatasetPreviewColumn[];
  identityColumnId?: string;
  rows: Array<Record<string, string>>;
  totalRows: number;
};

export type DatasetColumnProfile = DatasetPreviewColumn & {
  filledRows: number;
  distinctValues: number;
  emptyRows: number;
  sampleValues: string[];
};

export type DatasetPreviewComparison = {
  addedColumns: DatasetPreviewColumn[];
  changedPreviewRows: number;
  changedTypeColumns: Array<{
    current: DatasetPreviewColumn;
    target: DatasetPreviewColumn;
  }>;
  comparedPreviewRows: number;
  removedColumns: DatasetPreviewColumn[];
  rowComparison: "available" | "unavailable";
  rowDelta: number;
  rowDifferences: DatasetPreviewRowDifference[];
  sharedColumns: DatasetPreviewColumn[];
};

const SYSTEM_COLUMN_PREFIX = "_";

export function isDatasetPreviewComparisonCandidate(
  current: DatasetPreviewTable,
  target: DatasetPreviewTable
): boolean {
  const currentBusinessColumns = current.columns.filter((column) => !column.id.startsWith(SYSTEM_COLUMN_PREFIX));
  const targetBusinessColumns = new Map(
    target.columns
      .filter((column) => !column.id.startsWith(SYSTEM_COLUMN_PREFIX))
      .map((column) => [column.id, column])
  );
  const compatibleColumns = currentBusinessColumns.filter((column) => targetBusinessColumns.get(column.id)?.type === column.type);
  const smallerSchemaSize = Math.min(currentBusinessColumns.length, targetBusinessColumns.size);
  return smallerSchemaSize > 0 && compatibleColumns.length === smallerSchemaSize;
}

export type DatasetPreviewRowDifference = {
  cells: Array<{
    column: DatasetPreviewColumn;
    currentValue: string;
    targetValue: string;
  }>;
  identity: string;
  status: "added" | "removed" | "changed";
};

export type DatasetPreviewHealthSummary = {
  attention: number;
  emptyCellCoverage: "unavailable" | "sample" | "full";
  emptyCells: number;
  passing: number;
  previewReady: boolean;
  sourceReady: boolean;
};

export function datasetResourceFromSelection(selection: Selection): PlatformProjectResourceRecord | null {
  if (!selection?.payload || typeof selection.payload !== "object") return null;
  const payload = selection.payload as Partial<PlatformProjectResourceRecord>;
  if (typeof payload.resourceId !== "string" || typeof payload.projectId !== "string") return null;
  const source = typeof payload.metadata?.source === "string" ? payload.metadata.source : undefined;
  const datasetTags = Array.isArray(payload.tags)
    ? payload.tags.filter((tag): tag is string => typeof tag === "string").map((tag) => tag.trim().toLowerCase())
    : [];
  const datasetResource = payload.resourceType === "dataset" && (
    source === "sql-studio"
    || payload.section === "datasetPreview"
    || datasetTags.includes("dataset")
    || datasetTags.includes("pipeline-output")
  );
  if (payload.resourceType !== "upload-files" && payload.resourceType !== "pipeline-output" && payload.resourceType !== "virtual-table" && source !== "pipeline-output" && !datasetResource) return null;
  return payload as PlatformProjectResourceRecord;
}

export function datasetPreviewTableFromSelection(selection: Selection): DatasetPreviewTable | null {
  if (!selection?.payload || typeof selection.payload !== "object") return null;
  const payload = selection.payload as Partial<PlatformProjectResourceRecord> & { previewTable?: unknown };
  if (isDatasetPreviewTable(payload.previewTable)) return payload.previewTable;
  if (payload.resourceType !== "virtual-table" || !Array.isArray(payload.metadata?.schema)) return null;
  const columns = payload.metadata.schema.flatMap((candidate): DatasetPreviewColumn[] => {
    if (!candidate || typeof candidate !== "object") return [];
    const column = candidate as { key?: unknown; label?: unknown; type?: unknown };
    if (typeof column.key !== "string" || !column.key.trim()) return [];
    return [{
      id: column.key.trim(),
      label: typeof column.label === "string" && column.label.trim() ? column.label.trim() : column.key.trim(),
      type: datasetPreviewColumnType(column.type)
    }];
  });
  const rowCount = payload.metadata?.rowCount;
  return { columns, rows: [], totalRows: typeof rowCount === "number" && Number.isFinite(rowCount) ? rowCount : 0 };
}

function datasetPreviewColumnType(value: unknown): DatasetPreviewColumnType {
  const type = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (type === "boolean" || type === "bool") return "boolean";
  if (type.includes("int") || type === "long") return "integer";
  if (type.includes("double") || type.includes("float") || type.includes("decimal") || type === "number") return "double";
  if (type.includes("timestamp") || type.includes("datetime")) return "timestamp";
  if (type === "date") return "date";
  return "string";
}

export function preferredDatasetFile(files: readonly PlatformProjectResourceFileRecord[]): PlatformProjectResourceFileRecord | null {
  return files.find((file) => isPreviewableDatasetFile(file))
    ?? files.find((file) => /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.fileName))
    ?? files[0] ?? null;
}

export function isDatasetFileBundle(resource: PlatformProjectResourceRecord, files: readonly PlatformProjectResourceFileRecord[]): boolean {
  return resource.resourceType === "upload-files" && files.length > 0 && !files.some(isPreviewableDatasetFile);
}

export function isPreviewableDatasetFile(file: Pick<PlatformProjectResourceFileRecord, "fileName" | "mimeType">): boolean {
  const name = file.fileName.toLowerCase();
  const mime = (file.mimeType ?? "").toLowerCase();
  return isPreviewableDelimitedFile(file) || name.endsWith(".parquet") || mime.includes("parquet");
}

export function isPreviewableDelimitedFile(file: Pick<PlatformProjectResourceFileRecord, "fileName" | "mimeType">): boolean {
  const name = file.fileName.toLowerCase();
  const mime = (file.mimeType ?? "").toLowerCase();
  return name.endsWith(".csv") || name.endsWith(".tsv") || mime.includes("csv") || mime.includes("tab-separated-values");
}

export function parseDatasetPreviewText(text: string, fileName = "dataset.csv", limit = 108): DatasetPreviewTable {
  const delimiter = fileName.toLowerCase().endsWith(".tsv") ? "\t" : detectDelimiter(text);
  const records = parseDelimitedRecords(text, delimiter);
  if (!records.length) return { columns: [], rows: [], totalRows: 0 };
  const header = records[0].map((value, index) => cleanColumnId(value) || `column_${index + 1}`);
  const body = records.slice(1).filter((row) => row.some((value) => value.trim()));
  const rows = body.slice(0, limit).map((record) => Object.fromEntries(header.map((column, index) => [column, record[index] ?? ""])));
  const columns = header.map((column, index) => ({
    id: column,
    label: column,
    type: inferColumnType(body.map((row) => row[index] ?? ""))
  }));
  return {
    columns,
    rows,
    totalRows: body.length
  };
}

export function emptyDatasetPreview(): DatasetPreviewTable {
  return { columns: [], rows: [], totalRows: 0 };
}

export function datasetColumnProfiles(table: DatasetPreviewTable, sampleLimit = 3): DatasetColumnProfile[] {
  return table.columns.map((column) => {
    const values = table.rows.map((row) => String(row[column.id] ?? "").trim()).filter(Boolean);
    const distinct = Array.from(new Set(values));
    return {
      ...column,
      filledRows: values.length,
      distinctValues: distinct.length,
      emptyRows: Math.max(table.rows.length - values.length, 0),
      sampleValues: distinct.slice(0, sampleLimit)
    };
  });
}

export function datasetPreviewHealthSummary(
  table: DatasetPreviewTable,
  options: { requiresFiles: boolean; sourceArtifacts: number }
): DatasetPreviewHealthSummary {
  const emptyCells = datasetColumnProfiles(table).reduce((total, column) => total + column.emptyRows, 0);
  const previewReady = table.columns.length > 0;
  const sourceReady = options.requiresFiles ? options.sourceArtifacts > 0 : previewReady;
  const emptyCellCoverage = !previewReady || !table.rows.length
    ? "unavailable"
    : table.rows.length < table.totalRows ? "sample" : "full";
  const passing = Number(previewReady) + Number(emptyCellCoverage === "full" && emptyCells === 0) + Number(sourceReady);
  return {
    attention: Number(!previewReady) + Number(emptyCells > 0) + Number(!sourceReady),
    emptyCellCoverage,
    emptyCells,
    passing,
    previewReady,
    sourceReady
  };
}

export function compareDatasetPreviewTables(
  current: DatasetPreviewTable,
  target: DatasetPreviewTable
): DatasetPreviewComparison {
  const currentColumns = new Map(current.columns.map((column) => [column.id, column]));
  const targetColumns = new Map(target.columns.map((column) => [column.id, column]));
  const sharedColumns = current.columns.filter((column) => targetColumns.has(column.id));
  const addedColumns = target.columns.filter((column) => !currentColumns.has(column.id));
  const removedColumns = current.columns.filter((column) => !targetColumns.has(column.id));
  const changedTypeColumns = sharedColumns.flatMap((column) => {
    const targetColumn = targetColumns.get(column.id);
    return targetColumn && targetColumn.type !== column.type
      ? [{ current: column, target: targetColumn }]
      : [];
  });
  const identityColumn = current.identityColumnId
    && current.identityColumnId === target.identityColumnId
    && currentColumns.get(current.identityColumnId)?.type === targetColumns.get(current.identityColumnId)?.type
    ? currentColumns.get(current.identityColumnId)
    : undefined;
  const currentRows = identityColumn ? uniqueRowsByIdentity(current.rows, identityColumn.id) : null;
  const targetRows = identityColumn ? uniqueRowsByIdentity(target.rows, identityColumn.id) : null;
  const rowComparison = currentRows && targetRows ? "available" : "unavailable";
  const comparedPreviewRows = currentRows && targetRows
    ? new Set([...currentRows.keys(), ...targetRows.keys()]).size
    : 0;
  let changedPreviewRows = 0;
  const rowDifferences: DatasetPreviewRowDifference[] = [];
  const rowPairs = currentRows && targetRows
    ? [...new Set([...currentRows.keys(), ...targetRows.keys()])].map((key) => ({ currentRow: currentRows.get(key), identity: key, targetRow: targetRows.get(key) }))
    : [];
  for (const { currentRow, identity, targetRow } of rowPairs) {
    if (!currentRow || !targetRow) {
      changedPreviewRows += 1;
      const presentRow = currentRow ?? targetRow;
      rowDifferences.push({
        cells: sharedColumns
          .filter((column) => column.id !== identityColumn?.id && presentRow?.[column.id])
          .slice(0, 4)
          .map((column) => ({
            column,
            currentValue: currentRow?.[column.id] ?? "",
            targetValue: targetRow?.[column.id] ?? ""
          })),
        identity,
        status: currentRow ? "removed" : "added"
      });
      continue;
    }
    const changedCells = sharedColumns
      .filter((column) => currentRow[column.id] !== targetRow[column.id])
      .map((column) => ({
        column,
        currentValue: currentRow[column.id] ?? "",
        targetValue: targetRow[column.id] ?? ""
      }));
    if (changedCells.length) {
      changedPreviewRows += 1;
      rowDifferences.push({ cells: changedCells.slice(0, 4), identity, status: "changed" });
    }
  }
  return {
    addedColumns,
    changedPreviewRows,
    changedTypeColumns,
    comparedPreviewRows,
    removedColumns,
    rowComparison,
    rowDelta: target.totalRows - current.totalRows,
    rowDifferences: sampleRowDifferences(rowDifferences, 25),
    sharedColumns
  };
}

function sampleRowDifferences(
  differences: DatasetPreviewRowDifference[],
  limit: number
): DatasetPreviewRowDifference[] {
  const queues = (["changed", "removed", "added"] as const)
    .map((status) => differences.filter((difference) => difference.status === status));
  const result: DatasetPreviewRowDifference[] = [];
  while (result.length < limit && queues.some((queue) => queue.length)) {
    for (const queue of queues) {
      const difference = queue.shift();
      if (difference) result.push(difference);
      if (result.length === limit) break;
    }
  }
  return result;
}

function uniqueRowsByIdentity(
  rows: Array<Record<string, string>>,
  identityColumnId: string
): Map<string, Record<string, string>> | null {
  const keyedRows = new Map<string, Record<string, string>>();
  for (const row of rows) {
    const identity = row[identityColumnId]?.trim();
    if (!identity || keyedRows.has(identity)) return null;
    keyedRows.set(identity, row);
  }
  return keyedRows;
}

export function datasetPreviewTableToCsv(table: DatasetPreviewTable): string {
  const header = table.columns.map((column) => csvCell(column.label || column.id)).join(",");
  const rows = table.rows.map((row) =>
    table.columns.map((column) => csvCell(row[column.id] ?? "")).join(",")
  );
  return [header, ...rows].join("\r\n");
}

function csvCell(value: string): string {
  if (!/[",\r\n]/.test(value)) return value;
  return `"${value.replace(/"/g, "\"\"")}"`;
}

function detectDelimiter(text: string): "," | "\t" {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  return (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? "\t" : ",";
}

function parseDelimitedRecords(text: string, delimiter: "," | "\t"): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (char === "\"") {
      if (quoted && next === "\"") {
        field += "\"";
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (char === delimiter && !quoted) {
      row.push(field.trim());
      field = "";
      continue;
    }
    if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = "";
      continue;
    }
    field += char;
  }
  row.push(field.trim());
  rows.push(row);
  return rows.filter((record) => record.some((value) => value.length));
}

export function cleanColumnId(value: string): string {
  return value.trim().replace(/^\uFEFF/, "").replace(/\s+/g, "_");
}

function isDatasetPreviewTable(value: unknown): value is DatasetPreviewTable {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const table = value as Partial<DatasetPreviewTable>;
  return Array.isArray(table.columns)
    && Array.isArray(table.rows)
    && typeof table.totalRows === "number"
    && table.columns.every((column) =>
      Boolean(column)
      && typeof column === "object"
      && !Array.isArray(column)
      && typeof (column as DatasetPreviewColumn).id === "string"
      && typeof (column as DatasetPreviewColumn).label === "string"
      && isDatasetPreviewColumnType((column as DatasetPreviewColumn).type)
    )
    && table.rows.every((row) => Boolean(row) && typeof row === "object" && !Array.isArray(row));
}

function isDatasetPreviewColumnType(value: unknown): value is DatasetPreviewColumnType {
  return value === "string" || value === "boolean" || value === "integer" || value === "double" || value === "date" || value === "timestamp";
}

function inferColumnType(values: readonly string[]): DatasetPreviewColumnType {
  const samples = values.map((value) => value.trim()).filter(Boolean).slice(0, 40);
  if (!samples.length) return "string";
  if (samples.every((value) => /^(?:true|false)$/iu.test(value))) return "boolean";
  if (samples.every((value) => /^-?\d+$/.test(value))) return "integer";
  if (samples.every((value) => /^-?\d+(\.\d+)?$/.test(value))) return "double";
  if (samples.every((value) => isTimestampLike(value))) return "timestamp";
  if (samples.every((value) => isDateLike(value))) return "date";
  return "string";
}

function isTimestampLike(value: string): boolean {
  if (!/^\d{4}[-/]\d{1,2}[-/]\d{1,2}[T\s]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/u.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}

function isDateLike(value: string): boolean {
  if (!/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/u.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}
