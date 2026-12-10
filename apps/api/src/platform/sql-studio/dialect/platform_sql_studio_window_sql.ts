import type {
  SqlStudioColumn,
  SqlStudioTable,
  SqlStudioValue
} from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  sqlIdentifier,
  SqlStudioServiceError
} from "../support/platform_sql_studio_internal.js";
import {
  sqlAggregateEvaluate,
  sqlAggregateOutputType,
  sqlAggregateRequiresInteger,
  sqlAggregateRequiresNumeric,
  type SqlAggregateFunctionName,
  type SqlValueAggregateFunctionName
} from "./platform_sql_studio_aggregate_kernel.js";
import {
  sqlApproxCountDistinctPrecision
} from "./platform_sql_studio_approx_distinct_sql.js";
import {
  sqlDistributionWindowOutputType,
  sqlDistributionWindowValue,
  type SqlDistributionWindowName
} from "./platform_sql_studio_window_distribution_sql.js";
import {
  sqlIsPercentileAggregate,
  sqlPercentileAccuracy,
  sqlPercentileEvaluate,
  sqlPercentilePercentages,
  type SqlPercentileAggregateFunctionName
} from "./platform_sql_studio_percentile_aggregate_sql.js";

type SqlRow = Record<string, SqlStudioValue>;
type SqlValue = SqlStudioValue;
type WindowFunctionName =
  | "row_number"
  | "rank"
  | "dense_rank"
  | "percent_rank"
  | "cume_dist"
  | "ntile"
  | "lag"
  | "lead"
  | "first_value"
  | "last_value"
  | "nth_value"
  | "count"
  | "approx_count_distinct"
  | "sum"
  | "avg"
  | "mean"
  | "min"
  | "max"
  | "bool_and"
  | "bool_or"
  | "every"
  | "bit_and"
  | "bit_or"
  | "bit_xor"
  | "stddev"
  | "stddev_pop"
  | "stddev_samp"
  | "variance"
  | "var_pop"
  | "var_samp"
  | "skewness"
  | "collect_set"
  | "collect_list"
  | "percentile"
  | "percentile_approx"
  | "approx_percentile";
type AggregateWindowName = Extract<SqlValueAggregateFunctionName, WindowFunctionName>;

interface WindowOrderTerm {
  column: SqlStudioColumn;
  direction: 1 | -1;
  nulls: "first" | "last";
}

interface WindowSpec {
  partitionColumns: SqlStudioColumn[];
  orderTerms: WindowOrderTerm[];
}

interface SourceProjection {
  kind: "source";
  source: SqlStudioColumn;
  output: SqlStudioColumn;
}

interface WindowProjection {
  kind: "window";
  name: WindowFunctionName;
  source: SqlStudioColumn | null;
  offset: number;
  defaultValue: SqlValue;
  nth: number;
  buckets: number;
  relativeSd: number | undefined;
  percentages: number[] | undefined;
  percentageArray: boolean;
  frequencySource: SqlStudioColumn | undefined;
  frequencyLiteral: number | undefined;
  accuracy: number | undefined;
  spec: WindowSpec;
  output: SqlStudioColumn;
}

type WindowSelectProjection = SourceProjection | WindowProjection;

interface IndexedRow {
  index: number;
  row: SqlRow;
}

export function sqlWindowPreviewTable(
  table: SqlStudioTable,
  sql: string,
  sourceRows: SqlRow[]
): SqlStudioTable | null {
  const selectClause = /^\s*select\s+(?:distinct\s+)?([\s\S]+?)\s+from\s+/iu.exec(sql)?.[1]?.trim();
  if (!selectClause || !/\bover\b/iu.test(selectClause)) return null;
  const namedWindows = parseNamedWindows(sql, table);
  const projections = parseSelectProjections(selectClause, table, namedWindows);
  const windowProjections = projections.filter(
    (projection): projection is WindowProjection => projection.kind === "window"
  );
  if (!windowProjections.length) return null;
  ensureUniqueOutputs(projections);

  const indexedRows = sourceRows.map((row, index) => ({ index, row }));
  const computed = new Map<WindowProjection, Map<number, SqlValue>>();
  for (const projection of windowProjections) {
    computed.set(projection, evaluateWindowProjection(projection, indexedRows));
  }
  const rows = indexedRows.map(({ index, row }) => Object.fromEntries(projections.map((projection) => [
    projection.output.id,
    projection.kind === "source"
      ? row[projection.source.id] ?? null
      : computed.get(projection)?.get(index) ?? null
  ])));

  return {
    ...table,
    columns: projections.map((projection) => projection.output),
    rows,
    rowCount: rows.length
  };
}

function parseSelectProjections(
  selectClause: string,
  table: SqlStudioTable,
  namedWindows: Map<string, WindowSpec>
): WindowSelectProjection[] {
  const projections: WindowSelectProjection[] = [];
  for (const item of splitSqlList(selectClause)) {
    if (item.trim() === "*") {
      for (const column of table.columns) {
        projections.push({ kind: "source", source: column, output: { ...column } });
      }
      continue;
    }
    const { expression, alias } = splitAlias(item);
    if (/\bover\b/iu.test(expression)) {
      projections.push(parseWindowProjection(expression, alias, table, namedWindows));
      continue;
    }
    if (/[()]/u.test(expression)) throw unsupportedWindow();
    const source = resolveColumn(expression, table);
    const outputId = sqlOutputId(alias ?? source.id);
    projections.push({
      kind: "source",
      source,
      output: {
        id: outputId,
        label: alias ?? source.label,
        type: source.type
      }
    });
  }
  if (!projections.length) throw unsupportedWindow();
  return projections;
}

function parseWindowProjection(
  expression: string,
  alias: string | undefined,
  table: SqlStudioTable,
  namedWindows: Map<string, WindowSpec>
): WindowProjection {
  const match = /^(row_number|rank|dense_rank|percent_rank|cume_dist|ntile|lag|lead|first_value|last_value|nth_value|count|approx_count_distinct|sum|avg|mean|min|max|bool_and|bool_or|every|bit_and|bit_or|bit_xor|stddev|stddev_pop|stddev_samp|variance|var_pop|var_samp|skewness|collect_set|collect_list|percentile|percentile_approx|approx_percentile)\s*\(([\s\S]*?)\)\s+over\s+([\s\S]+)$/iu.exec(expression.trim());
  if (!match?.[1] || match[2] === undefined || !match[3]) throw unsupportedWindow();
  const name = match[1].toLowerCase() as WindowFunctionName;
  const args = splitOptionalSqlList(match[2]);
  const spec = parseWindowReference(match[3], table, namedWindows);
  if (isDistributionWindow(name) && !spec.orderTerms.length) throw unsupportedWindow();
  const details = parseWindowArguments(name, args, table);
  const defaultId = defaultOutputId(name, details.source);
  const outputId = sqlOutputId(alias ?? defaultId);
  return {
    kind: "window",
    name,
    source: details.source,
    offset: details.offset,
    defaultValue: details.defaultValue,
    nth: details.nth,
    buckets: details.buckets,
    relativeSd: details.relativeSd,
    percentages: details.percentages,
    percentageArray: details.percentageArray,
    frequencySource: details.frequencySource,
    frequencyLiteral: details.frequencyLiteral,
    accuracy: details.accuracy,
    spec,
    output: {
      id: outputId,
      label: alias ?? defaultId,
      type: details.percentageArray ? "array" : windowOutputType(name, details.source)
    }
  };
}

function parseWindowArguments(
  name: WindowFunctionName,
  args: string[],
  table: SqlStudioTable
): Pick<
  WindowProjection,
  "source" | "offset" | "defaultValue" | "nth" | "buckets" | "relativeSd"
  | "percentages" | "percentageArray" | "frequencySource" | "accuracy"
  | "frequencyLiteral"
> {
  const empty: Pick<
    WindowProjection,
    "source" | "offset" | "defaultValue" | "nth" | "buckets" | "relativeSd"
    | "percentages" | "percentageArray" | "frequencySource" | "accuracy"
    | "frequencyLiteral"
  > = {
    source: null,
    offset: 1,
    defaultValue: null,
    nth: 1,
    buckets: 1,
    relativeSd: undefined,
    percentages: undefined,
    percentageArray: false,
    frequencySource: undefined,
    frequencyLiteral: undefined,
    accuracy: undefined
  };
  if (
    name === "row_number"
    || name === "rank"
    || name === "dense_rank"
    || name === "percent_rank"
    || name === "cume_dist"
  ) {
    if (args.length) throw unsupportedWindow();
    return empty;
  }
  if (name === "ntile") {
    if (args.length !== 1 || !args[0]) throw unsupportedWindow();
    return { ...empty, buckets: positiveInteger(args[0]) };
  }
  if (name === "count") {
    if (args.length !== 1 || !args[0]) throw unsupportedWindow();
    return args[0] === "*"
      ? empty
      : { ...empty, source: resolveColumn(args[0], table) };
  }
  if (name === "approx_count_distinct") {
    if (args.length < 1 || args.length > 2 || !args[0]) throw unsupportedWindow();
    const relativeSd = args[1] === undefined ? undefined : numericLiteral(args[1]);
    if (relativeSd !== undefined) {
      sqlApproxCountDistinctPrecision(relativeSd, unsupportedWindow);
    }
    return {
      ...empty,
      source: resolveColumn(args[0], table),
      relativeSd
    };
  }
  if (sqlIsPercentileAggregate(name)) {
    if (args.length < 2 || args.length > 3 || !args[0] || !args[1]) {
      throw unsupportedWindow();
    }
    const source = resolveColumn(args[0], table);
    if (!["long", "double"].includes(source.type)) throw unsupportedWindow();
    const percentage = sqlPercentilePercentages(args[1], unsupportedWindow);
    const frequencyLiteral = name === "percentile" && args[2] !== undefined
      && /^\d+$/u.test(args[2].trim())
      ? positiveInteger(args[2])
      : undefined;
    const frequencySource = name === "percentile" && args[2] !== undefined
      && frequencyLiteral === undefined
      ? resolveColumn(args[2], table)
      : undefined;
    if (frequencySource && frequencySource.type !== "long") throw unsupportedWindow();
    return {
      ...empty,
      source,
      percentages: percentage.percentages,
      percentageArray: percentage.percentageArray,
      frequencySource,
      frequencyLiteral,
      accuracy: name === "percentile"
        ? undefined
        : sqlPercentileAccuracy(args[2], unsupportedWindow)
    };
  }
  if (name === "lag" || name === "lead") {
    if (args.length < 1 || args.length > 3 || !args[0]) throw unsupportedWindow();
    const offset = args[1] === undefined ? 1 : nonNegativeInteger(args[1]);
    return {
      ...empty,
      source: resolveColumn(args[0], table),
      offset,
      defaultValue: args[2] === undefined ? null : sqlLiteral(args[2])
    };
  }
  if (name === "nth_value") {
    if (args.length !== 2 || !args[0] || !args[1]) throw unsupportedWindow();
    const nth = positiveInteger(args[1]);
    return { ...empty, source: resolveColumn(args[0], table), nth };
  }
  if (args.length !== 1 || !args[0]) throw unsupportedWindow();
  const source = resolveColumn(args[0], table);
  if (isAggregateWindow(name) && sqlAggregateRequiresInteger(name) && source.type !== "long") {
    throw unsupportedWindow();
  }
  if (isAggregateWindow(name) && sqlAggregateRequiresNumeric(name) && !["long", "double"].includes(source.type)) {
    throw unsupportedWindow();
  }
  if (
    (name === "bool_and" || name === "bool_or" || name === "every")
    && source.type !== "boolean"
  ) throw unsupportedWindow();
  return { ...empty, source };
}

function parseWindowReference(
  value: string,
  table: SqlStudioTable,
  namedWindows: Map<string, WindowSpec>
): WindowSpec {
  const trimmed = value.trim();
  if (trimmed.startsWith("(")) {
    const body = enclosingParenthesesBody(trimmed);
    return parseWindowSpec(body, table);
  }
  const name = sqlIdentifier(unquote(trimmed));
  const spec = namedWindows.get(name);
  if (!spec) throw unsupportedWindow();
  return spec;
}

function parseNamedWindows(sql: string, table: SqlStudioTable): Map<string, WindowSpec> {
  const clause = topLevelClause(sql, "window", ["order by", "limit", "offset"]);
  const windows = new Map<string, WindowSpec>();
  if (!clause) return windows;
  for (const item of splitSqlList(clause)) {
    const match = /^(`[^`]+`|"[^"]+"|\[[^\]]+\]|[A-Za-z_][\w$]*)\s+as\s+([\s\S]+)$/iu.exec(item);
    if (!match?.[1] || !match[2]) throw unsupportedWindow();
    const name = sqlIdentifier(unquote(match[1]));
    if (!name || windows.has(name)) throw unsupportedWindow();
    windows.set(name, parseWindowSpec(enclosingParenthesesBody(match[2].trim()), table));
  }
  return windows;
}

function parseWindowSpec(value: string, table: SqlStudioTable): WindowSpec {
  if (/\b(?:rows|range|groups)\b/iu.test(value)) throw unsupportedWindow();
  const partitionClause = clauseWithinSpec(value, "partition by", ["order by"]);
  const orderClause = clauseWithinSpec(value, "order by", []);
  const partitionColumns = partitionClause
    ? splitSqlList(partitionClause).map((item) => resolveColumn(item, table))
    : [];
  const orderTerms = orderClause
    ? splitSqlList(orderClause).map((item) => parseOrderTerm(item, table))
    : [];
  if (!partitionClause && !orderClause && value.trim()) throw unsupportedWindow();
  return { partitionColumns, orderTerms };
}

function parseOrderTerm(value: string, table: SqlStudioTable): WindowOrderTerm {
  const match = /^(.+?)(?:\s+(asc|desc))?(?:\s+nulls\s+(first|last))?$/iu.exec(value.trim());
  if (!match?.[1]) throw unsupportedWindow();
  const descending = match[2]?.toLowerCase() === "desc";
  return {
    column: resolveColumn(match[1], table),
    direction: descending ? -1 : 1,
    nulls: (match[3]?.toLowerCase() ?? (descending ? "first" : "last")) as "first" | "last"
  };
}

function evaluateWindowProjection(
  projection: WindowProjection,
  indexedRows: IndexedRow[]
): Map<number, SqlValue> {
  const result = new Map<number, SqlValue>();
  for (const partition of partitions(indexedRows, projection.spec.partitionColumns)) {
    const sorted = stableSort(partition, projection.spec.orderTerms);
    const peerStarts = rankPeerStarts(sorted, projection.spec.orderTerms);
    for (let position = 0; position < sorted.length; position += 1) {
      const current = sorted[position]!;
      result.set(current.index, windowValue(projection, sorted, position, peerStarts));
    }
  }
  return result;
}

function windowValue(
  projection: WindowProjection,
  rows: IndexedRow[],
  position: number,
  peerStarts: number[]
): SqlValue {
  const current = rows[position]!;
  if (projection.name === "row_number") return position + 1;
  if (projection.name === "rank") return (peerStarts[position] ?? position) + 1;
  if (projection.name === "dense_rank") {
    return new Set(peerStarts.slice(0, position + 1)).size;
  }
  if (isDistributionWindow(projection.name)) {
    return sqlDistributionWindowValue({
      name: projection.name,
      position,
      peerStarts,
      partitionSize: rows.length,
      buckets: projection.buckets
    });
  }
  if (projection.name === "lag" || projection.name === "lead") {
    if (!projection.spec.orderTerms.length) throw unsupportedWindow();
    const targetPosition = projection.name === "lag"
      ? position - projection.offset
      : position + projection.offset;
    const target = rows[targetPosition];
    return target && projection.source
      ? target.row[projection.source.id] ?? null
      : projection.defaultValue;
  }
  const frameEnd = projection.spec.orderTerms.length
    ? lastPeerPosition(peerStarts, position)
    : rows.length - 1;
  const frame = rows.slice(0, frameEnd + 1);
  if (projection.name === "first_value") return sourceValue(frame[0], projection.source);
  if (projection.name === "last_value") return sourceValue(frame.at(-1), projection.source);
  if (projection.name === "nth_value") return sourceValue(frame[projection.nth - 1], projection.source);
  if (!isAggregateWindow(projection.name)) throw unsupportedWindow();
  if (sqlIsPercentileAggregate(projection.name)) {
    return sqlPercentileEvaluate({
      name: projection.name,
      values: projection.source
        ? frame.map((row) => sourceValue(row, projection.source))
        : [],
      percentages: projection.percentages ?? [],
      percentageArray: projection.percentageArray,
      ...(projection.frequencySource
        ? { frequencies: frame.map((row) => sourceValue(row, projection.frequencySource!)) }
        : projection.frequencyLiteral !== undefined
          ? { frequencies: frame.map(() => projection.frequencyLiteral!) }
        : {}),
      ...(projection.accuracy !== undefined ? { accuracy: projection.accuracy } : {})
    }, unsupportedWindow);
  }
  return sqlAggregateEvaluate({
    name: projection.name as AggregateWindowName,
    values: projection.source
      ? frame.map((row) => sourceValue(row, projection.source))
      : [],
    rowCount: frame.length,
    ...(projection.relativeSd !== undefined ? { relativeSd: projection.relativeSd } : {})
  }, unsupportedWindow);
}

function partitions(rows: IndexedRow[], columns: SqlStudioColumn[]): IndexedRow[][] {
  const groups = new Map<string, IndexedRow[]>();
  for (const row of rows) {
    const key = JSON.stringify(columns.map((column) => row.row[column.id] ?? null));
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.values()];
}

function stableSort(rows: IndexedRow[], terms: WindowOrderTerm[]): IndexedRow[] {
  if (!terms.length) return [...rows];
  return [...rows].sort((left, right) => {
    for (const term of terms) {
      const leftValue = left.row[term.column.id] ?? null;
      const rightValue = right.row[term.column.id] ?? null;
      if (leftValue === rightValue) continue;
      if (leftValue === null) return term.nulls === "first" ? -1 : 1;
      if (rightValue === null) return term.nulls === "first" ? 1 : -1;
      const comparison = compareValues(leftValue, rightValue);
      if (comparison) return comparison * term.direction;
    }
    return left.index - right.index;
  });
}

function rankPeerStarts(rows: IndexedRow[], terms: WindowOrderTerm[]): number[] {
  const starts: number[] = [];
  let peerStart = 0;
  for (let index = 0; index < rows.length; index += 1) {
    if (index > 0 && !sameOrderValues(rows[index - 1]!, rows[index]!, terms)) peerStart = index;
    starts.push(peerStart);
  }
  return starts;
}

function sameOrderValues(left: IndexedRow, right: IndexedRow, terms: WindowOrderTerm[]): boolean {
  return terms.every((term) => left.row[term.column.id] === right.row[term.column.id]);
}

function lastPeerPosition(peerStarts: number[], position: number): number {
  const start = peerStarts[position] ?? position;
  let end = position;
  while (end + 1 < peerStarts.length && peerStarts[end + 1] === start) end += 1;
  return end;
}

function compareValues(left: Exclude<SqlValue, null>, right: Exclude<SqlValue, null>): number {
  return typeof left === "number" && typeof right === "number"
    ? left - right
    : comparableText(left).localeCompare(comparableText(right));
}

function comparableText(value: Exclude<SqlValue, null>): string {
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function sourceValue(row: IndexedRow | undefined, column: SqlStudioColumn | null): SqlValue {
  return row && column ? row.row[column.id] ?? null : null;
}

function windowOutputType(name: WindowFunctionName, source: SqlStudioColumn | null): SqlStudioColumn["type"] {
  if (name === "row_number" || name === "rank" || name === "dense_rank") return "long";
  if (isDistributionWindow(name)) return sqlDistributionWindowOutputType(name);
  if (sqlIsPercentileAggregate(name)) return sqlAggregateOutputType(name, source);
  if (isAggregateWindow(name)) return sqlAggregateOutputType(name, source);
  return source?.type ?? "string";
}

function isDistributionWindow(name: WindowFunctionName): name is SqlDistributionWindowName {
  return name === "percent_rank" || name === "cume_dist" || name === "ntile";
}

function isAggregateWindow(
  name: WindowFunctionName
): name is AggregateWindowName | SqlPercentileAggregateFunctionName {
  return [
    "count",
    "approx_count_distinct",
    "sum",
    "avg",
    "mean",
    "min",
    "max",
    "bool_and",
    "bool_or",
    "every",
    "bit_and",
    "bit_or",
    "bit_xor",
    "stddev",
    "stddev_pop",
    "stddev_samp",
    "variance",
    "var_pop",
    "var_samp",
    "skewness",
    "collect_set",
    "collect_list",
    "percentile",
    "percentile_approx",
    "approx_percentile"
  ].includes(name);
}

function defaultOutputId(name: WindowFunctionName, source: SqlStudioColumn | null): string {
  return source ? `${name}_${source.id}` : name;
}

function ensureUniqueOutputs(projections: WindowSelectProjection[]): void {
  if (new Set(projections.map((projection) => projection.output.id)).size !== projections.length) {
    throw unsupportedWindow();
  }
}

function resolveColumn(value: string, table: SqlStudioTable): SqlStudioColumn {
  const segment = value.trim().split(".").pop()?.trim() ?? value.trim();
  const id = sqlIdentifier(unquote(segment));
  const column = table.columns.find((candidate) =>
    candidate.id === id || sqlIdentifier(candidate.label) === id
  );
  if (!column) {
    throw new SqlStudioServiceError(
      `Unknown SQL window field: ${id || value.trim()}`,
      400,
      { code: SQL_STUDIO_QUERY_ERROR_CODES.unknownField, field: id || value.trim() }
    );
  }
  return column;
}

function splitAlias(value: string): { expression: string; alias?: string } {
  const trimmed = value.trim();
  const explicit = /^([\s\S]+?)\s+as\s+(`[^`]+`|"[^"]+"|\[[^\]]+\]|[A-Za-z_][\w$]*)$/iu.exec(trimmed);
  if (explicit?.[1] && explicit[2]) {
    return { expression: explicit[1].trim(), alias: unquote(explicit[2]) };
  }
  const implicit = /^([\s\S]*\))\s+(`[^`]+`|"[^"]+"|\[[^\]]+\]|[A-Za-z_][\w$]*)$/u.exec(trimmed);
  if (implicit?.[1] && implicit[2]) {
    return { expression: implicit[1].trim(), alias: unquote(implicit[2]) };
  }
  return { expression: trimmed };
}

function splitOptionalSqlList(value: string): string[] {
  return value.trim() ? splitSqlList(value) : [];
}

function splitSqlList(value: string): string[] {
  const items: string[] = [];
  let current = "";
  let depth = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index] ?? "";
    if (quote) {
      current += character;
      if (quote === "]" ? character === "]" : character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") quote = character;
    else if (character === "[") quote = "]";
    else if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    if (depth < 0) throw unsupportedWindow();
    if (character === "," && depth === 0) {
      if (!current.trim()) throw unsupportedWindow();
      items.push(current.trim());
      current = "";
    } else current += character;
  }
  if (quote || depth !== 0 || !current.trim()) throw unsupportedWindow();
  items.push(current.trim());
  return items;
}

function enclosingParenthesesBody(value: string): string {
  const trimmed = value.trim();
  if (!trimmed.startsWith("(") || !trimmed.endsWith(")")) throw unsupportedWindow();
  let depth = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  for (let index = 0; index < trimmed.length; index += 1) {
    const character = trimmed[index] ?? "";
    if (quote) {
      if (quote === "]" ? character === "]" : character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") quote = character;
    else if (character === "[") quote = "]";
    else if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth === 0 && index !== trimmed.length - 1) throw unsupportedWindow();
    }
    if (depth < 0) throw unsupportedWindow();
  }
  if (quote || depth !== 0) throw unsupportedWindow();
  return trimmed.slice(1, -1).trim();
}

function clauseWithinSpec(value: string, phrase: string, stops: string[]): string | null {
  const match = new RegExp(`\\b${phrase.replace(" ", "\\s+")}\\b`, "iu").exec(value);
  if (!match) return null;
  const start = match.index + match[0].length;
  let end = value.length;
  for (const stop of stops) {
    const stopMatch = new RegExp(`\\b${stop.replace(" ", "\\s+")}\\b`, "iu").exec(value.slice(start));
    if (stopMatch) end = Math.min(end, start + stopMatch.index);
  }
  return value.slice(start, end).trim() || null;
}

function topLevelClause(sql: string, phrase: string, stops: string[]): string | null {
  const start = topLevelPhraseIndex(sql, phrase);
  if (start < 0) return null;
  const phraseLength = sql.slice(start).match(new RegExp(`^${phrase.replace(" ", "\\s+")}\\b`, "iu"))?.[0].length;
  if (!phraseLength) return null;
  let end = sql.length;
  for (const stop of stops) {
    const index = topLevelPhraseIndex(sql, stop, start + phraseLength);
    if (index >= 0) end = Math.min(end, index);
  }
  return sql.slice(start + phraseLength, end).replace(/;\s*$/u, "").trim() || null;
}

function topLevelPhraseIndex(sql: string, phrase: string, from = 0): number {
  let depth = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  const expression = new RegExp(`^${phrase.replace(" ", "\\s+")}\\b`, "iu");
  for (let index = from; index < sql.length; index += 1) {
    const character = sql[index] ?? "";
    if (quote) {
      if (quote === "]" ? character === "]" : character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") quote = character;
    else if (character === "[") quote = "]";
    else if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    const startsAtBoundary = index === 0 || !/[\w$]/u.test(sql[index - 1] ?? "");
    if (depth === 0 && startsAtBoundary && expression.test(sql.slice(index))) return index;
  }
  return -1;
}

function sqlLiteral(value: string): SqlValue {
  const trimmed = value.trim();
  if (/^null$/iu.test(trimmed)) return null;
  if (/^-?(?:\d+\.?\d*|\.\d+)$/u.test(trimmed)) return Number(trimmed);
  const quoted = /^(['"])([\s\S]*)\1$/u.exec(trimmed);
  if (quoted?.[2] !== undefined) return quoted[2].replace(quoted[1] === "'" ? /''/gu : /""/gu, quoted[1]);
  throw unsupportedWindow();
}

function numericLiteral(value: string): number {
  const literal = sqlLiteral(value);
  if (typeof literal !== "number" || !Number.isFinite(literal)) throw unsupportedWindow();
  return literal;
}

function nonNegativeInteger(value: string): number {
  if (!/^\d+$/u.test(value.trim())) throw unsupportedWindow();
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw unsupportedWindow();
  return parsed;
}

function positiveInteger(value: string): number {
  const parsed = nonNegativeInteger(value);
  if (parsed < 1) throw unsupportedWindow();
  return parsed;
}

function sqlOutputId(value: string): string {
  const id = sqlIdentifier(unquote(value));
  if (!id) throw unsupportedWindow();
  return id;
}

function unquote(value: string): string {
  return value.replace(/^[`"\[]|[`"\]]$/gu, "").trim();
}

function unsupportedWindow(): SqlStudioServiceError {
  return new SqlStudioServiceError(
    "SQL Studio preview cannot execute this window expression.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape }
  );
}
