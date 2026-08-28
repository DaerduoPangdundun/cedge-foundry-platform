import type { SqlStudioTable, SqlStudioValue, SqlStudioWorkspaceResponse } from "#shared/sql-studio";

export function sqlStudioResultCanOpenDatasetPreview(table: SqlStudioTable): boolean {
  return table.folder !== "object_types"
    && table.rid.startsWith("ri.foundry.main.dataset.")
    && !table.path.startsWith("sql-studio://");
}

export function hydrateSqlStudioWorkspaceTable(
  workspace: SqlStudioWorkspaceResponse,
  table: SqlStudioTable
): SqlStudioWorkspaceResponse {
  return {
    ...workspace,
    folders: workspace.folders.map((folder) => ({
      ...folder,
      tables: folder.tables.map((candidate) => candidate.id === table.id ? table : candidate)
    }))
  };
}

export function filterSqlStudioTableRows(table: SqlStudioTable, filterText: string) {
  const normalizedFilter = filterText.trim().toLowerCase();
  return normalizedFilter
    ? table.rows.filter((row) => table.columns.some((column) =>
      sqlStudioDisplayValue(row[column.id]).toLowerCase().includes(normalizedFilter)
    ))
    : table.rows;
}

export function compareSqlStudioResultCells(
  left: SqlStudioValue | undefined,
  right: SqlStudioValue | undefined,
  direction: "asc" | "desc"
) {
  const multiplier = direction === "asc" ? 1 : -1;
  if (left === right) return 0;
  if (left === null || left === undefined) return 1;
  if (right === null || right === undefined) return -1;
  const leftText = sqlStudioDisplayValue(left);
  const rightText = sqlStudioDisplayValue(right);
  const leftNumber = Number(leftText);
  const rightNumber = Number(rightText);
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) return (leftNumber - rightNumber) * multiplier;
  const leftTime = Date.parse(leftText);
  const rightTime = Date.parse(rightText);
  if (Number.isFinite(leftTime) && Number.isFinite(rightTime)) return (leftTime - rightTime) * multiplier;
  return leftText.localeCompare(rightText, undefined, { numeric: true, sensitivity: "base" }) * multiplier;
}

export function resultCsv(table: SqlStudioTable): string {
  return resultRowsCsv(table, table.rows);
}

export function resultRowsCsv(table: Pick<SqlStudioTable, "columns">, rows: SqlStudioTable["rows"]): string {
  return [
    table.columns.map((column) => csvCell(column.label)).join(","),
    ...rows.map((row) => table.columns.map((column) => csvCell(row[column.id])).join(","))
  ].join("\r\n");
}

export async function copyTextToClipboard(value: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // Fall back for embedded browsers that expose Clipboard API but reject writes.
    }
  }
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "true");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  textarea.style.top = "0";
  document.body.append(textarea);
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, value.length);
  const copied = document.execCommand("copy");
  textarea.remove();
  if (!copied) throw new Error("copy failed");
}

function csvCell(value: SqlStudioValue | undefined): string {
  if (value === null || value === undefined) return "";
  const text = sqlStudioDisplayValue(value);
  return /[",\r\n]/u.test(text) ? `"${text.replaceAll("\"", "\"\"")}"` : text;
}

export function sqlStudioDisplayValue(value: SqlStudioValue | undefined): string {
  if (value === null || value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}
