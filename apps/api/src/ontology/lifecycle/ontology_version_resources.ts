import type { OntologyVersionResource } from "#shared/ontology";
import { isPlatformProjectOntologyResourceKind } from "#shared/projects";
import { foundryConfigOntologyDefinitionProjectionOperation } from "../../platform/foundry-config/projection/foundry_config_ontology_projection.js";
import type { PlatformOntologyVersionRecord } from "../storage/platform_ontology_definition_persistence.js";

export interface OntologyVersionResourceChange {
  resource: OntologyVersionResource;
  definition?: Record<string, unknown>;
}

export function ontologyVersionProjectId(changeSet: Record<string, unknown>): string | undefined {
  const payload = recordValue(changeSet.payload);
  return textValue(changeSet.projectId) ?? textValue(payload?.projectId)
    ?? textValue(recordValue(payload?.projectBinding)?.projectId);
}

export function ontologyVersionBranchId(changeSet: Record<string, unknown>): string | undefined {
  return textValue(changeSet.branchId) ?? textValue(recordValue(changeSet.payload)?.branchId);
}

export function ontologyVersionResourceIdentity(resource: OntologyVersionResource, projectId?: string): string {
  return JSON.stringify([resource.kind, resource.id, resource.projectId ?? projectId, resource.resourceId, resource.resourceType]);
}

export function ontologyVersionResourceChanges(version: PlatformOntologyVersionRecord): OntologyVersionResourceChange[] {
  const projectId = ontologyVersionProjectId(version.changeSet);
  const changes = new Map<string, OntologyVersionResourceChange>();
  for (const resource of version.affectedResources) {
    if (!isPlatformProjectOntologyResourceKind(resource.kind) || !textValue(resource.id)) continue;
    if (resource.projectId && resource.projectId !== projectId) continue;
    changes.set(ontologyVersionResourceIdentity(resource, projectId), { resource });
  }
  const replacedUnscopedReferences = new Set<string>();
  for (const entry of versionDefinitions(version, projectId)) {
    const projection = recordValue(entry);
    const definition = recordValue(projection?.payload);
    const kind = projection?.definitionType === "link" ? "link_type" : projection?.definitionType;
    const id = textValue(projection?.definitionId);
    if (!definition || !id || !isPlatformProjectOntologyResourceKind(kind)) continue;
    const binding = recordValue(definition.projectBinding);
    const owner = textValue(projection?.projectId) ?? textValue(definition.projectId)
      ?? textValue(binding?.projectId);
    const unscopedKey = ontologyVersionResourceIdentity({ kind, id }, projectId);
    if (owner && owner !== projectId) {
      replacedUnscopedReferences.add(unscopedKey);
      continue;
    }
    const resourceId = textValue(projection?.resourceId) ?? textValue(definition.resourceId) ?? textValue(binding?.resourceId);
    const resourceType = textValue(projection?.resourceType) ?? textValue(definition.resourceType) ?? textValue(binding?.resourceType);
    const resource = { kind, id, projectId: owner, resourceId, resourceType };
    const key = ontologyVersionResourceIdentity(resource, projectId);
    const existing = changes.get(key)?.resource;
    const label = existing?.label ?? textValue(definition.label) ?? textValue(recordValue(definition.label)?.default);
    if (resourceId || resourceType) replacedUnscopedReferences.add(unscopedKey);
    changes.set(key, {
      resource: {
        kind,
        id,
        ...(label ? { label } : {}),
        ...(owner ? { projectId: owner } : {}),
        ...(resourceId ? { resourceId } : {}),
        ...(resourceType ? { resourceType } : {}),
        ...(definition.deleted === true || definition.operation === "delete" ? { deleted: true } : {})
      },
      definition
    });
  }
  // Older receipts could list a bare object reference alongside a bound definition.
  // Keep that reference when a separate project-level definition or deletion actually exists.
  for (const key of replacedUnscopedReferences) {
    const entry = changes.get(key);
    if (entry && !entry.definition && !entry.resource.deleted) changes.delete(key);
  }
  const resources = [...changes.values()];
  return resources.some(({ resource }) => resource.kind !== "ontology")
    ? resources.filter(({ resource }) => resource.kind !== "ontology")
    : resources;
}

function versionDefinitions(version: PlatformOntologyVersionRecord, projectId?: string): readonly unknown[] {
  const { definitions, payload, draftKind, publishedVersion } = version.changeSet;
  if (Array.isArray(definitions) && definitions.length) return definitions;
  const definitionPayload = recordValue(payload);
  if (!definitionPayload || (draftKind !== "ontology" && draftKind !== "ontology_object_type")) return [];
  const projection = foundryConfigOntologyDefinitionProjectionOperation({
    draftId: version.workingStateId,
    kind: draftKind,
    title: version.workingStateId,
    createdAt: version.publishedAt,
    createdBy: version.publishedBy,
    updatedAt: version.publishedAt,
    publishedAt: version.publishedAt,
    publishedVersion: textValue(publishedVersion),
    status: "published",
    projectId,
    resourceId: textValue(version.changeSet.resourceId),
    resourceType: textValue(version.changeSet.resourceType),
    payload: definitionPayload,
    notes: []
  });
  return projection?.kind === "ontology-definition.projections.replace" ? projection.definitions : [];
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
