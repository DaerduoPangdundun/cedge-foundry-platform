import {
  PLATFORM_MAP_CHOROPLETH_MAX_REFERENCES,
  PLATFORM_MAP_CHOROPLETH_MAX_REGIONS,
  type PlatformMapChoroplethRegion,
  type PlatformMapChoroplethRequest,
  type PlatformMapChoroplethResponse,
  type PlatformMapChoroplethValueDefinition
} from "#shared/map-choropleth";
import {
  analyzeCalculationExpression,
  evaluateCalculation,
  validateCalculationExpression,
  type CalculationExpression,
  type CalculationPrimitive
} from "#shared";
import type {
  PlatformObjectAggregationRequest,
  PlatformObjectAggregationResponse,
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import type { PlatformObjectPropertyFilterScalar } from "#shared/objects";
import { spatialGeometry, WGS84_SRID } from "#shared/spatial";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";

const CHOROPLETH_AGGREGATION_CONCURRENCY = 4;

export interface PlatformObjectChoroplethDependencies {
  aggregate(
    request: PlatformObjectAggregationRequest,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectAggregationResponse>;
  query(
    request: PlatformObjectQueryRequest,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectQueryResponse>;
}

export class PlatformObjectChoroplethError extends Error {
  readonly status = 400;
}

export async function buildPlatformObjectChoropleth(
  request: PlatformMapChoroplethRequest,
  access: PlatformObjectSetAccessRequest | undefined,
  dependencies: PlatformObjectChoroplethDependencies
): Promise<PlatformMapChoroplethResponse> {
  const limit = boundedRegionLimit(request.limit);
  const valuePlan = choroplethValuePlan(request.value);
  const scope = requestScope(request);
  const aggregations = await mapWithConcurrency(
    valuePlan.aggregations,
    CHOROPLETH_AGGREGATION_CONCURRENCY,
    async (reference) => ({
      id: reference.id,
      response: await dependencies.aggregate({
        objectTypeId: request.factObjectTypeId,
        groupBy: {
          kind: "values",
          propertyId: request.regionPropertyId,
          selection: "exact"
        },
        metric: reference.metric,
        ...(request.factFilterExpression ? { filterExpression: request.factFilterExpression } : {}),
        limit,
        ...scope
      }, access)
    })
  );
  const primary = aggregations[0]?.response;
  if (!primary) {
    throw new PlatformObjectChoroplethError("Choropleth requires at least one aggregation.");
  }
  if (aggregations.some(({ response }) => response.buckets.length > limit)) {
    throw new PlatformObjectChoroplethError(
      `Choropleth exceeds the configured limit of ${limit} regions. Narrow the ObjectSet filter.`
    );
  }
  const buckets = mergeAggregationBuckets(aggregations);
  assertUniqueKeys(buckets.map((bucket) => bucket.key), "fact aggregation");

  if (!buckets.length) {
    return responseFor(request, primary.totalObjects, [], []);
  }

  const regions = await dependencies.query({
    objectTypeId: request.regionObjectTypeId,
    filterExpression: {
      kind: "property",
      propertyId: request.regionIdentityPropertyId,
      operator: "in",
      value: buckets.map((bucket) => bucket.key)
    },
    limit,
    ...scope
  }, access);
  if (regions.page.nextCursor !== null || regions.total > regions.items.length) {
    throw new PlatformObjectChoroplethError(
      `Region identity query exceeded the supported ${limit}-record boundary. Region identities must be unique.`
    );
  }

  const regionByKey = new Map<string, PlatformObjectRecord>();
  for (const record of regions.items) {
    const identity = scalarRegionKey(record.properties[request.regionIdentityPropertyId]);
    const stableKey = regionKeyIdentity(identity);
    if (regionByKey.has(stableKey)) {
      throw new PlatformObjectChoroplethError(
        `Region identity ${String(identity)} resolves to more than one region object.`
      );
    }
    regionByKey.set(stableKey, record);
  }

  const rendered: PlatformMapChoroplethRegion[] = [];
  const unmatched: PlatformObjectPropertyFilterScalar[] = [];
  for (const bucket of buckets) {
    const record = regionByKey.get(regionKeyIdentity(bucket.key));
    if (!record) {
      unmatched.push(bucket.key);
      continue;
    }
    rendered.push({
      key: bucket.key,
      objectCount: bucket.objectCount,
      metricValue: evaluateChoroplethValue(valuePlan, bucket.metricValues, record),
      regionObjectTypeId: record.objectTypeId,
      regionObjectId: record.objectId,
      displayName: record.displayName ?? record.objectId,
      geometry: regionGeometry(record, request)
    });
  }
  return responseFor(request, primary.totalObjects, rendered, unmatched);
}

function responseFor(
  request: PlatformMapChoroplethRequest,
  totalObjects: number,
  regions: PlatformMapChoroplethRegion[],
  unmatchedRegionKeys: PlatformObjectPropertyFilterScalar[]
): PlatformMapChoroplethResponse {
  const metricValues = regions.flatMap((region) =>
    region.metricValue === null ? [] : [region.metricValue]);
  return {
    ok: true,
    kind: "map_choropleth",
    generatedAt: new Date().toISOString(),
    factObjectTypeId: request.factObjectTypeId,
    regionPropertyId: request.regionPropertyId,
    regionObjectTypeId: request.regionObjectTypeId,
    regionIdentityPropertyId: request.regionIdentityPropertyId,
    regionShapeBindingId: request.regionShapeBindingId,
    value: request.value,
    totalObjects,
    metricDomain: metricValues.length
      ? { min: Math.min(...metricValues), max: Math.max(...metricValues) }
      : null,
    regions,
    unmatchedRegionKeys
  };
}

function regionGeometry(
  record: PlatformObjectRecord,
  request: PlatformMapChoroplethRequest
): PlatformMapChoroplethRegion["geometry"] {
  const binding = record.spatial?.shapeBindings?.find(
    (candidate) => candidate.bindingId === request.regionShapeBindingId
  );
  if (!binding) {
    throw new PlatformObjectChoroplethError(
      `Region object ${record.objectId} does not publish shape binding ${request.regionShapeBindingId}.`
    );
  }
  const reference = binding.spatialReference;
  if (
    reference
    && (
      reference.srid !== WGS84_SRID
      || reference.axisOrder && reference.axisOrder !== "longitude_latitude"
    )
  ) {
    throw new PlatformObjectChoroplethError(
      `Region object ${record.objectId} shape binding must publish WGS84 longitude/latitude geometry.`
    );
  }
  const geometry = spatialGeometry(record.properties[binding.propertyId]);
  if (!geometry || geometry.type !== "Polygon" && geometry.type !== "MultiPolygon") {
    throw new PlatformObjectChoroplethError(
      `Region object ${record.objectId} shape binding does not contain polygon geometry.`
    );
  }
  return geometry;
}

function scalarRegionKey(value: unknown): PlatformObjectPropertyFilterScalar {
  if (
    typeof value === "string"
    || typeof value === "boolean"
    || typeof value === "number" && Number.isFinite(value)
  ) return value;
  throw new PlatformObjectChoroplethError(
    "Choropleth region keys must be finite numbers, strings, or booleans."
  );
}

function assertUniqueKeys(
  keys: PlatformObjectPropertyFilterScalar[],
  source: string
): void {
  const identities = new Set<string>();
  for (const key of keys) {
    const identity = regionKeyIdentity(key);
    if (identities.has(identity)) {
      throw new PlatformObjectChoroplethError(`${source} contains duplicate region key ${String(key)}.`);
    }
    identities.add(identity);
  }
}

function regionKeyIdentity(value: PlatformObjectPropertyFilterScalar): string {
  return `${typeof value}:${String(value)}`;
}

function boundedRegionLimit(limit: number | undefined): number {
  if (limit === undefined) return PLATFORM_MAP_CHOROPLETH_MAX_REGIONS;
  if (!Number.isInteger(limit) || limit < 1 || limit > PLATFORM_MAP_CHOROPLETH_MAX_REGIONS) {
    throw new PlatformObjectChoroplethError(
      `Choropleth limit must be an integer between 1 and ${PLATFORM_MAP_CHOROPLETH_MAX_REGIONS}.`
    );
  }
  return limit;
}

function requestScope(request: PlatformMapChoroplethRequest): Pick<
  PlatformObjectQueryRequest,
  "projectId" | "resourceId" | "resourceType" | "scope"
> {
  return {
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    ...(request.scope ? { scope: request.scope } : {})
  };
}

interface ChoroplethValuePlan {
  definition: PlatformMapChoroplethValueDefinition;
  aggregations: Array<{
    id: string;
    metric: PlatformObjectAggregationRequest["metric"];
  }>;
  regionProperties: Array<{ id: string; propertyId: string }>;
  expression: CalculationExpression;
}

interface ChoroplethAggregationBucket {
  key: PlatformObjectPropertyFilterScalar;
  objectCount: number;
  metricValues: Record<string, number | null>;
}

function choroplethValuePlan(
  definition: PlatformMapChoroplethValueDefinition
): ChoroplethValuePlan {
  if (definition.kind === "standard") {
    requireNumericMetric(definition.metric);
    return {
      definition,
      aggregations: [{ id: "value", metric: definition.metric }],
      regionProperties: [],
      expression: { kind: "input", path: "aggregations.value" }
    };
  }
  if (definition.kind !== "expression") {
    throw new PlatformObjectChoroplethError("Choropleth value kind is unsupported.");
  }
  if (
    !Array.isArray(definition.aggregations)
    || !Array.isArray(definition.regionProperties)
    || !definition.aggregations.length
    || definition.aggregations.length + definition.regionProperties.length
      > PLATFORM_MAP_CHOROPLETH_MAX_REFERENCES
  ) {
    throw new PlatformObjectChoroplethError(
      `Choropleth expressions require an aggregation and support at most ${PLATFORM_MAP_CHOROPLETH_MAX_REFERENCES} references.`
    );
  }
  const aggregationIds = uniqueReferenceIds(
    definition.aggregations.map(({ id }) => id),
    "aggregation"
  );
  const regionIds = uniqueReferenceIds(
    definition.regionProperties.map(({ id }) => id),
    "region property"
  );
  definition.aggregations.forEach(({ metric }) => requireNumericMetric(metric));
  const validation = validateCalculationExpression(definition.expression);
  if (!validation.ok) {
    throw new PlatformObjectChoroplethError(
      `Invalid Choropleth expression: ${validation.problems[0]?.message ?? "unknown problem"}`
    );
  }
  const analysis = analyzeCalculationExpression(definition.expression);
  const allowedPaths = new Set([
    ...aggregationIds.map((id) => `aggregations.${id}`),
    ...regionIds.map((id) => `region.${id}`)
  ]);
  const unsupportedPath = analysis.inputPaths.find((path) => !allowedPaths.has(path));
  if (unsupportedPath || !analysis.inputPaths.length) {
    throw new PlatformObjectChoroplethError(
      unsupportedPath
        ? `Choropleth expression input is not declared: ${unsupportedPath}`
        : "Choropleth expression must reference a declared input."
    );
  }
  if (analysis.inferredType !== "number" && analysis.inferredType !== "unknown") {
    throw new PlatformObjectChoroplethError(
      "Choropleth expression must resolve to a numeric value."
    );
  }
  return {
    definition,
    aggregations: definition.aggregations,
    regionProperties: definition.regionProperties,
    expression: definition.expression
  };
}

function mergeAggregationBuckets(
  aggregations: Array<{ id: string; response: PlatformObjectAggregationResponse }>
): ChoroplethAggregationBucket[] {
  const primary = aggregations[0]!;
  const buckets = new Map<string, ChoroplethAggregationBucket>();
  for (const bucket of primary.response.buckets) {
    const key = scalarRegionKey(bucket.key);
    const identity = regionKeyIdentity(key);
    if (buckets.has(identity)) {
      throw new PlatformObjectChoroplethError(
        `fact aggregation contains duplicate region key ${String(key)}.`
      );
    }
    buckets.set(identity, {
      key,
      objectCount: bucket.objectCount,
      metricValues: { [primary.id]: numericMetricValue(bucket.metricValue) }
    });
  }
  for (const aggregation of aggregations.slice(1)) {
    if (aggregation.response.totalObjects !== primary.response.totalObjects) {
      throw new PlatformObjectChoroplethError(
        "Choropleth aggregation references resolved different ObjectSet memberships."
      );
    }
    const seen = new Set<string>();
    for (const bucket of aggregation.response.buckets) {
      const key = scalarRegionKey(bucket.key);
      const identity = regionKeyIdentity(key);
      const target = buckets.get(identity);
      if (!target || target.objectCount !== bucket.objectCount || seen.has(identity)) {
        throw new PlatformObjectChoroplethError(
          "Choropleth aggregation references resolved inconsistent region buckets."
        );
      }
      seen.add(identity);
      target.metricValues[aggregation.id] = numericMetricValue(bucket.metricValue);
    }
    if (seen.size !== buckets.size) {
      throw new PlatformObjectChoroplethError(
        "Choropleth aggregation references resolved inconsistent region buckets."
      );
    }
  }
  return [...buckets.values()];
}

function evaluateChoroplethValue(
  plan: ChoroplethValuePlan,
  aggregations: Record<string, number | null>,
  region: PlatformObjectRecord
): number | null {
  const regionInputs: Record<string, CalculationPrimitive> = Object.create(null);
  for (const reference of plan.regionProperties) {
    regionInputs[reference.id] = calculationPrimitive(
      region.properties[reference.propertyId],
      `region property ${reference.propertyId}`
    );
  }
  const result = evaluateCalculation(plan.expression, {
    aggregations,
    region: regionInputs
  });
  if (!result.ok) {
    const problem = result.problems[0];
    throw new PlatformObjectChoroplethError(
      `Choropleth expression failed for region ${region.objectId}: ${problem?.message ?? "unknown problem"}`
    );
  }
  if (result.value === null) return null;
  if (typeof result.value !== "number" || !Number.isFinite(result.value)) {
    throw new PlatformObjectChoroplethError(
      `Choropleth expression for region ${region.objectId} did not resolve to a finite number.`
    );
  }
  return result.value;
}

function numericMetricValue(value: number | string | null): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new PlatformObjectChoroplethError(
      "Choropleth aggregation metrics must resolve to finite numeric values."
    );
  }
  return value;
}

function calculationPrimitive(value: unknown, source: string): CalculationPrimitive {
  if (
    value === null
    || typeof value === "string"
    || typeof value === "boolean"
    || typeof value === "number" && Number.isFinite(value)
  ) return value;
  throw new PlatformObjectChoroplethError(
    `Choropleth ${source} must be a finite number, string, boolean, or null.`
  );
}

function requireNumericMetric(
  metric: PlatformObjectAggregationRequest["metric"]
): void {
  if (metric.valueType && metric.valueType !== "number") {
    throw new PlatformObjectChoroplethError("Choropleth metrics must use number valueType.");
  }
}

function uniqueReferenceIds(ids: string[], source: string): string[] {
  const identities = new Set<string>();
  for (const id of ids) {
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(id) || identities.has(id)) {
      throw new PlatformObjectChoroplethError(
        `Choropleth ${source} reference ids must be unique safe identifiers.`
      );
    }
    identities.add(id);
  }
  return ids;
}
