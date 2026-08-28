import type { OntologyCatalogHealthIssue, OntologyHealthResponse } from "./types";

export function activeOntologyHealthIssues(
  health: OntologyHealthResponse | null,
  fallbackIssues: OntologyCatalogHealthIssue[] = []
): OntologyCatalogHealthIssue[] {
  if (!health) return fallbackIssues;
  return health.observations.filter((issue) => issue.status === "open" || issue.status === "acknowledged");
}

export function activeOntologyHealthIssueCount(
  health: OntologyHealthResponse | null,
  fallbackIssues: OntologyCatalogHealthIssue[] = []
): number {
  return activeOntologyHealthIssues(health, fallbackIssues).length;
}
