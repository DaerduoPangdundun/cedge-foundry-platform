import type { ObjectTypeDeletePolicyItem, ObjectTypeDeletePreflightResponse } from "../../../shared/types";

export type DeleteObjectTypePreflightSummary = {
  blockers: ObjectTypeDeletePolicyItem[];
  transitionTasks: ObjectTypeDeletePolicyItem[];
  canCreateDraft: boolean;
  counts: {
    blockers: number;
    transitions: number;
    objects: number;
    links: number;
    queryPatterns: number;
    dataSources: number;
    autoRemove: number;
  };
};

export function buildDeleteObjectTypePreflightSummary(
  preflight: ObjectTypeDeletePreflightResponse | null | undefined
): DeleteObjectTypePreflightSummary {
  const impact = preflight?.deletionImpact;
  const policy = impact?.deletionPolicy;
  const blockers = policy?.blockingDependencies ?? [];
  const transitionTasks = policy?.transitionTasks ?? [];
  const links = recordArray(impact?.links);
  const queryPatterns = recordArray(impact?.queryPatterns);
  const dataSources = stringArray(impact?.dataSources);

  return {
    blockers,
    transitionTasks,
    canCreateDraft: Boolean(preflight?.canCreateDraft && policy?.canPublish !== false),
    counts: {
      blockers: blockers.length,
      transitions: transitionTasks.length,
      objects: numberValue(impact?.objectCount) ?? 0,
      links: links.length,
      queryPatterns: queryPatterns.length,
      dataSources: dataSources.length,
      autoRemove: links.length + queryPatterns.length
    }
  };
}

export function iconForPolicyItem(item: ObjectTypeDeletePolicyItem): string {
  if (item.kind === "action_type") return "endorsed";
  if (item.kind === "application") return "applications";
  if (item.kind === "business_capability") return "projects";
  if (item.kind === "links") return "git-merge";
  if (item.kind === "query_patterns") return "diagram-tree";
  return "database";
}

export function policyItemLabel(item: ObjectTypeDeletePolicyItem): string {
  return stringValue(item.label) ?? stringValue(item.id) ?? "Dependency";
}

export function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item))
    : [];
}

export function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map((item) => typeof item === "string" ? item.trim() : "").filter(Boolean)
    : [];
}

export function stringValue(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const translations = record.translations && typeof record.translations === "object" && !Array.isArray(record.translations)
      ? record.translations as Record<string, unknown>
      : undefined;
    return stringValue(record.default)
      ?? stringValue(translations?.["en-US"])
      ?? stringValue(translations?.["zh-CN"])
      ?? stringValue(record["en-US"])
      ?? stringValue(record["zh-CN"])
      ?? Object.values(translations ?? {}).map(stringValue).find(Boolean)
      ?? Object.values(record).map(stringValue).find(Boolean);
  }
  return undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
