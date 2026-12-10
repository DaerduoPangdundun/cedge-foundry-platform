import type {
  PlatformObjectLinkTraversalRequest,
  PlatformObjectQueryRequest,
  PlatformObjectSetAccessMode,
  PlatformObjectSetPolicySaveRequest,
  PlatformObjectSetPolicyStatus,
  PlatformObjectSetSaveRequest,
  PlatformSavedObjectSetDeleteRequest,
  PlatformSavedObjectSetReadOptions,
  PlatformObjectTraversalDirection
} from "../../../core/runtime/platform_runtime_services.js";
import type {
  PlatformObjectAggregationRequest,
  PlatformObjectAggregationGroupBy,
  PlatformObjectAggregationMetric,
  PlatformObjectHistoryReadOptions,
  PlatformObjectFilterExpression,
  PlatformObjectSetIndexRebuildPreflightReadOptions,
  PlatformObjectSetHistoryFrameReadOptions,
  PlatformObjectProviderRegistryResponse,
  PlatformObjectSetDerivation,
  PlatformObjectQueryScope
} from "#shared/objects";
import {
  parsePlatformObjectSearch,
  validatePlatformObjectFilterExpression,
  validatePlatformObjectPropertyFilters
} from "#shared/objects";
import { spatialBounds } from "#shared/spatial";
import {
  analyzeCalculationExpression,
  validateCalculationExpression,
  type CalculationExpression
} from "#shared";
import {
  PLATFORM_MAP_CHOROPLETH_MAX_REFERENCES,
  PLATFORM_MAP_CHOROPLETH_MAX_REGIONS,
  type PlatformMapChoroplethRequest,
  type PlatformMapChoroplethValueDefinition
} from "#shared/map-choropleth";
import {
  decodePlatformObjectIndexHistoryCursor,
  decodePlatformObjectSetMemberCursor
} from "../index/platform_object_index_persistence.js";

export class ObjectRouteError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const DEFAULT_OBJECT_LIMIT = 25;
const MAX_OBJECT_LIMIT = 100;
const MAX_OBJECT_SET_MEMBER_LIMIT = 1000;
export const MAX_OBJECT_RECORD_PAGE_LIMIT = 2000;

export function objectQueryRouteRequest(url: URL): PlatformObjectQueryRequest {
  assertNoObjectIdsOffset(url.searchParams);
  const query = validatedObjectQuery(textParam(url.searchParams.get("q")));
  return {
    objectTypeId: textParam(url.searchParams.get("objectTypeId")),
    ...(query ? { query } : {}),
    limit: limitParam(url.searchParams.get("limit"), DEFAULT_OBJECT_LIMIT),
    cursor: queryCursorParam(url.searchParams.get("cursor")),
    objectIdsLimit: limitParam(url.searchParams.get("objectIdsLimit"), DEFAULT_OBJECT_LIMIT),
    objectIdsCursor: cursorParam(url.searchParams.get("objectIdsCursor")),
    ...timeSeriesBucketsFromValue(url.searchParams.get("timeSeriesBuckets")),
    ...objectQueryScopeFromValue(url.searchParams.get("scope")),
    ...projectContextFromRecord({
      projectId: url.searchParams.get("projectId"),
      resourceId: url.searchParams.get("resourceId"),
      resourceType: url.searchParams.get("resourceType")
    })
  };
}

export function objectSearchRouteRequest(url: URL): { query: string; limit: number; scope?: PlatformObjectQueryScope } {
  const query = validatedObjectSearchQuery(textParam(url.searchParams.get("q"))) ?? "";
  return {
    query,
    limit: limitParam(url.searchParams.get("limit"), DEFAULT_OBJECT_LIMIT),
    ...objectQueryScopeFromValue(url.searchParams.get("scope"))
  };
}

function validatedObjectSearchQuery(query: string | undefined): string | undefined {
  if (!query) return undefined;
  const parsed = parsePlatformObjectSearch(query);
  if (!parsed.ok) throw new ObjectRouteError(parsed.message, 400);
  return query;
}

function validatedObjectQuery(query: string | undefined): string | undefined {
  if (!query) return undefined;
  return isObjectSqlQuery(query) ? query : validatedObjectSearchQuery(query);
}

function isObjectSqlQuery(query: string): boolean {
  return /^select\b/i.test(query
    .trim()
    .replace(/^```sql\s*/i, "")
    .replace(/^```\s*/i, ""));
}

export function savedObjectSetRouteLimit(url: URL): number {
  return limitParam(url.searchParams.get("limit"), DEFAULT_OBJECT_LIMIT);
}

export function objectHistoryRouteOptions(url: URL): PlatformObjectHistoryReadOptions {
  const from = historyTimestampParam(url.searchParams.get("from"), "from");
  const to = historyTimestampParam(url.searchParams.get("to"), "to");
  if (from && to && from > to) {
    throw new ObjectRouteError("object history from must be earlier than or equal to to", 400);
  }
  const cursor = historyCursorParam(url.searchParams.get("cursor"));
  const objectSetId = textParam(url.searchParams.get("objectSetId"));
  return {
    limit: limitParam(url.searchParams.get("limit"), 20),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(cursor ? { cursor } : {}),
    ...(objectSetId ? { objectSetId } : {})
  };
}

export function objectSetHistoryFrameRouteOptions(url: URL): PlatformObjectSetHistoryFrameReadOptions {
  const at = historyTimestampParam(url.searchParams.get("at"), "at");
  if (!at) throw new ObjectRouteError("object set history frame at is required", 400);
  const cursor = objectSetHistoryFrameCursorParam(url.searchParams.get("cursor"));
  const objectTypeId = textParam(url.searchParams.get("objectTypeId"));
  const spatialWindow = objectSetHistorySpatialWindow(url.searchParams);
  return {
    at,
    limit: limitParam(url.searchParams.get("limit"), 100),
    ...(objectTypeId ? { objectTypeId } : {}),
    ...(cursor ? { cursor } : {}),
    ...(spatialWindow ? { spatialWindow } : {})
  };
}

export function objectSetIndexRebuildPreflightRouteOptions(url: URL): PlatformObjectSetIndexRebuildPreflightReadOptions {
  const at = historyTimestampParam(url.searchParams.get("at"), "at");
  if (!at) throw new ObjectRouteError("object set index rebuild preflight at is required", 400);
  const objectTypeId = textParam(url.searchParams.get("objectTypeId"));
  const longitudePropertyId = textParam(url.searchParams.get("longitudePropertyId"));
  const latitudePropertyId = textParam(url.searchParams.get("latitudePropertyId"));
  if (!longitudePropertyId || !latitudePropertyId) {
    throw new ObjectRouteError("object set index rebuild preflight coordinate property ids are required", 400);
  }
  if (longitudePropertyId.length > 256 || latitudePropertyId.length > 256) {
    throw new ObjectRouteError("object set index rebuild preflight coordinate property ids are too long", 400);
  }
  return {
    at,
    ...(objectTypeId ? { objectTypeId } : {}),
    longitudePropertyId,
    latitudePropertyId
  };
}

function objectSetHistorySpatialWindow(params: URLSearchParams): PlatformObjectSetHistoryFrameReadOptions["spatialWindow"] {
  const names = ["west", "south", "east", "north", "longitudePropertyId", "latitudePropertyId"] as const;
  const values = names.map((name) => params.get(name));
  if (values.every((value) => value === null)) return undefined;
  if (values.some((value) => value === null || !value?.trim())) {
    throw new ObjectRouteError("object set history spatial window requires bounds and coordinate property ids", 400);
  }
  const bounds = spatialBounds(values[0], values[1], values[2], values[3]);
  const longitudePropertyId = textParam(values[4]);
  const latitudePropertyId = textParam(values[5]);
  if (!bounds || !longitudePropertyId || !latitudePropertyId) {
    throw new ObjectRouteError("object set history spatial window is invalid", 400);
  }
  if (longitudePropertyId.length > 256 || latitudePropertyId.length > 256) {
    throw new ObjectRouteError("object set history coordinate property ids are too long", 400);
  }
  const targetFeaturesRaw = params.get("targetFeatures");
  const targetFeatures = targetFeaturesRaw === null ? undefined : Number(targetFeaturesRaw);
  if (targetFeatures !== undefined && (!Number.isInteger(targetFeatures) || targetFeatures < 1 || targetFeatures > 10_000)) {
    throw new ObjectRouteError("object set history spatial targetFeatures is invalid", 400);
  }
  return {
    bounds,
    longitudePropertyId,
    latitudePropertyId,
    ...(targetFeatures ? { targetFeatures } : {})
  };
}

export function savedObjectSetReadRouteOptions(url: URL): PlatformSavedObjectSetReadOptions {
  assertNoObjectIdsOffset(url.searchParams);
  return {
    objectIdsLimit: limitParam(url.searchParams.get("objectIdsLimit"), DEFAULT_OBJECT_LIMIT),
    objectIdsCursor: cursorParam(url.searchParams.get("objectIdsCursor"))
  };
}

export function objectLinkTraversalRouteRequest(
  url: URL,
  route: { objectTypeId: string; objectId: string; linkTypeId: string }
): PlatformObjectLinkTraversalRequest {
  return {
    objectTypeId: route.objectTypeId,
    objectId: route.objectId,
    linkTypeId: route.linkTypeId,
    direction: directionValue(url.searchParams.get("direction")),
    limit: limitParam(url.searchParams.get("limit"), DEFAULT_OBJECT_LIMIT),
    ...objectQueryScopeFromValue(url.searchParams.get("scope")),
    ...projectContextFromRecord({
      projectId: url.searchParams.get("projectId"),
      resourceId: url.searchParams.get("resourceId"),
      resourceType: url.searchParams.get("resourceType")
    })
  };
}

export function readQueryRequestBody(raw: string): PlatformObjectQueryRequest {
  if (!raw.trim()) {
    return { limit: DEFAULT_OBJECT_LIMIT };
  }
  const parsed = parseJsonObject(raw);
  return queryRequestFromRecord(parsed);
}

export function readObjectRecordPageRequestBody(raw: string): PlatformObjectQueryRequest {
  if (!raw.trim()) {
    return { limit: DEFAULT_OBJECT_LIMIT };
  }
  const parsed = parseJsonObject(raw);
  return queryRequestFromRecord(
    parsed,
    MAX_OBJECT_LIMIT,
    MAX_OBJECT_RECORD_PAGE_LIMIT
  );
}

export function readObjectSetQueryRequestBody(raw: string): PlatformObjectQueryRequest {
  if (!raw.trim()) {
    return { limit: DEFAULT_OBJECT_LIMIT };
  }
  const parsed = parseJsonObject(raw);
  return queryRequestFromRecord(parsed, MAX_OBJECT_SET_MEMBER_LIMIT);
}

export function readObjectAggregationRequestBody(raw: string): PlatformObjectAggregationRequest {
  const parsed = parseJsonObject(raw || "{}");
  const query = stringField(parsed, "query");
  if (query && isObjectSqlQuery(query)) throw new ObjectRouteError("Object aggregation requires text search", 400);
  const search = validatedObjectSearchQuery(query);
  const groupBy = parsed.groupBy === undefined
    ? undefined
    : objectAggregationGroupBy(parsed.groupBy);
  if (parsed.segmentBy !== undefined && !groupBy) {
    throw new ObjectRouteError("segmentBy requires groupBy", 400);
  }
  const filterExpression = parsed.filterExpression;
  const filterExpressionError = validatePlatformObjectFilterExpression(filterExpression);
  if (filterExpressionError) throw new ObjectRouteError(filterExpressionError, 400);
  return {
    objectTypeId: requiredStringField(parsed, "objectTypeId"),
    ...(search ? { query: search } : {}),
    ...(groupBy ? { groupBy } : {}),
    ...(parsed.segmentBy !== undefined ? { segmentBy: objectAggregationGroupBy(parsed.segmentBy) } : {}),
    metric: objectAggregationMetric(parsed.metric),
    ...(filterExpression ? { filterExpression: filterExpression as PlatformObjectFilterExpression } : {}),
    limit: objectAggregationLimitValue(parsed.limit, 20),
    ...objectQueryScopeFromValue(parsed.scope),
    ...projectContextFromRecord(parsed)
  };
}

export function readMapChoroplethRequestBody(raw: string): PlatformMapChoroplethRequest {
  const parsed = parseJsonObject(raw || "{}");
  assertOnlyFields(parsed, [
    "factObjectTypeId",
    "factFilterExpression",
    "regionPropertyId",
    "regionObjectTypeId",
    "regionIdentityPropertyId",
    "regionShapeBindingId",
    "value",
    "limit",
    "projectId",
    "resourceId",
    "resourceType",
    "scope"
  ], "Choropleth");
  const factFilterExpression = parsed.factFilterExpression;
  const filterExpressionError = validatePlatformObjectFilterExpression(factFilterExpression);
  if (filterExpressionError) throw new ObjectRouteError(filterExpressionError, 400);
  return {
    factObjectTypeId: requiredStringField(parsed, "factObjectTypeId"),
    ...(factFilterExpression
      ? { factFilterExpression: factFilterExpression as PlatformObjectFilterExpression }
      : {}),
    regionPropertyId: requiredStringField(parsed, "regionPropertyId"),
    regionObjectTypeId: requiredStringField(parsed, "regionObjectTypeId"),
    regionIdentityPropertyId: requiredStringField(parsed, "regionIdentityPropertyId"),
    regionShapeBindingId: requiredStringField(parsed, "regionShapeBindingId"),
    value: mapChoroplethValueDefinition(parsed.value),
    limit: choroplethLimitValue(parsed.limit),
    ...objectQueryScopeFromValue(parsed.scope),
    ...projectContextFromRecord(parsed)
  };
}

function mapChoroplethValueDefinition(value: unknown): PlatformMapChoroplethValueDefinition {
  if (!isRecord(value)) throw new ObjectRouteError("Choropleth value must be an object", 400);
  const kind = requiredStringField(value, "kind");
  if (kind === "standard") {
    assertOnlyFields(value, ["kind", "metric"], "Choropleth standard value");
    return { kind, metric: numericChoroplethMetric(value.metric) };
  }
  if (kind !== "expression") {
    throw new ObjectRouteError("Choropleth value kind must be standard or expression", 400);
  }
  assertOnlyFields(
    value,
    ["kind", "aggregations", "regionProperties", "expression"],
    "Choropleth expression value"
  );
  if (!Array.isArray(value.aggregations) || value.aggregations.length < 1) {
    throw new ObjectRouteError("Choropleth expression requires at least one aggregation reference", 400);
  }
  if (!Array.isArray(value.regionProperties)) {
    throw new ObjectRouteError("Choropleth expression regionProperties must be an array", 400);
  }
  if (
    value.aggregations.length + value.regionProperties.length
    > PLATFORM_MAP_CHOROPLETH_MAX_REFERENCES
  ) {
    throw new ObjectRouteError(
      `Choropleth expression supports at most ${PLATFORM_MAP_CHOROPLETH_MAX_REFERENCES} references`,
      400
    );
  }
  const aggregationIds = new Set<string>();
  const aggregations = value.aggregations.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new ObjectRouteError(`Choropleth aggregation reference ${index} must be an object`, 400);
    }
    assertOnlyFields(entry, ["id", "metric"], `Choropleth aggregation reference ${index}`);
    const id = choroplethReferenceId(requiredStringField(entry, "id"), aggregationIds);
    return { id, metric: numericChoroplethMetric(entry.metric) };
  });
  const regionIds = new Set<string>();
  const regionProperties = value.regionProperties.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new ObjectRouteError(`Choropleth region reference ${index} must be an object`, 400);
    }
    assertOnlyFields(entry, ["id", "propertyId"], `Choropleth region reference ${index}`);
    return {
      id: choroplethReferenceId(requiredStringField(entry, "id"), regionIds),
      propertyId: requiredStringField(entry, "propertyId")
    };
  });
  const expression = value.expression as CalculationExpression;
  const validation = validateCalculationExpression(expression);
  if (!validation.ok) {
    throw new ObjectRouteError(
      `Invalid Choropleth expression: ${validation.problems[0]?.message ?? "unknown problem"}`,
      400
    );
  }
  const analysis = analyzeCalculationExpression(expression);
  const allowedPaths = new Set([
    ...aggregations.map(({ id }) => `aggregations.${id}`),
    ...regionProperties.map(({ id }) => `region.${id}`)
  ]);
  const unsupportedPath = analysis.inputPaths.find((path) => !allowedPaths.has(path));
  if (unsupportedPath) {
    throw new ObjectRouteError(
      `Choropleth expression input is not declared: ${unsupportedPath}`,
      400
    );
  }
  if (!analysis.inputPaths.length) {
    throw new ObjectRouteError("Choropleth expression must reference a declared input", 400);
  }
  if (
    analysis.inferredType !== "number"
    && analysis.inferredType !== "unknown"
  ) {
    throw new ObjectRouteError("Choropleth expression must resolve to a numeric value", 400);
  }
  return { kind, aggregations, regionProperties, expression };
}

function numericChoroplethMetric(value: unknown): PlatformObjectAggregationMetric {
  const metric = objectAggregationMetric(value);
  if (metric.valueType && metric.valueType !== "number") {
    throw new ObjectRouteError("Choropleth metrics must use number valueType", 400);
  }
  return metric;
}

function choroplethReferenceId(value: string, identities: Set<string>): string {
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value)) {
    throw new ObjectRouteError(
      "Choropleth reference ids must start with a letter and contain only letters, numbers, _ or -",
      400
    );
  }
  if (identities.has(value)) {
    throw new ObjectRouteError(`Choropleth reference id is duplicated: ${value}`, 400);
  }
  identities.add(value);
  return value;
}

function objectAggregationGroupBy(value: unknown): PlatformObjectAggregationGroupBy {
  if (!isRecord(value)) throw new ObjectRouteError("groupBy must be an object", 400);
  const kind = requiredStringField(value, "kind");
  const propertyId = requiredStringField(value, "propertyId");
  const timeSeries = value.timeSeries === undefined
    ? undefined
    : objectAggregationTimeSeriesSelection(value.timeSeries);
  if (kind === "values") {
    const selection = requiredStringField(value, "selection");
    if (selection !== "top" && selection !== "exact") {
      throw new ObjectRouteError("values group selection must be top or exact", 400);
    }
    return { kind, propertyId, selection, ...(timeSeries ? { timeSeries } : {}) };
  }
  if (kind === "fixed_width") {
    const width = value.width;
    if (typeof width !== "number" || !Number.isFinite(width) || width <= 0) {
      throw new ObjectRouteError("fixed_width groupBy requires a positive finite width", 400);
    }
    return { kind, propertyId, width, ...(timeSeries ? { timeSeries } : {}) };
  }
  if (kind === "temporal") {
    if (timeSeries) {
      throw new ObjectRouteError("temporal groupBy does not support numeric time-series values", 400);
    }
    const valueType = requiredStringField(value, "valueType");
    const unit = requiredStringField(value, "unit");
    const size = value.size === undefined ? 1 : value.size;
    if (valueType !== "date" && valueType !== "timestamp") {
      throw new ObjectRouteError("temporal groupBy.valueType must be date or timestamp", 400);
    }
    const permittedUnits = valueType === "date"
      ? ["year", "quarter", "month", "week", "day"]
      : ["year", "quarter", "month", "week", "day", "hour", "minute", "second"];
    if (!permittedUnits.includes(unit)) {
      throw new ObjectRouteError(`${valueType} temporal groupBy does not support unit ${unit}`, 400);
    }
    if (
      typeof size !== "number"
      || !Number.isInteger(size)
      || size < 1
      || size > 10_000
    ) {
      throw new ObjectRouteError("temporal groupBy.size must be an integer between 1 and 10000", 400);
    }
    if (!["day", "hour", "minute", "second"].includes(unit) && size !== 1) {
      throw new ObjectRouteError(`temporal groupBy unit ${unit} only supports size 1`, 400);
    }
    return {
      kind,
      propertyId,
      valueType,
      unit: unit as Extract<PlatformObjectAggregationGroupBy, { kind: "temporal" }>["unit"],
      ...(value.size === undefined ? {} : { size })
    };
  }
  if (kind !== "ranges") {
    throw new ObjectRouteError(
      "groupBy.kind must be values, ranges, fixed_width, or temporal",
      400
    );
  }
  if (!Array.isArray(value.ranges) || value.ranges.length < 1 || value.ranges.length > 100) {
    throw new ObjectRouteError("groupBy.ranges must contain between 1 and 100 ranges", 400);
  }
  const ranges = value.ranges.map((candidate, index) => {
    if (!isRecord(candidate)) {
      throw new ObjectRouteError(`groupBy.ranges[${index}] must be an object`, 400);
    }
    const min = candidate.min;
    const max = candidate.max;
    if (
      typeof min !== "number"
      || !Number.isFinite(min)
      || typeof max !== "number"
      || !Number.isFinite(max)
      || max <= min
    ) {
      throw new ObjectRouteError(`groupBy.ranges[${index}] must have finite min < max`, 400);
    }
    return {
      min,
      max,
      ...(stringField(candidate, "label") ? { label: stringField(candidate, "label") } : {})
    };
  });
  const ordered = [...ranges].sort((left, right) => left.min - right.min || left.max - right.max);
  for (let index = 1; index < ordered.length; index += 1) {
    if (ordered[index]!.min < ordered[index - 1]!.max) {
      throw new ObjectRouteError("groupBy.ranges must not overlap", 400);
    }
  }
  return { kind, propertyId, ranges, ...(timeSeries ? { timeSeries } : {}) };
}

function objectAggregationTimeSeriesSelection(value: unknown) {
  if (!isRecord(value)) throw new ObjectRouteError("groupBy.timeSeries must be an object", 400);
  const selectedTime = objectAggregationInstant(value.selectedTime, "selectedTime");
  const rangeStart = value.rangeStart === undefined
    ? undefined
    : objectAggregationInstant(value.rangeStart, "rangeStart");
  const rangeEnd = value.rangeEnd === undefined
    ? undefined
    : objectAggregationInstant(value.rangeEnd, "rangeEnd");
  if (rangeStart && rangeEnd && rangeStart > rangeEnd) {
    throw new ObjectRouteError("aggregation time-series rangeStart must not exceed rangeEnd", 400);
  }
  if (rangeStart && selectedTime < rangeStart) {
    throw new ObjectRouteError("aggregation selectedTime must not precede rangeStart", 400);
  }
  if (rangeEnd && selectedTime > rangeEnd) {
    throw new ObjectRouteError("aggregation selectedTime must not exceed rangeEnd", 400);
  }
  return { selectedTime, ...(rangeStart ? { rangeStart } : {}), ...(rangeEnd ? { rangeEnd } : {}) };
}

function objectAggregationInstant(value: unknown, name: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new ObjectRouteError(`aggregation time-series ${name} must be an ISO timestamp`, 400);
  }
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) {
    throw new ObjectRouteError(`aggregation time-series ${name} must be an ISO timestamp`, 400);
  }
  return timestamp.toISOString();
}

function objectAggregationMetric(value: unknown): PlatformObjectAggregationMetric {
  if (!isRecord(value)) throw new ObjectRouteError("metric is required", 400);
  const operation = requiredStringField(value, "operation");
  if (!["count", "sum", "average", "median", "min", "max", "cardinality"].includes(operation)) {
    throw new ObjectRouteError("metric.operation is unsupported", 400);
  }
  const propertyId = stringField(value, "propertyId");
  const valueType = stringField(value, "valueType");
  const timeSeries = value.timeSeries === undefined
    ? undefined
    : objectAggregationTimeSeriesSelection(value.timeSeries);
  if (valueType && !["number", "date", "timestamp"].includes(valueType)) {
    throw new ObjectRouteError("metric.valueType is unsupported", 400);
  }
  if (operation === "count" && propertyId) {
    throw new ObjectRouteError("count metric must not declare propertyId", 400);
  }
  if (timeSeries && (operation === "count" || valueType === "date" || valueType === "timestamp")) {
    throw new ObjectRouteError("time-series metric requires a numeric property reducer", 400);
  }
  if (operation !== "count" && !propertyId) {
    throw new ObjectRouteError(`${operation} metric requires propertyId`, 400);
  }
  if (["count", "cardinality"].includes(operation) && valueType) {
    throw new ObjectRouteError(`${operation} metric must not declare valueType`, 400);
  }
  if (operation === "sum" && valueType && valueType !== "number") {
    throw new ObjectRouteError("sum metric only supports number valueType", 400);
  }
  return {
    operation: operation as PlatformObjectAggregationMetric["operation"],
    ...(propertyId ? { propertyId } : {}),
    ...(valueType ? { valueType: valueType as NonNullable<PlatformObjectAggregationMetric["valueType"]> } : {}),
    ...(timeSeries ? { timeSeries } : {})
  };
}

export function readSaveObjectSetRequestBody(raw: string): PlatformObjectSetSaveRequest {
  const parsed = parseJsonObject(raw || "{}");
  const query = recordField(parsed, "query");
  if (!query) {
    throw new ObjectRouteError("query is required", 400);
  }
  return {
    objectSetId: stringField(parsed, "objectSetId"),
    name: stringField(parsed, "name"),
    description: stringField(parsed, "description"),
    owner: stringField(parsed, "owner"),
    ...projectContextFromRecord(parsed),
    securityPolicyId: stringField(parsed, "securityPolicyId"),
    requireNonEmpty: booleanField(parsed, "requireNonEmpty"),
    query: queryRequestFromRecord(query),
    ...objectSetDerivationFromRecord(parsed)
  };
}

export function readDeleteSavedObjectSetRequestBody(raw: string): PlatformSavedObjectSetDeleteRequest {
  const parsed = parseJsonObject(raw || "{}");
  return {
    expectedMembershipVersion: requiredStringField(parsed, "expectedMembershipVersion"),
    requireEmpty: booleanField(parsed, "requireEmpty")
  };
}

function objectSetDerivationFromRecord(record: Record<string, unknown>): { derivation?: PlatformObjectSetDerivation } {
  const derivation = recordField(record, "derivation");
  if (!derivation) return {};
  if (derivation.kind !== "link_targets") {
    throw new ObjectRouteError("derivation.kind must be link_targets", 400);
  }
  const sourceObjectSetId = requiredStringField(derivation, "sourceObjectSetId");
  const targetObjectTypeId = requiredStringField(derivation, "targetObjectTypeId");
  const linkTypeIds = stringListField(derivation, "linkTypeIds") ?? [];
  if (!linkTypeIds.length || linkTypeIds.length > 20) {
    throw new ObjectRouteError("derivation.linkTypeIds must contain between 1 and 20 link type ids", 400);
  }
  if (derivation.direction !== undefined && derivation.direction !== "outgoing") {
    throw new ObjectRouteError("derivation.direction currently supports outgoing only", 400);
  }
  return {
    derivation: {
      kind: "link_targets",
      sourceObjectSetId,
      linkTypeIds: Array.from(new Set(linkTypeIds)).sort(),
      targetObjectTypeId,
      direction: "outgoing"
    }
  };
}

export function readObjectSetPolicyRequestBody(raw: string): PlatformObjectSetPolicySaveRequest {
  const parsed = parseJsonObject(raw || "{}");
  const roles = stringListField(parsed, "roles");
  if (roles?.length) {
    throw new ObjectRouteError(
      "Saved ObjectSet policy roles are retired; use groupIds or explicit ObjectSet permissions",
      400
    );
  }
  return {
    policyId: requiredStringField(parsed, "policyId"),
    expectedUpdatedAt: nullableExpectedUpdatedAtField(parsed, "expectedUpdatedAt"),
    label: stringField(parsed, "label"),
    description: stringField(parsed, "description"),
    status: objectSetPolicyStatusField(parsed, "status"),
    public: booleanField(parsed, "public"),
    modes: modeListField(parsed, "modes"),
    groupIds: stringListField(parsed, "groupIds"),
    permissions: stringListField(parsed, "permissions"),
    actor: stringField(parsed, "actor")
  };
}

function nullableExpectedUpdatedAtField(
  record: Record<string, unknown>,
  key: string
): string | null {
  if (!(key in record)) throw new ObjectRouteError(`${key} is required`, 400);
  const value = record[key];
  if (value === null) return null;
  if (typeof value !== "string" || !value.trim() || !Number.isFinite(Date.parse(value))) {
    throw new ObjectRouteError(`${key} must be null or an ISO timestamp`, 400);
  }
  return value.trim();
}

export function emptyObjectProviderRegistry(): PlatformObjectProviderRegistryResponse {
  return {
    ok: true,
    kind: "object_provider_registry",
    generatedAt: new Date().toISOString(),
    summary: {
      providers: 0,
      objectTypes: 0,
      dataSources: 0,
      links: 0,
      modes: {}
    },
    providers: []
  };
}

function queryRequestFromRecord(
  record: Record<string, unknown>,
  objectIdsMaximum = MAX_OBJECT_LIMIT,
  recordMaximum = MAX_OBJECT_LIMIT
): PlatformObjectQueryRequest {
  assertNoObjectIdsOffset(record);
  const filters = recordField(record, "filters");
  const filterError = validatePlatformObjectPropertyFilters(filters);
  if (filterError) throw new ObjectRouteError(filterError, 400);
  const filterExpression = record.filterExpression;
  const filterExpressionError = validatePlatformObjectFilterExpression(filterExpression);
  if (filterExpressionError) throw new ObjectRouteError(filterExpressionError, 400);
  const query = validatedObjectQuery(stringField(record, "query"));
  return {
    objectTypeId: stringField(record, "objectTypeId"),
    ...(query ? { query } : {}),
    ...(filters ? { filters } : {}),
    ...(filterExpression ? { filterExpression: filterExpression as PlatformObjectFilterExpression } : {}),
    limit: limitValue(record.limit, DEFAULT_OBJECT_LIMIT, recordMaximum),
    cursor: queryCursorValue(record.cursor),
    objectIdsLimit: limitValue(record.objectIdsLimit, DEFAULT_OBJECT_LIMIT, objectIdsMaximum),
    objectIdsCursor: cursorValue(record.objectIdsCursor),
    ...timeSeriesBucketsFromValue(record.timeSeriesBuckets),
    ...objectQueryScopeFromValue(record.scope),
    ...projectContextFromRecord(record)
  };
}

function timeSeriesBucketsFromValue(
  value: unknown
): { timeSeriesBuckets?: number } {
  if (value === undefined || value === null || value === "") return {};
  const parsed = typeof value === "string" ? Number(value) : value;
  if (
    typeof parsed !== "number"
    || !Number.isSafeInteger(parsed)
    || parsed <= 0
  ) {
    throw new ObjectRouteError(
      "timeSeriesBuckets must be a positive safe integer",
      400
    );
  }
  return { timeSeriesBuckets: parsed };
}

function projectContextFromRecord(record: { projectId?: unknown; resourceId?: unknown; resourceType?: unknown }): {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
} {
  const values = record as Record<string, unknown>;
  const projectId = stringField(values, "projectId");
  const resourceId = stringField(values, "resourceId");
  const resourceType = stringField(values, "resourceType");
  return {
    ...(projectId ? { projectId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {})
  };
}

function parseJsonObject(raw: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ObjectRouteError("invalid JSON request body", 400);
  }
  if (!isRecord(parsed)) {
    throw new ObjectRouteError("object query body must be a JSON object", 400);
  }
  return parsed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function recordField(record: Record<string, unknown>, field: string): Record<string, unknown> | undefined {
  const value = record[field];
  return isRecord(value) ? value : undefined;
}

function stringField(record: Record<string, unknown>, field: string): string | undefined {
  const value = record[field];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function booleanField(record: Record<string, unknown>, field: string): boolean | undefined {
  const value = record[field];
  return typeof value === "boolean" ? value : undefined;
}

function objectQueryScopeFromValue(value: unknown): { scope?: PlatformObjectQueryScope } {
  if (value === undefined || value === null || value === "") return {};
  if (value === "all" || value === "global" || value === "project") return { scope: value };
  throw new ObjectRouteError(`invalid object query scope: ${String(value)}`, 400);
}

function stringListField(record: Record<string, unknown>, field: string): string[] | undefined {
  const value = record[field];
  if (!Array.isArray(value)) return undefined;
  const values = value
    .map((item) => typeof item === "string" ? item.trim() : "")
    .filter(Boolean);
  return values.length ? values : undefined;
}

function modeListField(record: Record<string, unknown>, field: string): PlatformObjectSetAccessMode[] | undefined {
  const values = stringListField(record, field);
  if (!values) return undefined;
  const modes = values.filter((value): value is PlatformObjectSetAccessMode =>
    value === "read" || value === "write" || value === "use");
  return modes.length ? modes : undefined;
}

function objectSetPolicyStatusField(record: Record<string, unknown>, field: string): PlatformObjectSetPolicyStatus | undefined {
  const value = stringField(record, field);
  if (!value) return undefined;
  if (value === "draft" || value === "active" || value === "retired") return value;
  throw new ObjectRouteError(`invalid ObjectSet policy status: ${value}`, 400);
}

function requiredStringField(record: Record<string, unknown>, field: string): string {
  const value = stringField(record, field);
  if (!value) {
    throw new ObjectRouteError(`${field} is required`, 400);
  }
  return value;
}

function textParam(value: string | null): string | undefined {
  return value && value.trim() ? value.trim() : undefined;
}

function directionValue(value: unknown): PlatformObjectTraversalDirection {
  return value === "incoming" ? "incoming" : "outgoing";
}

function limitParam(value: string | null, fallback: number): number {
  if (!value?.trim()) return fallback;
  return limitValue(Number(value), fallback);
}

function cursorParam(value: string | null): string | undefined {
  return cursorValue(value);
}

function queryCursorParam(value: string | null): string | undefined {
  return queryCursorValue(value);
}

function historyTimestampParam(value: string | null, name: "from" | "to" | "at"): string | undefined {
  if (!value?.trim()) return undefined;
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) {
    throw new ObjectRouteError(`object history ${name} must be an ISO timestamp`, 400);
  }
  return timestamp.toISOString();
}

function objectSetHistoryFrameCursorParam(value: string | null): string | undefined {
  if (!value?.trim()) return undefined;
  const cursor = value.trim();
  if (cursor.length > 2048 || !decodePlatformObjectSetMemberCursor(cursor)) {
    throw new ObjectRouteError("object set history frame cursor is invalid", 400);
  }
  return cursor;
}

function historyCursorParam(value: string | null): string | undefined {
  if (!value?.trim()) return undefined;
  const cursor = value.trim();
  if (cursor.length > 2048 || !decodePlatformObjectIndexHistoryCursor(cursor)) {
    throw new ObjectRouteError("object history cursor is invalid", 400);
  }
  return cursor;
}

function limitValue(
  value: unknown,
  fallback: number,
  maximum = MAX_OBJECT_LIMIT
): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new ObjectRouteError("limit must be a positive integer", 400);
  }
  return Math.min(maximum, value);
}

function objectAggregationLimitValue(value: unknown, fallback: number): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 10_000) {
    throw new ObjectRouteError("aggregation limit must be an integer from 0 to 10000", 400);
  }
  return value;
}

function choroplethLimitValue(value: unknown): number {
  if (value === undefined || value === null) return PLATFORM_MAP_CHOROPLETH_MAX_REGIONS;
  if (
    typeof value !== "number"
    || !Number.isInteger(value)
    || value < 1
    || value > PLATFORM_MAP_CHOROPLETH_MAX_REGIONS
  ) {
    throw new ObjectRouteError(
      `Choropleth limit must be an integer between 1 and ${PLATFORM_MAP_CHOROPLETH_MAX_REGIONS}`,
      400
    );
  }
  return value;
}

function assertOnlyFields(
  record: Record<string, unknown>,
  permitted: readonly string[],
  label: string
): void {
  const permittedFields = new Set(permitted);
  const unknown = Object.keys(record).filter((field) => !permittedFields.has(field));
  if (unknown.length) {
    throw new ObjectRouteError(`${label} request contains unsupported field ${unknown[0]}`, 400);
  }
}

function cursorValue(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || value.trim().length > 2048) {
    throw new ObjectRouteError("objectIdsCursor must be a string up to 2048 characters", 400);
  }
  return value.trim();
}

function queryCursorValue(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !value.trim() || value.trim().length > 2048) {
    throw new ObjectRouteError("cursor must be a string up to 2048 characters", 400);
  }
  return value.trim();
}

function assertNoObjectIdsOffset(source: URLSearchParams | Record<string, unknown>): void {
  const hasOffset = source instanceof URLSearchParams
    ? source.has("objectIdsOffset")
    : Object.hasOwn(source, "objectIdsOffset");
  if (hasOffset) {
    throw new ObjectRouteError("objectIdsOffset is no longer supported; use objectIdsCursor", 400);
  }
}
