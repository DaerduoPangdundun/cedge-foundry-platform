import { readStorageItem, SQL_STUDIO_SESSION_STORAGE_KEY, writeStorageItem } from "../../../shared/constants";
import type { SqlStudioWorksheet } from "#shared/sql-studio";
import type {
  SqlStudioPersistedSession,
  SqlStudioRunRowLimit,
  SqlStudioSourceMode,
  SqlStudioTool,
  SqlStudioWorksheetScope
} from "./sqlStudioTypes";

export function isWorksheetScope(value: unknown): value is SqlStudioWorksheetScope {
  return value === "private" || value === "project";
}

export function isSqlStudioTool(value: unknown): value is SqlStudioTool {
  return value === "datasources" || value === "history" || value === "sqlAi";
}

export function isSqlStudioSourceMode(value: unknown): value is SqlStudioSourceMode {
  return value === "datasources" || value === "objectTypes";
}

export function isSqlStudioRunRowLimit(value: unknown): value is SqlStudioRunRowLimit {
  return value === 100 || value === 1000 || value === 10000;
}

export function shouldRestoreSqlStudioWorkspaceSession(
  restoredProjectId: string | null,
  nextProjectId: string
): boolean {
  return restoredProjectId !== nextProjectId;
}

function readSqlStudioSessions(): Record<string, SqlStudioPersistedSession> {
  const raw = readStorageItem(SQL_STUDIO_SESSION_STORAGE_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, SqlStudioPersistedSession>
      : {};
  } catch {
    return {};
  }
}

export function readSqlStudioSession(projectId: string): SqlStudioPersistedSession | null {
  return readSqlStudioSessions()[projectId] ?? null;
}

export function writeSqlStudioSession(projectId: string, session: SqlStudioPersistedSession) {
  const sessions = readSqlStudioSessions();
  sessions[projectId] = session;
  writeStorageItem(SQL_STUDIO_SESSION_STORAGE_KEY, JSON.stringify(sessions));
}

export function sqlStudioActiveWorksheetForSession(
  persisted: SqlStudioPersistedSession | null,
  worksheets: SqlStudioWorksheet[]
): SqlStudioWorksheet | null {
  if (persisted && Object.prototype.hasOwnProperty.call(persisted, "activeWorksheetId")) {
    return typeof persisted.activeWorksheetId === "string"
      ? worksheets.find((worksheet) => worksheet.id === persisted.activeWorksheetId) ?? null
      : null;
  }
  return worksheets[0] ?? null;
}

export function sqlStudioWorksheetSharingMode(
  worksheet: Pick<SqlStudioWorksheet, "scope"> | null
): "scratchpad" | "private" | "project" {
  if (!worksheet) return "scratchpad";
  return worksheet.scope === "project" ? "project" : "private";
}

export function sqlStudioVisibleWorksheets(
  worksheets: SqlStudioWorksheet[],
  scope: SqlStudioWorksheetScope,
  visibleWorksheetIds: ReadonlySet<string>
): SqlStudioWorksheet[] {
  return worksheets.filter((worksheet) => (
    worksheet.scope === scope
    && (scope === "private" || visibleWorksheetIds.has(worksheet.id))
  ));
}

export function sqlStudioPrivateWorksheetName(
  locale: string,
  defaultLabel: string,
  now = new Date()
): string {
  const timestamp = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    year: "numeric"
  }).format(now);
  return `${defaultLabel} - ${timestamp}`;
}

export function sqlStudioWorksheetEditorState(
  worksheet: SqlStudioWorksheet,
  drafts: Record<string, string>
): { dirty: boolean; sql: string } {
  const draft = drafts[worksheet.id] ?? worksheet.staged?.sql;
  return {
    dirty: draft !== undefined && draft !== worksheet.sql,
    sql: draft ?? worksheet.sql
  };
}
