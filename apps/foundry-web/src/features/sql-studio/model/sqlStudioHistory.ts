import type { SqlStudioHistoryItem, SqlStudioTable } from "#shared/sql-studio";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sqlReferencesIdentifier(sql: string, identifier: string): boolean {
  const value = identifier.trim().toLowerCase();
  if (!value) return false;
  if (sql.includes(`\`${value}\``) || sql.includes(`"${value}"`)) return true;
  return new RegExp(`\\b(?:from|join|table)\\s+${escapeRegExp(value)}(?=\\s|[,;)]|$)`, "i").test(sql);
}

export function sqlStudioHistoryTargetsTable(item: SqlStudioHistoryItem, table: SqlStudioTable): boolean {
  if (item.sourceTableId === table.id || item.resultTableId === table.id) return true;
  if (item.sourceTableId || item.resultTableId) return false;
  const sql = item.sql?.trim().toLowerCase();
  if (!sql) return false;
  return [table.rid, table.path, table.id, table.name].some((identifier) => sqlReferencesIdentifier(sql, identifier));
}
