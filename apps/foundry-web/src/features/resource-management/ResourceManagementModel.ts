import type { PlatformProjectRecord, PlatformProjectResourceRecord } from "../../shared/types";
import { matchesQuery } from "../../shared/utils";

export type ResourceStatusFilter = "current" | "draft" | "active" | "archived" | "all";

export type ResourceInventoryRow = {
  project: PlatformProjectRecord;
  resource: PlatformProjectResourceRecord;
};

export type ResourceInventoryTotals = {
  projects: number;
  resources: number;
  active: number;
  draft: number;
  archived: number;
  files: number;
};

export type ResourceInventoryMetricId = "projects" | "resources" | "active" | "draft" | "archived" | "files";

export type ResourceInventoryMetric = {
  id: ResourceInventoryMetricId;
  value: number;
};

export function buildResourceInventoryRows(
  projects: PlatformProjectRecord[],
  resourcesByProject: Record<string, PlatformProjectResourceRecord[]>
): ResourceInventoryRow[] {
  return projects
    .flatMap((project) => (resourcesByProject[project.projectId] ?? []).map((resource) => ({ project, resource })))
    .sort((left, right) => Date.parse(right.resource.updatedAt) - Date.parse(left.resource.updatedAt));
}

export function filterResourceInventoryRows(
  rows: ResourceInventoryRow[],
  filters: {
    projectId: string;
    query: string;
    resourceType: string;
    status: ResourceStatusFilter;
  }
): ResourceInventoryRow[] {
  const query = filters.query.trim();
  return rows.filter(({ project, resource }) => {
    if (filters.projectId !== "all" && project.projectId !== filters.projectId) return false;
    if (filters.resourceType !== "all" && resource.resourceType !== filters.resourceType) return false;
    if (filters.status !== "all") {
      if (filters.status === "current" && resource.status === "archived") return false;
      if (filters.status !== "current" && resource.status !== filters.status) return false;
    }
    if (!query) return true;
    return matchesQuery(
      query,
      project.name,
      project.portfolio,
      resource.name,
      resource.kind,
      resource.resourceType,
      resource.status,
      ...(resource.tags ?? []),
      ...(resource.fileNames ?? [])
    );
  });
}

export function listResourceTypes(rows: ResourceInventoryRow[]): string[] {
  return Array.from(new Set(rows.map(({ resource }) => resource.resourceType).filter(Boolean))).sort((left, right) => left.localeCompare(right));
}

export function summarizeResourceInventory(projects: PlatformProjectRecord[], rows: ResourceInventoryRow[]): ResourceInventoryTotals {
  return {
    projects: projects.length,
    resources: rows.length,
    active: rows.filter(({ resource }) => resource.status === "active").length,
    draft: rows.filter(({ resource }) => resource.status === "draft").length,
    archived: rows.filter(({ resource }) => resource.status === "archived").length,
    files: rows.reduce((sum, { resource }) => sum + resourceFileCount(resource), 0)
  };
}

export function buildResourceInventoryMetrics(totals: ResourceInventoryTotals): ResourceInventoryMetric[] {
  return [
    { id: "projects", value: totals.projects },
    { id: "resources", value: totals.resources },
    { id: "active", value: totals.active },
    { id: "draft", value: totals.draft },
    { id: "archived", value: totals.archived },
    { id: "files", value: totals.files }
  ];
}

export function resourceFileCount(resource: PlatformProjectResourceRecord): number {
  if (typeof resource.fileCount === "number") return resource.fileCount;
  if (resource.files?.length) return resource.files.length;
  return resource.fileNames?.length ?? 0;
}

export function buildResourceInventoryCsv(rows: ResourceInventoryRow[]): string {
  const headers = [
    "resource_name",
    "resource_id",
    "project_name",
    "project_id",
    "portfolio",
    "resource_type",
    "kind",
    "status",
    "updated_at",
    "file_count",
    "tags"
  ];
  const records = rows.map(({ project, resource }) => [
    resource.name,
    resource.resourceId,
    project.name,
    project.projectId,
    project.portfolio,
    resource.resourceType,
    resource.kind,
    resource.status,
    resource.updatedAt,
    String(resourceFileCount(resource)),
    (resource.tags ?? []).join(";")
  ]);
  return [headers, ...records].map((record) => record.map(csvCell).join(",")).join("\r\n");
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll("\"", "\"\"")}"` : value;
}
