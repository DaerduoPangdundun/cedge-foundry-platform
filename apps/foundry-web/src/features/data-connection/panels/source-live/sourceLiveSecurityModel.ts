import type { DataConnectionSourceAccessPolicy } from "#shared/data-connection";
import type { Source } from "../../domain/dataConnectionModel";
import type { SourceType } from "../../source-creation/domain/sourceCreationModel";

type SourceProjectBinding = NonNullable<Source["projectBindings"]>[number];

export type SourceSecurityEditorState = {
  markings: string;
  manageActors: string;
  manageGroups: string;
  operateActors: string;
  operateGroups: string;
  policyId: string;
  readActors: string;
  readGroups: string;
};

export function sourceSupportsGovernedWriteback(sourceType: SourceType | undefined): boolean {
  const hasRuntimeOperation = sourceType?.effectiveOperations?.includes("writeBackRecords") === true;
  const hasGovernedContract = sourceType?.capabilityContracts?.some((contract) =>
    (contract.kind === "governed_writeback"
      || contract.kind === "governed_branch_writeback"
      || contract.kind === "governed_link_writeback")
    && contract.availability !== "planned"
    && contract.operations.includes("writeBackRecords")
  ) === true;
  return hasRuntimeOperation && hasGovernedContract;
}

export function sourceConfigurationEndpoint(
  configuration: Record<string, string> | undefined,
  fallback: string | undefined
): string | undefined {
  for (const key of ["endpoint", "bucketUrl", "serviceEndpoint"]) {
    const value = configuration?.[key]?.trim();
    if (value) return value;
  }
  return fallback;
}

export function sameSourceConfiguration(left: Record<string, string>, right: Record<string, string>): boolean {
  const leftEntries = Object.entries(left);
  const rightKeys = Object.keys(right);
  return leftEntries.length === rightKeys.length
    && leftEntries.every(([key, value]) => right[key] === value);
}

export function securityEditorState(security: DataConnectionSourceAccessPolicy | undefined): SourceSecurityEditorState {
  return {
    policyId: security?.policyId ?? "",
    markings: (security?.markings ?? []).join(", "),
    readActors: (security?.read?.actors ?? []).join(", "),
    readGroups: (security?.read?.groups ?? []).join(", "),
    operateActors: (security?.operate?.actors ?? []).join(", "),
    operateGroups: (security?.operate?.groups ?? []).join(", "),
    manageActors: (security?.manage?.actors ?? []).join(", "),
    manageGroups: (security?.manage?.groups ?? []).join(", ")
  };
}

function securityValues(value: string): string[] {
  return Array.from(new Set(value.split(",").map((item) => item.trim()).filter(Boolean)));
}

export function sourceSecurityPolicy(state: SourceSecurityEditorState): DataConnectionSourceAccessPolicy {
  const read = { actors: securityValues(state.readActors), groups: securityValues(state.readGroups) };
  const operate = { actors: securityValues(state.operateActors), groups: securityValues(state.operateGroups) };
  const manage = { actors: securityValues(state.manageActors), groups: securityValues(state.manageGroups) };
  return {
    ...(state.policyId.trim() ? { policyId: state.policyId.trim() } : {}),
    markings: securityValues(state.markings),
    ...(read.actors.length || read.groups.length ? { read } : {}),
    ...(operate.actors.length || operate.groups.length ? { operate } : {}),
    ...(manage.actors.length || manage.groups.length ? { manage } : {})
  };
}

export function projectScopedSourceResourceBinding(source: Source, projectId: string | null): SourceProjectBinding | null {
  const bindings = source.projectBindings ?? [];
  const projectBindings = projectId
    ? bindings.filter((binding) => binding.projectId === projectId)
    : bindings;
  return projectBindings.find((binding) => binding.origin === "configured_source" && Boolean(binding.resourceId))
    ?? projectBindings.find((binding) => Boolean(binding.resourceId))
    ?? null;
}

export function sourceRuntimeCredentialConfigured(source: Source): boolean {
  return source.kind === "windchill-wrs"
    && source.runtime === "live_wrs_client"
    && source.authMode === "basic"
    && source.status !== "blocked"
    && source.health.configured;
}
