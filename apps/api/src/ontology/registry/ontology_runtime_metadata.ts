import type {
  OntologyObjectPipelineStage,
  OntologyObjectRuntimeMetadata,
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import type { PlatformObjectProviderMetadata, PlatformObjectProviderRegistryResponse } from "#shared/objects";
import type { PipelineDeploymentArtifact, PipelineWorkspaceState } from "#shared/pipeline";

const STORAGE_PROVIDER_MODES = new Set<PlatformObjectProviderMetadata["mode"]>([
  "dataset",
  "local_store",
  "derived"
]);

/**
 * Projects provider-registry evidence onto Object Type runtime metadata.
 *
 * The Ontology registry is definition metadata, while the provider registry is
 * the runtime evidence for whether an object can be queried and where its
 * records are materialized. Keep this merge conservative: never invent live
 * pipeline stages or failure states, and preserve an explicit non-unknown
 * status supplied by the ontology definition.
 */
export function ontologyRegistryWithProviderRuntimeMetadata(
  ontology: OntologyRegistryResponse,
  providers: PlatformObjectProviderRegistryResponse
): OntologyRegistryResponse {
  if (!providers.providers.length) return ontology;

  const providersByObjectType = new Map<string, PlatformObjectProviderMetadata[]>();
  for (const provider of providers.providers) {
    const list = providersByObjectType.get(provider.objectTypeId) ?? [];
    list.push(provider);
    providersByObjectType.set(provider.objectTypeId, list);
  }

  let changed = false;
  const objectTypes = ontology.objectTypes.map((objectType) => {
    const evidence = providersByObjectType.get(objectType.id);
    if (!evidence?.length) return objectType;
    // Mirror providers are registered for every type so future mirror records can be
    // decoded. Registration alone says nothing about a type's current backing data.
    const registeredSources = evidence.filter(provider => provider.lineage?.pluginId !== "data-connection-mirror");
    const indexedAt = ontology.objectIndex?.status === "ready"
      && objectType.objectCountStatus === "ready" && (objectType.objectCount ?? 0) > 0
      ? ontology.objectIndex.indexedAt
      : undefined;
    const runtime = registeredSources.length
      ? runtimeMetadataForObjectType(objectType, registeredSources, providers.generatedAt)
      : undefined;
    if (indexedAt && (runtime ?? objectType.runtime)?.recordsPreviewAvailable === undefined) {
      changed = true;
      return {
        ...objectType,
        runtime: mergeRuntimeMetadata(runtime ?? objectType.runtime, { recordsPreviewAvailable: true, observedAt: indexedAt })
      };
    }
    if (!runtime) return objectType;
    changed = true;
    return { ...objectType, runtime };
  });

  return changed ? { ...ontology, objectTypes } : ontology;
}

export interface OntologyPipelineRuntimeEvidence {
  workspace: PipelineWorkspaceState;
  observedAt: string;
}

/**
 * Projects a project resource's persisted Pipeline Builder workspace onto the
 * Object Type that its ontology output declares. A workspace is not enough to
 * claim materialized storage: that claim is made only when a matching
 * deployment artifact is present and the deployment succeeded.
 */
export function ontologyRegistryWithPipelineRuntimeMetadata(
  ontology: OntologyRegistryResponse,
  evidenceByObjectType: ReadonlyMap<string, OntologyPipelineRuntimeEvidence>
): OntologyRegistryResponse {
  if (!evidenceByObjectType.size) return ontology;
  let changed = false;
  const objectTypes = ontology.objectTypes.map((objectType) => {
    const evidence = evidenceByObjectType.get(objectType.id);
    if (!evidence) return objectType;
    const inferred = pipelineRuntimeMetadataForObjectType(objectType, evidence.workspace, evidence.observedAt);
    if (!inferred) return objectType;
    const runtime = mergeRuntimeMetadata(objectType.runtime, inferred);
    if (!runtime) return objectType;
    changed = true;
    return { ...objectType, runtime };
  });
  return changed ? { ...ontology, objectTypes } : ontology;
}

function runtimeMetadataForObjectType(
  objectType: OntologyObjectTypeDefinition,
  providers: PlatformObjectProviderMetadata[],
  observedAt: string
): OntologyObjectRuntimeMetadata | undefined {
  const existing = objectType.runtime ?? {};
  const previewEvidence = providers.some((provider) => provider.mode !== "tool");
  const storageEvidence = providers.some((provider) => STORAGE_PROVIDER_MODES.has(provider.mode));
  const schemaEvidence = providers.some((provider) => (
    provider.primaryKey === objectType.primaryKey
    && provider.displayField === objectType.displayField
    && objectType.properties.length > 0
  ));

  const next: OntologyObjectRuntimeMetadata = {
    ...existing,
    ...(existing.recordsPreviewAvailable === undefined && previewEvidence ? { recordsPreviewAvailable: true } : {}),
    ...(existing.observedAt === undefined ? { observedAt } : {}),
    ...(existing.objectStorageStatus === undefined || existing.objectStorageStatus === "unknown"
      ? storageEvidence ? { objectStorageStatus: "ready" as const } : {}
      : {}),
    ...(existing.schemaStatus === undefined || existing.schemaStatus === "unknown"
      ? schemaEvidence ? { schemaStatus: "ready" as const } : {}
      : {})
  };

  return Object.keys(next).length ? next : undefined;
}

function mergeRuntimeMetadata(
  existing: OntologyObjectRuntimeMetadata | undefined,
  inferred: OntologyObjectRuntimeMetadata
): OntologyObjectRuntimeMetadata {
  const current = existing ?? {};
  const observedAt = latestObservedAt(current.observedAt, inferred.observedAt);
  return {
    ...current,
    ...(current.objectStorageStatus === undefined || current.objectStorageStatus === "unknown"
      ? inferred.objectStorageStatus !== undefined ? { objectStorageStatus: inferred.objectStorageStatus } : {}
      : {}),
    ...(current.schemaStatus === undefined || current.schemaStatus === "unknown"
      ? inferred.schemaStatus !== undefined ? { schemaStatus: inferred.schemaStatus } : {}
      : {}),
    ...(current.pipelineStages?.length ? {} : inferred.pipelineStages ? { pipelineStages: inferred.pipelineStages } : {}),
    ...(current.recordsPreviewAvailable === undefined && inferred.recordsPreviewAvailable !== undefined
      ? { recordsPreviewAvailable: inferred.recordsPreviewAvailable }
      : {}),
    ...(observedAt ? { observedAt } : {})
  };
}

function latestObservedAt(current: string | undefined, inferred: string | undefined): string | undefined {
  if (!current) return inferred;
  if (!inferred) return current;
  const currentTime = Date.parse(current);
  const inferredTime = Date.parse(inferred);
  if (Number.isNaN(currentTime) || Number.isNaN(inferredTime)) return current;
  return inferredTime > currentTime ? inferred : current;
}

function pipelineRuntimeMetadataForObjectType(
  objectType: OntologyObjectTypeDefinition,
  workspace: PipelineWorkspaceState,
  observedAt: string
): OntologyObjectRuntimeMetadata | undefined {
  const output = workspace.localOutputs.find((candidate) => pipelineOutputBindsObjectType(candidate, objectType));
  if (!output) return undefined;

  const deploymentStatus = workspace.deployment?.status ?? workspace.layout.localDeploymentStatus ?? "idle";
  const pipelineStatus = deploymentStatus === "succeeded"
    ? "ready"
    : deploymentStatus === "running"
      ? "running"
      : deploymentStatus === "dirty"
        ? "partial"
        : "not_started";
  const artifact = workspace.deployment?.artifacts?.find((candidate) => candidate.targetId === output.id);
  const successfulArtifact = deploymentStatus === "succeeded" && artifact;
  const schemaReady = successfulArtifact ? pipelineArtifactMatchesObjectType(artifact, objectType) : false;
  const pipelineStages: OntologyObjectPipelineStage[] = [{ id: "pipeline", status: pipelineStatus }];

  return {
    pipelineStages: successfulArtifact
      ? [...pipelineStages, { id: "objectStorageV2", status: "ready" }]
      : pipelineStages,
    ...(successfulArtifact ? {
      objectStorageStatus: "ready" as const,
      recordsPreviewAvailable: true,
      ...(schemaReady ? { schemaStatus: "ready" as const } : {})
    } : {}),
    observedAt
  };
}

function pipelineOutputBindsObjectType(
  output: PipelineWorkspaceState["localOutputs"][number],
  objectType: OntologyObjectTypeDefinition
): boolean {
  if (output.ontologyOutput?.objectTypeId === objectType.id) return true;
  const sourceBlueprint = objectType.sourceBlueprint;
  return sourceBlueprint?.kind === "pipeline_output"
    && typeof sourceBlueprint.outputName === "string"
    && sourceBlueprint.outputName.trim() === output.targetName.trim();
}

function pipelineArtifactMatchesObjectType(
  artifact: PipelineDeploymentArtifact,
  objectType: OntologyObjectTypeDefinition
): boolean {
  const columns = new Set(artifact.columns.map((column) => column.key));
  return columns.has(objectType.primaryKey) && columns.has(objectType.displayField);
}
