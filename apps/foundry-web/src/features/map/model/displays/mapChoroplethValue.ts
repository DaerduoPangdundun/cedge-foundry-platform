import {
  analyzeCalculationExpression,
  validateCalculationExpression,
  type CalculationExpression
} from "#shared";
import {
  PLATFORM_MAP_CHOROPLETH_MAX_REFERENCES,
  type PlatformMapChoroplethValueDefinition
} from "#shared/map-choropleth";
import type { PlatformObjectAggregationMetric } from "#shared/objects";

export function parseMapChoroplethValue(
  value: unknown
): PlatformMapChoroplethValueDefinition | undefined {
  if (!record(value)) return undefined;
  if (value.kind === "standard") {
    const metric = parseMetric(value.metric);
    return metric ? { kind: "standard", metric } : undefined;
  }
  if (
    value.kind !== "expression"
    || !Array.isArray(value.aggregations)
    || !Array.isArray(value.regionProperties)
    || !value.aggregations.length
    || value.aggregations.length + value.regionProperties.length
      > PLATFORM_MAP_CHOROPLETH_MAX_REFERENCES
  ) return undefined;
  const aggregationIds = new Set<string>();
  const aggregations = value.aggregations.flatMap((candidate) => {
    if (!record(candidate)) return [];
    const id = referenceId(candidate.id, aggregationIds);
    const metric = parseMetric(candidate.metric);
    return id && metric ? [{ id, metric }] : [];
  });
  const regionIds = new Set<string>();
  const regionProperties = value.regionProperties.flatMap((candidate) => {
    if (!record(candidate)) return [];
    const id = referenceId(candidate.id, regionIds);
    const propertyId = text(candidate.propertyId);
    return id && propertyId ? [{ id, propertyId }] : [];
  });
  if (
    aggregations.length !== value.aggregations.length
    || regionProperties.length !== value.regionProperties.length
  ) return undefined;
  const expression = value.expression as CalculationExpression;
  const validation = validateCalculationExpression(expression);
  if (!validation.ok) return undefined;
  const analysis = analyzeCalculationExpression(expression);
  const allowedPaths = new Set([
    ...aggregations.map(({ id }) => `aggregations.${id}`),
    ...regionProperties.map(({ id }) => `region.${id}`)
  ]);
  if (
    !analysis.inputPaths.length
    || analysis.inputPaths.some((path) => !allowedPaths.has(path))
    || analysis.inferredType !== "number" && analysis.inferredType !== "unknown"
  ) return undefined;
  return {
    kind: "expression",
    aggregations,
    regionProperties,
    expression
  };
}

export function parseMapChoroplethMetric(
  value: unknown
): PlatformObjectAggregationMetric | undefined {
  return parseMetric(value);
}

function parseMetric(value: unknown): PlatformObjectAggregationMetric | undefined {
  if (!record(value)) return undefined;
  if (value.operation === "count") return { operation: "count" };
  if (
    value.operation !== "sum"
    && value.operation !== "average"
    && value.operation !== "min"
    && value.operation !== "max"
    && value.operation !== "cardinality"
  ) return undefined;
  const propertyId = text(value.propertyId);
  if (!propertyId || value.valueType && value.valueType !== "number") return undefined;
  return {
    operation: value.operation,
    propertyId,
    ...(
      value.operation !== "cardinality" && value.valueType === "number"
        ? { valueType: "number" as const }
        : {}
    )
  };
}

function referenceId(value: unknown, identities: Set<string>): string | undefined {
  const id = text(value);
  if (
    !id
    || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(id)
    || identities.has(id)
  ) return undefined;
  identities.add(id);
  return id;
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
