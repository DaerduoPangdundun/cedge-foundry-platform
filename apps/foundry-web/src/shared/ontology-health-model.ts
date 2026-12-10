import { ontologyScopedResourceKey } from "#shared/ontology";
import type { OntologyCatalogHealthIssue, OntologyHealthResponse } from "./types";

export function activeOntologyHealthIssues(
  health: OntologyHealthResponse | null,
  fallbackIssues: OntologyCatalogHealthIssue[] = []
): OntologyCatalogHealthIssue[] {
  if (!health) return fallbackIssues;
  const active = health.observations.filter((issue) => issue.status === "open" || issue.status === "acknowledged");
  if (!health.scope || health.scope.branchId === "main" || health.nextCursor) return active;
  const observed = new Set(health.observations.map(healthIssueKey));
  return [
    ...active,
    ...fallbackIssues.filter((issue) => !observed.has(healthIssueKey(issue)))
  ];
}

export function healthIssueKey(issue: OntologyCatalogHealthIssue): string {
  const scope = issue.resourceScope;
  const resource = scope && Object.keys(scope).length ? ontologyScopedResourceKey({ id: issue.resourceId, ...scope }) : null;
  return JSON.stringify([issue.resourceKind, issue.resourceId, issue.code, resource, [...issue.evidence].sort()]);
}

export function activeOntologyHealthIssueCount(
  health: OntologyHealthResponse | null,
  fallbackIssues: OntologyCatalogHealthIssue[] = []
): number {
  if (health?.nextCursor) return health.summary.open + health.summary.acknowledged;
  return activeOntologyHealthIssues(health, fallbackIssues).length;
}
