import type { SqlStudioTable } from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";

export type SqlStudioFunctionKind = "scalar" | "aggregate" | "window";

export interface SqlStudioFunctionCatalogEntry {
  name: string;
  kind: SqlStudioFunctionKind;
  signature: string;
}

export interface SqlStudioFunctionCatalogStatement {
  querySql: string;
  table: SqlStudioTable;
}

const FUNCTION_CATALOG_TABLE_NAME = "__sql_studio_functions";

const SCALAR_SIGNATURES = [
  ["abs", "abs(number) -> number"],
  ["acos", "acos(number) -> double"],
  ["asin", "asin(number) -> double"],
  ["atan", "atan(number) -> double"],
  ["atan2", "atan2(y, x) -> double"],
  ["bin", "bin(number) -> string"],
  ["cbrt", "cbrt(number) -> double"],
  ["ceil", "ceil(number) -> long"],
  ["ceiling", "ceiling(number) -> long"],
  ["cos", "cos(number) -> double"],
  ["cosh", "cosh(number) -> double"],
  ["degrees", "degrees(number) -> double"],
  ["e", "e() -> double"],
  ["exp", "exp(number) -> double"],
  ["floor", "floor(number) -> long"],
  ["isnan", "isnan(number) -> boolean"],
  ["ln", "ln(number) -> double"],
  ["log", "log(base, number) -> double"],
  ["log10", "log10(number) -> double"],
  ["log2", "log2(number) -> double"],
  ["nanvl", "nanvl(number, fallback) -> number"],
  ["pi", "pi() -> double"],
  ["radians", "radians(number) -> double"],
  ["rand", "rand([seed]) -> double"],
  ["random", "random([seed]) -> double"],
  ["round", "round(number[, decimal_places]) -> number"],
  ["sign", "sign(number) -> double"],
  ["sin", "sin(number) -> double"],
  ["sinh", "sinh(number) -> double"],
  ["sqrt", "sqrt(number) -> double"],
  ["tan", "tan(number) -> double"],
  ["tanh", "tanh(number) -> double"],
  ["pow", "pow(number, number) -> double"],
  ["power", "power(number, number) -> double"],
  ["mod", "mod(number, number) -> number"],
  ["length", "length(string) -> long"],
  ["len", "len(string) -> long"],
  ["char_length", "char_length(string) -> long"],
  ["character_length", "character_length(string) -> long"],
  ["bit_length", "bit_length(string) -> long"],
  ["octet_length", "octet_length(string) -> long"],
  ["chr", "chr(number) -> string"],
  ["char", "char(number) -> string"],
  ["format_number", "format_number(number, places_or_pattern) -> string"],
  ["lower", "lower(string) -> string"],
  ["lcase", "lcase(string) -> string"],
  ["upper", "upper(string) -> string"],
  ["ucase", "ucase(string) -> string"],
  ["concat", "concat(value, ...) -> string"],
  ["concat_ws", "concat_ws(separator, string, ...) -> string"],
  ["contains", "contains(string, string) -> boolean"],
  ["startswith", "startswith(string, string) -> boolean"],
  ["endswith", "endswith(string, string) -> boolean"],
  ["initcap", "initcap(string) -> string"],
  ["instr", "instr(string, substring) -> long"],
  ["locate", "locate(substring, string[, position]) -> long"],
  ["position", "position(substring IN string) -> long"],
  ["lpad", "lpad(string, length, pad) -> string"],
  ["rpad", "rpad(string, length, pad) -> string"],
  ["ltrim", "ltrim(string) -> string"],
  ["rtrim", "rtrim(string) -> string"],
  ["trim", "trim(string) -> string"],
  ["replace", "replace(string, search, replacement) -> string"],
  ["reverse", "reverse(string|array) -> string|array"],
  ["right", "right(string, length) -> string"],
  ["substr", "substr(string, position[, length]) -> string"],
  ["substring", "substring(string, position[, length]) -> string"],
  ["substring_index", "substring_index(string, delimiter, count) -> string"],
  ["split", "split(string, pattern) -> array"],
  ["split_part", "split_part(string, delimiter, part) -> string"],
  ["regexp_like", "regexp_like(string, pattern) -> boolean"],
  ["regexp_extract", "regexp_extract(string, pattern) -> string"],
  ["regexp_extract_all", "regexp_extract_all(string, pattern[, group]) -> array"],
  ["regexp_count", "regexp_count(string, pattern) -> long"],
  ["regexp_replace", "regexp_replace(string, pattern, replacement) -> string"],
  ["rlike", "rlike(string, pattern) -> boolean"],
  ["regexp", "regexp(string, pattern) -> boolean"],
  ["luhn_check", "luhn_check(string) -> boolean"],
  ["crc32", "crc32(string) -> long"],
  ["md5", "md5(string) -> string"],
  ["sha", "sha(string) -> string"],
  ["sha1", "sha1(string) -> string"],
  ["sha2", "sha2(string, bit_length) -> string"],
  ["coalesce", "coalesce(value, ...) -> value"],
  ["nullif", "nullif(value, value) -> value"],
  ["nvl", "nvl(value, fallback) -> value"],
  ["ifnull", "ifnull(value, fallback) -> value"],
  ["nvl2", "nvl2(value, when_present, when_missing) -> value"],
  ["greatest", "greatest(value, ...) -> value"],
  ["least", "least(value, ...) -> value"],
  ["if", "if(condition, true_value, false_value) -> value"],
  ["cast", "cast(value AS type) -> type"],
  ["try_cast", "try_cast(value AS type) -> type"],
  ["current_timestamp", "current_timestamp() -> timestamp"],
  ["current_date", "current_date() -> date"],
  ["now", "now() -> timestamp"],
  ["add_months", "add_months(date, months) -> date"],
  ["date_add", "date_add(date, days) -> date"],
  ["date_sub", "date_sub(date, days) -> date"],
  ["date_format", "date_format(timestamp, format) -> string"],
  ["date_diff", "date_diff(date, date) -> long"],
  ["day", "day(date) -> long"],
  ["dayofmonth", "dayofmonth(date) -> long"],
  ["month", "month(date) -> long"],
  ["quarter", "quarter(date) -> long"],
  ["year", "year(date) -> long"],
  ["hour", "hour(timestamp) -> long"],
  ["minute", "minute(timestamp) -> long"],
  ["second", "second(timestamp) -> long"],
  ["dayofweek", "dayofweek(date) -> long"],
  ["weekday", "weekday(date) -> long"],
  ["dayofyear", "dayofyear(date) -> long"],
  ["weekofyear", "weekofyear(date) -> long"],
  ["last_day", "last_day(date) -> date"],
  ["next_day", "next_day(date, weekday) -> date"],
  ["months_between", "months_between(later, earlier[, round_off]) -> double"],
  ["to_date", "to_date(value[, format]) -> date"],
  ["to_timestamp", "to_timestamp(value[, format]) -> timestamp"],
  ["timestamp", "timestamp(value) -> timestamp"],
  ["date_trunc", "date_trunc(unit, timestamp) -> timestamp"],
  ["trunc", "trunc(date, format) -> date"],
  ["from_unixtime", "from_unixtime(seconds[, format]) -> string"],
  ["unix_timestamp", "unix_timestamp([value[, format]]) -> long"],
  ["from_utc_timestamp", "from_utc_timestamp(timestamp, timezone) -> timestamp"],
  ["to_utc_timestamp", "to_utc_timestamp(timestamp, timezone) -> timestamp"],
  ["timestamp_seconds", "timestamp_seconds(long) -> timestamp"],
  ["timestamp_millis", "timestamp_millis(long) -> timestamp"],
  ["timestamp_micros", "timestamp_micros(long) -> timestamp"],
  ["unix_seconds", "unix_seconds(timestamp) -> long"],
  ["unix_millis", "unix_millis(timestamp) -> long"],
  ["unix_micros", "unix_micros(timestamp) -> long"],
  ["array", "array(value, ...) -> array"],
  ["array_distinct", "array_distinct(array) -> array"],
  ["array_intersect", "array_intersect(array, array) -> array"],
  ["array_union", "array_union(array, array) -> array"],
  ["array_except", "array_except(array, array) -> array"],
  ["array_join", "array_join(array, delimiter[, null_replacement]) -> string"],
  ["array_max", "array_max(array) -> value"],
  ["array_min", "array_min(array) -> value"],
  ["array_position", "array_position(array, value) -> long"],
  ["array_remove", "array_remove(array, value) -> array"],
  ["array_size", "array_size(array) -> long"],
  ["array_contains", "array_contains(array, value) -> boolean"],
  ["array_repeat", "array_repeat(value, count) -> array"],
  ["arrays_overlap", "arrays_overlap(array, array) -> boolean"],
  ["flatten", "flatten(array) -> array"],
  ["sequence", "sequence(start, stop[, step]) -> array"],
  ["shuffle", "shuffle(array) -> array"],
  ["slice", "slice(array, start, length) -> array"],
  ["sort_array", "sort_array(array[, ascending]) -> array"],
  ["array_sort", "array_sort(array) -> array"],
  ["get", "get(array, index) -> value"],
  ["element_at", "element_at(collection, key_or_index) -> value"],
  ["size", "size(collection) -> long"],
  ["cardinality", "cardinality(collection) -> long"],
  ["explode", "explode(array) -> value"],
  ["map", "map(key, value, ...) -> map"],
  ["map_keys", "map_keys(map) -> array"],
  ["map_values", "map_values(map) -> array"],
  ["struct", "struct(value, ...) -> struct"],
  ["get_json_object", "get_json_object(json, path) -> string"],
  ["json_array_length", "json_array_length(json) -> long"],
  ["json_object_keys", "json_object_keys(json) -> array"],
  ["to_json", "to_json(complex) -> string"],
  ["typeof", "typeof(value) -> string"],
  ["st_point", "st_point(x, y) -> geometry"],
  ["st_contains", "st_contains(geometry, geometry) -> boolean"],
  ["st_equals", "st_equals(geometry, geometry) -> boolean"],
  ["st_geomfromgeojson", "st_geomfromgeojson(json) -> geometry"],
  ["st_astext", "st_astext(geometry) -> string"],
  ["st_h3cellids", "st_h3cellids(geometry, level, full_cover) -> array"]
] as const;

const AGGREGATE_SIGNATURES = [
  ["count", "count([value]) -> long"],
  ["approx_count_distinct", "approx_count_distinct(value[, relative_sd]) -> long"],
  ["sum", "sum(number) -> number"],
  ["avg", "avg(number) -> double"],
  ["mean", "mean(number) -> double"],
  ["min", "min(value) -> value"],
  ["max", "max(value) -> value"],
  ["count_if", "count_if(boolean) -> long"],
  ["bool_and", "bool_and(boolean) -> boolean"],
  ["bool_or", "bool_or(boolean) -> boolean"],
  ["every", "every(boolean) -> boolean"],
  ["bit_and", "bit_and(long) -> long"],
  ["bit_or", "bit_or(long) -> long"],
  ["bit_xor", "bit_xor(long) -> long"],
  ["stddev", "stddev(number) -> double"],
  ["stddev_pop", "stddev_pop(number) -> double"],
  ["stddev_samp", "stddev_samp(number) -> double"],
  ["variance", "variance(number) -> double"],
  ["var_pop", "var_pop(number) -> double"],
  ["var_samp", "var_samp(number) -> double"],
  ["skewness", "skewness(number) -> double"],
  ["min_by", "min_by(value, order_value) -> value"],
  ["max_by", "max_by(value, order_value) -> value"],
  ["first", "first(value[, ignore_nulls]) -> value"],
  ["last", "last(value[, ignore_nulls]) -> value"],
  ["corr", "corr(number, number) -> double"],
  ["covar_pop", "covar_pop(number, number) -> double"],
  ["covar_samp", "covar_samp(number, number) -> double"],
  ["regr_slope", "regr_slope(number, number) -> double"],
  ["regr_intercept", "regr_intercept(number, number) -> double"],
  ["grouping", "grouping(column) -> long"],
  ["collect_set", "collect_set(value) -> array"],
  ["collect_list", "collect_list(value) -> array"],
  ["percentile", "percentile(number, percentage[, frequency]) -> double|array"],
  ["percentile_approx", "percentile_approx(number, percentage[, accuracy]) -> number|array"],
  ["approx_percentile", "approx_percentile(number, percentage[, accuracy]) -> number|array"]
] as const;

const WINDOW_SIGNATURES = [
  ["row_number", "row_number() -> long"],
  ["rank", "rank() -> long"],
  ["dense_rank", "dense_rank() -> long"],
  ["percent_rank", "percent_rank() -> double"],
  ["cume_dist", "cume_dist() -> double"],
  ["ntile", "ntile(buckets) -> long"],
  ["lag", "lag(value[, offset[, default]]) -> value"],
  ["lead", "lead(value[, offset[, default]]) -> value"],
  ["first_value", "first_value(value) -> value"],
  ["last_value", "last_value(value) -> value"],
  ["nth_value", "nth_value(value, n) -> value"]
] as const;

export const SQL_STUDIO_FUNCTION_CATALOG: readonly SqlStudioFunctionCatalogEntry[] = [
  ...catalogEntries("scalar", SCALAR_SIGNATURES),
  ...catalogEntries("aggregate", AGGREGATE_SIGNATURES),
  ...catalogEntries("window", WINDOW_SIGNATURES)
].sort(compareCatalogEntries);

export function sqlFunctionCatalogStatement(
  sql: string,
  generatedAt: string
): SqlStudioFunctionCatalogStatement | null {
  const normalized = sql.trim();
  if (!/^show\b/iu.test(normalized)) return null;
  const match = /^show\s+functions(?:\s+like\s+'((?:''|[^'])*)')?\s*;?\s*$/iu.exec(normalized);
  if (!match) throw unsupportedShowFunctions();
  const likePattern = match[1]?.replaceAll("''", "'");
  const rows = SQL_STUDIO_FUNCTION_CATALOG
    .filter((entry) => likePattern === undefined || sqlLike(entry.name, likePattern))
    .map((entry) => ({ ...entry }));
  const table: SqlStudioTable = {
    id: FUNCTION_CATALOG_TABLE_NAME,
    name: "SQL functions",
    path: "/system/sql/functions",
    folder: "raw_data",
    rid: "ri.foundry.main.sql-function-catalog",
    columns: [
      { id: "name", label: "name", type: "string" },
      { id: "kind", label: "kind", type: "string" },
      { id: "signature", label: "signature", type: "string" }
    ],
    rows,
    createdAt: generatedAt,
    updatedAt: generatedAt,
    rowCount: rows.length,
    sizeLabel: `${rows.length.toLocaleString()} functions`,
    updatedVia: "SQL Studio function catalog"
  };
  return {
    table,
    querySql: `SELECT name, kind, signature
FROM \`${FUNCTION_CATALOG_TABLE_NAME}\`
ORDER BY name, kind, signature`
  };
}

function catalogEntries(
  kind: SqlStudioFunctionKind,
  signatures: readonly (readonly [string, string])[]
): SqlStudioFunctionCatalogEntry[] {
  return signatures.map(([name, signature]) => ({ name, kind, signature }));
}

function compareCatalogEntries(
  left: SqlStudioFunctionCatalogEntry,
  right: SqlStudioFunctionCatalogEntry
): number {
  return left.name.localeCompare(right.name)
    || left.kind.localeCompare(right.kind)
    || left.signature.localeCompare(right.signature);
}

function sqlLike(value: string, pattern: string): boolean {
  const escaped = pattern.replace(/[\\^$.*+?()[\]{}|]/gu, "\\$&");
  const expression = escaped.replaceAll("%", ".*").replaceAll("_", ".");
  return new RegExp(`^${expression}$`, "iu").test(value);
}

function unsupportedShowFunctions(): SqlStudioServiceError {
  return new SqlStudioServiceError(
    "SQL Studio supports SHOW FUNCTIONS with an optional LIKE string pattern.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedStatement }
  );
}
