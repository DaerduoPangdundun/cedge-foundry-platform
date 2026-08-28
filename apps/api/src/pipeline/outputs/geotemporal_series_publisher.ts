import type {
  PipelineDeploymentArtifact,
  PipelineGeotemporalSeriesSyncOutputDefinition,
  PipelineGeotemporalSeriesSyncOutputPublication,
  PipelineOutputRuntimeCapabilities,
  PipelineProjectBinding
} from "#shared/pipeline";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import {
  iteratePipelineGeotemporalSeriesOutputs,
  validatePipelineGeotemporalSeriesOutputs
} from "./geotemporal_series_output.js";

type PublisherError = Error & { status?: number };
const SYNC_RESOURCE_TYPE = "geotemporal-series-sync";
const MAP_LAYER_RESOURCE_TYPE = "runtime-map-layer";
const SYNC_OWNER_KEY = "pipelineGeotemporalSeriesOwner";
const LAYER_OWNER_KEY = "pipelineGeotemporalMapLayerOwner";

function publisherError(message: string, status = 422): PublisherError {
  const error = new Error(message) as PublisherError;
  error.status = status;
  return error;
}

async function optionalResource(
  projects: PlatformProjectService,
  binding: PipelineProjectBinding,
  resourceId: string,
  actor: string,
  accessOptions: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceRecord | null> {
  if (!projects.getResource) throw publisherError("geotemporal persistence requires project resource lookup service", 503);
  try {
    return (await projects.getResource(binding.projectId, resourceId, { ...accessOptions, actor })).resource;
  } catch (error) {
    if (typeof error === "object" && error && "status" in error && Number((error as { status?: unknown }).status) === 404) return null;
    throw error;
  }
}

function assertOwner(
  resource: PlatformProjectResourceRecord | null,
  resourceType: string,
  ownershipKey: string,
  owner: string
): void {
  if (resource && (resource.resourceType !== resourceType || resource.metadata?.[ownershipKey] !== owner)) {
    throw publisherError(`geotemporal resource ${resource.resourceId} is owned by another resource`, 409);
  }
}

function stableSecurity(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return JSON.stringify({ markings: [] });
  const candidate = value as { policyId?: unknown; markings?: unknown };
  const policyId = typeof candidate.policyId === "string" && candidate.policyId.trim() ? candidate.policyId.trim() : undefined;
  const markings = Array.isArray(candidate.markings)
    ? [...new Set(candidate.markings.filter((marking): marking is string => typeof marking === "string" && Boolean(marking.trim())).map((marking) => marking.trim()))].sort()
    : [];
  return JSON.stringify({ ...(policyId ? { policyId } : {}), markings });
}

function assertStableSecurity(resource: PlatformProjectResourceRecord | null, security: unknown): void {
  if (resource && stableSecurity(resource.metadata?.security) !== stableSecurity(security)) {
    throw publisherError(`geotemporal resource ${resource.resourceId} security markings changed; publish a new sync instead`, 409);
  }
}

export async function publishPipelineGeotemporalSeriesOutputs(input: {
  accessOptions?: PlatformProjectAccessOptions;
  actor: string;
  artifacts: PipelineDeploymentArtifact[];
  binding: PipelineProjectBinding;
  branchName: string;
  capabilities: PipelineOutputRuntimeCapabilities;
  definitions: PipelineGeotemporalSeriesSyncOutputDefinition[];
  projects: PlatformProjectService;
}): Promise<PipelineGeotemporalSeriesSyncOutputPublication[]> {
  validatePipelineGeotemporalSeriesOutputs(
    input.binding,
    input.definitions,
    input.artifacts,
    input.capabilities
  );
  const prepared = iteratePipelineGeotemporalSeriesOutputs(
    input.binding,
    input.definitions,
    input.artifacts,
    input.capabilities
  );
  if (input.branchName !== "main") {
    return Array.from(prepared, (item) => ({
      syncId: item.definition.syncId,
      datasetResourceId: item.datasetResourceId,
      mapLayerResourceId: mapLayerResourceId(item.definition.syncId),
      status: "branchPreview" as const,
      contractDigest: item.contractDigest,
      seriesCount: item.seriesCount,
      pointCount: item.featureCollection.features.length,
      rejectedPointCount: 0
    }));
  }
  const accessOptions = input.accessOptions ?? {};
  const publications: PipelineGeotemporalSeriesSyncOutputPublication[] = [];
  for (const item of prepared) {
    const owner = `${input.binding.resourceId}:${item.definition.sourceOutputId}`;
    const layerId = mapLayerResourceId(item.definition.syncId);
    const [existingSync, existingLayer] = await Promise.all([
      optionalResource(input.projects, input.binding, item.definition.syncId, input.actor, accessOptions),
      optionalResource(input.projects, input.binding, layerId, input.actor, accessOptions)
    ]);
    assertOwner(existingSync, SYNC_RESOURCE_TYPE, SYNC_OWNER_KEY, owner);
    assertOwner(existingLayer, MAP_LAYER_RESOURCE_TYPE, LAYER_OWNER_KEY, owner);
    assertStableSecurity(existingSync, item.security);
    assertStableSecurity(existingLayer, item.security);
    const content = Buffer.from(JSON.stringify(item.featureCollection), "utf8");
    const fileName = `${item.definition.syncId}.geojson`;
    const file = {
      fileName,
      mimeType: "application/geo+json",
      sizeBytes: content.byteLength,
      contentBase64: content.toString("base64")
    };
    const builtAt = new Date().toISOString();
    const syncMetadata = {
      [SYNC_OWNER_KEY]: owner,
      security: item.security,
      pipelineResourceId: input.binding.resourceId,
      sourceOutputId: item.definition.sourceOutputId,
      sourceDatasetResourceId: item.datasetResourceId,
      mapping: {
        seriesId: item.definition.seriesIdColumnKey,
        timestamp: item.definition.timestampColumnKey,
        position: item.definition.positionColumnKey,
        ...(item.definition.altitudeColumnKey ? { altitude: item.definition.altitudeColumnKey } : {}),
        ...(item.definition.timestampUnit ? { timestampUnit: item.definition.timestampUnit } : {})
      },
      livePropertyColumnKeys: item.definition.livePropertyColumnKeys ?? [],
      staticPropertyColumnKeys: item.definition.staticPropertyColumnKeys ?? [],
      ...(item.definition.ttlSeconds ? { ttlSeconds: item.definition.ttlSeconds } : {}),
      ...(item.definition.observationType ? { observationType: item.definition.observationType } : {}),
      ...(item.definition.sourceSystem ? { sourceSystem: item.definition.sourceSystem } : {}),
      ...(item.definition.namespace ? { namespace: item.definition.namespace } : {}),
      contractDigest: item.contractDigest,
      seriesCount: item.seriesCount,
      pointCount: item.featureCollection.features.length,
      validationEvidence: { rejectedPointCount: 0, validatedAt: builtAt },
      builtAt
    };
    let persistedFiles;
    if (!existingSync) {
      const created = await input.projects.createResource(input.binding.projectId, {
        ...accessOptions,
        resourceId: item.definition.syncId,
        name: item.definition.title,
        kind: "file",
        resourceType: SYNC_RESOURCE_TYPE,
        icon: "globe-network",
        status: "active",
        section: "datasetPreview",
        tags: ["geotemporal-series", "pipeline-output"],
        metadata: syncMetadata,
        fileCount: 1,
        fileNames: [fileName],
        files: [file],
        actor: input.actor
      });
      persistedFiles = created.resource.files;
    } else {
      if (!input.projects.replaceResourceFiles || !input.projects.getResource) throw publisherError("geotemporal series refresh service is unavailable", 503);
      const replaced = await input.projects.replaceResourceFiles(input.binding.projectId, item.definition.syncId, {
        ...accessOptions,
        actor: input.actor,
        expectedUpdatedAt: existingSync.updatedAt,
        files: [file]
      });
      persistedFiles = replaced.items;
      const refreshed = await input.projects.getResource(input.binding.projectId, item.definition.syncId, { ...accessOptions, actor: input.actor });
      await input.projects.updateResource(input.binding.projectId, item.definition.syncId, {
        ...accessOptions,
        actor: input.actor,
        expectedUpdatedAt: refreshed.resource.updatedAt,
        name: item.definition.title,
        status: "active",
        metadata: syncMetadata,
        tags: ["geotemporal-series", "pipeline-output"]
      });
    }
    const persistedFile = persistedFiles?.find((candidate) => candidate.fileName === fileName);
    if (!persistedFile) throw publisherError(`geotemporal series ${item.definition.syncId} GeoJSON file was not persisted`, 503);
    const layerFields = {
      name: `${item.definition.title} Map layer`,
      kind: "workspace" as const,
      resourceType: MAP_LAYER_RESOURCE_TYPE,
      icon: "layers",
      status: "active" as const,
      section: "map",
      tags: ["map-layer", "geotemporal-series", "pipeline-output"],
      metadata: {
        [LAYER_OWNER_KEY]: owner,
        security: item.security,
        geotemporalSyncId: item.definition.syncId,
        mapLayer: {
          schemaVersion: 1,
          source: {
            type: "geojson",
            data: `/api/pipeline/geotemporal-series/${encodeURIComponent(item.definition.syncId)}/query?projectId=${encodeURIComponent(input.binding.projectId)}&resourceId=${encodeURIComponent(input.binding.resourceId)}&resourceType=data-pipeline&latest=true&limit=50000&format=geojson`
          },
          displays: [{ id: "observations", type: "circle", color: "#238551", radius: 5, opacity: 0.85, minZoom: 0, maxZoom: 24 }]
        }
      }
    };
    if (!existingLayer) {
      await input.projects.createResource(input.binding.projectId, { ...accessOptions, ...layerFields, resourceId: layerId, actor: input.actor });
    } else {
      await input.projects.updateResource(input.binding.projectId, layerId, { ...accessOptions, ...layerFields, expectedUpdatedAt: existingLayer.updatedAt, actor: input.actor });
    }
    publications.push({
      syncId: item.definition.syncId,
      datasetResourceId: item.datasetResourceId,
      mapLayerResourceId: layerId,
      status: "built",
      contractDigest: item.contractDigest,
      seriesCount: item.seriesCount,
      pointCount: item.featureCollection.features.length,
      rejectedPointCount: 0,
      builtAt
    });
  }
  return publications;
}

function mapLayerResourceId(syncId: string): string {
  return `${syncId}.map-layer`;
}
