import type { PlatformSystemSummaryResponse, RuntimeBusinessCapability, RuntimeCapabilitiesResponse } from "../../../../shared/types";
import { localizedText } from "../../../../shared/localized-text";

export type RuntimeCapabilityFilter = "all" | "enabled" | "disabled";

export type RuntimeBusinessCapabilityFilter = "all" | RuntimeBusinessCapability["status"] | "issues";

export type RuntimeBusinessCapabilityValidationIssue =
  NonNullable<RuntimeCapabilitiesResponse["businessCapabilityValidation"]>["issues"][number];

export type RuntimeCapabilityRow = {
  id: string;
  enabled: boolean;
  kind: "installed" | "optional";
};

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function optionalCapabilityRows(value: unknown): RuntimeCapabilityRow[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(value).map(([id, enabled]) => ({
    id,
    enabled: enabled === true,
    kind: "optional"
  }));
}

function storageKernelCapabilityRows(summary: PlatformSystemSummaryResponse | undefined): RuntimeCapabilityRow[] {
  const catalog = summary?.kernelCatalog;
  if (!catalog) return [];
  return catalog.capabilities.map((capability) => ({
    id: capability.id,
    enabled: capability.status === "ready",
    kind: "installed" as const
  }));
}

export function capabilityRows(summary: PlatformSystemSummaryResponse | undefined): RuntimeCapabilityRow[] {
  const installed = asStringArray(summary?.installedCapabilities).map((id) => ({
    id,
    enabled: true,
    kind: "installed" as const
  }));
  const storageKernel = storageKernelCapabilityRows(summary);
  const optional = optionalCapabilityRows(summary?.optionalCapabilities);
  const installedIds = new Set([...installed, ...storageKernel].map((row) => row.id));
  return [
    ...installed,
    ...storageKernel.filter((row) => !installed.some((installedRow) => installedRow.id === row.id)),
    ...optional.filter((row) => !installedIds.has(row.id))
  ].sort((left, right) => left.id.localeCompare(right.id));
}

export function capabilityTitle(capability: RuntimeBusinessCapability, locale: string): string {
  return localizedText(capability.title, locale) ?? capability.id;
}

export function capabilitySummary(capability: RuntimeBusinessCapability, locale: string): string {
  return localizedText(capability.summary, locale) ?? capability.id;
}

function searchableBusinessCapability(capability: RuntimeBusinessCapability, locale: string): string {
  return [
    capability.id,
    capabilityTitle(capability, locale),
    capabilitySummary(capability, locale),
    capability.domain,
    capability.status,
    capability.demoFit,
    ...capability.objectTypes,
    ...capability.tools,
    ...capability.actionTypes,
    ...capability.scenarios,
    ...capability.dataSources,
    ...capability.gaps,
    ...capability.nextActions
  ].join(" ").toLowerCase();
}

export function dateSlug(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildRuntimeCapabilityCsv(rows: RuntimeCapabilityRow[]): string {
  const csvRows = [
    ["id", "kind", "enabled"],
    ...rows.map((row) => [row.id, row.kind, row.enabled ? "true" : "false"])
  ];
  return `${csvRows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

export function buildRuntimeBusinessCapabilityCsv(
  rows: RuntimeBusinessCapability[],
  issuesByCapability: Map<string, RuntimeBusinessCapabilityValidationIssue[]>,
  locale: string
): string {
  const csvRows = [
    ["id", "title", "summary", "domain", "status", "demo_fit", "object_types", "tools", "action_types", "scenarios", "data_sources", "gaps", "next_actions", "validation_issues"],
    ...rows.map((capability) => [
      capability.id,
      capabilityTitle(capability, locale),
      capabilitySummary(capability, locale),
      capability.domain,
      capability.status,
      capability.demoFit,
      capability.objectTypes.join("; "),
      capability.tools.join("; "),
      capability.actionTypes.join("; "),
      capability.scenarios.join("; "),
      capability.dataSources.join("; "),
      capability.gaps.join("; "),
      capability.nextActions.join("; "),
      (issuesByCapability.get(capability.id) ?? []).map((issue) => `${issue.severity}:${issue.message}`).join("; ")
    ])
  ];
  return `${csvRows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

export function indexRuntimeBusinessCapabilityIssues(validationIssues: RuntimeBusinessCapabilityValidationIssue[]): Map<string, RuntimeBusinessCapabilityValidationIssue[]> {
  const byCapability = new Map<string, RuntimeBusinessCapabilityValidationIssue[]>();
  for (const issue of validationIssues) {
    const existing = byCapability.get(issue.capabilityId) ?? [];
    existing.push(issue);
    byCapability.set(issue.capabilityId, existing);
  }
  return byCapability;
}

export function runtimeCapabilityRowsForFilter(rows: RuntimeCapabilityRow[], filter: RuntimeCapabilityFilter, query: string): RuntimeCapabilityRow[] {
  const normalizedQuery = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (filter === "enabled" && !row.enabled) return false;
    if (filter === "disabled" && row.enabled) return false;
    return !normalizedQuery || row.id.toLowerCase().includes(normalizedQuery) || row.kind.includes(normalizedQuery);
  });
}

export function runtimeBusinessCapabilitiesForFilter(
  businessCapabilities: RuntimeBusinessCapability[],
  businessFilter: RuntimeBusinessCapabilityFilter,
  businessQuery: string,
  locale: string,
  validationIssuesByCapability: ReadonlyMap<string, RuntimeBusinessCapabilityValidationIssue[]>
): RuntimeBusinessCapability[] {
  const normalizedQuery = businessQuery.trim().toLowerCase();
  return businessCapabilities.filter((capability) => {
    if (businessFilter === "issues" && !validationIssuesByCapability.has(capability.id)) return false;
    if (businessFilter !== "all" && businessFilter !== "issues" && capability.status !== businessFilter) return false;
    if (!normalizedQuery) return true;
    return searchableBusinessCapability(capability, locale).includes(normalizedQuery);
  });
}
