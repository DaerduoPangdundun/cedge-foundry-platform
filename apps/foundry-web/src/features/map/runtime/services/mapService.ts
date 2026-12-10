import type {
  PlatformObjectAggregationRequest,
  PlatformObjectAggregationResponse,
  PlatformObjectFilterExpression,
  PlatformObjectLinkAggregationRequest,
  PlatformObjectLinkAggregationResponse,
  PlatformObjectLinkTraversalResponse,
  PlatformObjectRecord,
  PlatformObjectTraversalDirection
} from "#shared/objects";
import type {
  PlatformMapObjectTileProviderRequest,
  PlatformMapObjectTileProviderResponse
} from "#shared/map-object-tiles";
import type {
  PlatformMapChoroplethRequest,
  PlatformMapChoroplethResponse
} from "#shared/map-choropleth";
import { apiGet, apiPost } from "../../../../shared/api";
import { withProjectIdQuery } from "../../../../shared/project-query";
import type { OntologyCatalogResponse } from "../../../../shared/types";
import {
  mapObjectIdentityFromRid,
  runMapSearchAroundFunction,
  type MapSearchAroundFunctionCandidate,
  type MapSearchAroundFunctionResults,
  type MapSearchAroundScalarValues,
  type MapSearchAroundObjectIdentity
} from "../../model/templates/mapSearchAroundFunction";
import type {
  MapTemplateInstantiationLoaders
} from "../../model/templates/mapTemplateInstantiation";
import {
  loadMapLogicFunction,
  runMapLogicFunction
} from "./mapFunctionService";
import {
  loadMapObjectRecord,
  type MapProjectScope
} from "./mapObjectRecordService";
import { loadMapSavedObjectSetPage, withMapReadRetry } from "./mapResourceService";
import { measureMapPerformance } from "./mapPerformance";
import { mapMapRuntimeQueries } from "./mapRuntimeQueryScheduler";

export function createMapObjectTileProvider(
  request: PlatformMapObjectTileProviderRequest,
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<PlatformMapObjectTileProviderResponse> {
  const params = new URLSearchParams();
  if (scope.projectId) params.set("projectId", scope.projectId);
  return apiPost<PlatformMapObjectTileProviderResponse>(
    `/api/object-tiles/providers${params.size ? `?${params.toString()}` : ""}`,
    {
      ...request,
      query: {
        ...request.query,
        ...(scope.projectId ? { projectId: scope.projectId } : {})
      }
    },
    { signal }
  );
}

export async function loadMapOntologyCatalog(
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<OntologyCatalogResponse> {
  signal?.throwIfAborted();
  if (!scope.projectId) {
    return {
      ok: true,
      kind: "ontology_catalog",
      generatedAt: new Date().toISOString(),
      baseVersion: "",
      canonicalObjectTypes: [],
      draftObjectTypes: [],
      draftLinks: [],
      sourceMappings: [],
      links: [],
      healthIssues: [],
      summary: {
        canonicalObjectTypes: 0,
        draftObjectTypes: 0,
        draftLinks: 0,
        sourceMappings: 0,
        links: 0,
        healthIssues: 0,
        blockingHealthIssues: 0
      }
    };
  }
  const catalogPath = withProjectIdQuery("/api/ontology/catalog?projectDefinitionsOnly=true", scope.projectId);
  return withMapReadRetry(
    () => measureMapPerformance(
      "catalog",
      { operation: "ontology_catalog" },
      () => apiGet<OntologyCatalogResponse>(
        catalogPath,
        { signal }
      ),
      (catalog) => ({
        canonicalObjectTypes: catalog.canonicalObjectTypes.length,
        draftObjectTypes: catalog.draftObjectTypes.length
      })
    ),
    signal
  );
}

export function aggregateMapObjects(
  request: PlatformObjectAggregationRequest,
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<PlatformObjectAggregationResponse> {
  const params = new URLSearchParams();
  if (scope.projectId) params.set("projectId", scope.projectId);
  return apiPost<PlatformObjectAggregationResponse>(
    `/api/objects/aggregate${params.size ? `?${params.toString()}` : ""}`,
    {
      ...request,
      ...(scope.projectId ? { projectId: scope.projectId } : {})
    },
    { signal }
  );
}

const mapObjectLinkAggregationBatchSize = 10_000;

export async function aggregateMapObjectLinks(
  request: PlatformObjectLinkAggregationRequest,
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<PlatformObjectLinkAggregationResponse> {
  const objectIdBatches = chunkMapObjectIds(
    request.objectIds,
    mapObjectLinkAggregationBatchSize
  );
  if (objectIdBatches.length <= 1) {
    return postMapObjectLinkAggregation(request, scope, signal);
  }
  const responses = await mapMapRuntimeQueries(
    objectIdBatches,
    (objectIds) => postMapObjectLinkAggregation({ ...request, objectIds }, scope, signal)
  );
  const first = responses[0]!;
  return {
    ...first,
    generatedAt: responses.reduce(
      (latest, response) => response.generatedAt > latest
        ? response.generatedAt
        : latest,
      first.generatedAt
    ),
    sourceObjectCount: responses.reduce(
      (total, response) => total + response.sourceObjectCount,
      0
    ),
    totalLinkedObjects: responses.reduce(
      (total, response) => total + response.totalLinkedObjects,
      0
    ),
    groups: responses.flatMap((response) => response.groups)
  };
}

function postMapObjectLinkAggregation(
  request: PlatformObjectLinkAggregationRequest,
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<PlatformObjectLinkAggregationResponse> {
  const params = new URLSearchParams();
  if (scope.projectId) params.set("projectId", scope.projectId);
  return apiPost<PlatformObjectLinkAggregationResponse>(
    `/api/object-links/aggregate${params.size ? `?${params.toString()}` : ""}`,
    {
      ...request,
      ...(scope.projectId ? { projectId: scope.projectId } : {})
    },
    { signal }
  );
}

function chunkMapObjectIds(
  objectIds: readonly string[],
  size: number
): string[][] {
  const batches: string[][] = [];
  for (let start = 0; start < objectIds.length; start += size) {
    batches.push(objectIds.slice(start, start + size));
  }
  return batches;
}

export function loadMapChoropleth(
  request: PlatformMapChoroplethRequest,
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<PlatformMapChoroplethResponse> {
  const params = new URLSearchParams();
  if (scope.projectId) params.set("projectId", scope.projectId);
  return apiPost<PlatformMapChoroplethResponse>(
    `/api/objects/choropleth${params.size ? `?${params.toString()}` : ""}`,
    {
      ...request,
      ...(scope.projectId ? { projectId: scope.projectId } : {})
    },
    { signal }
  );
}

export async function loadMapNumericPropertyDomain(
  objectTypeId: string,
  propertyId: string,
  scope: MapProjectScope,
  filterExpression?: PlatformObjectFilterExpression,
  signal?: AbortSignal
): Promise<readonly [number, number] | null> {
  const domain = await loadMapPropertyDomain(
    objectTypeId,
    propertyId,
    scope,
    undefined,
    filterExpression,
    signal
  );
  if (!domain || typeof domain[0] !== "number" || typeof domain[1] !== "number") {
    return null;
  }
  return domain[0] === domain[1]
    ? [domain[0], domain[0] + 1]
    : [domain[0], domain[1]];
}

export async function loadMapCategoricalPropertyCounts(
  objectTypeId: string,
  propertyId: string,
  scope: MapProjectScope,
  filterExpression?: PlatformObjectFilterExpression,
  signal?: AbortSignal
): Promise<Readonly<Record<string, number>>> {
  const response = await aggregateMapObjects({
    objectTypeId,
    groupBy: {
      kind: "values",
      propertyId,
      selection: "exact"
    },
    metric: { operation: "count" },
    ...(filterExpression ? { filterExpression } : {}),
    limit: 10_000
  }, scope, signal);
  const counts: Record<string, number> = Object.create(null);
  for (const bucket of response.buckets) {
    if (
      typeof bucket.key !== "string"
      && typeof bucket.key !== "number"
      && typeof bucket.key !== "boolean"
    ) continue;
    const key = String(bucket.key);
    if (!key || !Number.isSafeInteger(bucket.objectCount) || bucket.objectCount < 0) {
      continue;
    }
    counts[key] = (counts[key] ?? 0) + bucket.objectCount;
  }
  return counts;
}

export async function loadMapTemporalPropertyDomain(
  objectTypeId: string,
  propertyId: string,
  valueType: "date" | "timestamp",
  scope: MapProjectScope,
  filterExpression?: PlatformObjectFilterExpression,
  signal?: AbortSignal
): Promise<readonly [string, string] | null> {
  const domain = await loadMapPropertyDomain(
    objectTypeId,
    propertyId,
    scope,
    valueType,
    filterExpression,
    signal
  );
  return domain && typeof domain[0] === "string" && typeof domain[1] === "string"
    ? [domain[0], domain[1]]
    : null;
}

async function loadMapPropertyDomain(
  objectTypeId: string,
  propertyId: string,
  scope: MapProjectScope,
  valueType: "date" | "timestamp" | undefined,
  filterExpression?: PlatformObjectFilterExpression,
  signal?: AbortSignal
): Promise<readonly [number | string, number | string] | null> {
  const request = (operation: "min" | "max") => aggregateMapObjects({
    objectTypeId,
    metric: {
      operation,
      propertyId,
      ...(valueType ? { valueType } : {})
    },
    ...(filterExpression ? { filterExpression } : {})
  }, scope, signal);
  const [minimum, maximum] = await Promise.all([request("min"), request("max")]);
  if (
    minimum.objectTypeId !== objectTypeId
    || maximum.objectTypeId !== objectTypeId
    || minimum.metric.propertyId !== propertyId
    || maximum.metric.propertyId !== propertyId
    || (typeof minimum.value !== "number" && typeof minimum.value !== "string")
    || (typeof maximum.value !== "number" && typeof maximum.value !== "string")
    || typeof minimum.value !== typeof maximum.value
    || (typeof minimum.value === "number" && !Number.isFinite(minimum.value))
    || (typeof maximum.value === "number" && !Number.isFinite(maximum.value))
  ) {
    return null;
  }
  return [minimum.value, maximum.value];
}

export async function resolveMapObjectRids(
  objectRids: readonly string[],
  objectTypeIds: readonly string[],
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<MapSearchAroundObjectIdentity[]> {
  return (await resolveMapObjectRidRecords(
    objectRids,
    objectTypeIds,
    scope,
    signal
  )).identities;
}

export async function resolveMapObjectRidRecords(
  objectRids: readonly string[],
  objectTypeIds: readonly string[],
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<{
  identities: MapSearchAroundObjectIdentity[];
  records: PlatformObjectRecord[];
}> {
  const pending = [...new Set(objectRids.map((rid) => rid.trim()).filter(Boolean))];
  if (pending.length > 5_000) {
    throw new Error("Map Search Around functions are limited to 5,000 objects");
  }
  const candidateObjectTypeIds = [...new Set(
    objectTypeIds.map((objectTypeId) => objectTypeId.trim()).filter(Boolean)
  )];
  const resolved: MapSearchAroundObjectIdentity[] = [];
  const records: PlatformObjectRecord[] = [];
  let index = 0;
  async function worker() {
    while (index < pending.length) {
      const rid = pending[index++]!;
      const canonical = mapObjectIdentityFromRid(rid);
      const candidates = canonical
        ? [canonical]
        : candidateObjectTypeIds.map((objectTypeId) => ({
            rid,
            objectTypeId,
            objectId: rid
          }));
      for (const candidate of candidates) {
        try {
          const response = await loadMapObjectRecord(
            candidate.objectTypeId,
            candidate.objectId,
            scope,
            signal
          );
          if (
            response.record.objectTypeId === candidate.objectTypeId
            && response.record.objectId === candidate.objectId
          ) {
            resolved.push(candidate);
            records.push(response.record);
            break;
          }
        } catch {
          if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        }
      }
    }
  }
  await Promise.all(Array.from(
    { length: Math.min(8, pending.length) },
    () => worker()
  ));
  return { identities: resolved, records };
}

export function runMapSearchAroundCandidate(
  candidate: MapSearchAroundFunctionCandidate,
  sourceObjectIds: readonly string[],
  scalarValues: MapSearchAroundScalarValues,
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<MapSearchAroundFunctionResults> {
  return runMapSearchAroundFunction(
    candidate,
    sourceObjectIds,
    scalarValues,
    (request, runSignal) => runMapLogicFunction(request, scope, runSignal),
    signal
  );
}

export function mapTemplateInstantiationLoaders(
  projectId: string,
  objectTypeIds: readonly string[]
): MapTemplateInstantiationLoaders {
  const scope = { projectId };
  return {
    loadLinkedObjects: (request, signal) => loadMapLinkedObjects(request, scope, signal),
    loadSavedObjectSetPage: (objectSetRid, cursor, signal) =>
      loadMapSavedObjectSetPage(projectId, objectSetRid, cursor, signal),
    loadFunction: (functionId, signal) => loadMapLogicFunction(functionId, scope, signal),
    resolveObjectRids: (objectRids, signal) =>
      resolveMapObjectRids(objectRids, objectTypeIds, scope, signal),
    runFunction: (request, signal) => runMapLogicFunction(request, scope, signal)
  };
}

export function loadMapLinkedObjects(
  {
    objectTypeId,
    objectId,
    linkTypeId,
    direction,
    includeDrafts = false,
    limit = 100
  }: {
    objectTypeId: string;
    objectId: string;
    linkTypeId: string;
    direction: PlatformObjectTraversalDirection;
    includeDrafts?: boolean;
    limit?: number;
  },
  scope: MapProjectScope,
  signal?: AbortSignal
): Promise<PlatformObjectLinkTraversalResponse> {
  const params = new URLSearchParams({
    direction,
    limit: String(limit)
  });
  if (includeDrafts) params.set("includeDrafts", "true");
  return apiGet<PlatformObjectLinkTraversalResponse>(
    withProjectIdQuery(
      `/api/objects/${encodeURIComponent(objectTypeId)}/${encodeURIComponent(objectId)}/links/${encodeURIComponent(linkTypeId)}?${params.toString()}`,
      scope.projectId
    ),
    { signal }
  );
}
