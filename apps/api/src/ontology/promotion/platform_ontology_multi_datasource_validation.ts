import { normalizedOntologyPhysicalType, ontologySourceMappingMatchesTargetBinding, type OntologySourceMappingStatus } from "#shared/ontology";
import { ontologyObjectTypeMatchesEndpoint } from "../registry/platform_ontology_endpoints.js";
import { definitionSpaceId, isRecord, issue, stringValue } from "./platform_ontology_promotion_validation_payload.js";
import type {
  PlatformOntologyDefinitions,
  PlatformOntologyPromotionValidationIssue
} from "./platform_ontology_promotion_contract.js";

export const effectiveOntologySourceMappingStatuses: ReadonlySet<OntologySourceMappingStatus> = new Set([
  "mapped",
  "review_required",
  "ready",
  "in_review",
  "active"
]);

function definitionProjectId(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  const directProjectId = stringValue(value.projectId);
  if (directProjectId) return directProjectId;
  return isRecord(value.projectBinding) ? stringValue(value.projectBinding.projectId) : undefined;
}

export function definitionTenantProjectScopesSame(left: unknown, right: unknown): boolean {
  const leftSpaceId = definitionSpaceId(left);
  const rightSpaceId = definitionSpaceId(right);
  if (leftSpaceId || rightSpaceId) return leftSpaceId === rightSpaceId;
  const leftProjectId = definitionProjectId(left);
  const rightProjectId = definitionProjectId(right);
  if (leftProjectId || rightProjectId) return leftProjectId === rightProjectId;
  return true;
}

export function validateMultiDatasourceObjectTypes(
  definitions: PlatformOntologyDefinitions,
  issues: PlatformOntologyPromotionValidationIssue[]
): void {
  for (const objectType of definitions.objectTypes) {
    const datasourceIds = [...new Set(objectType.dataSources.map((id) => id.trim()).filter(Boolean))];
    if (datasourceIds.length <= 1) continue;

    const datasourceIdSet = new Set(datasourceIds);
    const mappings = (definitions.sourceMappings ?? []).filter((mapping) =>
      ontologyObjectTypeMatchesEndpoint(objectType, mapping.targetObjectTypeId)
      && definitionTenantProjectScopesSame(mapping, objectType)
      && ontologySourceMappingMatchesTargetBinding(mapping, objectType)
      && effectiveOntologySourceMappingStatuses.has(mapping.status)
    );
    const nonPrimaryPropertyOwners = new Map<string, Set<string>>();
    const primaryKeySourceTypes = new Map<string, string>();
    const primaryProperty = objectType.properties.find((property) => property.id === objectType.primaryKey);

    for (const datasourceId of datasourceIds) {
      const datasource = definitions.dataSources.find((candidate) =>
        candidate.id === datasourceId && definitionTenantProjectScopesSame(candidate, objectType)
      );
      if (datasource?.objectStorageVersion !== "osv2") {
        issues.push(issue(
          "error",
          "dataSources",
          datasourceId,
          `Multi-datasource object type ${objectType.id} requires datasource ${datasourceId} to declare objectStorageVersion osv2.`
        ));
      }
      if (datasource && datasource.objectBackingMode !== "dataset" && datasource.objectBackingMode !== "restricted_view") {
        issues.push(issue(
          "error",
          "dataSources",
          datasourceId,
          `Multi-datasource object type ${objectType.id} requires datasource ${datasourceId} to use dataset or restricted_view backing mode; streaming sources are unsupported.`
        ));
      }

      const datasourceMappings = mappings.filter((mapping) => mapping.dataSourceId === datasourceId);
      if (datasourceMappings.length !== 1) {
        issues.push(issue(
          "error",
          "sourceMappings",
          datasourceId,
          `Multi-datasource object type ${objectType.id} requires exactly one effective source mapping for datasource ${datasourceId}; found ${datasourceMappings.length}.`
        ));
      }

      for (const mapping of datasourceMappings) {
        const primaryKeyField = mapping.fields.find((field) => field.targetPropertyId === objectType.primaryKey);
        if (!primaryKeyField) {
          issues.push(issue(
            "error",
            "sourceMappings",
            mapping.id,
            `Multi-datasource mapping ${mapping.id} must map a source field to primary key ${objectType.primaryKey}.`
          ));
        } else if (!primaryKeyField.sourceType?.trim()) {
          issues.push(issue(
            "error",
            "sourceMappings",
            mapping.id,
            `Multi-datasource mapping ${mapping.id} must declare the physical source type for primary key ${objectType.primaryKey}.`
          ));
        } else {
          const sourceType = normalizedOntologyPhysicalType(primaryKeyField.sourceType);
          primaryKeySourceTypes.set(datasourceId, sourceType);
          if (primaryProperty && normalizedOntologyPhysicalType(primaryProperty.type) !== sourceType) {
            issues.push(issue(
              "error",
              "sourceMappings",
              mapping.id,
              `Multi-datasource mapping ${mapping.id} primary key source type ${primaryKeyField.sourceType} is incompatible with ${objectType.id}.${objectType.primaryKey} type ${primaryProperty.type}.`
            ));
          }
        }

        for (const field of mapping.fields) {
          const propertyId = field.targetPropertyId;
          if (!propertyId || propertyId === objectType.primaryKey) continue;
          const owners = nonPrimaryPropertyOwners.get(propertyId) ?? new Set<string>();
          owners.add(datasourceId);
          nonPrimaryPropertyOwners.set(propertyId, owners);
        }
      }
    }

    for (const mapping of mappings) {
      // A reviewed mapping can be kept ready for a future datasource binding.
      if (!datasourceIdSet.has(mapping.dataSourceId) && mapping.status !== "mapped") {
        issues.push(issue(
          "error",
          "sourceMappings",
          mapping.id,
          `Source mapping ${mapping.id} targets multi-datasource object type ${objectType.id} but datasource ${mapping.dataSourceId} is not declared by the object type.`
        ));
      }
    }

    const distinctPrimaryKeyTypes = new Set(primaryKeySourceTypes.values());
    if (distinctPrimaryKeyTypes.size > 1) {
      issues.push(issue(
        "error",
        "properties",
        objectType.primaryKey,
        `Multi-datasource object type ${objectType.id} primary key ${objectType.primaryKey} has incompatible physical source types: ${[...distinctPrimaryKeyTypes].sort().join(", ")}.`
      ));
    }

    for (const [propertyId, owners] of nonPrimaryPropertyOwners) {
      if (owners.size > 1) {
        issues.push(issue(
          "error",
          "properties",
          propertyId,
          `Multi-datasource object type ${objectType.id} property ${propertyId} must be mapped by exactly one datasource; found ${[...owners].sort().join(", ")}.`
        ));
      }
    }
  }
}
