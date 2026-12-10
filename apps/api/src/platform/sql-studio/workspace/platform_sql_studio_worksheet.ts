import { randomUUID } from "node:crypto";
import type { SqlStudioWorksheet } from "#shared/sql-studio";
import {
  slug,
  SqlStudioServiceError,
  type SqlStudioRequestContext,
  type SqlStudioServiceState
} from "../support/platform_sql_studio_internal.js";

export function saveWorksheet(
  state: SqlStudioServiceState,
  name: string,
  location: string,
  scope: SqlStudioWorksheet["scope"],
  sql: string,
  id: string | undefined,
  actor: string | undefined,
  baseVersion?: number
): SqlStudioWorksheet {
  const existingById = id ? state.savedWorksheets.find((item) => item.id === id) : undefined;
  if (
    id
    && (
      !existingById
      || (
        existingById.scope === "private"
        && (!actor || existingById.ownerId !== actor)
      )
    )
  ) {
    throw new SqlStudioServiceError(`worksheet ${id} was not found`, 404);
  }
  if (scope === "private" && !actor) {
    throw new SqlStudioServiceError("verified SQL Studio actor is required for private worksheets", 401);
  }
  if (
    existingById
    && baseVersion !== undefined
    && baseVersion !== existingById.version
  ) {
    throw new SqlStudioServiceError(
      `worksheet ${id} changed since version ${baseVersion}`,
      409,
      {
        code: "SQL_STUDIO_WORKSHEET_VERSION_CONFLICT",
        currentVersion: existingById.version
      }
    );
  }
  const existingAtDestination = state.savedWorksheets.find((item) =>
    item.id !== id
    && item.scope === scope
    && (scope === "project" || item.ownerId === actor)
    && item.location.toLowerCase() === location.toLowerCase()
    && item.name.toLowerCase() === name.toLowerCase()
  );
  if (existingById && existingAtDestination) {
    throw new SqlStudioServiceError(`worksheet ${name} already exists in ${scope} scope`, 409);
  }
  const existing = existingById ?? state.savedWorksheets.find((item) =>
    item.scope === scope
    && (scope === "project" || item.ownerId === actor)
    && item.location.toLowerCase() === location.toLowerCase()
    && item.name.toLowerCase() === name.toLowerCase()
  );
  const nextVersion = (existing?.version ?? 0) + 1;
  const savedAt = new Date().toISOString();
  const worksheet: SqlStudioWorksheet = {
    id: existing?.id ?? `worksheet-${scope}-${slug(location)}-${slug(name)}-${randomUUID()}`,
    name,
    scope,
    ...(scope === "private" ? { ownerId: actor! } : {}),
    location,
    sql,
    version: nextVersion,
    savedAt,
    versions: [
      ...(existing?.versions?.length ? existing.versions : existing ? [{
        version: existing.version,
        sql: existing.sql,
        savedAt: existing.savedAt
      }] : []),
      { version: nextVersion, sql, savedAt }
    ]
  };
  state.savedWorksheets = [worksheet, ...state.savedWorksheets.filter((item) => item.id !== worksheet.id)];
  if (actor) {
    state.worksheetDrafts = state.worksheetDrafts.filter((draft) => (
      draft.worksheetId !== worksheet.id || draft.actor !== actor
    ));
  }
  return worksheet;
}

export function stageWorksheetDraft(
  state: SqlStudioServiceState,
  worksheetId: string,
  sql: string,
  baseVersion: number,
  actor: string
): void {
  const worksheet = state.savedWorksheets.find((item) => item.id === worksheetId);
  if (
    !worksheet
    || (
      worksheet.scope === "private"
      && worksheet.ownerId !== actor
    )
  ) {
    throw new SqlStudioServiceError(`worksheet ${worksheetId} was not found`, 404);
  }
  if (!Number.isInteger(baseVersion) || baseVersion < 1) {
    throw new SqlStudioServiceError("baseVersion must be a positive integer", 400);
  }
  if (worksheet.version !== baseVersion) {
    throw new SqlStudioServiceError(
      `worksheet ${worksheetId} changed since version ${baseVersion}`,
      409,
      {
        code: "SQL_STUDIO_WORKSHEET_VERSION_CONFLICT",
        currentVersion: worksheet.version
      }
    );
  }
  state.worksheetDrafts = state.worksheetDrafts.filter((draft) => (
    draft.worksheetId !== worksheetId || draft.actor !== actor
  ));
  if (sql === worksheet.sql) return;
  state.worksheetDrafts.unshift({
    actor,
    worksheetId,
    sql,
    stagedAt: new Date().toISOString(),
    baseVersion
  });
}

export function requireSqlStudioActor(filters: SqlStudioRequestContext | undefined): string {
  const actor = filters?.actor?.trim();
  if (!actor) {
    throw new SqlStudioServiceError("verified SQL Studio actor is required", 401);
  }
  return actor;
}
