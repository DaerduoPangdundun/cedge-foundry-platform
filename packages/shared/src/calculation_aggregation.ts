import type { CalculationProblem } from "./calculation.js";
import {
  parseCalculationDate,
  parseCalculationTimestamp
} from "./domains/calculation/calculation_temporal.js";

export type CalculationAggregationReducer =
  | "average"
  | "cardinality"
  | "count"
  | "max"
  | "median"
  | "min"
  | "percentile"
  | "standard_deviation_population"
  | "standard_deviation_sample"
  | "sum"
  | "variance_population"
  | "variance_sample";
export type CalculationAggregationMissingValuePolicy = "fail" | "skip";
export type CalculationAggregationValueType = "number" | "date" | "timestamp";

export interface CalculationRange<T extends number | string = number | string> {
  min: T;
  max: T;
}

export type CalculationAggregationTemporalUnit =
  | "year"
  | "quarter"
  | "month"
  | "week"
  | "day"
  | "hour"
  | "minute"
  | "second";

export type CalculationAggregationBucketDefinition =
  | {
    kind: "number";
    method: "fixed_width";
    width: number;
    offset?: number;
  }
  | {
    kind: "date";
    unit: "year" | "quarter" | "month" | "week" | "day";
    size?: number;
  }
  | {
    kind: "timestamp";
    unit: CalculationAggregationTemporalUnit;
    size?: number;
  };

export type CalculationBucketKey = boolean | number | string | CalculationRange;

export interface CalculationAggregationDimension {
  id: string;
  path: string;
  bucket?: CalculationAggregationBucketDefinition;
}

export interface CalculationAggregationDefinition {
  id: string;
  dimensions:
    | []
    | [CalculationAggregationDimension]
    | [CalculationAggregationDimension, CalculationAggregationDimension];
  reducer: CalculationAggregationReducer;
  valuePath?: string;
  valueType?: CalculationAggregationValueType;
  percentile?: number;
  missingValuePolicy?: CalculationAggregationMissingValuePolicy;
}

export type CalculationAggregationMetric = number | string;

export interface CalculationSingleBucket {
  key: CalculationBucketKey;
  value: CalculationAggregationMetric;
}

export interface CalculationNestedBucket {
  key: CalculationBucketKey;
  value: CalculationSingleBucket[];
}

export interface CalculationTwoDimensionalAggregation {
  buckets: CalculationSingleBucket[];
}

export interface CalculationThreeDimensionalAggregation {
  buckets: CalculationNestedBucket[];
}

export type CalculationAggregationValue =
  | CalculationAggregationMetric
  | CalculationTwoDimensionalAggregation
  | CalculationThreeDimensionalAggregation;

export type CalculationAggregationResult =
  | { ok: true; value: CalculationAggregationValue; problems: [] }
  | { ok: false; value: null; problems: CalculationProblem[] };

export interface CalculationAggregationOptions {
  maxItems?: number;
  maxBuckets?: number;
}

const DEFAULT_MAX_ITEMS = 100_000;
const DEFAULT_MAX_BUCKETS = 10_000;

type Accumulator = {
  count: number;
  distinct: Set<string>;
  maximum: number;
  minimum: number;
  sum: number;
  values: number[];
};

type BucketAccumulator = {
  keys: CalculationBucketKey[];
  value: Accumulator;
};

export function evaluateCalculationAggregation(
  definition: CalculationAggregationDefinition,
  items: readonly Record<string, unknown>[],
  options: CalculationAggregationOptions = {}
): CalculationAggregationResult {
  const definitionProblem = validateCalculationAggregationDefinition(definition)[0];
  if (definitionProblem) return failed(definitionProblem);
  const maxItems = boundedLimit(options.maxItems, DEFAULT_MAX_ITEMS);
  const maxBuckets = boundedLimit(options.maxBuckets, DEFAULT_MAX_BUCKETS);
  if (items.length > maxItems) {
    return failed(problem(
      "calculation_collection_limit_exceeded",
      `Calculation aggregation input exceeds ${maxItems} items.`,
      "$"
    ));
  }

  const buckets = new Map<string, BucketAccumulator>();
  if (definition.dimensions.length === 0) {
    buckets.set("", newBucket([]));
  }
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    const keys: CalculationBucketKey[] = [];
    let skipItem = false;
    for (const dimension of definition.dimensions) {
      const rawKey = resolvePath(item, dimension.path);
      if (rawKey === undefined || rawKey === null) {
        if (definition.missingValuePolicy === "skip") {
          skipItem = true;
          break;
        }
        return failed(problem(
          "calculation_input_missing",
          `Aggregation dimension ${dimension.id} is missing at item ${index}.`,
          `$.items[${index}]`,
          dimension.path
        ));
      }
      const key = calculationAggregationBucketKey(rawKey, dimension.bucket);
      if (!key) {
        return failed(problem(
          "calculation_input_type_mismatch",
          `Aggregation dimension ${dimension.id} has an unsupported bucket key at item ${index}.`,
          `$.items[${index}]`,
          dimension.path
        ));
      }
      keys.push(key);
    }
    if (skipItem) continue;

    const aggregationItemValue = aggregationValue(definition, item, index);
    if (!aggregationItemValue.ok) {
      if (definition.missingValuePolicy === "skip" && aggregationItemValue.missing) continue;
      return failed(aggregationItemValue.problem);
    }
    const encodedKey = keys.map(encodeBucketKey).join("\u0000");
    let bucket = buckets.get(encodedKey);
    if (!bucket) {
      if (buckets.size >= maxBuckets) {
        return failed(problem(
          "calculation_bucket_limit_exceeded",
          `Calculation aggregation exceeds ${maxBuckets} buckets.`,
          "$"
        ));
      }
      bucket = newBucket(keys);
      buckets.set(encodedKey, bucket);
    }
    bucket.value.count += 1;
    if (definition.reducer === "cardinality") {
      bucket.value.distinct.add(encodeScalarValue(aggregationItemValue.value));
    } else if (definition.reducer !== "count") {
      const numericValue = aggregationItemValue.value as number;
      bucket.value.sum += numericValue;
      bucket.value.minimum = Math.min(bucket.value.minimum, numericValue);
      bucket.value.maximum = Math.max(bucket.value.maximum, numericValue);
      bucket.value.values.push(numericValue);
    }
  }

  const ordered = [...buckets.entries()]
    .sort(([, left], [, right]) => compareBucketKeyLists(left.keys, right.keys))
    .map(([, bucket]) => bucket);
  if (definition.dimensions.length === 0) {
    const accumulator = ordered[0]!.value;
    const invalid = invalidReducerInput(accumulator, definition);
    if (invalid) return failed(invalid);
    return { ok: true, value: reduce(accumulator, definition), problems: [] };
  }
  for (const bucket of ordered) {
    const invalid = invalidReducerInput(bucket.value, definition);
    if (invalid) return failed(invalid);
  }
  if (definition.dimensions.length === 1) {
    return {
      ok: true,
      value: {
        buckets: ordered.map((bucket) => ({
          key: bucket.keys[0]!,
          value: reduce(bucket.value, definition)
        }))
      },
      problems: []
    };
  }

  const outer = new Map<string, { key: CalculationBucketKey; buckets: CalculationSingleBucket[] }>();
  for (const bucket of ordered) {
    const outerKey = encodeBucketKey(bucket.keys[0]!);
    const group = outer.get(outerKey) ?? { key: bucket.keys[0]!, buckets: [] };
    group.buckets.push({
      key: bucket.keys[1]!,
      value: reduce(bucket.value, definition)
    });
    outer.set(outerKey, group);
  }
  return {
    ok: true,
    value: {
      buckets: [...outer.values()].map((group) => ({
        key: group.key,
        value: group.buckets
      }))
    },
    problems: []
  };
}

export function validateCalculationAggregationDefinition(
  definition: CalculationAggregationDefinition
): CalculationProblem[] {
  if (!definition.id.trim()) {
    return [problem("calculation_invalid_definition", "Aggregation definition requires an id.", "$")];
  }
  if (definition.dimensions.length > 2) {
    return [problem(
      "calculation_invalid_definition",
      "Aggregation supports zero, one, or two dimensions.",
      "$.dimensions"
    )];
  }
  if (![
    "average", "cardinality", "count", "max", "median", "min", "percentile",
    "standard_deviation_population", "standard_deviation_sample", "sum",
    "variance_population", "variance_sample"
  ].includes(definition.reducer)) {
    return [problem(
      "calculation_invalid_definition",
      `Aggregation reducer is unsupported: ${String(definition.reducer)}.`,
      "$.reducer"
    )];
  }
  const ids = new Set<string>();
  for (const dimension of definition.dimensions) {
    if (!dimension.id.trim() || ids.has(dimension.id) || !safePath(dimension.path)) {
      return [problem(
        "calculation_invalid_definition",
        `Aggregation dimension is invalid or duplicated: ${dimension.id}.`,
        "$.dimensions",
        dimension.path
      )];
    }
    ids.add(dimension.id);
    const bucketProblem = validateCalculationAggregationBucketDefinition(
      dimension.bucket,
      dimension.path
    );
    if (bucketProblem) return [bucketProblem];
  }
  if (definition.reducer !== "count" && !safePath(definition.valuePath ?? "")) {
    return [problem(
      "calculation_invalid_definition",
      `Aggregation reducer ${definition.reducer} requires a safe valuePath.`,
      "$.valuePath",
      definition.valuePath
    )];
  }
  const valueType = definition.valueType ?? "number";
  if (!["number", "date", "timestamp"].includes(valueType)) {
    return [problem(
      "calculation_invalid_definition",
      `Aggregation valueType is unsupported: ${String(valueType)}.`,
      "$.valueType"
    )];
  }
  if (
    valueType !== "number"
    && !["average", "max", "min"].includes(definition.reducer)
  ) {
    return [problem(
      "calculation_invalid_definition",
      `Aggregation reducer ${definition.reducer} does not support valueType ${valueType}.`,
      "$.valueType"
    )];
  }
  if (definition.reducer === "percentile") {
    if (
      typeof definition.percentile !== "number"
      || !Number.isFinite(definition.percentile)
      || definition.percentile < 0
      || definition.percentile > 100
    ) {
      return [problem(
        "calculation_invalid_definition",
        "Percentile reducer requires a finite percentile from 0 to 100.",
        "$.percentile"
      )];
    }
  } else if (definition.percentile !== undefined) {
    return [problem(
      "calculation_invalid_definition",
      "percentile is only valid for the percentile reducer.",
      "$.percentile"
    )];
  }
  return [];
}

function aggregationValue(
  definition: CalculationAggregationDefinition,
  item: Record<string, unknown>,
  index: number
):
  | { ok: true; value: boolean | number | string }
  | { ok: false; missing: boolean; problem: CalculationProblem } {
  if (definition.reducer === "count") return { ok: true, value: 1 };
  const raw = resolvePath(item, definition.valuePath!);
  if (raw === undefined || raw === null) {
    return {
      ok: false,
      missing: true,
      problem: problem(
        "calculation_input_missing",
        `Aggregation value is missing at item ${index}.`,
        `$.items[${index}]`,
        definition.valuePath
      )
    };
  }
  if (
    definition.reducer === "cardinality"
    && (typeof raw === "string" || typeof raw === "boolean"
      || (typeof raw === "number" && Number.isFinite(raw)))
  ) {
    return { ok: true, value: raw };
  }
  const valueType = definition.valueType ?? "number";
  if (valueType === "date" || valueType === "timestamp") {
    const temporal = valueType === "date"
      ? parseCalculationDate(raw)
      : parseCalculationTimestamp(raw);
    if (!temporal.ok) {
      return {
        ok: false,
        missing: false,
        problem: problem(
          valueType === "date" ? "calculation_invalid_date" : "calculation_invalid_timestamp",
          temporal.error,
          `$.items[${index}]`,
          definition.valuePath
        )
      };
    }
    return { ok: true, value: temporal.epochMilliseconds };
  }
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return {
      ok: false,
      missing: false,
      problem: problem(
        definition.reducer === "cardinality"
          ? "calculation_input_type_mismatch"
          : "calculation_invalid_number",
        definition.reducer === "cardinality"
          ? `Aggregation cardinality value must be a string, boolean, or finite number at item ${index}.`
          : `Aggregation value must be a finite number at item ${index}.`,
        `$.items[${index}]`,
        definition.valuePath
      )
    };
  }
  return { ok: true, value: raw };
}

export function calculationAggregationBucketKey(
  value: unknown,
  definition?: CalculationAggregationBucketDefinition
): CalculationBucketKey | null {
  if (definition?.kind === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    const start = normalizeZero(
      Math.floor((value - (definition.offset ?? 0)) / definition.width) * definition.width
      + (definition.offset ?? 0)
    );
    return { min: start, max: normalizeZero(start + definition.width) };
  }
  if (definition?.kind === "date" || definition?.kind === "timestamp") {
    return temporalBucketKey(value, definition);
  }
  if (
    typeof value === "string"
    || typeof value === "boolean"
    || (typeof value === "number" && Number.isFinite(value))
  ) return value;
  if (!record(value)) return null;
  const min = value.min;
  const max = value.max;
  if (
    (typeof min !== "number" && typeof min !== "string")
    || typeof max !== typeof min
    || (typeof min === "number" && (!Number.isFinite(min) || !Number.isFinite(max)))
    || (typeof min === "number" && min > (max as number))
    || (typeof min === "string" && compareStableStrings(min, max as string) > 0)
  ) {
    return null;
  }
  return { min, max: max as number | string };
}

function compareStableStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareBucketKeyLists(
  left: CalculationBucketKey[],
  right: CalculationBucketKey[]
): number {
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const leftKey = left[index];
    const rightKey = right[index];
    if (leftKey === undefined) return -1;
    if (rightKey === undefined) return 1;
    const compared = compareCalculationAggregationBucketKeys(leftKey, rightKey);
    if (compared !== 0) return compared;
  }
  return 0;
}

export function compareCalculationAggregationBucketKeys(
  left: CalculationBucketKey,
  right: CalculationBucketKey
): number {
  if (typeof left === "number" && typeof right === "number") return left - right;
  if (typeof left === "boolean" && typeof right === "boolean") return Number(left) - Number(right);
  if (typeof left === "string" && typeof right === "string") return compareStableStrings(left, right);
  if (typeof left === "object" && typeof right === "object") {
    if (typeof left.min === "number" && typeof right.min === "number") {
      return left.min - right.min || (left.max as number) - (right.max as number);
    }
    if (typeof left.min === "string" && typeof right.min === "string") {
      return compareStableStrings(left.min, right.min)
        || compareStableStrings(left.max as string, right.max as string);
    }
  }
  return compareStableStrings(encodeBucketKey(left), encodeBucketKey(right));
}

function encodeBucketKey(key: CalculationBucketKey): string {
  if (typeof key === "boolean") return `boolean:${key}`;
  if (typeof key === "number") return `number:${key}`;
  if (typeof key === "string") return `string:${key}`;
  return `range:${typeof key.min}:${String(key.min)}:${String(key.max)}`;
}

export function validateCalculationAggregationBucketDefinition(
  definition: CalculationAggregationBucketDefinition | undefined,
  path: string
): CalculationProblem | null {
  if (!definition) return null;
  if (definition.kind === "number") {
    if (
      definition.method !== "fixed_width"
      || !Number.isFinite(definition.width)
      || definition.width <= 0
      || (definition.offset !== undefined && !Number.isFinite(definition.offset))
    ) {
      return problem(
        "calculation_invalid_definition",
        "Numeric aggregation buckets require a positive finite width and optional finite offset.",
        "$.dimensions",
        path
      );
    }
    return null;
  }
  const size = definition.size ?? 1;
  if (!Number.isInteger(size) || size < 1 || size > 10_000) {
    return problem(
      "calculation_invalid_definition",
      "Temporal aggregation bucket size must be an integer between 1 and 10000.",
      "$.dimensions",
      path
    );
  }
  if (
    ["year", "quarter", "month"].includes(definition.unit)
    && size !== 1
  ) {
    return problem(
      "calculation_invalid_definition",
      `Temporal aggregation unit ${definition.unit} only supports size 1.`,
      "$.dimensions",
      path
    );
  }
  if (
    definition.kind === "date"
    && !["year", "quarter", "month", "week", "day"].includes(definition.unit)
  ) {
    return problem(
      "calculation_invalid_definition",
      `Date aggregation does not support unit ${String(definition.unit)}.`,
      "$.dimensions",
      path
    );
  }
  return null;
}

function temporalBucketKey(
  value: unknown,
  definition: Extract<CalculationAggregationBucketDefinition, { kind: "date" | "timestamp" }>
): CalculationRange<string> | null {
  const parsed = definition.kind === "date"
    ? parseCalculationDate(value)
    : parseCalculationTimestamp(value);
  if (!parsed.ok) return null;
  const size = definition.size ?? 1;
  const date = new Date(parsed.epochMilliseconds);
  let start: number;
  let end: number;
  if (definition.unit === "year") {
    start = Date.UTC(date.getUTCFullYear(), 0, 1);
    end = Date.UTC(date.getUTCFullYear() + 1, 0, 1);
  } else if (definition.unit === "quarter") {
    const month = Math.floor(date.getUTCMonth() / 3) * 3;
    start = Date.UTC(date.getUTCFullYear(), month, 1);
    end = Date.UTC(date.getUTCFullYear(), month + 3, 1);
  } else if (definition.unit === "month") {
    start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
    end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  } else {
    const unitMilliseconds = temporalUnitMilliseconds(definition.unit);
    const anchor = definition.unit === "week"
      ? Date.UTC(1970, 0, 5)
      : 0;
    const width = unitMilliseconds * size;
    start = Math.floor((parsed.epochMilliseconds - anchor) / width) * width + anchor;
    end = start + width;
  }
  try {
    const startTimestamp = new Date(start).toISOString();
    const endTimestamp = new Date(end).toISOString();
    return definition.kind === "date"
      ? { min: startTimestamp.slice(0, 10), max: endTimestamp.slice(0, 10) }
      : { min: startTimestamp, max: endTimestamp };
  } catch {
    return null;
  }
}

function temporalUnitMilliseconds(
  unit: Exclude<CalculationAggregationTemporalUnit, "year" | "quarter" | "month">
): number {
  if (unit === "week") return 7 * 86_400_000;
  if (unit === "day") return 86_400_000;
  if (unit === "hour") return 3_600_000;
  if (unit === "minute") return 60_000;
  return 1_000;
}

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

function reduce(
  value: Accumulator,
  definition: CalculationAggregationDefinition
): CalculationAggregationMetric {
  const reducer = definition.reducer;
  if (reducer === "count") return value.count;
  if (reducer === "cardinality") return value.distinct.size;
  if (reducer === "sum") return value.sum;
  if (reducer === "median") return percentile(value.values, 50);
  if (reducer === "percentile") return percentile(value.values, definition.percentile!);
  if (reducer === "variance_population") return variance(value.values, false);
  if (reducer === "variance_sample") return variance(value.values, true);
  if (reducer === "standard_deviation_population") {
    return Math.sqrt(variance(value.values, false));
  }
  if (reducer === "standard_deviation_sample") {
    return Math.sqrt(variance(value.values, true));
  }
  const numericValue = reducer === "average"
    ? (value.count ? value.sum / value.count : 0)
    : reducer === "min"
      ? value.minimum
      : value.maximum;
  const valueType = definition.valueType ?? "number";
  if (valueType === "number") return numericValue;
  if (valueType === "date") {
    const day = 86_400_000;
    const normalized = reducer === "average"
      ? Math.round(numericValue / day) * day
      : numericValue;
    return new Date(normalized).toISOString().slice(0, 10);
  }
  return new Date(numericValue).toISOString();
}

function newBucket(keys: CalculationBucketKey[]): BucketAccumulator {
  return {
    keys,
    value: {
      count: 0,
      distinct: new Set<string>(),
      maximum: Number.NEGATIVE_INFINITY,
      minimum: Number.POSITIVE_INFINITY,
      sum: 0,
      values: []
    }
  };
}

function invalidReducerInput(
  value: Accumulator,
  definition: CalculationAggregationDefinition
): CalculationProblem | null {
  const needsValue = [
    "average", "max", "median", "min", "percentile",
    "standard_deviation_population", "standard_deviation_sample",
    "variance_population", "variance_sample"
  ].includes(definition.reducer);
  if (needsValue && value.count === 0) {
    return problem(
      definition.valueType === "date"
        ? "calculation_invalid_date"
        : definition.valueType === "timestamp"
          ? "calculation_invalid_timestamp"
          : "calculation_invalid_number",
      `Aggregation reducer ${definition.reducer} requires at least one value.`,
      "$.items"
    );
  }
  if (
    ["variance_sample", "standard_deviation_sample"].includes(definition.reducer)
    && value.count < 2
  ) {
    return problem(
      "calculation_invalid_number",
      `Aggregation reducer ${definition.reducer} requires at least two values.`,
      "$.items"
    );
  }
  return null;
}

function percentile(values: readonly number[], requested: number): number {
  const sorted = [...values].sort((left, right) => left - right);
  const position = (sorted.length - 1) * requested / 100;
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.ceil(position);
  const lower = sorted[lowerIndex]!;
  const upper = sorted[upperIndex]!;
  return lower + (upper - lower) * (position - lowerIndex);
}

function variance(values: readonly number[], sample: boolean): number {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const squaredDifferenceSum = values.reduce((sum, value) => {
    const difference = value - mean;
    return sum + difference * difference;
  }, 0);
  return squaredDifferenceSum / (sample ? values.length - 1 : values.length);
}

function encodeScalarValue(value: boolean | number | string): string {
  return `${typeof value}:${String(value)}`;
}

function resolvePath(input: Record<string, unknown>, path: string): unknown {
  let value: unknown = input;
  for (const segment of path.split(".")) {
    if (!record(value) || !Object.prototype.hasOwnProperty.call(value, segment)) return undefined;
    value = value[segment];
  }
  return value;
}

function safePath(path: string): boolean {
  return path.split(".").every((segment) =>
    Boolean(segment)
    && segment !== "__proto__"
    && segment !== "prototype"
    && segment !== "constructor"
  );
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function boundedLimit(value: number | undefined, fallback: number): number {
  return Number.isInteger(value) && (value ?? 0) > 0 ? value! : fallback;
}

function problem(
  code: CalculationProblem["code"],
  message: string,
  expressionPath: string,
  inputPath?: string
): CalculationProblem {
  return { code, message, expressionPath, ...(inputPath ? { inputPath } : {}) };
}

function failed(problemValue: CalculationProblem): CalculationAggregationResult {
  return { ok: false, value: null, problems: [problemValue] };
}
