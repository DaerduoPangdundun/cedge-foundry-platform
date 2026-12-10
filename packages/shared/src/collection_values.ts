import type { CalculationProblem } from "./calculation.js";
import type { LogicValueType } from "./logic.js";
import {
  isPlatformNumericValueType,
  matchesPlatformNumericValueType
} from "./numeric_types.js";
import { normalizeCalculationTemporal } from "./domains/calculation/calculation_temporal.js";

export type PlatformCollectionValueType = "array" | "list" | "set" | "map" | "range";

export interface PlatformCollectionValueSchema {
  elementType?: LogicValueType;
  mapValueType?: LogicValueType;
  rangeValueType?: LogicValueType;
  maxItems?: number;
}

export interface PlatformRangeValue {
  min?: unknown;
  max?: unknown;
}

export type PlatformCollectionValueResult =
  | { ok: true; value: unknown; problems: [] }
  | { ok: false; value: null; problems: CalculationProblem[] };

const DEFAULT_MAX_ITEMS = 10_000;

export function normalizePlatformCollectionValue(
  type: PlatformCollectionValueType,
  value: unknown,
  schema: PlatformCollectionValueSchema = {}
): PlatformCollectionValueResult {
  const maxItems = boundedLimit(schema.maxItems, DEFAULT_MAX_ITEMS);
  if (type === "array" || type === "list" || type === "set") {
    if (!Array.isArray(value)) {
      return failed("calculation_input_type_mismatch", `${type} value must be an array.`);
    }
    if (value.length > maxItems) {
      return failed(
        "calculation_collection_limit_exceeded",
        `${type} value exceeds ${maxItems} items.`
      );
    }
    const normalized: unknown[] = [];
    const identities = new Set<string>();
    for (let index = 0; index < value.length; index += 1) {
      const item = normalizeTypedValue(value[index], schema.elementType);
      if (!item.ok) {
        return failed(
          "calculation_input_type_mismatch",
          `${type} item ${index} does not match element type ${schema.elementType}.`,
          `$.items[${index}]`
        );
      }
      if (type === "set") {
        const identity = stableValueIdentity(item.value);
        if (identities.has(identity)) continue;
        identities.add(identity);
      }
      normalized.push(item.value);
    }
    return { ok: true, value: normalized, problems: [] };
  }
  if (type === "map") {
    if (!record(value)) {
      return failed("calculation_input_type_mismatch", "Map value must be an object.");
    }
    const entries = Object.entries(value);
    if (entries.length > maxItems) {
      return failed(
        "calculation_collection_limit_exceeded",
        `Map value exceeds ${maxItems} entries.`
      );
    }
    const normalized: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const [key, raw] of entries.sort(([left], [right]) => compareStrings(left, right))) {
      if (!safeMapKey(key)) {
        return failed("calculation_invalid_path", `Map key is unsafe: ${key}.`);
      }
      const item = normalizeTypedValue(raw, schema.mapValueType);
      if (!item.ok) {
        return failed(
          "calculation_input_type_mismatch",
          `Map value at ${key} does not match value type ${schema.mapValueType}.`,
          `$.${key}`
        );
      }
      normalized[key] = item.value;
    }
    return { ok: true, value: normalized, problems: [] };
  }

  if (!record(value)) {
    return failed("calculation_input_type_mismatch", "Range value must be an object.");
  }
  const hasMin = Object.prototype.hasOwnProperty.call(value, "min") && value.min !== undefined;
  const hasMax = Object.prototype.hasOwnProperty.call(value, "max") && value.max !== undefined;
  if (!hasMin && !hasMax) {
    return failed("calculation_invalid_definition", "Range requires min, max, or both.");
  }
  const rangeType = schema.rangeValueType;
  if (!rangeType || !orderedValueType(rangeType)) {
    return failed(
      "calculation_invalid_definition",
      "Range requires an ordered rangeValueType."
    );
  }
  const min = hasMin ? normalizeTypedValue(value.min, rangeType) : undefined;
  const max = hasMax ? normalizeTypedValue(value.max, rangeType) : undefined;
  if ((min && !min.ok) || (max && !max.ok)) {
    return failed(
      "calculation_input_type_mismatch",
      `Range bounds must match ${rangeType}.`
    );
  }
  const normalizedMin = min?.ok ? min.value : undefined;
  const normalizedMax = max?.ok ? max.value : undefined;
  if (
    normalizedMin !== undefined
    && normalizedMax !== undefined
    && compareOrderedValues(normalizedMin, normalizedMax, rangeType) > 0
  ) {
    return failed("calculation_invalid_definition", "Range min cannot exceed max.");
  }
  return {
    ok: true,
    value: {
      ...(normalizedMin !== undefined ? { min: normalizedMin } : {}),
      ...(normalizedMax !== undefined ? { max: normalizedMax } : {})
    },
    problems: []
  };
}

export function isPlatformCollectionValueType(
  value: string
): value is PlatformCollectionValueType {
  return ["array", "list", "set", "map", "range"].includes(value);
}

export function stableValueIdentity(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "number") return `number:${value}`;
  if (typeof value === "string") return `string:${value}`;
  if (typeof value === "boolean") return `boolean:${value}`;
  if (Array.isArray(value)) return `array:[${value.map(stableValueIdentity).join(",")}]`;
  if (record(value)) {
    return `object:{${Object.keys(value).sort(compareStrings).map((key) =>
      `${JSON.stringify(key)}:${stableValueIdentity(value[key])}`
    ).join(",")}}`;
  }
  return `${typeof value}:${String(value)}`;
}

function normalizeTypedValue(
  value: unknown,
  type: LogicValueType | undefined
): { ok: true; value: unknown } | { ok: false } {
  if (!type) return jsonValue(value) ? { ok: true, value } : { ok: false };
  if (isPlatformNumericValueType(type)) {
    return matchesPlatformNumericValueType(value, type)
      ? { ok: true, value }
      : { ok: false };
  }
  if (type === "date" || type === "timestamp") {
    const parsed = normalizeCalculationTemporal(type, value);
    return parsed.ok ? { ok: true, value: parsed.value } : { ok: false };
  }
  if (type === "string" || type === "boolean") {
    return typeof value === type ? { ok: true, value } : { ok: false };
  }
  if (type === "object") return record(value) ? { ok: true, value } : { ok: false };
  if (type === "object_set") return Array.isArray(value) ? { ok: true, value } : { ok: false };
  if (type === "void") return value === null ? { ok: true, value } : { ok: false };
  if (isPlatformCollectionValueType(type)) {
    const nested = normalizePlatformCollectionValue(type, value);
    return nested.ok ? { ok: true, value: nested.value } : { ok: false };
  }
  return record(value) ? { ok: true, value } : { ok: false };
}

function orderedValueType(type: LogicValueType): boolean {
  return isPlatformNumericValueType(type)
    || type === "date"
    || type === "timestamp"
    || type === "string";
}

function compareOrderedValues(left: unknown, right: unknown, type: LogicValueType): number {
  if (isPlatformNumericValueType(type)) return (left as number) - (right as number);
  return compareStrings(String(left), String(right));
}

function jsonValue(value: unknown, depth = 0): boolean {
  if (depth > 20) return false;
  if (
    value === null
    || typeof value === "string"
    || typeof value === "boolean"
    || (typeof value === "number" && Number.isFinite(value))
  ) return true;
  if (Array.isArray(value)) return value.every((item) => jsonValue(item, depth + 1));
  return record(value)
    && Object.entries(value).every(([key, item]) => safeMapKey(key) && jsonValue(item, depth + 1));
}

function safeMapKey(value: string): boolean {
  return Boolean(value)
    && value !== "__proto__"
    && value !== "prototype"
    && value !== "constructor";
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function boundedLimit(value: number | undefined, fallback: number): number {
  return Number.isInteger(value) && (value ?? 0) > 0 ? value! : fallback;
}

function failed(
  code: CalculationProblem["code"],
  message: string,
  expressionPath = "$"
): PlatformCollectionValueResult {
  return {
    ok: false,
    value: null,
    problems: [{ code, message, expressionPath }]
  };
}
