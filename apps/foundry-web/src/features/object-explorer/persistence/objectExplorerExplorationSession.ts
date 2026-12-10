import { validatePlatformObjectFilterExpression } from "#shared/objects";
import type { OntologyResourceBinding } from "#shared/ontology";
import {
  objectExplorerApiFilterExpression,
  objectExplorerEmptyFilterGroup,
  type ObjectExplorerFilterGroup,
  type ObjectExplorerFilterNode
} from "../domain/objectExplorerFilterModel";
import type { ObjectExplorerPerspective } from "../domain/objectExplorerChartModel";

const STORAGE_KEY_PREFIX = "foundry.object-explorer.exploration.v1";

export type ObjectExplorerExplorationSession = {
  projectId?: string;
  selectedObjectTypeId: string | null;
  selectedObjectTypeBinding?: OntologyResourceBinding;
  recordQuery: string;
  filterRoot: ObjectExplorerFilterGroup;
  perspective: ObjectExplorerPerspective;
  chartPropertyIds: string[];
};

export function readObjectExplorerExplorationSession(
  projectId?: string
): ObjectExplorerExplorationSession {
  const empty = emptySession(projectId);
  if (typeof window === "undefined") return empty;
  try {
    const raw = window.sessionStorage.getItem(storageKey(projectId));
    if (!raw) return empty;
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value)) return empty;
    if ((value.projectId ?? undefined) !== projectId) return empty;
    if (value.selectedObjectTypeId !== null && typeof value.selectedObjectTypeId !== "string") return empty;
    if (typeof value.recordQuery !== "string" || !isFilterGroup(value.filterRoot, 0)) return empty;
    if (value.perspective !== "explore" && value.perspective !== "results") return empty;
    if (!Array.isArray(value.chartPropertyIds)
      || value.chartPropertyIds.length > 20
      || !value.chartPropertyIds.every((item) => typeof item === "string")) return empty;
    const filterRoot = value.filterRoot;
    const expression = objectExplorerApiFilterExpression(filterRoot);
    if (validatePlatformObjectFilterExpression(expression)) return empty;
    return {
      ...(projectId ? { projectId } : {}),
      selectedObjectTypeId: value.selectedObjectTypeId,
      ...(value.selectedObjectTypeId ? readBinding(value.selectedObjectTypeBinding) : {}),
      recordQuery: value.recordQuery,
      filterRoot,
      perspective: value.perspective,
      chartPropertyIds: [...new Set(value.chartPropertyIds)]
    };
  } catch {
    return empty;
  }
}

function readBinding(value: unknown): Pick<ObjectExplorerExplorationSession, "selectedObjectTypeBinding"> {
  if (!isRecord(value) || typeof value.resourceId !== "string") return {};
  const resourceId = value.resourceId.trim();
  if (!resourceId || resourceId.length > 2_048) return {};
  const resourceType = typeof value.resourceType === "string" ? value.resourceType.trim() : "";
  return { selectedObjectTypeBinding: { resourceId, ...(resourceType && resourceType.length <= 2_048 ? { resourceType } : {}) } };
}

export function writeObjectExplorerExplorationSession(
  session: ObjectExplorerExplorationSession
): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(storageKey(session.projectId), JSON.stringify(session));
}

function emptySession(projectId?: string): ObjectExplorerExplorationSession {
  return {
    ...(projectId ? { projectId } : {}),
    selectedObjectTypeId: null,
    recordQuery: "",
    filterRoot: objectExplorerEmptyFilterGroup(),
    perspective: "explore",
    chartPropertyIds: []
  };
}

function isFilterGroup(value: unknown, depth: number): value is ObjectExplorerFilterGroup {
  if (!isRecord(value) || value.kind !== "group" || typeof value.id !== "string") return false;
  if (value.operator !== "and" && value.operator !== "or") return false;
  if (!Array.isArray(value.children) || value.children.length > 50 || depth > 5) return false;
  return value.children.every((child) => isFilterNode(child, depth + 1));
}

function isFilterNode(value: unknown, depth: number): value is ObjectExplorerFilterNode {
  if (!isRecord(value) || typeof value.id !== "string") return false;
  if (value.kind === "group") return isFilterGroup(value, depth);
  if (typeof value.label !== "string") return false;
  return value.kind === "property"
    || value.kind === "link"
    || value.kind === "linked_property"
    || value.kind === "linked_object";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function storageKey(projectId?: string): string {
  return `${STORAGE_KEY_PREFIX}:${encodeURIComponent(projectId ?? "global")}`;
}
