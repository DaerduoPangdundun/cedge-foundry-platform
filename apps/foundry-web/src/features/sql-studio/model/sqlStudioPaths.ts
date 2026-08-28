type SqlStudioPathHint = {
  kind: "folder" | "empty";
  label: string;
  path?: string;
};

export function sqlStudioCreateTablePath(sql: string): string | null {
  const match = /^\s*CREATE\s+OR\s+REPLACE\s+TABLE\s+(`[^`]+`|"[^"]+"|\[[^\]]+\]|[A-Za-z_][\w$]*)\s+(?:USING\s+parquet\s+)?AS\b/iu.exec(sql);
  const token = match?.[1];
  return token ? token.replace(/^[`"\[]|[`"\]]$/gu, "").trim() || null : null;
}

export function sqlStudioAnalyticsTablesPath(projectPath: string | null | undefined): string {
  const scopedProjectPath = projectPath?.trim();
  return scopedProjectPath ? `${scopedProjectPath}/analytics_tables` : "";
}

export function sqlStudioProjectPathFromDatasetPath(datasetPath: string): string {
  const analyticsMarker = "/analytics_tables/";
  const markerIndex = datasetPath.indexOf(analyticsMarker);
  if (markerIndex >= 0) return datasetPath.slice(0, markerIndex);
  const pathParts = datasetPath.split("/").filter(Boolean);
  if (pathParts.length >= 2) return `/${pathParts.slice(0, -2).join("/")}`;
  return "";
}

export function sqlStudioPathHint(sql: string, analyticsTablesPath: string): SqlStudioPathHint | null {
  const pathText = sqlStudioCreateTablePath(sql);
  if (!pathText) return null;
  if (!pathText.includes("analytics_tables")) return null;
  if (pathText === `${analyticsTablesPath}/`) {
    return {
      kind: "empty",
      label: "No matching folders found"
    };
  }
  if (pathText.startsWith(`${analyticsTablesPath}/`)) return null;
  if (analyticsTablesPath.startsWith(pathText) || pathText === analyticsTablesPath) {
    return {
      kind: "folder",
      label: "analytics_tables",
      path: analyticsTablesPath
    };
  }
  return null;
}

export function isSqlStudioOutputTableSql(sql: string, analyticsTablesPath: string): boolean {
  const pathText = sqlStudioCreateTablePath(sql);
  return Boolean(pathText?.startsWith(`${analyticsTablesPath}/`));
}
