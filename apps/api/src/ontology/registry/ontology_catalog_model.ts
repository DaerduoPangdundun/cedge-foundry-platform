import { ontologyDefinitionScope, ontologyResourceBinding, ontologyScopedResourceKey } from "#shared/ontology";
import type {
  LocalizedText,
  OntologyCatalogHealthIssue,
  OntologyCatalogResponse,
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition,
  OntologyProjectScope,
  OntologyRegistryResponse,
  OntologyResourceBinding,
  OntologySourceFieldMapping,
  OntologySourceMappingCatalogContext,
  OntologySourceMappingDefinition
} from "#shared/ontology";
import { ontologySourceMappingTargetResolver } from "./platform_ontology_endpoints.js";

export function buildOntologyCatalogRouteResponse(
  registry: OntologyRegistryResponse,
  draftObjectTypes: OntologyObjectTypeDefinition[] = [],
  draftLinks: OntologyLinkDefinition[] = [],
  sourceMappingScope?: Pick<OntologySourceMappingCatalogContext, "projectId" | "branchId" | "branchReference">
): OntologyCatalogResponse {
  const sourceMappings = canonicalOntologySourceMappings(registry.sourceMappings ?? [], registry.objectTypes);
  const canonicalObjectTypes = canonicalOntologyObjectTypes(registry.objectTypes, objectType => objectType.id);
  const canonicalIds = new Set(canonicalObjectTypes.map((objectType) => objectType.id));
  const linksByScope = new Map<string, Array<{ index: number; link: OntologyLinkDefinition }>>();
  registry.links.forEach((link, index) => {
    const key = ontologyResourceBinding(link).resourceId ? ontologyScopedResourceKey(link) : ontologyScopedResourceKey({ id: link.id });
    const candidates = linksByScope.get(key) ?? [];
    candidates.push({ index, link });
    linksByScope.set(key, candidates);
  });
  const catalogLinkDefinitions = [...linksByScope.values()].map(preferredLinkDefinition);
  const links = catalogLinkDefinitions.filter((link) => canonicalIds.has(link.from) && canonicalIds.has(link.to));
  const healthIssues = ontologyCatalogHealthIssues({
    objectTypes: registry.objectTypes,
    draftObjectTypes,
    links: catalogLinkDefinitions,
    sourceMappings
  });
  return {
    ok: registry.ok && !healthIssues.some((issue) => issue.blocksPublication),
    kind: "ontology_catalog",
    generatedAt: registry.generatedAt,
    baseVersion: registry.version,
    canonicalObjectTypes,
    draftObjectTypes,
    draftLinks,
    sourceMappings,
    ...(sourceMappingScope ? {
      sourceMappingContext: {
        ...sourceMappingScope,
        objectTypes: registry.objectTypes,
        dataSources: registry.dataSources
      }
    } : {}),
    links,
    healthIssues,
    summary: {
      canonicalObjectTypes: canonicalObjectTypes.length,
      draftObjectTypes: draftObjectTypes.length,
      draftLinks: draftLinks.length,
      sourceMappings: sourceMappings.length,
      links: links.length,
      healthIssues: healthIssues.length,
      blockingHealthIssues: healthIssues.filter((issue) => issue.blocksPublication).length
    }
  };
}

/**
 * The registry retains versioned mirror evidence, but the catalog is a view of
 * current resources. A mirror schema change can produce a new definition id
 * for the same physical mapping; exposing every historical fingerprint makes
 * one mapping look like multiple active resources and allows promotion from an
 * obsolete schema. Keep distinct source entities and targets separate, while
 * selecting the newest observed version of the same logical mapping.
 */
export function canonicalOntologySourceMappings(
  sourceMappings: OntologySourceMappingDefinition[],
  objectTypes: OntologyObjectTypeDefinition[] = []
): OntologySourceMappingDefinition[] {
  const resolveTarget = ontologySourceMappingTargetResolver(objectTypes);
  const byLogicalIdentity = new Map<string, Array<{ index: number; mapping: OntologySourceMappingDefinition }>>();
  sourceMappings.forEach((mapping, index) => {
    const target = mapping.promotion?.targetObjectTypeBinding ?? resolveTarget(mapping);
    const identity = ontologySourceMappingLogicalIdentity(mapping, target && ontologyResourceBinding(target));
    const candidates = byLogicalIdentity.get(identity) ?? [];
    candidates.push({ index, mapping });
    byLogicalIdentity.set(identity, candidates);
  });
  return [...byLogicalIdentity.values()]
    .map((candidates) => candidates.slice().sort(compareOntologySourceMappingVersions)[0]!.mapping)
    .sort((left, right) => left.id.localeCompare(right.id));
}

export function withOntologySourceMappings(
  registry: OntologyRegistryResponse,
  explicitSourceMappings: OntologySourceMappingDefinition[] = []
): OntologyRegistryResponse {
  const sourceMappings = dedupeSourceMappings([
    ...(registry.sourceMappings ?? []),
    ...explicitSourceMappings
  ]);
  return {
    ...registry,
    sourceMappings
  };
}

export function ontologySourceMappingFromUnknown(value: unknown): OntologySourceMappingDefinition | undefined {
  if (!isRecord(value)) return undefined;
  const id = stringValue(value.id);
  const sourceId = stringValue(value.sourceId);
  const artifactId = stringValue(value.artifactId);
  const entityId = stringValue(value.entityId);
  const dataSourceId = stringValue(value.dataSourceId);
  const fieldFingerprint = stringValue(value.fieldFingerprint);
  if (!id || !sourceId || !artifactId || !entityId || !dataSourceId || !fieldFingerprint) return undefined;
  const status = sourceMappingStatus(value.status);
  const fields = Array.isArray(value.fields)
    ? value.fields.map(sourceFieldMappingFromUnknown).filter((field): field is OntologySourceFieldMapping => Boolean(field))
    : [];
  return {
    ...(value as unknown as OntologySourceMappingDefinition),
    id,
    label: localizedText(value.label, entityId),
    description: localizedText(value.description, `Physical source mapping for ${entityId}.`),
    sourceId,
    artifactId,
    entityId,
    dataSourceId,
    fieldFingerprint,
    status,
    fields,
    evidence: stringArray(value.evidence)
  };
}


export function ontologyObjectTypesByResource(objectTypes: readonly OntologyObjectTypeDefinition[]): OntologyObjectTypeDefinition[] {
  return canonicalOntologyObjectTypes(objectTypes, ontologyScopedResourceKey);
}

function canonicalOntologyObjectTypes(
  objectTypes: readonly OntologyObjectTypeDefinition[], identity: (objectType: OntologyObjectTypeDefinition) => string
): OntologyObjectTypeDefinition[] {
  const definitions = new Map<string, Array<{ index: number; objectType: OntologyObjectTypeDefinition }>>();
  objectTypes.forEach((objectType, index) => {
    const key = identity(objectType);
    const candidates = definitions.get(key) ?? [];
    candidates.push({ index, objectType });
    definitions.set(key, candidates);
  });
  return [...definitions.values()].map(preferredSemanticDefinition);
}

function preferredSemanticDefinition(
  candidates: Array<{ index: number; objectType: OntologyObjectTypeDefinition }>
): OntologyObjectTypeDefinition {
  return candidates.slice().sort((left, right) =>
    semanticDefinitionRank(right.objectType) - semanticDefinitionRank(left.objectType)
    || right.index - left.index
  )[0]!.objectType;
}

function preferredLinkDefinition(
  candidates: Array<{ index: number; link: OntologyLinkDefinition }>
): OntologyLinkDefinition {
  return candidates.slice().sort((left, right) =>
    ontologyDefinitionScopeRank(right.link) - ontologyDefinitionScopeRank(left.link)
    || Number(right.link.implemented) - Number(left.link.implemented)
    || right.index - left.index
  )[0]!.link;
}

function semanticDefinitionRank(objectType: OntologyObjectTypeDefinition): number {
  return ontologyDefinitionScopeRank(objectType) + (objectType.properties.length ? 2 : 0);
}

function ontologyDefinitionScopeRank(definition: {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  projectBinding?: {
    projectId: string;
    resourceId?: string;
    resourceType?: string;
  };
}): number {
  const binding = definition.projectBinding;
  const projectScoped = Boolean(definition.projectId || binding?.projectId);
  const resourceScoped = Boolean(definition.resourceId || definition.resourceType || binding?.resourceId || binding?.resourceType);
  return (projectScoped ? 20 : 0) + (resourceScoped ? 10 : 0);
}

function ontologySourceMappingLogicalIdentity(mapping: OntologySourceMappingDefinition, targetBinding?: OntologyResourceBinding): string {
  const binding = mapping.projectBinding;
  return [
    binding?.projectId ?? mapping.projectId ?? "global",
    binding?.resourceType ?? mapping.resourceType ?? "",
    binding?.resourceId ?? mapping.resourceId ?? "",
    mapping.sourceInstanceId ?? mapping.sourceId,
    mapping.syncId ?? "",
    mapping.entityId,
    mapping.targetObjectTypeId ?? "",
    targetBinding ? JSON.stringify([targetBinding.resourceType, targetBinding.resourceId]) : ""
  ].join("\u0000");
}

function compareOntologySourceMappingVersions(
  left: { index: number; mapping: OntologySourceMappingDefinition },
  right: { index: number; mapping: OntologySourceMappingDefinition }
): number {
  const observedDelta = ontologySourceMappingObservedAt(right.mapping) - ontologySourceMappingObservedAt(left.mapping);
  if (observedDelta) return observedDelta;
  const statusDelta = ontologySourceMappingStatusRank(right.mapping.status) - ontologySourceMappingStatusRank(left.mapping.status);
  if (statusDelta) return statusDelta;
  return right.index - left.index;
}

function ontologySourceMappingObservedAt(mapping: OntologySourceMappingDefinition): number {
  const observedAt = mapping.observedAt ? Date.parse(mapping.observedAt) : Number.NaN;
  return Number.isFinite(observedAt) ? observedAt : Number.NEGATIVE_INFINITY;
}

function ontologySourceMappingStatusRank(status: OntologySourceMappingDefinition["status"]): number {
  switch (status) {
    case "active":
      return 8;
    case "mapped":
      return 7;
    case "ready":
      return 6;
    case "in_review":
      return 5;
    case "review_required":
      return 4;
    case "stale":
      return 3;
    case "unmapped":
      return 2;
    case "rejected":
      return 1;
  }
}

function ontologyCatalogHealthIssues({
  objectTypes,
  draftObjectTypes,
  links,
  sourceMappings
}: {
  objectTypes: OntologyObjectTypeDefinition[];
  draftObjectTypes: OntologyObjectTypeDefinition[];
  links: OntologyLinkDefinition[];
  sourceMappings: OntologySourceMappingDefinition[];
}): OntologyCatalogHealthIssue[] {
  const issues: OntologyCatalogHealthIssue[] = [];
  const definitionsByScope = new Map<string, { objectType: OntologyObjectTypeDefinition; count: number }>();
  for (const objectType of objectTypes) {
    const key = ontologyScopedResourceKey(objectType);
    const entry = definitionsByScope.get(key);
    if (entry) entry.count += 1;
    else definitionsByScope.set(key, { objectType, count: 1 });
  }
  for (const { objectType, count } of definitionsByScope.values()) {
    if (count > 1) {
      issues.push(issue(
        "duplicate_semantic_id",
        objectType,
        "object_type",
        "error",
        `${count} object definitions share the same ID within one definition scope.`,
        [scopedResourceIdentity(objectType)]
      ));
    }
  }
  for (const objectType of objectTypes) {
    const propertyIds = new Set(objectType.properties.map(property => property.id));
    if (!objectType.primaryKey?.trim()) {
      issues.push(issue("missing_primary_key", objectType, "object_type", "error", "Primary key is not configured."));
    } else if (propertyIds.size && !propertyIds.has(objectType.primaryKey)) {
      issues.push(issue("missing_primary_key", objectType, "object_type", "error", "The configured primary key property is missing.", [objectType.primaryKey]));
    }
    if (!objectType.displayField?.trim()) {
      issues.push(issue("missing_display_field", objectType, "object_type", "error", "Title property is not configured."));
    } else if (propertyIds.size && !propertyIds.has(objectType.displayField)) {
      issues.push(issue("missing_display_field", objectType, "object_type", "error", "The configured title property is missing.", [objectType.displayField]));
    }
    if (!objectType.properties.length) {
      issues.push(issue("missing_properties", objectType, "object_type", "error", "Object type has no properties."));
    }
  }
  const knownObjectTypeIds = new Set([
    ...objectTypes.map((objectType) => objectType.id),
    ...draftObjectTypes.map((objectType) => objectType.id)
  ]);
  for (const link of links) {
    const missing = [link.from, link.to].filter((id) => !knownObjectTypeIds.has(id));
    if (missing.length) {
      issues.push(issue(
        "orphan_link_endpoint",
        link,
        "link_type",
        "error",
        `Link references missing object type endpoints: ${missing.join(", ")}.`,
        missing
      ));
    }
  }
  for (const mapping of sourceMappings) {
    if (mapping.status === "stale" && mapping.promotion?.state === "superseded") continue;
    if (mapping.status === "review_required" || mapping.mirrorGovernance?.reviewState === "schema_changed_review_recommended") {
      issues.push(issue(
        "source_schema_change",
        mapping,
        "source_mapping",
        "warning",
        "The backing source schema changed and its mapping requires review before promotion.",
        mapping.evidence,
        false
      ));
    }
  }
  return issues;
}

function issue(
  code: OntologyCatalogHealthIssue["code"],
  definition: OntologyProjectScope & { id: string },
  resourceKind: OntologyCatalogHealthIssue["resourceKind"],
  severity: OntologyCatalogHealthIssue["severity"],
  detail: string,
  evidence: string[] = [],
  blocksPublication = severity === "error"
): OntologyCatalogHealthIssue {
  return {
    code, resourceId: definition.id, resourceKind, severity, detail, blocksPublication, evidence,
    ...(resourceKind === "object_type" || resourceKind === "link_type" ? { resourceScope: ontologyDefinitionScope(definition) } : {})
  };
}

function dedupeSourceMappings(mappings: OntologySourceMappingDefinition[]): OntologySourceMappingDefinition[] {
  const byId = new Map<string, OntologySourceMappingDefinition>();
  for (const mapping of mappings) byId.set(mapping.id, mapping);
  return [...byId.values()].sort((left, right) => left.id.localeCompare(right.id));
}

function sourceFieldMappingFromUnknown(value: unknown): OntologySourceFieldMapping | undefined {
  if (!isRecord(value)) return undefined;
  const sourceField = stringValue(value.sourceField);
  if (!sourceField) return undefined;
  return {
    sourceField,
    ...(stringValue(value.sourceType) ? { sourceType: stringValue(value.sourceType) } : {}),
    ...(stringValue(value.targetPropertyId) ? { targetPropertyId: stringValue(value.targetPropertyId) } : {}),
    ...(typeof value.nullable === "boolean" ? { nullable: value.nullable } : {}),
    ...(value.description ? { description: localizedText(value.description, "") } : {})
  };
}

function scopedResourceIdentity(objectType: OntologyObjectTypeDefinition): string {
  const scope = ontologyDefinitionScope(objectType);
  return [
    scope.projectId ?? "global",
    scope.resourceType ?? "",
    scope.resourceId ?? "",
    objectType.id
  ].join(":");
}

function sourceMappingStatus(value: unknown): OntologySourceMappingDefinition["status"] {
  return value === "mapped" || value === "review_required" || value === "ready" || value === "in_review"
    || value === "active" || value === "rejected" || value === "stale"
    ? value
    : "unmapped";
}

function localizedText(value: unknown, fallback: string): LocalizedText {
  if (typeof value === "string" && value.trim()) return value;
  if (isRecord(value) && typeof value.default === "string" && value.default.trim()) {
    return value as unknown as LocalizedText;
  }
  return fallback;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim())
    : [];
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
