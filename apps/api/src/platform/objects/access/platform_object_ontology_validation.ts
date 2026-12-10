import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  PlatformObjectOntologyValidationIssue,
  PlatformObjectOntologyValidationResult,
  PlatformObjectProviderRegistryResponse,
  PlatformObjectRecord
} from "../../../core/runtime/platform_runtime_services.js";
import { ontologyObjectTypeMatchesEndpoint } from "../../../ontology/registry/platform_ontology_endpoints.js";

const DATA_CONNECTION_MIRROR_DATA_SOURCE_ID = "data-connection:mirror";
const DATA_CONNECTION_MIRROR_DATA_SOURCE_PREFIX = `${DATA_CONNECTION_MIRROR_DATA_SOURCE_ID}:`;
const DATA_CONNECTION_MIRROR_PROVIDER_PREFIX = "data-connection.mirror.";

export function validatePlatformObjectRecordsAgainstOntology(
  records: PlatformObjectRecord[],
  ontology: OntologyRegistryResponse,
  providerRegistry?: PlatformObjectProviderRegistryResponse
): PlatformObjectOntologyValidationResult {
  const objectTypesById = definitionsById(ontology.objectTypes);
  const linksById = definitionsById(ontology.links);
  const dataSourcesById = new Map(ontology.dataSources.map((source) => [source.id, source]));
  const recordsByObjectId = records.reduce((index, record) => {
    const matches = index.get(record.objectId) ?? [];
    matches.push(record);
    index.set(record.objectId, matches);
    return index;
  }, new Map<string, PlatformObjectRecord[]>());
  const issues: PlatformObjectOntologyValidationIssue[] = [];
  const emitted = new Set<string>();

  const addIssue = (issue: PlatformObjectOntologyValidationIssue) => {
    const key = `${issue.severity}:${issue.field}:${issue.value}:${issue.recordId ?? ""}:${issue.message}`;
    if (!emitted.has(key)) {
      emitted.add(key);
      issues.push(issue);
    }
  };

  for (const record of records) {
    const recordId = `${record.objectTypeId}:${record.objectId}`;
    const dataSourceId = record.source?.dataSourceId;
    const objectType = definitionForDataSource(objectTypesById.get(record.objectTypeId), dataSourceId);
    if (!objectType) {
      addIssue({
        severity: "error",
        field: "objectTypes",
        value: record.objectTypeId,
        recordId,
        message: `Object record references unknown ontology object type: ${record.objectTypeId}`
      });
    }

    const mirrorDataSource = isDataConnectionMirrorDataSourceId(dataSourceId);
    if (dataSourceId && !dataSourcesById.has(dataSourceId) && !mirrorDataSource) {
      addIssue({
        severity: "error",
        field: "dataSources",
        value: dataSourceId,
        recordId,
        message: `Object record ${recordId} references unknown ontology data source: ${dataSourceId}`
      });
    } else if (dataSourceId && objectType && !objectType.dataSources.includes(dataSourceId) && !mirrorDataSource) {
      addIssue({
        severity: "warning",
        field: "dataSources",
        value: dataSourceId,
        recordId,
        message: `Object record ${recordId} uses data source ${dataSourceId}, but object type ${objectType.id} does not declare it.`
      });
    }

    for (const [linkTypeId, targetObjectIds] of Object.entries(record.links ?? {})) {
      const link = definitionForDataSource(linksById.get(linkTypeId), dataSourceId);
      if (!link) {
        addIssue({
          severity: "error",
          field: "links",
          value: linkTypeId,
          recordId,
          message: `Object record ${recordId} references unknown ontology link: ${linkTypeId}`
        });
        continue;
      }
      if (objectType && !ontologyObjectTypeMatchesEndpoint(objectType, link.from)) {
        addIssue({
          severity: "error",
          field: "links",
          value: linkTypeId,
          recordId,
          message: `Object record ${recordId} uses link ${linkTypeId}, but ontology declares from=${link.from}.`
        });
      }
      for (const targetObjectId of unique(targetObjectIds)) {
        const targets = recordsByObjectId.get(targetObjectId) ?? [];
        if (targets.length && !targets.some((target) => {
          const targetObjectType = definitionForDataSource(
            objectTypesById.get(target.objectTypeId),
            target.source?.dataSourceId
          );
          return targetObjectType ? ontologyObjectTypeMatchesEndpoint(targetObjectType, link.to) : target.objectTypeId === link.to;
        })) {
          addIssue({
            severity: "error",
            field: "links",
            value: linkTypeId,
            recordId,
            message: `Object record ${recordId} links to ${targets.map((target) => `${target.objectTypeId}:${target.objectId}`).join(", ")}, but ontology link ${linkTypeId} declares to=${link.to}.`
          });
        }
      }
    }
  }

  for (const issue of validateObjectProviderRegistryAgainstOntology(providerRegistry, ontology)) {
    addIssue(issue);
  }

  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.filter((issue) => issue.severity === "warning").length;
  return {
    ok: errors === 0,
    generatedAt: new Date().toISOString(),
    summary: {
      providers: providerRegistry?.providers.length ?? 0,
      records: records.length,
      objectTypes: new Set(records.map((record) => record.objectTypeId)).size,
      links: records.reduce((sum, record) => sum + Object.values(record.links ?? {}).reduce((linkSum, targets) => linkSum + targets.length, 0), 0),
      errors,
      warnings
    },
    issues
  };
}

function validateObjectProviderRegistryAgainstOntology(
  providerRegistry: PlatformObjectProviderRegistryResponse | undefined,
  ontology: OntologyRegistryResponse
): PlatformObjectOntologyValidationIssue[] {
  if (!providerRegistry) return [];
  const objectTypesById = definitionsById(ontology.objectTypes);
  const linksById = definitionsById(ontology.links);
  const dataSourcesById = new Map(ontology.dataSources.map((source) => [source.id, source]));
  const issues: PlatformObjectOntologyValidationIssue[] = [];
  const providerIds = new Set<string>();

  for (const provider of providerRegistry.providers) {
    const recordId = `provider:${provider.id || "unknown"}`;
    if (!provider.id.trim()) {
      issues.push({
        severity: "error",
        field: "providers",
        value: provider.id,
        recordId,
        message: "Object provider id must not be empty."
      });
    } else if (providerIds.has(provider.id)) {
      issues.push({
        severity: "error",
        field: "providers",
        value: provider.id,
        recordId,
        message: `Duplicate object provider id: ${provider.id}`
      });
    }
    providerIds.add(provider.id);

    const mirrorProvider = isDataConnectionMirrorProvider(provider);
    const objectType = definitionForDataSource(objectTypesById.get(provider.objectTypeId), provider.dataSourceId);
    if (!objectType) {
      issues.push({
        severity: "error",
        field: "objectTypes",
        value: provider.objectTypeId,
        recordId,
        message: `Object provider ${provider.id} declares unknown ontology object type: ${provider.objectTypeId}`
      });
    }

    const mirrorDataSource = isDataConnectionMirrorDataSourceId(provider.dataSourceId);
    if (!dataSourcesById.has(provider.dataSourceId) && !mirrorDataSource) {
      issues.push({
        severity: "error",
        field: "dataSources",
        value: provider.dataSourceId,
        recordId,
        message: `Object provider ${provider.id} declares unknown ontology data source: ${provider.dataSourceId}`
      });
    } else if (objectType && !objectType.dataSources.includes(provider.dataSourceId) && !mirrorDataSource) {
      issues.push({
        severity: "warning",
        field: "dataSources",
        value: provider.dataSourceId,
        recordId,
        message: `Object provider ${provider.id} uses data source ${provider.dataSourceId}, but object type ${objectType.id} does not declare it.`
      });
    }

    if (objectType && !mirrorProvider && provider.primaryKey !== objectType.primaryKey) {
      issues.push({
        severity: "error",
        field: "properties",
        value: provider.primaryKey,
        recordId,
        message: `Object provider ${provider.id} primaryKey=${provider.primaryKey}, but ontology object type ${objectType.id} primaryKey=${objectType.primaryKey}.`
      });
    }
    if (objectType && !mirrorProvider && provider.displayField !== objectType.displayField) {
      issues.push({
        severity: "error",
        field: "properties",
        value: provider.displayField,
        recordId,
        message: `Object provider ${provider.id} displayField=${provider.displayField}, but ontology object type ${objectType.id} displayField=${objectType.displayField}.`
      });
    }
    if (objectType && !mirrorProvider && !hasOntologyProperty(objectType, provider.primaryKey)) {
      issues.push({
        severity: "error",
        field: "properties",
        value: provider.primaryKey,
        recordId,
        message: `Object provider ${provider.id} primaryKey field is not declared as an ontology property: ${provider.primaryKey}`
      });
    }
    if (objectType && !mirrorProvider && !hasOntologyProperty(objectType, provider.displayField)) {
      issues.push({
        severity: "error",
        field: "properties",
        value: provider.displayField,
        recordId,
        message: `Object provider ${provider.id} displayField is not declared as an ontology property: ${provider.displayField}`
      });
    }

    for (const duplicate of duplicateStrings(provider.links.map((link) => link.linkTypeId))) {
      issues.push({
        severity: "warning",
        field: "links",
        value: duplicate,
        recordId,
        message: `Object provider ${provider.id} declares duplicate link resolver: ${duplicate}`
      });
    }
    for (const linkMetadata of provider.links) {
      const link = definitionForDataSource(linksById.get(linkMetadata.linkTypeId), provider.dataSourceId);
      if (!link) {
        issues.push({
          severity: "error",
          field: "links",
          value: linkMetadata.linkTypeId,
          recordId,
          message: `Object provider ${provider.id} declares unknown ontology link: ${linkMetadata.linkTypeId}`
        });
        continue;
      }
      if (objectType && !ontologyObjectTypeMatchesEndpoint(objectType, link.from)) {
        issues.push({
          severity: "error",
          field: "links",
          value: linkMetadata.linkTypeId,
          recordId,
          message: `Object provider ${provider.id} declares link ${linkMetadata.linkTypeId}, but ontology declares from=${link.from}.`
        });
      }
      if (provider.dataSourceId && !mirrorDataSource && !link.dataSources.includes(provider.dataSourceId)) {
        issues.push({
          severity: "warning",
          field: "dataSources",
          value: provider.dataSourceId,
          recordId,
          message: `Object provider ${provider.id} resolves link ${linkMetadata.linkTypeId} from data source ${provider.dataSourceId}, but the ontology link does not declare that source.`
        });
      }
    }
  }
  return issues;
}

function hasOntologyProperty(
  objectType: OntologyRegistryResponse["objectTypes"][number],
  propertyId: string
): boolean {
  return objectType.properties.some((property) => property.id === propertyId || property.sourceField === propertyId);
}

function definitionsById<T extends { id: string }>(definitions: T[]): Map<string, T[]> {
  const index = new Map<string, T[]>();
  for (const definition of definitions) {
    const matches = index.get(definition.id) ?? [];
    matches.push(definition);
    index.set(definition.id, matches);
  }
  return index;
}

function definitionForDataSource<T extends { dataSources: string[] }>(
  definitions: T[] | undefined,
  dataSourceId: string | undefined
): T | undefined {
  if (!definitions?.length) return undefined;
  return definitions.find((definition) => Boolean(dataSourceId && definition.dataSources.includes(dataSourceId)))
    ?? definitions[0];
}

function isDataConnectionMirrorDataSourceId(value: string | undefined): boolean {
  return value === DATA_CONNECTION_MIRROR_DATA_SOURCE_ID
    || Boolean(value?.startsWith(DATA_CONNECTION_MIRROR_DATA_SOURCE_PREFIX));
}

function isDataConnectionMirrorProvider(provider: PlatformObjectProviderRegistryResponse["providers"][number]): boolean {
  return provider.id.startsWith(DATA_CONNECTION_MIRROR_PROVIDER_PREFIX)
    && isDataConnectionMirrorDataSourceId(provider.dataSourceId);
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function duplicateStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values.filter(Boolean)) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return Array.from(duplicates);
}
