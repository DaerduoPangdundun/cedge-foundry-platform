import type {
  PlatformObjectAggregationRequest,
  PlatformObjectAggregationResponse,
  PlatformObjectLinkTraversalRequest,
  PlatformObjectLinkTraversalResponse,
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectRecord
} from "../../../core/runtime/platform_runtime_services.js";
import {
  platformDatasetKernelObjectQueryStorageMetadata as platformObjectQueryStorageMetadata,
  platformDatasetKernelReadModelFromObjectIndexRecords
} from "#shared/platform-dataset-kernel";
import { parseOntologyProjectDatasetDataSourceId } from "../../../ontology/registry/platform_ontology_dataset_sources.js";
import {
  matchesPlatformObjectPropertyFilters,
  matchesPlatformObjectSearch,
  type PlatformObjectAggregationBucket,
  type PlatformObjectAggregationGroupBy,
  type PlatformObjectAggregationMetric
} from "#shared/objects";
import {
  calculationAggregationBucketKey,
  compareCalculationAggregationBucketKeys,
  parseCalculationDate,
  parseCalculationTimestamp,
  type CalculationAggregationBucketDefinition,
  type CalculationBucketKey
} from "#shared";
import {
  platformObjectFilterMatcher,
  platformObjectTimeSeriesValue
} from "./platform_object_filter_expression.js";
import { objectLinkTargetResolver } from "./platform_object_link_target.js";

type ResolveLinkTarget = ReturnType<typeof objectLinkTargetResolver>;

type PlatformObjectLinkTraversalSlice = {
  objectIds: string[];
  missingObjectIds: string[];
  records: PlatformObjectRecord[];
};

type SqlComparisonOperator = "=" | "!=" | "<>" | "LIKE" | "ILIKE" | ">" | ">=" | "<" | "<=";
type SqlAggregateFunction = "count" | "sum" | "avg" | "min" | "max";
type SqlOrderDirection = "asc" | "desc";

export type ParsedSqlQuery = {
  objectTypeId?: string;
  select: SqlSelectExpression[];
  distinct: boolean;
  where: SqlWhereCondition[];
  groupBy: string[];
  orderBy: SqlOrderExpression[];
  limit?: number;
};

type SqlSelectExpression =
  | { kind: "all" }
  | { kind: "field"; field: string; alias: string }
  | { kind: "aggregate"; aggregate: SqlAggregateFunction; field?: string; alias: string; distinct: boolean };

type SqlWhereCondition = {
  field: string;
  operator: SqlComparisonOperator;
  expected: unknown;
  lower: boolean;
};

type SqlOrderExpression = {
  field: string;
  direction: SqlOrderDirection;
};

export function queryPlatformObjectRecords(
  records: PlatformObjectRecord[],
  request: PlatformObjectQueryRequest,
  maximumResponseRecords = 100
): PlatformObjectQueryResponse {
  const maximum = Math.max(1, Math.min(maximumResponseRecords, 5000));
  const limit = Math.max(1, Math.min(maximum, request.limit ?? 25));
  const sql = parseObjectSqlQuery(request.query);
  if (sql) {
    if (request.cursor) {
      throw new Error("Paged SQL object queries are not supported.");
    }
    return queryPlatformObjectRecordsWithSql(records, request, sql, limit);
  }
  const matchesFilterExpression = platformObjectFilterMatcher(records);
  const filtered = records.filter((record) =>
    matchesObjectType(record, request.objectTypeId) &&
    matchesObjectProjectScope(record, request) &&
    matchesObjectQuery(record, request.query) &&
    matchesObjectFilters(record, request.filters) &&
    matchesFilterExpression(record, request.filterExpression)
  );
  const pageStart = objectQueryPageStart(request.cursor, filtered.length);
  const responseRecords = filtered.slice(pageStart, pageStart + limit);
  const hasMore = pageStart + responseRecords.length < filtered.length;
  const generatedAt = new Date().toISOString();
  const kernel = platformObjectQueryKernelReadModel(responseRecords, generatedAt);
  return {
    ok: true,
    kind: "object_query",
    generatedAt,
    objectTypeId: request.objectTypeId,
    query: request.query,
    queryMode: "search",
    total: filtered.length,
    ...(request.cursor ? { cursor: request.cursor } : {}),
    items: responseRecords,
    page: {
      limit,
      nextCursor: hasMore ? encodeObjectQueryCursor(pageStart + responseRecords.length) : null
    },
    ...(kernel ? { kernel } : {}),
    storage: platformObjectQueryStorageMetadata({
      source: "object_query_source",
      generatedAt
    })
  };
}

const OBJECT_QUERY_CURSOR_PREFIX = "object-query:";

function encodeObjectQueryCursor(offset: number): string {
  return `${OBJECT_QUERY_CURSOR_PREFIX}${Buffer.from(JSON.stringify({
    offset,
    version: 1
  }), "utf8").toString("base64url")}`;
}

function objectQueryPageStart(cursor: string | undefined, total: number): number {
  if (!cursor) return 0;
  if (!cursor.startsWith(OBJECT_QUERY_CURSOR_PREFIX)) {
    throw new Error("Invalid object query cursor.");
  }
  try {
    const value = JSON.parse(
      Buffer.from(cursor.slice(OBJECT_QUERY_CURSOR_PREFIX.length), "base64url").toString("utf8")
    ) as { offset?: unknown; version?: unknown };
    if (
      value.version !== 1
      || typeof value.offset !== "number"
      || !Number.isSafeInteger(value.offset)
      || value.offset < 0
      || value.offset > total
    ) {
      throw new Error("invalid");
    }
    return value.offset;
  } catch {
    throw new Error("Invalid object query cursor.");
  }
}

export function aggregatePlatformObjectRecords(
  records: PlatformObjectRecord[],
  request: PlatformObjectAggregationRequest
): PlatformObjectAggregationResponse {
  const matchesFilterExpression = platformObjectFilterMatcher(records);
  const scopedRequest: PlatformObjectQueryRequest = {
    objectTypeId: request.objectTypeId,
    projectId: request.projectId,
    resourceId: request.resourceId,
    resourceType: request.resourceType,
    scope: request.scope
  };
  const filtered = records.filter((record) =>
    matchesObjectType(record, request.objectTypeId)
    && matchesObjectProjectScope(record, scopedRequest)
    && matchesObjectQuery(record, request.query)
    && matchesFilterExpression(record, request.filterExpression)
  );
  if (!request.groupBy) {
    const accumulator = emptyAggregationAccumulator(null);
    accumulator.objectCount = filtered.length;
    for (const record of filtered) {
      appendAggregationMetric(
        accumulator,
        aggregationMetricRawValue(record, request.metric),
        request.metric
      );
    }
    const generatedAt = new Date().toISOString();
    return {
      ok: true,
      kind: "object_aggregation",
      generatedAt,
      objectTypeId: request.objectTypeId,
      metric: request.metric,
      totalObjects: filtered.length,
      value: aggregationMetricValue(accumulator, request.metric),
      buckets: [],
      storage: platformObjectQueryStorageMetadata({
        source: "object_query_source",
        generatedAt
      })
    };
  }
  const combinations = new Map<string, ObjectAggregationCombination>();
  for (const record of filtered) {
    const primaryKeys = aggregationBucketKeys(record, request.groupBy);
    const segmentKeys = request.segmentBy
      ? aggregationBucketKeys(record, request.segmentBy)
      : [undefined];
    for (const primaryKey of primaryKeys) {
      for (const segmentKey of segmentKeys) {
        const serializedKey = JSON.stringify([primaryKey, segmentKey]);
        const combination = combinations.get(serializedKey) ?? {
          primaryKey,
          ...(request.segmentBy ? { segmentKey } : {}),
          accumulator: emptyAggregationAccumulator(primaryKey),
          objectIds: new Set<string>()
        };
        combination.accumulator.objectCount += 1;
        combination.objectIds.add(record.objectId);
        appendAggregationMetric(
          combination.accumulator,
          aggregationMetricRawValue(record, request.metric),
          request.metric
        );
        combinations.set(serializedKey, combination);
      }
    }
  }
  const bucketLimit = Math.max(0, Math.min(10_000, request.limit ?? 20));
  const generatedAt = new Date().toISOString();
  return {
    ok: true,
    kind: "object_aggregation",
    generatedAt,
    objectTypeId: request.objectTypeId,
    groupBy: request.groupBy,
    ...(request.segmentBy ? { segmentBy: request.segmentBy } : {}),
    metric: request.metric,
    totalObjects: filtered.length,
    buckets: request.segmentBy
      ? segmentedAggregationBuckets(combinations, request, bucketLimit)
      : twoDimensionalAggregationBuckets(combinations, request.groupBy, request.metric, bucketLimit),
    storage: platformObjectQueryStorageMetadata({
      source: "object_query_source",
      generatedAt
    })
  };
}

function aggregationMetricRawValue(
  record: PlatformObjectRecord,
  metric: PlatformObjectAggregationMetric
): unknown {
  const propertyId = metric.propertyId ?? "";
  return metric.timeSeries
    ? platformObjectTimeSeriesValue(record, propertyId, metric.timeSeries)
    : record.properties[propertyId];
}

interface ObjectAggregationAccumulator {
  key: unknown;
  objectCount: number;
  numericCount: number;
  sum: number;
  min: number;
  max: number;
  numericValues: number[];
  distinct: Set<string>;
}

interface ObjectAggregationCombination {
  primaryKey: unknown;
  segmentKey?: unknown;
  accumulator: ObjectAggregationAccumulator;
  objectIds: Set<string>;
}

function emptyAggregationAccumulator(key: unknown): ObjectAggregationAccumulator {
  return {
    key,
    objectCount: 0,
    numericCount: 0,
    sum: 0,
    min: Number.POSITIVE_INFINITY,
    max: Number.NEGATIVE_INFINITY,
    numericValues: [],
    distinct: new Set()
  };
}

function aggregationBucketKeys(
  record: PlatformObjectRecord,
  grouping: PlatformObjectAggregationGroupBy
): unknown[] {
  const value = grouping.timeSeries
    ? platformObjectTimeSeriesValue(record, grouping.propertyId, grouping.timeSeries)
    : record.properties[grouping.propertyId];
  const candidates = Array.isArray(value) ? value : [value];
  const keys = candidates.flatMap((candidate) => {
    if (candidate === undefined || candidate === null) return [];
    if (grouping.kind === "values") return [candidate];
    if (grouping.kind === "ranges") {
      if (typeof candidate !== "number" || !Number.isFinite(candidate)) return [];
      const range = grouping.ranges.find((configured) =>
        candidate >= configured.min && candidate < configured.max
      );
      return range ? [rangeBucketKey(range)] : [];
    }
    const key = calculationAggregationBucketKey(
      candidate,
      objectAggregationBucketDefinition(grouping)
    );
    return key === null ? [] : [key];
  });
  const uniqueKeys = new Map(keys.map((key) => [stableAggregationKey(key), key]));
  return [...uniqueKeys.values()];
}

function twoDimensionalAggregationBuckets(
  combinations: Map<string, ObjectAggregationCombination>,
  grouping: PlatformObjectAggregationGroupBy,
  metric: PlatformObjectAggregationMetric,
  limit: number
): PlatformObjectAggregationBucket[] {
  const accumulators = [...combinations.values()].map((combination) => combination.accumulator);
  if (grouping.kind === "ranges") {
    const byKey = new Map(accumulators.map((bucket) => [stableAggregationKey(bucket.key), bucket]));
    for (const range of grouping.ranges) {
      const key = rangeBucketKey(range);
      if (!byKey.has(stableAggregationKey(key))) accumulators.push(emptyAggregationAccumulator(key));
    }
  }
  return sortAggregationAccumulators(accumulators, grouping)
    .slice(0, groupingBucketLimit(grouping, limit))
    .map((bucket) => aggregationBucket(bucket, metric));
}

function segmentedAggregationBuckets(
  combinations: Map<string, ObjectAggregationCombination>,
  request: PlatformObjectAggregationRequest,
  limit: number
): PlatformObjectAggregationBucket[] {
  if (!request.groupBy || !request.segmentBy || limit === 0) return [];
  const parents = new Map<string, { key: unknown; combinations: ObjectAggregationCombination[] }>();
  for (const combination of combinations.values()) {
    const key = stableAggregationKey(combination.primaryKey);
    const parent = parents.get(key) ?? { key: combination.primaryKey, combinations: [] };
    parent.combinations.push(combination);
    parents.set(key, parent);
  }
  if (request.groupBy.kind === "ranges") {
    for (const range of request.groupBy.ranges) {
      const key = rangeBucketKey(range);
      const serialized = stableAggregationKey(key);
      if (!parents.has(serialized)) parents.set(serialized, { key, combinations: [] });
    }
  }
  const parentBuckets = [...parents.values()].map((parent) => {
    const parentObjectIds = new Set(
      parent.combinations.flatMap((combination) => [...combination.objectIds])
    );
    const accumulators = parent.combinations.map((combination) => ({
      ...combination.accumulator,
      key: combination.segmentKey
    }));
    if (request.segmentBy!.kind === "ranges") {
      const byKey = new Set(accumulators.map((bucket) => stableAggregationKey(bucket.key)));
      for (const range of request.segmentBy!.ranges) {
        const key = rangeBucketKey(range);
        if (!byKey.has(stableAggregationKey(key))) accumulators.push(emptyAggregationAccumulator(key));
      }
    }
    const segments = sortAggregationAccumulators(accumulators, request.segmentBy!)
      .slice(0, groupingBucketLimit(request.segmentBy!, limit))
      .map((bucket) => aggregationBucket(bucket, request.metric));
    return {
      key: parent.key,
      objectCount: parentObjectIds.size,
      metricValue: null,
      segments
    };
  });
  const ordered = sortAggregationBuckets(parentBuckets, request.groupBy)
    .slice(0, groupingBucketLimit(request.groupBy, limit));
  let remaining = limit;
  return ordered.flatMap((bucket) => {
    if (remaining <= 0) return [];
    const segments = bucket.segments!.slice(0, remaining);
    remaining -= segments.length;
    return [{ ...bucket, segments }];
  });
}

function aggregationBucket(
  accumulator: ObjectAggregationAccumulator,
  metric: PlatformObjectAggregationMetric
): PlatformObjectAggregationBucket {
  return {
    key: accumulator.key,
    objectCount: accumulator.objectCount,
    metricValue: aggregationMetricValue(accumulator, metric)
  };
}

function sortAggregationAccumulators(
  buckets: ObjectAggregationAccumulator[],
  grouping: PlatformObjectAggregationGroupBy
): ObjectAggregationAccumulator[] {
  const order = aggregationRangeOrder(grouping);
  return buckets.sort((left, right) => {
    if (order) {
      return (order.get(stableAggregationKey(left.key)) ?? Number.MAX_SAFE_INTEGER)
        - (order.get(stableAggregationKey(right.key)) ?? Number.MAX_SAFE_INTEGER);
    }
    if (grouping.kind !== "values") {
      return compareCalculationAggregationBucketKeys(
        left.key as CalculationBucketKey,
        right.key as CalculationBucketKey
      );
    }
    return right.objectCount - left.objectCount
      || stableAggregationKey(left.key).localeCompare(stableAggregationKey(right.key));
  });
}

function sortAggregationBuckets(
  buckets: PlatformObjectAggregationBucket[],
  grouping: PlatformObjectAggregationGroupBy
): PlatformObjectAggregationBucket[] {
  const order = aggregationRangeOrder(grouping);
  return buckets.sort((left, right) => {
    if (order) {
      return (order.get(stableAggregationKey(left.key)) ?? Number.MAX_SAFE_INTEGER)
        - (order.get(stableAggregationKey(right.key)) ?? Number.MAX_SAFE_INTEGER);
    }
    if (grouping.kind !== "values") {
      return compareCalculationAggregationBucketKeys(
        left.key as CalculationBucketKey,
        right.key as CalculationBucketKey
      );
    }
    return right.objectCount - left.objectCount
      || stableAggregationKey(left.key).localeCompare(stableAggregationKey(right.key));
  });
}

function aggregationRangeOrder(grouping: PlatformObjectAggregationGroupBy): Map<string, number> | undefined {
  return grouping.kind === "ranges"
    ? new Map(grouping.ranges.map((range, index) => [stableAggregationKey(rangeBucketKey(range)), index]))
    : undefined;
}

function groupingBucketLimit(grouping: PlatformObjectAggregationGroupBy, limit: number): number {
  return grouping.kind === "values" && grouping.selection === "top"
    ? Math.min(limit, 1_000)
    : limit;
}

function objectAggregationBucketDefinition(
  grouping: Exclude<PlatformObjectAggregationGroupBy, { kind: "values" | "ranges" }>
): CalculationAggregationBucketDefinition {
  if (grouping.kind === "fixed_width") {
    return { kind: "number", method: "fixed_width", width: grouping.width };
  }
  return {
    kind: grouping.valueType,
    unit: grouping.unit,
    ...(grouping.size === undefined ? {} : { size: grouping.size })
  } as CalculationAggregationBucketDefinition;
}

function stableAggregationKey(value: unknown): string {
  return JSON.stringify(value) ?? "undefined";
}

function rangeBucketKey(range: { min: number; max: number; label?: string }): Record<string, unknown> {
  return {
    min: range.min,
    max: range.max,
    ...(range.label ? { label: range.label } : {})
  };
}

function appendAggregationMetric(
  bucket: ObjectAggregationAccumulator,
  value: unknown,
  metric: PlatformObjectAggregationMetric
): void {
  const operation = metric.operation;
  if (operation === "count") return;
  if (operation === "cardinality") {
    if (value !== undefined && value !== null) bucket.distinct.add(JSON.stringify(value));
    return;
  }
  const numericValue = aggregationNumericValue(value, metric.valueType ?? "number");
  if (numericValue === null) return;
  bucket.numericCount += 1;
  bucket.sum += numericValue;
  bucket.min = Math.min(bucket.min, numericValue);
  bucket.max = Math.max(bucket.max, numericValue);
  if (operation === "median") bucket.numericValues.push(numericValue);
}

function aggregationMetricValue(
  bucket: ObjectAggregationAccumulator,
  metric: PlatformObjectAggregationMetric
): number | string | null {
  const operation = metric.operation;
  if (operation === "count") return bucket.objectCount;
  if (operation === "cardinality") return bucket.distinct.size;
  if (bucket.numericCount === 0) return null;
  const numericValue = operation === "sum"
    ? bucket.sum
    : operation === "average"
      ? bucket.sum / bucket.numericCount
      : operation === "median"
        ? medianAggregationValue(bucket.numericValues)
      : operation === "min"
        ? bucket.min
        : bucket.max;
  return temporalAggregationValue(numericValue, metric);
}

function medianAggregationValue(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function aggregationNumericValue(
  value: unknown,
  valueType: NonNullable<PlatformObjectAggregationMetric["valueType"]>
): number | null {
  if (valueType === "number") {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }
  const parsed = valueType === "date"
    ? parseCalculationDate(value)
    : parseCalculationTimestamp(value);
  return parsed.ok ? parsed.epochMilliseconds : null;
}

function temporalAggregationValue(
  value: number,
  metric: PlatformObjectAggregationMetric
): number | string {
  if (!metric.valueType || metric.valueType === "number" || metric.operation === "sum") return value;
  const epochMilliseconds = metric.valueType === "date"
    && (metric.operation === "average" || metric.operation === "median")
    ? Math.round(value / 86_400_000) * 86_400_000
    : value;
  const timestamp = new Date(epochMilliseconds).toISOString();
  return metric.valueType === "date" ? timestamp.slice(0, 10) : timestamp;
}

function queryPlatformObjectRecordsWithSql(
  records: PlatformObjectRecord[],
  request: PlatformObjectQueryRequest,
  sql: ParsedSqlQuery,
  fallbackLimit: number
): PlatformObjectQueryResponse {
  const objectTypeId = resolveSqlObjectType(records, sql.objectTypeId, request.objectTypeId);
  const limit = Math.max(1, Math.min(100, sql.limit ?? fallbackLimit));
  const matchesFilterExpression = platformObjectFilterMatcher(records);
  const filtered = records.filter((record) =>
    matchesObjectType(record, objectTypeId) &&
    matchesObjectProjectScope(record, request) &&
    matchesSqlWhere(record, sql.where) &&
    matchesObjectFilters(record, request.filters) &&
    matchesFilterExpression(record, request.filterExpression)
  );
  const projected = projectSqlRows(filtered, sql, limit);
  const responseRecords = sqlRecordsForResponse(filtered, sql, limit);
  const generatedAt = new Date().toISOString();
  const kernel = platformObjectQueryKernelReadModel(responseRecords, generatedAt);
  return {
    ok: true,
    kind: "object_query",
    generatedAt,
    objectTypeId,
    query: request.query,
    queryMode: "sql",
    total: filtered.length,
    items: responseRecords,
    page: { limit, nextCursor: null },
    columns: projected.columns,
    rows: projected.rows,
    ...(kernel ? { kernel } : {}),
    storage: platformObjectQueryStorageMetadata({
      source: "object_query_source",
      generatedAt
    })
  };
}

export function traversePlatformObjectLinks(
  records: PlatformObjectRecord[],
  request: PlatformObjectLinkTraversalRequest,
  targetType = objectLinkTargetResolver(records)
): PlatformObjectLinkTraversalResponse {
  const direction = request.direction ?? "outgoing";
  const limit = Math.max(1, Math.min(100, request.limit ?? 25));
  const source = records.find((record) =>
    record.objectTypeId === request.objectTypeId && record.objectId === request.objectId
  ) ?? null;
  const traversed = source
    ? direction === "incoming"
      ? incomingLinkRecords(records, request.linkTypeId, source, targetType)
      : outgoingLinkRecords(records, request.linkTypeId, source, targetType)
    : { objectIds: [], missingObjectIds: [], records: [] };
  const responseRecords = traversed.records.slice(0, limit);
  const generatedAt = new Date().toISOString();
  const kernelRecords = source ? [source, ...responseRecords] : responseRecords;
  const kernel = platformObjectQueryKernelReadModel(kernelRecords, generatedAt);
  return {
    ok: true,
    kind: "object_link_traversal",
    generatedAt,
    source,
    linkTypeId: request.linkTypeId,
    direction,
    total: traversed.records.length,
    objectIds: traversed.objectIds.slice(0, limit),
    missingObjectIds: traversed.missingObjectIds.slice(0, limit),
    records: responseRecords,
    ...(kernel ? { kernel } : {})
  };
}

function outgoingLinkRecords(
  records: PlatformObjectRecord[],
  linkTypeId: string,
  source: PlatformObjectRecord,
  targetType: ResolveLinkTarget
): PlatformObjectLinkTraversalSlice {
  const objectIds = uniqueObjectIds(source.links?.[linkTypeId] ?? []);
  const targetTypes = new Map(objectIds.map(id => [id, targetType(source, linkTypeId, id)]));
  const byObjectId = new Map(records.filter(record => targetTypes.get(record.objectId) === record.objectTypeId)
    .map(record => [record.objectId, record]));
  const linkedRecords = objectIds
    .map(objectId => byObjectId.get(objectId))
    .filter((record): record is PlatformObjectRecord => Boolean(record));
  return {
    objectIds,
    missingObjectIds: objectIds.filter(objectId => !byObjectId.has(objectId)),
    records: linkedRecords
  };
}

function incomingLinkRecords(
  records: PlatformObjectRecord[],
  linkTypeId: string,
  target: PlatformObjectRecord,
  targetType: ResolveLinkTarget
): PlatformObjectLinkTraversalSlice {
  const linkedRecords = records.filter(record => record.links?.[linkTypeId]?.includes(target.objectId)
    && targetType(record, linkTypeId, target.objectId) === target.objectTypeId);
  return {
    objectIds: linkedRecords.map((record) => record.objectId),
    missingObjectIds: [],
    records: linkedRecords
  };
}

function uniqueObjectIds(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function matchesObjectType(record: PlatformObjectRecord, objectTypeId?: string): boolean {
  return !objectTypeId || record.objectTypeId === objectTypeId;
}

function matchesObjectProjectScope(
  record: PlatformObjectRecord,
  request: PlatformObjectQueryRequest
): boolean {
  return objectRecordVisibleForRequest(record, request);
}

export function objectRecordVisibleForRequest(
  record: PlatformObjectRecord,
  request: Pick<PlatformObjectQueryRequest, "projectId" | "resourceId" | "scope">
): boolean {
  const binding = record.source?.dataSourceId
    ? parseOntologyProjectDatasetDataSourceId(record.source.dataSourceId)
    : null;
  if (!request.projectId) {
    return request.scope === "all" || !binding;
  }
  if (!binding) return false;
  return binding.projectId === request.projectId &&
    (!request.resourceId || binding.resourceId === request.resourceId);
}

function matchesObjectQuery(record: PlatformObjectRecord, query?: string): boolean {
  if (!query?.trim()) return true;
  return matchesPlatformObjectSearch(query, [
    record.objectTypeId,
    record.objectId,
    record.displayName,
    ...Object.values(record.properties)
  ]);
}

function matchesObjectFilters(record: PlatformObjectRecord, filters?: Record<string, unknown>): boolean {
  return matchesPlatformObjectPropertyFilters(record.properties, filters);
}

export function platformObjectQueryKernelReadModel(
  records: PlatformObjectRecord[],
  generatedAt: string
): PlatformObjectQueryResponse["kernel"] | undefined {
  return platformDatasetKernelReadModelFromObjectIndexRecords(records, {
    generatedAt
  });
}

export function parseObjectSqlQuery(query?: string, strict = false): ParsedSqlQuery | null {
  let sql = normalizedSqlText(query);
  if (!sql || !/^select\b/i.test(sql)) return null;
  const limitMatch = sql.match(/\s+limit\s+(\d+)\s*$/i);
  const limit = limitMatch ? Number(limitMatch[1]) : undefined;
  if (limitMatch?.index !== undefined) {
    sql = sql.slice(0, limitMatch.index).trim();
  }
  const orderByMatch = sql.match(/\s+order\s+by\s+([\s\S]+)$/i);
  const orderBy = orderByMatch ? parseSqlOrderBy(orderByMatch[1]) : [];
  if (strict && orderByMatch && orderBy.length !== splitSqlList(orderByMatch[1]).length) return null;
  if (orderByMatch?.index !== undefined) {
    sql = sql.slice(0, orderByMatch.index).trim();
  }
  const groupByMatch = sql.match(/\s+group\s+by\s+([\s\S]+)$/i);
  const groupBy = groupByMatch ? parseSqlGroupBy(groupByMatch[1]) : [];
  if (strict && groupByMatch && splitSqlList(groupByMatch[1]).some((field) => !/^[`"\w.\-]+$/u.test(field))) return null;
  if (groupByMatch?.index !== undefined) {
    sql = sql.slice(0, groupByMatch.index).trim();
  }
  const match = sql.match(/^select\s+([\s\S]+?)\s+from\s+([`"\w.\-]+)(?:\s+where\s+([\s\S]*))?$/i);
  if (!match) return null;
  const selectText = match[1].trim();
  const distinct = /^distinct\b/i.test(selectText);
  const expressions = distinct ? selectText.replace(/^distinct\b/i, "").trim() : selectText;
  const select = parseSqlSelectList(expressions);
  if (!select.length || (strict && select.length !== splitSqlList(expressions).length)) return null;
  const where = strict
    ? splitSqlConjunctions(match[3] ?? "").map((condition) => parseSqlWhereCondition(condition, true))
    : parseSqlWhere(match[3]);
  if (where.some((condition) => condition === null)) return null;
  return {
    objectTypeId: cleanSqlIdentifier(match[2]),
    select,
    distinct,
    where: where.filter((condition): condition is SqlWhereCondition => condition !== null),
    groupBy,
    orderBy,
    ...(limit ? { limit } : {})
  };
}

function normalizedSqlText(query?: string): string {
  return (query ?? "")
    .trim()
    .replace(/^```sql\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .replace(/[;\u3002]\s*$/u, "")
    .trim();
}

function parseSqlSelectList(selectText: string): SqlSelectExpression[] {
  return splitSqlList(selectText)
    .map(parseSqlSelectExpression)
    .filter((expression): expression is SqlSelectExpression => Boolean(expression));
}

function parseSqlSelectExpression(text: string): SqlSelectExpression | null {
  const expression = text.trim();
  if (expression === "*") return { kind: "all" };
  const aggregate = expression.match(/^(count|sum|avg|min|max)\s*\(\s*(distinct\s+)?(\*|[`"\w.\-]+)\s*\)(?:\s+as\s+([`"\w.\-]+))?$/i);
  if (aggregate) {
    const fn = aggregate[1].toLowerCase() as SqlAggregateFunction;
    const field = aggregate[3] === "*" ? undefined : cleanSqlIdentifier(aggregate[3]);
    return {
      kind: "aggregate",
      aggregate: fn,
      ...(field ? { field } : {}),
      alias: cleanSqlIdentifier(aggregate[4] ?? defaultAggregateAlias(fn, field)),
      distinct: Boolean(aggregate[2])
    };
  }
  const field = expression.match(/^([`"\w.\-]+)(?:\s+as\s+([`"\w.\-]+))?$/i);
  if (!field) return null;
  const fieldName = cleanSqlIdentifier(field[1]);
  return {
    kind: "field",
    field: fieldName,
    alias: cleanSqlIdentifier(field[2] ?? fieldName)
  };
}

function parseSqlWhere(whereText?: string): SqlWhereCondition[] {
  if (!whereText?.trim()) return [];
  return splitSqlConjunctions(whereText).map((condition) =>
    parseSqlWhereCondition(condition) ?? unsupportedSqlWhereCondition()
  );
}

function parseSqlGroupBy(groupByText: string): string[] {
  return splitSqlList(groupByText)
    .map(cleanSqlIdentifier)
    .filter(Boolean);
}

function parseSqlOrderBy(orderByText: string): SqlOrderExpression[] {
  return splitSqlList(orderByText)
    .map((part): SqlOrderExpression | null => {
      const match = part.trim().match(/^([`"\w.\-]+)(?:\s+(asc|desc))?$/i);
      if (!match) return null;
      return {
        field: cleanSqlIdentifier(match[1]),
        direction: (match[2]?.toLowerCase() === "desc" ? "desc" : "asc")
      };
    })
    .filter((expression): expression is SqlOrderExpression => Boolean(expression));
}

function parseSqlWhereCondition(text: string, strict = false): SqlWhereCondition | null {
  const condition = stripWrappingParentheses(text.trim());
  const lower = condition.match(/^lower\s*\(\s*([`"\w.\-]+)\s*\)\s*(=|!=|<>|ilike|like|>=|<=|>|<)\s*([\s\S]+)$/i);
  if (lower) {
    if (strict && !isObjectSqlLiteral(lower[3])) return null;
    return {
      field: cleanSqlIdentifier(lower[1]),
      operator: lower[2].toUpperCase() as SqlComparisonOperator,
      expected: parseSqlLiteral(lower[3]),
      lower: true
    };
  }
  const plain = condition.match(/^([`"\w.\-]+)\s*(=|!=|<>|ilike|like|>=|<=|>|<)\s*([\s\S]+)$/i);
  if (!plain) return null;
  if (strict && !isObjectSqlLiteral(plain[3])) return null;
  return {
    field: cleanSqlIdentifier(plain[1]),
    operator: plain[2].toUpperCase() as SqlComparisonOperator,
    expected: parseSqlLiteral(plain[3]),
    lower: false
  };
}

function isObjectSqlLiteral(text: string): boolean {
  return /^(?:'(?:''|[^'])*'|true|false|[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?)$/iu.test(text.trim());
}

function matchesSqlWhere(record: PlatformObjectRecord, conditions: SqlWhereCondition[]): boolean {
  return conditions.every((condition) => matchesSqlCondition(record, condition));
}

function matchesSqlCondition(record: PlatformObjectRecord, condition: SqlWhereCondition): boolean {
  const actual = valueAtObjectField(record, condition.field);
  if (condition.operator === "LIKE" || condition.operator === "ILIKE") {
    const caseInsensitive = condition.lower || condition.operator === "ILIKE";
    const actualText = caseInsensitive
      ? String(actual ?? "").toLowerCase()
      : String(actual ?? "");
    const expectedText = caseInsensitive
      ? String(condition.expected ?? "").toLowerCase()
      : String(condition.expected ?? "");
    return sqlLikePattern(expectedText).test(actualText);
  }
  if (["<", "<=", ">", ">="].includes(condition.operator)) {
    const compared = compareSqlValues(
      condition.lower ? comparableSqlValue(actual, true) : actual,
      condition.lower ? comparableSqlValue(condition.expected, true) : condition.expected
    );
    if (condition.operator === "<") return compared < 0;
    if (condition.operator === "<=") return compared <= 0;
    if (condition.operator === ">") return compared > 0;
    return compared >= 0;
  }
  const caseInsensitiveText = condition.lower || typeof actual === "string";
  const actualComparable = comparableSqlValue(actual, caseInsensitiveText);
  const expectedComparable = comparableSqlValue(condition.expected, caseInsensitiveText);
  const equal = actualComparable === expectedComparable;
  return condition.operator === "!=" || condition.operator === "<>" ? !equal : equal;
}

function projectSqlRows(
  records: PlatformObjectRecord[],
  sql: ParsedSqlQuery,
  limit: number
): { columns: string[]; rows: Array<Record<string, unknown>> } {
  const { select } = sql;
  if (sql.groupBy.length) {
    return projectGroupedSqlRows(records, sql, limit);
  }
  if (select.some((expression) => expression.kind === "aggregate")) {
    const columns = select.map((expression) => expression.kind === "aggregate" ? expression.alias : expression.kind === "field" ? expression.alias : "records");
    const row = Object.fromEntries(select.map((expression) => [
      expression.kind === "aggregate" ? expression.alias : expression.kind === "field" ? expression.alias : "records",
      expression.kind === "aggregate" ? aggregateSqlValue(records, expression) : null
    ]));
    return { columns, rows: [row] };
  }
  const orderedRecords = orderSqlRecords(records, sql.orderBy);
  if (select.length === 1 && select[0].kind === "all") {
    const rows = uniqueSqlRowsIfNeeded(orderedRecords.map(sqlRecordRow), sql.distinct).slice(0, limit);
    const columns = uniqueColumns(rows);
    return { columns, rows };
  }
  const fieldSelections = select.filter((expression): expression is Extract<SqlSelectExpression, { kind: "field" }> =>
    expression.kind === "field"
  );
  const columns = fieldSelections.map((expression) => expression.alias);
  const rows = orderedRecords.map((record) =>
    Object.fromEntries(fieldSelections.map((expression) => [expression.alias, valueAtObjectField(record, expression.field)]))
  );
  return { columns, rows: uniqueSqlRowsIfNeeded(rows, sql.distinct).slice(0, limit) };
}

function uniqueSqlRowsIfNeeded(
  rows: Array<Record<string, unknown>>,
  distinct: boolean
): Array<Record<string, unknown>> {
  if (!distinct) return rows;
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = JSON.stringify(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function sqlRecordsForResponse(
  records: PlatformObjectRecord[],
  sql: ParsedSqlQuery,
  limit: number
): PlatformObjectRecord[] {
  if (sql.groupBy.length || sql.select.some((expression) => expression.kind === "aggregate")) {
    return records.slice(0, limit);
  }
  return orderSqlRecords(records, sql.orderBy).slice(0, limit);
}

function projectGroupedSqlRows(
  records: PlatformObjectRecord[],
  sql: ParsedSqlQuery,
  limit: number
): { columns: string[]; rows: Array<Record<string, unknown>> } {
  const groups = new Map<string, { records: PlatformObjectRecord[]; values: Record<string, unknown> }>();
  for (const record of records) {
    const values = Object.fromEntries(sql.groupBy.map((field) => [field, valueAtObjectField(record, field)]));
    const key = JSON.stringify(sql.groupBy.map((field) => values[field]));
    const group = groups.get(key);
    if (group) {
      group.records.push(record);
    } else {
      groups.set(key, { records: [record], values });
    }
  }

  const columns = sql.select.map((expression) =>
    expression.kind === "aggregate"
      ? expression.alias
      : expression.kind === "field"
        ? expression.alias
        : "records"
  );
  const rows = Array.from(groups.values()).map((group) =>
    Object.fromEntries(sql.select.map((expression) => {
      const column = expression.kind === "aggregate"
        ? expression.alias
        : expression.kind === "field"
          ? expression.alias
          : "records";
      if (expression.kind === "aggregate") {
        return [column, aggregateSqlValue(group.records, expression)];
      }
      if (expression.kind === "field") {
        return [column, group.values[expression.field] ?? valueAtObjectField(group.records[0], expression.field)];
      }
      return [column, group.records.length];
    }))
  );

  return {
    columns,
    rows: orderSqlRowsByObject(rows, sql.orderBy).slice(0, limit)
  };
}

function orderSqlRecords(records: PlatformObjectRecord[], orderBy: SqlOrderExpression[]): PlatformObjectRecord[] {
  if (!orderBy.length) return records;
  return [...records].sort((left, right) => compareSqlOrderValues(
    (field) => valueAtObjectField(left, field),
    (field) => valueAtObjectField(right, field),
    orderBy
  ));
}

function orderSqlRowsByObject(rows: Array<Record<string, unknown>>, orderBy: SqlOrderExpression[]): Array<Record<string, unknown>> {
  if (!orderBy.length) return rows;
  return [...rows].sort((left, right) => compareSqlOrderValues(
    (field) => valueAtSqlRow(left, field),
    (field) => valueAtSqlRow(right, field),
    orderBy
  ));
}

function compareSqlOrderValues(
  leftValue: (field: string) => unknown,
  rightValue: (field: string) => unknown,
  orderBy: SqlOrderExpression[]
): number {
  for (const order of orderBy) {
    const compared = compareSqlValues(leftValue(order.field), rightValue(order.field));
    if (compared !== 0) return order.direction === "desc" ? -compared : compared;
  }
  return 0;
}

function valueAtSqlRow(row: Record<string, unknown>, field: string): unknown {
  if (Object.prototype.hasOwnProperty.call(row, field)) return row[field];
  const normalized = normalizedIdentifier(field);
  const key = Object.keys(row).find((candidate) => normalizedIdentifier(candidate) === normalized);
  return key ? row[key] : undefined;
}

function compareSqlValues(left: unknown, right: unknown): number {
  const leftMissing = left === undefined || left === null || left === "";
  const rightMissing = right === undefined || right === null || right === "";
  if (leftMissing && rightMissing) return 0;
  if (leftMissing) return 1;
  if (rightMissing) return -1;
  const leftNumber = Number(left);
  const rightNumber = Number(right);
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
    return leftNumber === rightNumber ? 0 : leftNumber < rightNumber ? -1 : 1;
  }
  return String(left).localeCompare(String(right));
}

function aggregateSqlValue(
  records: PlatformObjectRecord[],
  expression: Extract<SqlSelectExpression, { kind: "aggregate" }>
): unknown {
  if (expression.aggregate === "count") {
    if (!expression.field) return records.length;
    return aggregateRawValues(records, expression).length;
  }
  const rawValues = aggregateRawValues(records, expression);
  if (!rawValues.length) return 0;
  if (expression.aggregate === "min" || expression.aggregate === "max") {
    return rawValues.reduce((selected, value) => {
      const compared = compareSqlValues(value, selected);
      return expression.aggregate === "min"
        ? compared < 0 ? value : selected
        : compared > 0 ? value : selected;
    }, rawValues[0]);
  }
  const values = rawValues
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value));
  if (!values.length) return 0;
  if (expression.aggregate === "sum") return values.reduce((total, value) => total + value, 0);
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function aggregateRawValues(
  records: PlatformObjectRecord[],
  expression: Extract<SqlSelectExpression, { kind: "aggregate" }>
): unknown[] {
  const values = records
    .map((record) => valueAtObjectField(record, expression.field ?? ""))
    .filter((value) => value !== undefined && value !== null && value !== "");
  if (!expression.distinct) return values;
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = JSON.stringify(value);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function sqlRecordRow(record: PlatformObjectRecord): Record<string, unknown> {
  return {
    objectTypeId: record.objectTypeId,
    objectId: record.objectId,
    displayName: record.displayName,
    ...record.properties
  };
}

function valueAtObjectField(record: PlatformObjectRecord, field: string): unknown {
  const normalized = normalizedIdentifier(field);
  if (normalized === "objecttypeid") return record.objectTypeId;
  if (normalized === "objectid" || normalized === "id") return record.objectId;
  if (normalized === "displayname" || normalized === "name") return record.displayName;
  if (Object.prototype.hasOwnProperty.call(record.properties, field)) return record.properties[field];
  const key = Object.keys(record.properties).find((candidate) => normalizedIdentifier(candidate) === normalized);
  return key ? record.properties[key] : undefined;
}

function resolveSqlObjectType(
  records: PlatformObjectRecord[],
  sqlObjectTypeId?: string,
  requestedObjectTypeId?: string
): string | undefined {
  if (requestedObjectTypeId) return requestedObjectTypeId;
  if (!sqlObjectTypeId) return undefined;
  const objectTypeIds = Array.from(new Set(records.map((record) => record.objectTypeId)));
  const normalizedSql = normalizedIdentifier(sqlObjectTypeId);
  return objectTypeIds.find((objectTypeId) => objectTypeId === sqlObjectTypeId)
    ?? objectTypeIds.find((objectTypeId) => normalizedIdentifier(objectTypeId) === normalizedSql)
    ?? objectTypeIds.find((objectTypeId) => normalizedIdentifier(objectTypeId) === `${normalizedSql}s`)
    ?? objectTypeIds.find((objectTypeId) => `${normalizedIdentifier(objectTypeId)}s` === normalizedSql)
    ?? sqlObjectTypeId;
}

function splitSqlList(text: string): string[] {
  return splitSqlTopLevel(text, ",");
}

function splitSqlConjunctions(text: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: string | null = null;
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text.slice(index, index + 5);
    if ((char === "'" || char === "\"") && text[index - 1] !== "\\") {
      quote = quote === char ? null : quote ?? char;
    } else if (!quote && char === "(") {
      depth += 1;
    } else if (!quote && char === ")") {
      depth = Math.max(0, depth - 1);
    }
    if (!quote && depth === 0 && /^\s+and\s+/i.test(text.slice(index))) {
      parts.push(current.trim());
      current = "";
      index += next.match(/^\s+and\s+/i)?.[0].length ?? 0;
      index -= 1;
      continue;
    }
    current += char;
  }
  parts.push(current.trim());
  return parts.filter(Boolean);
}

function splitSqlTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: string | null = null;
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if ((char === "'" || char === "\"") && text[index - 1] !== "\\") {
      quote = quote === char ? null : quote ?? char;
    } else if (!quote && char === "(") {
      depth += 1;
    } else if (!quote && char === ")") {
      depth = Math.max(0, depth - 1);
    }
    if (!quote && depth === 0 && char === separator) {
      parts.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current.trim());
  return parts.filter(Boolean);
}

function stripWrappingParentheses(text: string): string {
  let value = text.trim();
  while (value.startsWith("(") && value.endsWith(")")) {
    value = value.slice(1, -1).trim();
  }
  return value;
}

function parseSqlLiteral(text: string): unknown {
  const value = text.trim().replace(/[;\u3002]\s*$/u, "");
  if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith("\"") && value.endsWith("\""))) {
    return value.slice(1, -1).replace(/''/g, "'").replace(/\\"/g, "\"");
  }
  const number = Number(value);
  if (Number.isFinite(number)) return number;
  return cleanSqlIdentifier(value);
}

function cleanSqlIdentifier(value: string): string {
  const trimmed = value.trim();
  const unquoted = ((trimmed.startsWith("`") && trimmed.endsWith("`")) || (trimmed.startsWith("\"") && trimmed.endsWith("\"")))
    ? trimmed.slice(1, -1)
    : trimmed;
  return unquoted.split(".").pop()?.trim() ?? unquoted;
}

function normalizedIdentifier(value: string): string {
  return cleanSqlIdentifier(value).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function defaultAggregateAlias(fn: SqlAggregateFunction, field?: string): string {
  if (fn === "count") return "count";
  return `${fn}_${field ?? "value"}`.replace(/[^a-zA-Z0-9_]/g, "_");
}

function unsupportedSqlWhereCondition(): SqlWhereCondition {
  return {
    field: "__foundry_platform_unsupported_sql_condition__",
    operator: "=",
    expected: "__foundry_platform_unsupported_sql_condition_expected__",
    lower: false
  };
}

function comparableSqlValue(value: unknown, lower: boolean): string {
  const text = String(value ?? "").trim();
  return lower ? text.toLowerCase() : text;
}

function sqlLikePattern(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/%/g, ".*")
    .replace(/_/g, ".");
  return new RegExp(`^${escaped}$`, "i");
}

function uniqueColumns(rows: Array<Record<string, unknown>>): string[] {
  return Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
}
