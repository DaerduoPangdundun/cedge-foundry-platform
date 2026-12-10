import type {
  OntologyCatalogHealthIssueCode,
  OntologyDefinitionScope,
  OntologyHealthObservation,
  OntologyHealthResponse
} from "#shared/ontology";

export type OntologyHealthReadTarget = {
  resourceKind: OntologyHealthObservation["resourceKind"];
  resourceId?: string;
  scope: "any" | "exact";
  resourceScope?: OntologyDefinitionScope;
  exceptCodes?: readonly OntologyCatalogHealthIssueCode[];
};

export type OntologyHealthReadBoundary = {
  active: boolean;
  blocking: boolean;
  severity: OntologyHealthObservation["severity"];
  lastObservedAt: string;
  issueId: string;
};

export type OntologyHealthReadOptions = {
  limit: number;
  after?: OntologyHealthReadBoundary;
  targets?: readonly OntologyHealthReadTarget[];
  query?: string;
  codes?: readonly OntologyCatalogHealthIssueCode[];
  activeOnly?: boolean;
};

export type OntologyHealthReadPage = {
  observations: OntologyHealthObservation[];
  summary: OntologyHealthResponse["summary"];
  next: OntologyHealthReadBoundary | null;
};

export function ontologyHealthIsActive(observation: OntologyHealthObservation): boolean {
  return observation.status === "open" || observation.status === "acknowledged";
}

export function ontologyHealthPageBoundary(observation: OntologyHealthObservation, lastObservedAt = observation.lastObservedAt): OntologyHealthReadBoundary {
  const utc = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?Z$/.exec(lastObservedAt);
  const cursorTime = utc ? `${utc[1]}.${(utc[2] ?? "").padEnd(6, "0")}Z` : lastObservedAt;
  return { active: ontologyHealthIsActive(observation), blocking: observation.blocksPublication,
    severity: observation.severity, lastObservedAt: cursorTime, issueId: observation.issueId };
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left === right ? 0 : 1;
}

export function compareOntologyHealthBoundaries(left: OntologyHealthReadBoundary, right: OntologyHealthReadBoundary): number {
  return Number(right.active) - Number(left.active) || Number(right.blocking) - Number(left.blocking)
    || compareStrings(left.severity, right.severity)
    || compareStrings(right.lastObservedAt, left.lastObservedAt)
    || compareStrings(left.issueId, right.issueId);
}

function sameScope(left?: OntologyDefinitionScope, right?: OntologyDefinitionScope): boolean {
  if (!left || !right) return left === right;
  return left.projectId === right.projectId && left.resourceId === right.resourceId && left.resourceType === right.resourceType;
}

export function ontologyHealthReadMatcher(targets: readonly OntologyHealthReadTarget[]) {
  const byId = new Map<string, OntologyHealthReadTarget[]>();
  const keyFor = (kind: OntologyHealthObservation["resourceKind"], id?: string) => JSON.stringify([kind, id]);
  for (const target of targets) {
    const key = keyFor(target.resourceKind, target.resourceId);
    const matches = byId.get(key);
    if (matches) matches.push(target);
    else byId.set(key, [target]);
  }
  return (observation: OntologyHealthObservation): boolean => {
    const { code, resourceId, resourceKind, resourceScope } = observation;
    if (resourceKind === "object_type" && code === "duplicate_api_name") {
      const ids = [...new Set(observation.evidence)];
      return resourceScope !== undefined && ids.length > 1 && ids.every(id =>
        byId.get(keyFor(resourceKind, id))?.some(target => target.scope === "exact" && sameScope(target.resourceScope, resourceScope)));
    }
    const matches = (target: OntologyHealthReadTarget) => (target.scope === "any" || sameScope(target.resourceScope, resourceScope))
      && !target.exceptCodes?.includes(code);
    return (byId.get(keyFor(resourceKind, resourceId))?.some(matches) ?? false) || (byId.get(keyFor(resourceKind))?.some(matches) ?? false);
  };
}

export function ontologyHealthMatchesQuery(observation: OntologyHealthObservation, query: string): boolean {
  return [observation.issueId, observation.code, observation.detail, observation.resourceId,
    observation.resourceKind, observation.resourceScope ? JSON.stringify(observation.resourceScope) : "",
    observation.severity, observation.status, JSON.stringify(observation.evidence), observation.owner, observation.remediation]
    .join(" ").toLowerCase().includes(query.toLowerCase());
}

export function ontologyHealthSummary(observations: readonly OntologyHealthObservation[]): OntologyHealthReadPage["summary"] {
  const summary = { total: observations.length, open: 0, acknowledged: 0, resolved: 0, waived: 0, blocking: 0, errors: 0, warnings: 0 };
  for (const item of observations) {
    summary[item.status]++;
    if (item.blocksPublication && ontologyHealthIsActive(item)) summary.blocking++;
    if (item.status !== "resolved") summary[item.severity === "error" ? "errors" : "warnings"]++;
  }
  return summary;
}
