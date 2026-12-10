import type { PlatformOperationalApplicationSituationSource } from "../../applications.js";

/** A read model of authorized business observations, never execution authority. */
export interface OperationalSituationAwareness {
  mode: "current" | "historical";
  coverage: "complete" | "partial" | "unavailable";
  observations: Array<{
    id: string;
    role: "risk" | "event";
    objectTypeId: string;
    objectId: string;
    title: string;
    updatedAt?: string;
    sources: Array<{ objectSetId: string; bindingId?: string; membershipVersion?: string }>;
    assessment: "required";
  }>;
  gaps: Array<{ objectSetId: string; bindingId?: string; reason: "unavailable" | "sampled" | "historical_coverage" }>;
  /** Counts describe loaded, deduplicated observations, not all objects or resolved incidents. */
  counts: { risks: number; events: number; gaps: number };
}

export function buildOperationalSituationAwareness(
  scope: { projectId: string; applicationId: string; historical: boolean; projectionCoverage?: "available" | "partial" | "unavailable" },
  sources: readonly PlatformOperationalApplicationSituationSource[]
): OperationalSituationAwareness {
  const observations = new Map<string, OperationalSituationAwareness["observations"][number]>();
  const gaps: OperationalSituationAwareness["gaps"] = [];
  for (const source of sources) {
    const origin = { objectSetId: source.objectSetId, ...(source.bindingId ? { bindingId: source.bindingId } : {}) };
    if (source.status !== "available") { gaps.push({ ...origin, reason: "unavailable" }); continue; }
    if (scope.historical && source.history?.coverage !== "available") gaps.push({ ...origin, reason: "historical_coverage" });
    if (source.total > source.items.length || source.totalMode && source.totalMode !== "exact") gaps.push({ ...origin, reason: "sampled" });
    if (source.operationalRole !== "risk" && source.operationalRole !== "event") continue;
    for (const item of source.items) {
      const { objectTypeId, objectId, updatedAt } = item.record;
      const id = JSON.stringify([scope.projectId, scope.applicationId, source.operationalRole, objectTypeId, objectId]);
      let observation = observations.get(id);
      if (!observation) {
        observation = { id, role: source.operationalRole, objectTypeId, objectId, title: item.title,
          ...(updatedAt ? { updatedAt } : {}), sources: [], assessment: "required" };
        observations.set(id, observation);
      }
      const provenance = { ...origin, ...(source.membershipVersion ? { membershipVersion: source.membershipVersion } : {}) };
      if (!observation.sources.some(value => JSON.stringify(value) === JSON.stringify(provenance))) observation.sources.push(provenance);
    }
  }
  const values = [...observations.values()];
  return {
    mode: scope.historical ? "historical" : "current",
    coverage: scope.projectionCoverage === "unavailable" || sources.length === 0 || sources.every(source => source.status !== "available")
      ? "unavailable" : gaps.length || scope.projectionCoverage === "partial" ? "partial" : "complete",
    observations: values, gaps,
    counts: { risks: values.filter(value => value.role === "risk").length, events: values.filter(value => value.role === "event").length, gaps: gaps.length }
  };
}
