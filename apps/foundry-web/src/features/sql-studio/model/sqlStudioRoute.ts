import type {
  SqlStudioTable,
  SqlStudioWorkspaceResponse as SqlStudioWorkspace
} from "#shared/sql-studio";

export const SQL_STUDIO_TABLE_ROUTE_PARAM = "sqlTable";
export const SQL_STUDIO_WORKSHEET_ROUTE_PARAM = "worksheetId";
const publishedFunctionParams = ["sqlFunctionId", "sqlFunctionVersion", "sqlFunctionResourceId"] as const;

export type SqlStudioPublishedFunctionRouteTarget = {
  projectId: string;
  worksheetId: string;
  functionId: string;
  version: string;
  functionResourceId?: string;
};

export function sqlStudioWorksheetPath(projectId: string, worksheetId: string): string {
  return `/foundry/?${new URLSearchParams({
    section: "sqlStudio", projectId, [SQL_STUDIO_WORKSHEET_ROUTE_PARAM]: worksheetId
  })}`;
}

export function sqlStudioPublishedFunctionPath(target: SqlStudioPublishedFunctionRouteTarget): string {
  const params = new URLSearchParams({
    section: "sqlStudio", projectId: target.projectId, [SQL_STUDIO_WORKSHEET_ROUTE_PARAM]: target.worksheetId,
    sqlFunctionId: target.functionId, sqlFunctionVersion: target.version
  });
  if (target.functionResourceId) params.set("sqlFunctionResourceId", target.functionResourceId);
  return `/foundry/?${params}`;
}

export function sqlStudioPublishedFunctionRouteTarget(href: string): SqlStudioPublishedFunctionRouteTarget | null | undefined {
  const { searchParams } = new URL(href, "http://localhost");
  if (searchParams.get("section") !== "sqlStudio" || !publishedFunctionParams.some(key => searchParams.has(key))) return undefined;
  const projectId = searchParams.get("projectId")?.trim();
  const worksheetId = searchParams.get(SQL_STUDIO_WORKSHEET_ROUTE_PARAM)?.trim();
  const functionId = searchParams.get("sqlFunctionId")?.trim();
  const version = searchParams.get("sqlFunctionVersion")?.trim();
  if (!projectId || !worksheetId || !functionId || !version) return null;
  return { projectId, worksheetId, functionId, version, functionResourceId: searchParams.get("sqlFunctionResourceId")?.trim() || undefined };
}

export function clearSqlStudioPublishedFunctionRouteTarget(url: URL): void {
  if (!publishedFunctionParams.some(key => url.searchParams.has(key))) return;
  for (const key of publishedFunctionParams) url.searchParams.delete(key);
  url.searchParams.delete(SQL_STUDIO_WORKSHEET_ROUTE_PARAM);
}

export function consumeSqlStudioWorksheetRouteTarget(
  workspace: Pick<SqlStudioWorkspace, "project" | "worksheets">
) {
  if (typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  const worksheetId = url.searchParams.get(SQL_STUDIO_WORKSHEET_ROUTE_PARAM)?.trim();
  if (!worksheetId || url.searchParams.get("section") !== "sqlStudio"
    || publishedFunctionParams.some(key => url.searchParams.has(key))
    || url.searchParams.get("projectId") !== workspace.project.id) return null;
  url.searchParams.delete(SQL_STUDIO_WORKSHEET_ROUTE_PARAM);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  return { worksheetId, worksheet: workspace.worksheets.find((worksheet) => worksheet.id === worksheetId) ?? null };
}

export function sqlStudioTableRouteTargetFromHref(
  href = typeof window === "undefined" ? null : window.location.href
): string | null {
  if (!href) return null;
  const value = new URL(href, "http://localhost").searchParams.get(SQL_STUDIO_TABLE_ROUTE_PARAM)?.trim();
  return value || null;
}

export function sqlStudioUrlWithoutTableRouteTarget(href: string): string {
  const url = new URL(href, "http://localhost");
  url.searchParams.delete(SQL_STUDIO_TABLE_ROUTE_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function sqlStudioUrlWithTableRouteTarget(href: string, tableTarget: string): string {
  const url = new URL(href, "http://localhost");
  const target = tableTarget.trim();
  if (target) {
    url.searchParams.set(SQL_STUDIO_TABLE_ROUTE_PARAM, target);
  } else {
    url.searchParams.delete(SQL_STUDIO_TABLE_ROUTE_PARAM);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export function clearSqlStudioTableRouteTarget(): void {
  if (typeof window === "undefined") return;
  window.history.replaceState(
    window.history.state,
    "",
    sqlStudioUrlWithoutTableRouteTarget(window.location.href)
  );
}

export function setSqlStudioTableRouteTarget(tableTarget: string): void {
  if (typeof window === "undefined") return;
  window.history.replaceState(
    window.history.state,
    "",
    sqlStudioUrlWithTableRouteTarget(window.location.href, tableTarget)
  );
}

export function sqlStudioStarterQueryForTable(table: Pick<SqlStudioTable, "rid">): string {
  return `SELECT *\nFROM \`${table.rid}\`\nLIMIT 100;`;
}

export function sqlStudioTableForRouteTarget(
  workspace: Pick<SqlStudioWorkspace, "folders">,
  tableTarget: string
): SqlStudioTable | null {
  const target = tableTarget.trim().toLowerCase();
  if (!target) return null;
  return workspace.folders
    .flatMap((folder) => folder.tables)
    .find((candidate) => [candidate.id, candidate.name, candidate.path, candidate.rid]
      .some((value) => value.toLowerCase() === target)) ?? null;
}

export function consumeSqlStudioTableRouteTarget(
  workspace: Pick<SqlStudioWorkspace, "folders">
): { table: SqlStudioTable | null; tableTarget: string } | null {
  const tableTarget = sqlStudioTableRouteTargetFromHref();
  if (!tableTarget) return null;
  clearSqlStudioTableRouteTarget();
  const table = sqlStudioTableForRouteTarget(workspace, tableTarget);
  return { table, tableTarget };
}
