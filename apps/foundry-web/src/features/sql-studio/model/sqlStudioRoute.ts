import type {
  SqlStudioTable,
  SqlStudioWorkspaceResponse as SqlStudioWorkspace
} from "#shared/sql-studio";

export const SQL_STUDIO_TABLE_ROUTE_PARAM = "sqlTable";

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
