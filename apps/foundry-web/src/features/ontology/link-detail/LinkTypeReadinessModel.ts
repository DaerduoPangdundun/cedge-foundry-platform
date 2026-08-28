import type { DataSource, LinkType } from "../../../shared/types";

export type LinkTypeEditReadinessReason =
  | "backing_object_managed"
  | "existing_datasource_requires_evidence"
  | "generated_join_ready"
  | "legacy_property_unsupported"
  | "many_to_many_required"
  | "missing_or_blocked_datasource";

export interface LinkTypeEditReadiness {
  state: "blocked" | "ready" | "verification_required";
  reason: LinkTypeEditReadinessReason;
}

export function linkTypeEditReadiness(
  link: LinkType,
  dataSources: DataSource[]
): LinkTypeEditReadiness {
  if (link.joinMethod === "property") {
    return { state: "blocked", reason: "legacy_property_unsupported" };
  }
  if (link.joinMethod === "object_type" || link.backingObject) {
    return { state: "blocked", reason: "backing_object_managed" };
  }
  if (link.cardinality !== "many_to_many" || link.joinMethod === "foreign_key") {
    return { state: "blocked", reason: "many_to_many_required" };
  }
  if (link.datasetJoin?.generatedResource) {
    return { state: "ready", reason: "generated_join_ready" };
  }
  const dataSourceId = link.datasetJoin?.dataSourceId;
  const dataSource = dataSourceId
    ? dataSources.find((candidate) => candidate.id === dataSourceId)
    : undefined;
  if (!dataSource || dataSource.status !== "ready") {
    return { state: "blocked", reason: "missing_or_blocked_datasource" };
  }
  return {
    state: "verification_required",
    reason: "existing_datasource_requires_evidence"
  };
}

export function linkTypeReadinessStatus(
  readiness: LinkTypeEditReadiness
): "blocked" | "partial" | "ready" {
  return readiness.state === "verification_required" ? "partial" : readiness.state;
}
