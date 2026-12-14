import {
  ontologySourceMappingAppliesToObjectType,
  ontologySourceMappingMatchesTargetBinding,
  type OntologyObjectEditConflictStrategy,
  type OntologyObjectEditConflictResolution,
  type OntologyObjectUserEditPolicy
} from "#shared/ontology";
import type { ObjectType, OntologySourceMapping } from "../../../shared/types";

export function objectUserEditPolicy(objectType: ObjectType): OntologyObjectUserEditPolicy {
  const configured = objectType.sourceBlueprint?.userEditPolicy;
  return {
    historyEnabled: configured?.historyEnabled === true,
    storeAllProperties: configured?.storeAllProperties === true,
    requireActionLogs: configured?.requireActionLogs === true,
    conflictResolution: Array.isArray(configured?.conflictResolution)
      ? configured.conflictResolution.flatMap((resolution) => {
          const dataSourceId = resolution.dataSourceId?.trim();
          const strategy = resolution.strategy;
          if (!dataSourceId || !isConflictStrategy(strategy)) return [];
          return [{
            dataSourceId,
            propertyIds: uniqueStrings(resolution.propertyIds ?? []),
            strategy,
            ...(resolution.sourceTimestampPropertyId?.trim()
              ? { sourceTimestampPropertyId: resolution.sourceTimestampPropertyId.trim() }
              : {})
          }];
        })
      : []
  };
}

export function conflictStrategyFor(
  policy: OntologyObjectUserEditPolicy,
  dataSourceId: string
): OntologyObjectEditConflictStrategy {
  return policy.conflictResolution.find((resolution) => resolution.dataSourceId === dataSourceId)?.strategy
    ?? "apply_user_edits";
}

export function conflictResolutionFor(
  policy: OntologyObjectUserEditPolicy,
  dataSourceId: string
): OntologyObjectEditConflictResolution | undefined {
  return policy.conflictResolution.find((resolution) => resolution.dataSourceId === dataSourceId);
}

// Pending replacements are not attached yet. Require an explicit target instead of matching by datasource alone.
const noBackingIds: ReadonlySet<string> = new Set();
export function mappingTargetsObject(mapping: OntologySourceMapping, objectType: ObjectType): boolean {
  return ontologySourceMappingAppliesToObjectType(mapping, objectType.id, noBackingIds)
    && ontologySourceMappingMatchesTargetBinding(mapping, objectType);
}

export function datasourceTimestampProperties(
  objectType: ObjectType,
  dataSourceId: string,
  sourceMappings: readonly OntologySourceMapping[]
): ObjectType["properties"] {
  const mappedPropertyIds = new Set(sourceMappings
    .filter((mapping) =>
      mapping.dataSourceId === dataSourceId
      && mappingTargetsObject(mapping, objectType)
    )
    .flatMap((mapping) => mapping.fields)
    .map((field) => field.targetPropertyId?.trim())
    .filter((propertyId): propertyId is string => Boolean(propertyId)));
  return objectType.properties.filter((property) =>
    (property.type === "timestamp" || property.type === "datetime") && mappedPropertyIds.has(property.id)
  );
}

export function updateConflictStrategy(
  policy: OntologyObjectUserEditPolicy,
  dataSourceId: string,
  propertyIds: string[],
  strategy: OntologyObjectEditConflictStrategy,
  sourceTimestampPropertyId?: string
): OntologyObjectUserEditPolicy {
  const normalizedTimestampPropertyId = sourceTimestampPropertyId?.trim();
  const resolution = {
    dataSourceId,
    propertyIds: uniqueStrings(propertyIds),
    strategy,
    ...(strategy === "apply_most_recent" && normalizedTimestampPropertyId
      ? { sourceTimestampPropertyId: normalizedTimestampPropertyId }
      : {})
  };
  return {
    ...policy,
    conflictResolution: [
      ...policy.conflictResolution.filter((candidate) => candidate.dataSourceId !== dataSourceId),
      resolution
    ]
  };
}

export function objectEditPolicyIssues(
  objectType: ObjectType,
  policy: OntologyObjectUserEditPolicy,
  sourceMappings: readonly OntologySourceMapping[]
): string[] {
  return policy.conflictResolution.flatMap((resolution) => {
    if (resolution.strategy !== "apply_most_recent") return [];
    const eligibleIds = new Set(
      datasourceTimestampProperties(objectType, resolution.dataSourceId, sourceMappings)
        .map((property) => property.id)
    );
    if (!resolution.sourceTimestampPropertyId) {
      return [`Datasource '${resolution.dataSourceId}' requires a source-backed UTC datetime property.`];
    }
    return eligibleIds.has(resolution.sourceTimestampPropertyId)
      ? []
      : [`Datasource '${resolution.dataSourceId}' timestamp property '${resolution.sourceTimestampPropertyId}' is not a source-backed datetime property.`];
  });
}

export function objectTypeEditPolicyRevision(
  objectType: ObjectType,
  policy: OntologyObjectUserEditPolicy,
  sourceMappings: readonly OntologySourceMapping[],
  manualEditsAllowed = true
): ObjectType {
  const issues = manualEditsAllowed ? objectEditPolicyIssues(objectType, policy, sourceMappings) : [];
  if (issues.length) throw new Error(issues.join(" "));
  return {
    ...objectType,
    sourceBlueprint: {
      ...(objectType.sourceBlueprint ?? {}),
      manualEditsAllowed,
      userEditPolicy: {
        ...policy,
        conflictResolution: policy.conflictResolution.map((resolution) => ({
          ...resolution,
          propertyIds: uniqueStrings(resolution.propertyIds)
        }))
      }
    }
  };
}

function isConflictStrategy(value: unknown): value is OntologyObjectEditConflictStrategy {
  return value === "apply_user_edits" || value === "apply_most_recent";
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
