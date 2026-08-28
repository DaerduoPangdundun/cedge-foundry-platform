import type {
  OntologyDataSourceDefinition,
  OntologyCodeRepositoryDefinition,
  OntologyGroupDefinition,
  OntologyInterfaceDefinition,
  OntologyLinkDefinition,
  OntologyMirrorGovernanceMetadata,
  OntologyObjectTypeDefinition,
  OntologyOverlayRefreshResult,
  OntologyPropertyDefinition,
  OntologyQueryPattern,
  OntologyRegistryResponse,
  OntologySharedPropertyDefinition,
  OntologySourceMappingDefinition,
  OntologyValueTypeDefinition
} from "#shared/ontology";
import type { PlatformDatasetKernelMetadata } from "#shared/platform-dataset-kernel";
import type { FoundryConfigDraftRecord } from "../../platform/foundry-config/foundry_config_types.js";
import { foundryConfigDraftsFromOntologyDefinitionProjections } from "../../platform/foundry-config/foundry_config_ontology_projection.js";
import { listPublishedFoundryConfigOntologyDrafts } from "../../platform/foundry-config/foundry_config_draft_store.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  persistenceNamespace
} from "../../core/persistence/platform_persistence_helpers.js";
import {
  type PlatformStorageOptions
} from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  applyPlatformOntologyPromotionDraft,
  createPlatformOntologyPromotionPromoted,
  validateOntologyDefinitions,
  type PlatformOntologyDefinitions,
  type PlatformOntologyPromotionValidationIssue
} from "../promotion/platform_ontology_promotion_validation.js";
import { withDerivedOntologyResources } from "../registry/ontology_resource_derivation.js";
import {
  ontologySourceMappingFromUnknown,
  withOntologySourceMappings
} from "../registry/ontology_catalog_model.js";

export type PlatformOntologyOverlayRefreshResult = OntologyOverlayRefreshResult;

export interface PlatformOntologyOverlayStore {
  refresh(): Promise<PlatformOntologyOverlayRefreshResult>;
  apply(registry: OntologyRegistryResponse): OntologyRegistryResponse;
  snapshot(): PlatformOntologyOverlayRefreshResult;
}

const FOUNDRY_CONFIG_AREA = "foundry-config";
const CONFIGURATION_REQUIRED_WARNING =
  "Ontology configuration is required before runtime object types are available.";

function configPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function isOntologyOverlayDraft(record: FoundryConfigDraftRecord): boolean {
  return record.status === "published" && (record.kind === "ontology_object_type" || record.kind === "ontology");
}

function sortPublishedOverlays(records: FoundryConfigDraftRecord[]): FoundryConfigDraftRecord[] {
  return [...records].sort(comparePublishedOverlayRecords);
}

function comparePublishedOverlayRecords(left: FoundryConfigDraftRecord, right: FoundryConfigDraftRecord): number {
  return (left.publishedAt ?? left.updatedAt).localeCompare(right.publishedAt ?? right.updatedAt)
    || left.draftId.localeCompare(right.draftId)
    || (left.publishedVersion ?? "").localeCompare(right.publishedVersion ?? "");
}

async function loadPublishedOntologyOverlays(
  _appRoot: string,
  storage: PlatformStorageOptions,
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): Promise<FoundryConfigDraftRecord[]> {
  if (!persistence) {
    throw new Error("PostgreSQL persistence is required for Foundry Config ontology overlays");
  }
  const projections = await persistence.ontologyDefinitions?.listPublished(
    configPersistenceNamespace(storage),
    2000,
    tenant
  );
  if (projections?.length) {
    return sortPublishedOverlays(foundryConfigDraftsFromOntologyDefinitionProjections(projections));
  }
  return sortPublishedOverlays(
    (await listPublishedFoundryConfigOntologyDrafts(_appRoot, storage, persistence, tenant))
      .filter(isOntologyOverlayDraft)
  );
}

export function createFoundryConfigOntologyOverlayStore(
  appRoot: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenant: PlatformTenantScope = {}
): PlatformOntologyOverlayStore {
  let overlays: FoundryConfigDraftRecord[] = [];
  let lastRefresh: PlatformOntologyOverlayRefreshResult = {
    ok: true,
    generatedAt: new Date().toISOString(),
    overlays: 0,
    errors: [],
    warnings: []
  };

  return {
    async refresh() {
      const generatedAt = new Date().toISOString();
      try {
        overlays = await loadPublishedOntologyOverlays(appRoot, storage, persistence, tenant);
        const latest = overlays.at(-1);
        lastRefresh = {
          ok: true,
          generatedAt,
          overlays: overlays.length,
          errors: [],
          warnings: [],
          ...(latest?.publishedAt ? { latestPublishedAt: latest.publishedAt } : {}),
          ...(latest?.publishedVersion ? { latestPublishedVersion: latest.publishedVersion } : {})
        };
      } catch (error) {
        lastRefresh = {
          ok: false,
          generatedAt,
          overlays: overlays.length,
          errors: [`Failed to load published ontology overlays: ${error instanceof Error ? error.message : String(error)}`],
          warnings: []
        };
      }
      return lastRefresh;
    },
    apply(registry) {
      return applyPublishedOntologyOverlays(registry, overlays, overlayRoot(appRoot, storage, persistence), lastRefresh);
    },
    snapshot() {
      return lastRefresh;
    }
  };
}

export function applyPublishedOntologyOverlays(
  registry: OntologyRegistryResponse,
  overlays: FoundryConfigDraftRecord[],
  root: string,
  refresh: PlatformOntologyOverlayRefreshResult
): OntologyRegistryResponse {
  if (!overlays.length && refresh.ok) {
    return registry;
  }

  const definitions: PlatformOntologyDefinitions = {
    objectTypes: registry.objectTypes.map(cloneObjectType),
    links: registry.links.map(cloneLink),
    dataSources: registry.dataSources.map(cloneDataSource),
    queryPatterns: registry.queryPatterns.map(cloneQueryPattern),
    sharedProperties: (registry.sharedProperties ?? []).map(cloneSharedProperty),
    groups: (registry.groups ?? []).map(cloneGroup),
    interfaces: (registry.interfaces ?? []).map(cloneInterface),
    valueTypes: (registry.valueTypes ?? []).map(cloneValueType),
    ontologyCodeRepositories: (registry.ontologyCodeRepositories ?? []).map(cloneOntologyCodeRepository)
  };
  const promotionIssues: PlatformOntologyPromotionValidationIssue[] = refresh.errors.map((message) => ({
    severity: "error",
    field: "governance",
    value: "foundry-config",
    message
  }));
  const promoted = createPlatformOntologyPromotionPromoted();

  for (const overlay of overlays) {
    applyPlatformOntologyPromotionDraft(definitions, {
      draftId: overlay.draftId,
      kind: overlay.kind,
      payload: overlay.payload
    }, promoted, promotionIssues);
  }
  const activeValidationIssues: PlatformOntologyPromotionValidationIssue[] = [];
  validateOntologyDefinitions(definitions, activeValidationIssues, new Set([
    ...promoted.objectTypeIds,
    ...promoted.linkIds,
    ...promoted.dataSourceIds,
    ...promoted.queryPatternIds,
    ...promoted.sharedPropertyIds,
    ...promoted.groupIds,
    ...promoted.interfaceIds,
    ...promoted.valueTypeIds,
    ...promoted.ontologyCodeRepositoryIds
  ]));

  const overlayErrors = uniqueStrings(
    [...promotionIssues, ...activeValidationIssues]
      .filter((issue) => issue.severity === "error")
      .map((issue) => issue.message)
  );
  const overlayWarnings = uniqueStrings([
    ...refresh.warnings,
    ...activeValidationIssues
      .filter((issue) => issue.severity === "warning")
      .map((issue) => issue.message)
  ]);
  const active = overlays.length > 0;
  const baseValidationErrors = registry.configuration.validation.errors ?? [];
  const baseValidationWarnings = registry.configuration.validation.warnings ?? [];
  const baseWarnings = active && registry.configuration.mode === "configuration_required"
    ? baseValidationWarnings.filter((warning) =>
      warning !== CONFIGURATION_REQUIRED_WARNING
    )
    : baseValidationWarnings;
  const validationErrors = uniqueStrings([
    ...baseValidationErrors,
    ...overlayErrors
  ]);
  const validationWarnings = uniqueStrings([
    ...baseWarnings,
    ...overlayWarnings
  ]);
  const latest = overlays.at(-1);
  const versionSuffix = latest?.publishedVersion ? `+foundry-config:${latest.publishedVersion}` : "+foundry-config";

  return withDerivedOntologyResources(withOntologySourceMappings({
    ...registry,
    ok: registry.ok && validationErrors.length === 0,
    generatedAt: new Date().toISOString(),
    version: active ? `${registry.version}${versionSuffix}` : registry.version,
    summary: {
      nodeTypes: definitions.objectTypes.length,
      linkTypes: definitions.links.length,
      dataSources: definitions.dataSources.length,
      queryPatterns: definitions.queryPatterns.length,
      implementedLinks: definitions.links.filter((item) => item.implemented).length,
      sharedProperties: definitions.sharedProperties.length,
      groups: definitions.groups.length,
      interfaces: definitions.interfaces.length,
      valueTypes: definitions.valueTypes.length,
      ontologyCodeRepositories: definitions.ontologyCodeRepositories.length,
      sampleNodes: registry.summary.sampleNodes
    },
    objectTypes: definitions.objectTypes,
    links: definitions.links,
    dataSources: definitions.dataSources,
    queryPatterns: definitions.queryPatterns,
    sharedProperties: definitions.sharedProperties,
    groups: definitions.groups,
    interfaces: definitions.interfaces,
    valueTypes: definitions.valueTypes,
    ontologyCodeRepositories: definitions.ontologyCodeRepositories,
    configuration: {
      ...registry.configuration,
      configured: registry.configuration.configured || active,
      mode: registry.configuration.configured || active ? "configured_overlay" : registry.configuration.mode,
      files: [
        ...registry.configuration.files,
        ...(!refresh.ok ? [{
          path: root,
          loaded: false,
          error: refresh.errors[0]
        }] : []),
        ...overlays.map((overlay) => ({
          path: `foundry-config://published/${overlay.draftId}/${overlay.publishedVersion ?? "unknown"}`,
          loaded: true,
          bytes: Buffer.byteLength(JSON.stringify(overlay.payload), "utf8")
        }))
      ],
      validation: {
        ok: validationErrors.length === 0,
        errors: validationErrors,
        warnings: validationWarnings
      },
      review: registry.configuration.review ?? latestReview(overlays)
    },
    governance: {
      ...registry.governance,
      configurable: true,
      versionedDefinitions: registry.governance.versionedDefinitions || active,
      approvalRequiredForChanges: true,
      notes: uniqueStrings([
        ...registry.governance.notes,
        ...(active ? ["Published Foundry Config ontology overlays are loaded into the active registry."] : [])
      ])
    },
    gaps: uniqueStrings([
      ...(active ? filterBackendConfigMessages(registry.gaps) : registry.gaps),
      ...overlayErrors.map((message) => `Published ontology overlay validation error: ${message}`)
    ]),
    nextActions: uniqueStrings(active
      ? [
          ...filterBackendConfigMessages(registry.nextActions),
          "Keep Foundry Config review history as the promoted ontology source between environments."
        ]
      : registry.nextActions)
  }, sourceMappingsFromOverlays(overlays)));
}

// Branch working states use the same governed promotion semantics as published
// overlays, but are applied only to the selected branch response. Keep a
// separate name at the call site so branch reads cannot be mistaken for main
// publication state.
export const applyOntologyDraftOverlays = applyPublishedOntologyOverlays;

function sourceMappingsFromOverlays(overlays: FoundryConfigDraftRecord[]): OntologySourceMappingDefinition[] {
  return overlays.flatMap((overlay) => {
    const candidates = Array.isArray(overlay.payload.sourceMappings) ? overlay.payload.sourceMappings : [];
    return candidates
      .map(ontologySourceMappingFromUnknown)
      .filter((mapping): mapping is OntologySourceMappingDefinition => Boolean(mapping));
  });
}

function overlayRoot(
  _appRoot: string,
  storage: PlatformStorageOptions,
  _persistence?: PlatformPersistenceService
): string {
  return `postgres://${configPersistenceNamespace(storage)}/${FOUNDRY_CONFIG_AREA}/published`;
}

function latestReview(overlays: FoundryConfigDraftRecord[]): OntologyRegistryResponse["configuration"]["review"] | undefined {
  const latest = overlays.at(-1);
  if (!latest) return undefined;
  return {
    owner: latest.createdBy,
    approvedBy: latest.publishedBy,
    approvedAt: latest.publishedAt,
    changeTicket: latest.review?.changeTicket,
    notes: latest.review?.notes
  };
}

function filterBackendConfigMessages(values: string[]): string[] {
  return values.filter((value) =>
    !value.includes("Ontology backend config is not loaded") &&
    !value.includes(".platform/ontology/registry.json") &&
    !value.includes("ontology backend config")
  );
}

function cloneProperty(property: OntologyPropertyDefinition): OntologyPropertyDefinition {
  return {
    ...property,
    ...(property.enumValues ? { enumValues: [...property.enumValues] } : {})
  };
}

function cloneObjectType(objectType: OntologyObjectTypeDefinition): OntologyObjectTypeDefinition {
  return {
    ...objectType,
    dataSources: [...objectType.dataSources],
    properties: objectType.properties.map(cloneProperty),
    ...(objectType.timeSeriesProperties ? {
      timeSeriesProperties: objectType.timeSeriesProperties.map((property) => ({ ...property }))
    } : {}),
    ...(objectType.panelObjectView ? {
      panelObjectView: {
        ...objectType.panelObjectView,
        ...(typeof objectType.panelObjectView.title === "object"
          ? { title: { ...objectType.panelObjectView.title } }
          : {}),
        sections: objectType.panelObjectView.sections.map((section) => ({
          ...section,
          ...(typeof section.title === "object" ? { title: { ...section.title } } : {}),
          propertyIds: [...section.propertyIds]
        }))
      }
    } : {}),
    ...(objectType.searchAround ? {
      searchAround: {
        ...objectType.searchAround,
        ...(objectType.searchAround.incomingLinkTypeIdsToMerge ? {
          incomingLinkTypeIdsToMerge: [...objectType.searchAround.incomingLinkTypeIdsToMerge]
        } : {}),
        ...(objectType.searchAround.outgoingLinkTypeIdsToMerge ? {
          outgoingLinkTypeIdsToMerge: [...objectType.searchAround.outgoingLinkTypeIdsToMerge]
        } : {})
      }
    } : {}),
    tools: [...objectType.tools],
    ...(objectType.spatial ? {
      spatial: {
        pointBindings: objectType.spatial.pointBindings.map((binding) => ({
          ...binding,
          ...(binding.spatialReference ? { spatialReference: { ...binding.spatialReference } } : {})
        })),
        ...(objectType.spatial.trackBindings ? {
          trackBindings: objectType.spatial.trackBindings.map((binding) => ({
            ...binding,
            ...(binding.spatialReference ? { spatialReference: { ...binding.spatialReference } } : {})
          }))
        } : {}),
        ...(objectType.spatial.shapeBindings ? {
          shapeBindings: objectType.spatial.shapeBindings.map((binding) => ({
            ...binding,
            ...(binding.spatialReference ? { spatialReference: { ...binding.spatialReference } } : {})
          }))
        } : {}),
        ...(objectType.spatial.h3Bindings ? {
          h3Bindings: objectType.spatial.h3Bindings.map((binding) => ({ ...binding }))
        } : {}),
        ...(objectType.spatial.radiusPropertyId
          ? { radiusPropertyId: objectType.spatial.radiusPropertyId }
          : {})
      }
    } : {}),
    ...(objectType.coordinateTransforms ? {
      coordinateTransforms: objectType.coordinateTransforms.map((transform) => ({
        ...transform,
        source: { ...transform.source },
        target: { ...transform.target }
      }))
    } : {}),
    ...(objectType.sampleIds ? { sampleIds: [...objectType.sampleIds] } : {}),
    ...(objectType.kernel ? { kernel: cloneOntologyKernel(objectType.kernel) } : {})
  };
}

function cloneLink(link: OntologyLinkDefinition): OntologyLinkDefinition {
  return {
    ...link,
    dataSources: [...link.dataSources],
    resolverTools: [...link.resolverTools],
    ...(link.fromSide ? { fromSide: { ...link.fromSide } } : {}),
    ...(link.toSide ? { toSide: { ...link.toSide } } : {}),
    ...(link.typeClasses ? { typeClasses: [...link.typeClasses] } : {}),
    ...(link.kernel ? { kernel: cloneOntologyKernel(link.kernel) } : {})
  };
}

function cloneDataSource(dataSource: OntologyDataSourceDefinition): OntologyDataSourceDefinition {
  return {
    ...dataSource,
    evidence: [...dataSource.evidence],
    ...(dataSource.mirrorGovernance ? { mirrorGovernance: cloneMirrorGovernance(dataSource.mirrorGovernance) } : {}),
    ...(dataSource.kernel ? { kernel: cloneOntologyKernel(dataSource.kernel) } : {})
  };
}

function cloneQueryPattern(pattern: OntologyQueryPattern): OntologyQueryPattern {
  return {
    ...pattern,
    startTypes: [...pattern.startTypes],
    traverses: [...pattern.traverses],
    tools: [...pattern.tools],
    scenarioIds: [...pattern.scenarioIds],
    ...(pattern.kernel ? { kernel: cloneOntologyKernel(pattern.kernel) } : {})
  };
}

function cloneOntologyKernel(metadata: PlatformDatasetKernelMetadata): PlatformDatasetKernelMetadata {
  return {
    ...metadata,
    ...(metadata.activeView ? {
      activeView: {
        ...metadata.activeView,
        dataset: { ...metadata.activeView.dataset }
      }
    } : {}),
    ...(metadata.lineage ? {
      lineage: {
        upstream: metadata.lineage.upstream.map((ref) => ({ ...ref })),
        downstream: metadata.lineage.downstream.map((ref) => ({ ...ref })),
        evidence: [...metadata.lineage.evidence]
      }
    } : {}),
    ...(metadata.schemaGovernance ? {
      schemaGovernance: {
        ...metadata.schemaGovernance,
        evidence: [...metadata.schemaGovernance.evidence]
      }
    } : {}),
    ...(metadata.mirror ? {
      mirror: cloneKernelMirror(metadata.mirror)
    } : {})
  };
}

function cloneKernelMirror(
  metadata: NonNullable<PlatformDatasetKernelMetadata["mirror"]>
): NonNullable<PlatformDatasetKernelMetadata["mirror"]> {
  return {
    ...metadata,
    health: {
      ...metadata.health,
      reasons: [...metadata.health.reasons]
    },
    mirrors: { ...metadata.mirrors },
    checkpoints: { ...metadata.checkpoints },
    schemaGovernance: { ...metadata.schemaGovernance }
  };
}

function cloneMirrorGovernance(metadata: OntologyMirrorGovernanceMetadata): OntologyMirrorGovernanceMetadata {
  return {
    ...metadata,
    artifactIds: [...metadata.artifactIds],
    ...(metadata.schemaChange ? {
      schemaChange: {
        ...metadata.schemaChange,
        addedFields: [...metadata.schemaChange.addedFields],
        removedFields: [...metadata.schemaChange.removedFields],
        changedFields: [...metadata.schemaChange.changedFields]
      }
    } : {}),
    evidence: [...metadata.evidence]
  };
}

function cloneSharedProperty(property: OntologySharedPropertyDefinition): OntologySharedPropertyDefinition {
  return {
    ...property,
    ...(property.aliases ? { aliases: [...property.aliases] } : {}),
    objectTypeIds: [...property.objectTypeIds],
    propertyIds: [...property.propertyIds],
    ...(property.metadataFields ? { metadataFields: [...property.metadataFields] } : {}),
    ...(property.renderHints ? { renderHints: [...property.renderHints] } : {}),
    ...(property.typeClasses ? { typeClasses: [...property.typeClasses] } : {})
  };
}

function cloneGroup(group: OntologyGroupDefinition): OntologyGroupDefinition {
  return {
    ...group,
    objectTypeIds: [...group.objectTypeIds]
  };
}

function cloneInterface(item: OntologyInterfaceDefinition): OntologyInterfaceDefinition {
  return {
    ...item,
    propertyIds: [...item.propertyIds],
    ...(item.propertyRequirements ? {
      propertyRequirements: item.propertyRequirements.map((property) => ({
        ...property,
        ...(property.typeClasses ? { typeClasses: [...property.typeClasses] } : {}),
        ...(property.renderHints ? { renderHints: [...property.renderHints] } : {})
      }))
    } : {}),
    ...(item.linkTypeConstraints ? {
      linkTypeConstraints: item.linkTypeConstraints.map((constraint) => ({
        ...constraint,
        fulfilledByLinkTypeIds: [...constraint.fulfilledByLinkTypeIds]
      }))
    } : {}),
    ...(item.actionTypeConstraints ? {
      actionTypeConstraints: item.actionTypeConstraints.map((constraint) => ({
        ...constraint,
        parameterConstraints: constraint.parameterConstraints.map((parameter) => ({ ...parameter })),
        fulfilledByActionTypeIds: [...constraint.fulfilledByActionTypeIds]
      }))
    } : {}),
    ...(item.implementations ? {
      implementations: item.implementations.map((implementation) => ({
        ...implementation,
        propertyMappings: implementation.propertyMappings.map((mapping) => ({ ...mapping })),
        linkTypeMappings: implementation.linkTypeMappings.map((mapping) => ({ ...mapping })),
        actionTypeMappings: implementation.actionTypeMappings.map((mapping) => ({
          ...mapping,
          parameterMappings: mapping.parameterMappings.map((parameter) => ({ ...parameter }))
        }))
      }))
    } : {}),
    ...(item.extendsInterfaceIds ? { extendsInterfaceIds: [...item.extendsInterfaceIds] } : {}),
    actionTypeIds: [...item.actionTypeIds],
    implementedBy: [...item.implementedBy]
  };
}

function cloneValueType(valueType: OntologyValueTypeDefinition): OntologyValueTypeDefinition {
  return {
    ...valueType,
    constraints: [...valueType.constraints],
    ...(valueType.constraintDefinitions ? { constraintDefinitions: valueType.constraintDefinitions.map((constraint) => ({ ...constraint })) } : {}),
    usedByProperties: [...valueType.usedByProperties]
  };
}

function cloneOntologyCodeRepository(repository: OntologyCodeRepositoryDefinition): OntologyCodeRepositoryDefinition {
  return {
    ...repository,
    filePaths: [...repository.filePaths],
    ...(repository.ontologyImports ? {
      ontologyImports: {
        objectTypeIds: [...repository.ontologyImports.objectTypeIds],
        linkTypeIds: [...repository.ontologyImports.linkTypeIds],
        interfaceIds: [...repository.ontologyImports.interfaceIds]
      }
    } : {})
  };
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter((value) => value.trim()).map((value) => value.trim())));
}
