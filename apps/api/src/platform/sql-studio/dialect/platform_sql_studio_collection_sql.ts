import type {
  SqlStudioColumnType,
  SqlStudioValue
} from "#shared/sql-studio";
import type { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";

type InvalidCollectionExpression = () => SqlStudioServiceError;
type SqlComplexValue = SqlStudioValue[] | { [key: string]: SqlStudioValue };

export const SQL_COLLECTION_FUNCTION_NAMES = [
  "array",
  "array_distinct",
  "array_intersect",
  "array_union",
  "array_except",
  "array_join",
  "array_max",
  "array_min",
  "array_position",
  "array_remove",
  "array_size",
  "array_contains",
  "array_repeat",
  "arrays_overlap",
  "flatten",
  "sequence",
  "shuffle",
  "slice",
  "sort_array",
  "array_sort",
  "get",
  "element_at",
  "size",
  "cardinality",
  "explode",
  "map",
  "map_keys",
  "map_values",
  "struct",
  "get_json_object",
  "json_array_length",
  "json_object_keys",
  "to_json",
  "typeof"
] as const;

export type SqlCollectionFunctionName = (typeof SQL_COLLECTION_FUNCTION_NAMES)[number];

const COLLECTION_FUNCTIONS = new Set<SqlCollectionFunctionName>(SQL_COLLECTION_FUNCTION_NAMES);
const MAX_COLLECTION_ITEMS = 10_000;

export function sqlCollectionFunctionName(value: string): SqlCollectionFunctionName | null {
  const normalized = value.toLowerCase() as SqlCollectionFunctionName;
  return COLLECTION_FUNCTIONS.has(normalized) ? normalized : null;
}

export function sqlCollectionFunctionType(
  name: SqlCollectionFunctionName,
  argumentTypes: SqlStudioColumnType[]
): SqlStudioColumnType {
  if ([
    "array",
    "array_distinct",
    "array_intersect",
    "array_union",
    "array_except",
    "array_remove",
    "array_repeat",
    "flatten",
    "sequence",
    "shuffle",
    "slice",
    "sort_array",
    "array_sort",
    "map_keys",
    "map_values",
    "json_object_keys"
  ].includes(name)) return "array";
  if (name === "map") return "map";
  if (name === "struct") return "struct";
  if (["array_size", "array_position", "size", "cardinality", "json_array_length"].includes(name)) {
    return "long";
  }
  if (["array_contains", "arrays_overlap"].includes(name)) return "boolean";
  if (["array_join", "get_json_object", "to_json", "typeof"].includes(name)) return "string";
  if (name === "explode") return collectionElementType(argumentTypes[0]);
  if (name === "get" || name === "element_at" || name === "array_max" || name === "array_min") {
    return collectionElementType(argumentTypes[0]);
  }
  return "string";
}

export function sqlValidateCollectionFunctionArguments(
  name: SqlCollectionFunctionName,
  argumentTypes: SqlStudioColumnType[],
  argumentNulls: boolean[],
  invalid: InvalidCollectionExpression
): void {
  const count = argumentTypes.length;
  if (name === "array") return;
  if (name === "map") {
    if (count % 2 !== 0) throw invalid();
    return;
  }
  if (name === "struct") {
    if (!count) throw invalid();
    return;
  }
  const range = collectionArgumentRange(name);
  if (count < range[0] || count > range[1]) throw invalid();

  if (name === "typeof") return;
  const hasType = (index: number, type: SqlStudioColumnType) =>
    argumentNulls[index] === true || argumentTypes[index] === type;
  if ([
    "array_distinct",
    "array_max",
    "array_min",
    "array_size",
    "shuffle",
    "array_sort",
    "flatten",
    "explode"
  ].includes(name)) {
    if (!hasType(0, "array")) throw invalid();
  } else if (["map_keys", "map_values"].includes(name)) {
    if (!hasType(0, "map")) throw invalid();
  } else if (["json_array_length", "json_object_keys", "get_json_object"].includes(name)) {
    if (!hasType(0, "string")) throw invalid();
  } else if (name === "to_json") {
    if (
      !argumentNulls[0]
      && !["array", "map", "struct"].includes(argumentTypes[0] ?? "")
    ) throw invalid();
  } else if (["array_intersect", "array_union", "array_except", "arrays_overlap"].includes(name)) {
    if (argumentTypes.some((_type, index) => !hasType(index, "array"))) throw invalid();
  } else if ([
    "array_join",
    "array_position",
    "array_remove",
    "array_contains",
    "slice",
    "sort_array",
    "get"
  ].includes(name)) {
    if (!hasType(0, "array")) throw invalid();
  } else if (name === "element_at") {
    if (!argumentNulls[0] && argumentTypes[0] !== "array" && argumentTypes[0] !== "map") throw invalid();
  } else if (["size", "cardinality"].includes(name)) {
    if (!argumentNulls[0] && argumentTypes[0] !== "array" && argumentTypes[0] !== "map") throw invalid();
  }
}

export function sqlEvaluateCollectionFunction(
  name: SqlCollectionFunctionName,
  values: SqlStudioValue[],
  argumentTypes: SqlStudioColumnType[],
  invalid: InvalidCollectionExpression
): SqlStudioValue {
  if (name === "array") return boundedCollection([...values], invalid);
  if (name === "map") return mapValue(values, invalid);
  if (name === "struct") {
    return Object.fromEntries(values.map((value, index) => [`col${index + 1}`, value]));
  }
  if (name === "typeof") return sqlRuntimeType(values[0], argumentTypes[0]);
  if (name === "to_json") {
    const value = values[0];
    if (value === null) return null;
    if (!isComplex(value)) throw invalid();
    return JSON.stringify(value);
  }
  if (name === "get_json_object") {
    return values.some((value) => value === null) ? null : getJsonObject(values, invalid);
  }
  if (name === "json_array_length") {
    const parsed = parsedJson(values[0]);
    return Array.isArray(parsed) ? parsed.length : null;
  }
  if (name === "json_object_keys") {
    const parsed = parsedJson(values[0]);
    return isMap(parsed) ? Object.keys(parsed) : null;
  }
  if (values[0] === null) return null;
  if (values.slice(1).some((value) => value === null)) return null;

  if (name === "sequence") return sequenceValue(values, invalid);
  if (name === "array_repeat") {
    const count = integerValue(values[1], invalid);
    if (count < 0 || count > MAX_COLLECTION_ITEMS) throw invalid();
    return Array.from({ length: count }, () => values[0] ?? null);
  }
  if (name === "size" || name === "cardinality") {
    return collectionSize(values[0], invalid);
  }
  if (name === "map_keys") return Object.keys(mapInput(values[0], invalid));
  if (name === "map_values") return Object.values(mapInput(values[0], invalid));
  if (name === "element_at" && isMap(values[0])) {
    const key = mapKey(values[1], invalid);
    return Object.hasOwn(values[0], key) ? values[0][key] ?? null : null;
  }

  const array = arrayInput(values[0], invalid);
  if (name === "explode") return array;
  if (name === "array_distinct") return distinctValues(array);
  if (name === "array_intersect") {
    const right = arrayInput(values[1], invalid);
    return distinctValues(array.filter((value) => includesValue(right, value)));
  }
  if (name === "array_union") {
    return distinctValues([...array, ...arrayInput(values[1], invalid)]);
  }
  if (name === "array_except") {
    const right = arrayInput(values[1], invalid);
    return distinctValues(array.filter((value) => !includesValue(right, value)));
  }
  if (name === "array_join") return arrayJoin(array, values, invalid);
  if (name === "array_max" || name === "array_min") {
    return collectionExtremum(array, name === "array_max" ? 1 : -1, invalid);
  }
  if (name === "array_position") {
    if (values[1] === null) return null;
    const index = array.findIndex((value) => deepEqual(value, values[1] ?? null));
    return index < 0 ? 0 : index + 1;
  }
  if (name === "array_remove") {
    return array.filter((value) => !deepEqual(value, values[1] ?? null));
  }
  if (name === "array_size") return array.length;
  if (name === "array_contains") return arrayContains(array, values[1] ?? null);
  if (name === "arrays_overlap") {
    return arraysOverlap(array, arrayInput(values[1], invalid));
  }
  if (name === "flatten") {
    const flattened = array.flatMap((value) => arrayInput(value, invalid));
    return boundedCollection(flattened, invalid);
  }
  if (name === "shuffle") return shuffled(array);
  if (name === "slice") return sliceValue(array, values, invalid);
  if (name === "sort_array" || name === "array_sort") {
    const ascending = name === "array_sort"
      ? true
      : values[1] === undefined ? true : booleanValue(values[1], invalid);
    return sortedArray(array, ascending, name === "array_sort", invalid);
  }
  if (name === "get") {
    const index = integerValue(values[1], invalid);
    return index < 0 || index >= array.length ? null : array[index] ?? null;
  }
  if (name === "element_at") {
    const index = integerValue(values[1], invalid);
    if (index === 0) throw invalid();
    const position = index > 0 ? index - 1 : array.length + index;
    return position < 0 || position >= array.length ? null : array[position] ?? null;
  }
  throw invalid();
}

function collectionArgumentRange(name: SqlCollectionFunctionName): readonly [number, number] {
  if (["array_intersect", "array_union", "array_except", "array_position", "array_remove", "array_contains", "array_repeat", "arrays_overlap", "get", "element_at", "get_json_object"].includes(name)) {
    return [2, 2];
  }
  if (name === "array_join") return [2, 3];
  if (name === "sequence") return [2, 3];
  if (name === "slice") return [3, 3];
  if (name === "sort_array") return [1, 2];
  return [1, 1];
}

function arrayInput(value: SqlStudioValue | undefined, invalid: InvalidCollectionExpression): SqlStudioValue[] {
  if (!Array.isArray(value)) throw invalid();
  if (value.length > MAX_COLLECTION_ITEMS) throw invalid();
  return value;
}

function mapInput(
  value: SqlStudioValue | undefined,
  invalid: InvalidCollectionExpression
): { [key: string]: SqlStudioValue } {
  if (!isMap(value)) throw invalid();
  if (Object.keys(value).length > MAX_COLLECTION_ITEMS) throw invalid();
  return value;
}

function mapValue(values: SqlStudioValue[], invalid: InvalidCollectionExpression): SqlComplexValue {
  if (values.length / 2 > MAX_COLLECTION_ITEMS) throw invalid();
  const entries: Array<[string, SqlStudioValue]> = [];
  const keys = new Set<string>();
  for (let index = 0; index < values.length; index += 2) {
    const key = mapKey(values[index], invalid);
    if (keys.has(key)) throw invalid();
    keys.add(key);
    entries.push([key, values[index + 1] ?? null]);
  }
  return Object.fromEntries(entries);
}

function mapKey(value: SqlStudioValue | undefined, invalid: InvalidCollectionExpression): string {
  if (value === null || value === undefined || typeof value === "object") throw invalid();
  return String(value);
}

function collectionSize(value: SqlStudioValue, invalid: InvalidCollectionExpression): number {
  if (Array.isArray(value)) return value.length;
  if (isMap(value)) return Object.keys(value).length;
  throw invalid();
}

function distinctValues(values: SqlStudioValue[]): SqlStudioValue[] {
  const keys = new Set<string>();
  return values.filter((value) => {
    const key = stableValueKey(value);
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
}

function includesValue(values: SqlStudioValue[], expected: SqlStudioValue): boolean {
  return values.some((value) => deepEqual(value, expected));
}

function deepEqual(left: SqlStudioValue, right: SqlStudioValue): boolean {
  return stableValueKey(left) === stableValueKey(right);
}

function stableValueKey(value: SqlStudioValue): string {
  if (Array.isArray(value)) return `[${value.map(stableValueKey).join(",")}]`;
  if (isMap(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableValueKey(value[key] ?? null)}`).join(",")}}`;
  }
  return `${typeof value}:${JSON.stringify(value)}`;
}

function arrayJoin(
  array: SqlStudioValue[],
  values: SqlStudioValue[],
  invalid: InvalidCollectionExpression
): string {
  const delimiter = stringValue(values[1], invalid);
  const replacement = values.length > 2 ? stringValue(values[2], invalid) : undefined;
  return array.flatMap((value) => {
    if (value === null) return replacement === undefined ? [] : [replacement];
    if (typeof value === "object") throw invalid();
    return [String(value)];
  }).join(delimiter);
}

function collectionExtremum(
  array: SqlStudioValue[],
  direction: 1 | -1,
  invalid: InvalidCollectionExpression
): SqlStudioValue {
  const values = array.filter((value) => value !== null);
  if (!values.length) return null;
  return values.slice(1).reduce((selected, value) =>
    compareValues(value, selected, invalid) * direction > 0 ? value : selected,
  values[0] ?? null);
}

function arrayContains(array: SqlStudioValue[], expected: SqlStudioValue): SqlStudioValue {
  if (expected === null) return null;
  if (includesValue(array, expected)) return true;
  return array.includes(null) ? null : false;
}

function arraysOverlap(left: SqlStudioValue[], right: SqlStudioValue[]): SqlStudioValue {
  const leftKnown = left.filter((value) => value !== null);
  const rightKnown = right.filter((value) => value !== null);
  if (leftKnown.some((value) => includesValue(rightKnown, value))) return true;
  return left.includes(null) || right.includes(null) ? null : false;
}

function sequenceValue(
  values: SqlStudioValue[],
  invalid: InvalidCollectionExpression
): SqlStudioValue[] {
  const start = integerValue(values[0], invalid);
  const stop = integerValue(values[1], invalid);
  const step = values[2] === undefined
    ? start <= stop ? 1 : -1
    : integerValue(values[2], invalid);
  if (!step || (start < stop && step < 0) || (start > stop && step > 0)) throw invalid();
  const length = Math.floor(Math.abs((stop - start) / step)) + 1;
  if (length > MAX_COLLECTION_ITEMS) throw invalid();
  return Array.from({ length }, (_, index) => start + (index * step));
}

function shuffled(array: SqlStudioValue[]): SqlStudioValue[] {
  const result = [...array];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const target = Math.floor(Math.random() * (index + 1));
    [result[index], result[target]] = [result[target] ?? null, result[index] ?? null];
  }
  return result;
}

function sliceValue(
  array: SqlStudioValue[],
  values: SqlStudioValue[],
  invalid: InvalidCollectionExpression
): SqlStudioValue[] {
  const start = integerValue(values[1], invalid);
  const length = integerValue(values[2], invalid);
  if (start === 0 || length < 0) throw invalid();
  const offset = start > 0 ? start - 1 : Math.max(0, array.length + start);
  return array.slice(offset, offset + length);
}

function sortedArray(
  array: SqlStudioValue[],
  ascending: boolean,
  nullsLast: boolean,
  invalid: InvalidCollectionExpression
): SqlStudioValue[] {
  return [...array].sort((left, right) => {
    if (left === right) return 0;
    if (left === null) return nullsLast ? 1 : ascending ? -1 : 1;
    if (right === null) return nullsLast ? -1 : ascending ? 1 : -1;
    return compareValues(left, right, invalid) * (ascending ? 1 : -1);
  });
}

function compareValues(
  left: SqlStudioValue,
  right: SqlStudioValue,
  invalid: InvalidCollectionExpression
): number {
  if (typeof left === "number" && typeof right === "number") return left - right;
  if (typeof left === "string" && typeof right === "string") return left.localeCompare(right);
  if (typeof left === "boolean" && typeof right === "boolean") return Number(left) - Number(right);
  throw invalid();
}

function getJsonObject(
  values: SqlStudioValue[],
  invalid: InvalidCollectionExpression
): SqlStudioValue {
  const parsed = parsedJson(values[0]);
  const path = stringValue(values[1], invalid);
  if (parsed === null || !path.startsWith("$")) return null;
  const tokens = jsonPathTokens(path);
  if (!tokens) return null;
  let current: unknown = parsed;
  for (const token of tokens) {
    if (typeof token === "number") {
      if (!Array.isArray(current) || token < 0 || token >= current.length) return null;
      current = current[token];
    } else {
      if (!isMap(current) || !Object.hasOwn(current, token)) return null;
      current = current[token];
    }
  }
  if (current === null || current === undefined) return null;
  return typeof current === "string" ? current : JSON.stringify(current);
}

function jsonPathTokens(path: string): Array<string | number> | null {
  if (path === "$") return [];
  const tokens: Array<string | number> = [];
  let remaining = path.slice(1);
  while (remaining) {
    const dot = /^\.([A-Za-z_$][\w$]*)/u.exec(remaining);
    const index = /^\[(\d+)\]/u.exec(remaining);
    const quoted = /^\[['"]([^'"]+)['"]\]/u.exec(remaining);
    if (dot?.[1]) {
      tokens.push(dot[1]);
      remaining = remaining.slice(dot[0].length);
    } else if (index?.[1]) {
      tokens.push(Number(index[1]));
      remaining = remaining.slice(index[0].length);
    } else if (quoted?.[1]) {
      tokens.push(quoted[1]);
      remaining = remaining.slice(quoted[0].length);
    } else return null;
  }
  return tokens;
}

function parsedJson(value: SqlStudioValue | undefined): unknown {
  if (typeof value !== "string") return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function sqlRuntimeType(
  value: SqlStudioValue | undefined,
  declaredType: SqlStudioColumnType | undefined
): string {
  if (declaredType) return declaredType;
  if (value === null || value === undefined) return "void";
  if (Array.isArray(value)) return "array";
  if (isMap(value)) return "map";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return Number.isInteger(value) ? "bigint" : "double";
  return "string";
}

function boundedCollection(
  values: SqlStudioValue[],
  invalid: InvalidCollectionExpression
): SqlStudioValue[] {
  if (values.length > MAX_COLLECTION_ITEMS) throw invalid();
  return values;
}

function integerValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidCollectionExpression
): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw invalid();
  return value;
}

function booleanValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidCollectionExpression
): boolean {
  if (typeof value !== "boolean") throw invalid();
  return value;
}

function stringValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidCollectionExpression
): string {
  if (typeof value !== "string") throw invalid();
  return value;
}

function isComplex(value: SqlStudioValue | undefined): value is SqlComplexValue {
  return Array.isArray(value) || isMap(value);
}

function isMap(value: unknown): value is { [key: string]: SqlStudioValue } {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function collectionElementType(type: SqlStudioColumnType | undefined): SqlStudioColumnType {
  return type === "array" || type === "map" ? "string" : type ?? "string";
}
