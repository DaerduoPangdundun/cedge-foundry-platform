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
  sqlEvaluateCast,
  sqlParseCastExpression
} from "./platform_sql_studio_cast_sql.js";
import {
  sqlCompileBooleanExpression,
  sqlTableFilterOperandValue,
  type SqlCompiledBooleanPredicate
} from "./platform_sql_studio_filter_sql.js";
import {
  sqlAggregateAcceptsPredicate,
  sqlAggregateEvaluate,
  sqlHasAggregateFunction,
  sqlAggregateOutputType,
  sqlParseAggregateCall,
  sqlAggregateRequiresInteger,
  sqlAggregateRequiresNumeric,
  type SqlAggregateFunctionName
} from "./platform_sql_studio_aggregate_kernel.js";
import {
  sqlApproxCountDistinctPrecision
} from "./platform_sql_studio_approx_distinct_sql.js";
import {
  sqlBivariateAggregateEvaluate,
  sqlIsBivariateAggregate
} from "./platform_sql_studio_bivariate_aggregate_sql.js";
import {
  sqlIsSelectorAggregate,
  sqlSelectorAggregateEvaluate
} from "./platform_sql_studio_selector_aggregate_sql.js";
import {
  sqlIsPercentileAggregate,
  sqlPercentileAccuracy,
  sqlPercentileEvaluate,
  sqlPercentilePercentages
} from "./platform_sql_studio_percentile_aggregate_sql.js";
import {
  sqlGroupingPlan,
  type SqlGroupingSet
} from "./platform_sql_studio_grouping_sql.js";

type SqlRow = Record<string, SqlStudioValue>;

interface GroupProjection {
  kind: "group";
  source: SqlStudioColumn;
  output: SqlStudioColumn;
}

interface AggregateProjection {
  kind: "aggregate";
  aggregate: SqlAggregateFunctionName;
  source: SqlStudioColumn | null;
  secondarySource?: SqlStudioColumn;
  selectorOrderSource?: SqlStudioColumn;
  ignoreNulls: boolean;
  predicate?: SqlCompiledBooleanPredicate;
  table: SqlStudioTable;
  distinct: boolean;
  relativeSd?: number;
  percentages?: number[];
  percentageArray?: boolean;
  frequencySource?: SqlStudioColumn;
  frequencyLiteral?: number;
  accuracy?: number;
  expressionKey: string;
  output: SqlStudioColumn;
  cast?: {
    targetType: SqlStudioColumn["type"];
    tryCast: boolean;
  };
}

interface GroupingProjection {
  kind: "grouping";
  source: SqlStudioColumn;
  expressionKey: string;
  output: SqlStudioColumn;
  cast?: {
    targetType: SqlStudioColumn["type"];
    tryCast: boolean;
  };
}

interface AggregateGroup {
  activeColumnIds: ReadonlySet<string>;
  rows: SqlRow[];
}

type AggregateProjectionItem =
  | GroupProjection
  | GroupingProjection
  | AggregateProjection;

export function sqlAggregatePreviewTable(
  table: SqlStudioTable,
  sql: string,
  sourceRows: SqlRow[]
): SqlStudioTable | null {
  const selectClause = /^\s*select\s+(?:distinct\s+)?([\s\S]+?)\s+from\s+/iu.exec(sql)?.[1]?.trim();
  if (!selectClause) return null;
  const groupClause = /\bgroup\s+by\s+([\s\S]+?)(?=\s+\b(?:having|order\s+by|limit|offset)\b|;?\s*$)/iu.exec(sql)?.[1]?.trim();
  const hasAggregateSyntax = sqlHasAggregateFunction(selectClause)
    || /\bgrouping\s*\(/iu.test(selectClause);
  if (!hasAggregateSyntax && !groupClause) {
    if (/\bhaving\b/iu.test(sql)) throw unsupportedAggregate();
    return null;
  }
  const selectItems = splitSqlList(selectClause);
  const parsed = selectItems.map((item) => parseProjection(item, table));
  if (parsed.some((item) => !item)) throw unsupportedAggregate();

  const projections = parsed as AggregateProjectionItem[];
  if (new Set(projections.map((projection) => projection.output.id)).size !== projections.length) {
    throw unsupportedAggregate();
  }
  const groupingPlan = groupClause
    ? sqlGroupingPlan(
      groupClause,
      (value) => resolveColumn(value, table),
      unsupportedAggregate
    )
    : {
      advanced: false,
      columns: [],
      sets: [{ activeColumnIds: new Set<string>() }]
    };
  const groupColumns = groupingPlan.columns;
  const groupColumnIds = new Set(groupColumns.map((column) => column.id));
  if (projections.some((item) => item.kind === "group" && !groupColumnIds.has(item.source.id))) {
    throw unsupportedAggregate();
  }
  if (
    projections.some((item) =>
      item.kind === "grouping" && !groupColumnIds.has(item.source.id)
    )
    || (projections.some((item) => item.kind === "grouping") && !groupingPlan.advanced)
  ) throw unsupportedAggregate();

  const groups = groupingPlan.sets.flatMap((set) =>
    groupRowsForSet(sourceRows, groupColumns, set)
  );
  const rows = groups.map((group) => {
    const result: SqlRow = {};
    for (const projection of projections) {
      result[projection.output.id] = projectionValue(projection, group);
    }
    return { result, group };
  }).filter(({ result, group }) =>
    sqlHavingPredicate(sql, table, projections, result, group)
  ).map(({ result }) => result);

  return {
    ...table,
    columns: projections.map((projection) => projection.output),
    rows,
    rowCount: rows.length
  };
}

function groupRowsForSet(
  sourceRows: SqlRow[],
  columns: SqlStudioColumn[],
  groupingSet: SqlGroupingSet
): AggregateGroup[] {
  const groups = new Map<string, SqlRow[]>();
  for (const row of sourceRows) {
    const values = columns
      .filter((column) => groupingSet.activeColumnIds.has(column.id))
      .map((column) => row[column.id] ?? null);
    const key = JSON.stringify(values);
    const rows = groups.get(key);
    if (rows) rows.push(row);
    else groups.set(key, [row]);
  }
  if (!groups.size && !groupingSet.activeColumnIds.size) groups.set("[]", []);
  return [...groups.values()].map((rows) => ({
    activeColumnIds: groupingSet.activeColumnIds,
    rows
  }));
}

function projectionValue(
  projection: AggregateProjectionItem,
  group: AggregateGroup
): SqlStudioValue {
  if (projection.kind === "aggregate") return aggregateValue(projection, group.rows);
  if (projection.kind === "grouping") {
    const value = group.activeColumnIds.has(projection.source.id) ? 0 : 1;
    return projection.cast
      ? sqlEvaluateCast(
        value,
        "long",
        projection.cast.targetType,
        projection.cast.tryCast,
        unsupportedAggregate
      )
      : value;
  }
  return group.activeColumnIds.has(projection.source.id)
    ? group.rows[0]?.[projection.source.id] ?? null
    : null;
}

function parseProjection(value: string, table: SqlStudioTable): AggregateProjectionItem | null {
  const { expression, alias } = splitAlias(value);
  const cast = sqlParseCastExpression(expression, (operand) => operand, unsupportedAggregate);
  const aggregateSql = cast?.operand ?? expression;
  const groupingMatch = /^grouping\s*\(([\s\S]+)\)$/iu.exec(aggregateSql.trim());
  if (groupingMatch?.[1]) {
    const args = splitSqlList(groupingMatch[1]);
    if (args.length !== 1) throw unsupportedAggregate();
    const source = resolveColumn(args[0]!, table);
    const outputId = sqlOutputId(alias ?? `grouping_${source.id}`);
    return {
      kind: "grouping",
      source,
      expressionKey: normalizeAggregateExpression(expression),
      ...(cast ? { cast: { targetType: cast.targetType, tryCast: cast.tryCast } } : {}),
      output: {
        id: outputId,
        label: alias ?? `GROUPING(${source.label})`,
        type: cast?.targetType ?? "long"
      }
    };
  }
  const aggregate = sqlParseAggregateCall(aggregateSql);
  if (aggregate) {
    const name = aggregate.name;
    let operand = aggregate.operand.trim();
    const distinctMatch = /^distinct\b\s+([\s\S]+)$/iu.exec(operand);
    const distinct = Boolean(distinctMatch);
    if (distinctMatch?.[1]) operand = distinctMatch[1].trim();
    if (distinct && name !== "count") throw unsupportedAggregate();
    if (name !== "count" && !operand) throw unsupportedAggregate();
    if (name === "count" && operand === "*" && distinct) throw unsupportedAggregate();
    if (name === "approx_count_distinct") {
      if (distinct) throw unsupportedAggregate();
      const args = splitSqlList(operand);
      if (args.length < 1 || args.length > 2) throw unsupportedAggregate();
      const source = resolveColumn(args[0]!, table);
      const relativeSd = args[1] === undefined
        ? undefined
        : numericLiteral(args[1]);
      if (relativeSd !== undefined) {
        sqlApproxCountDistinctPrecision(relativeSd, unsupportedAggregate);
      }
      const outputId = sqlOutputId(alias ?? `${name}_${source.id}`);
      return {
        kind: "aggregate",
        aggregate: name,
        source,
        ignoreNulls: true,
        table,
        distinct: false,
        ...(relativeSd !== undefined ? { relativeSd } : {}),
        expressionKey: normalizeAggregateExpression(expression),
        ...(cast ? { cast: { targetType: cast.targetType, tryCast: cast.tryCast } } : {}),
        output: {
          id: outputId,
          label: alias ?? `${name.toUpperCase()}(${operand})`,
          type: cast?.targetType ?? "long"
        }
      };
    }
    if (sqlIsPercentileAggregate(name)) {
      if (distinct) throw unsupportedAggregate();
      const args = splitSqlList(operand);
      if (args.length < 2 || args.length > 3) throw unsupportedAggregate();
      const source = resolveNumericColumn(args[0]!, table);
      const percentage = sqlPercentilePercentages(args[1]!, unsupportedAggregate);
      const frequencyLiteral = name === "percentile" && args[2] !== undefined
        && /^\d+$/u.test(args[2].trim())
        ? positiveIntegerLiteral(args[2])
        : undefined;
      const frequencySource = name === "percentile" && args[2] !== undefined
        && frequencyLiteral === undefined
        ? resolveColumn(args[2], table)
        : undefined;
      if (frequencySource && frequencySource.type !== "long") throw unsupportedAggregate();
      const accuracy = name === "percentile"
        ? undefined
        : sqlPercentileAccuracy(args[2], unsupportedAggregate);
      const outputId = sqlOutputId(alias ?? `${name}_${source.id}`);
      return {
        kind: "aggregate",
        aggregate: name,
        source,
        ignoreNulls: true,
        table,
        distinct: false,
        percentages: percentage.percentages,
        percentageArray: percentage.percentageArray,
        ...(frequencySource ? { frequencySource } : {}),
        ...(frequencyLiteral !== undefined ? { frequencyLiteral } : {}),
        ...(accuracy !== undefined ? { accuracy } : {}),
        expressionKey: normalizeAggregateExpression(expression),
        ...(cast ? { cast: { targetType: cast.targetType, tryCast: cast.tryCast } } : {}),
        output: {
          id: outputId,
          label: alias ?? `${name.toUpperCase()}(${operand})`,
          type: cast?.targetType ?? (percentage.percentageArray ? "array" : sqlAggregateOutputType(name, source))
        }
      };
    }
    if (sqlIsBivariateAggregate(name)) {
      const args = splitSqlList(operand);
      if (args.length !== 2) throw unsupportedAggregate();
      const source = resolveNumericColumn(args[0]!, table);
      const secondarySource = resolveNumericColumn(args[1]!, table);
      const outputId = sqlOutputId(alias ?? `${name}_${source.id}_${secondarySource.id}`);
      return {
        kind: "aggregate",
        aggregate: name,
        source,
        secondarySource,
        ignoreNulls: true,
        table,
        distinct: false,
        expressionKey: normalizeAggregateExpression(expression),
        ...(cast ? { cast: { targetType: cast.targetType, tryCast: cast.tryCast } } : {}),
        output: {
          id: outputId,
          label: alias ?? `${name.toUpperCase()}(${operand})`,
          type: cast?.targetType ?? "double"
        }
      };
    }
    if (sqlIsSelectorAggregate(name)) {
      const args = splitSqlList(operand);
      const isBy = name === "min_by" || name === "max_by";
      if (isBy ? args.length !== 2 : args.length < 1 || args.length > 2) {
        throw unsupportedAggregate();
      }
      const source = resolveColumn(args[0]!, table);
      const selectorOrderSource = isBy ? resolveColumn(args[1]!, table) : undefined;
      const ignoreNulls = isBy ? false : parseBooleanArgument(args[1]);
      const defaultId = `${name}_${source.id}`;
      const outputId = sqlOutputId(alias ?? defaultId);
      return {
        kind: "aggregate",
        aggregate: name,
        source,
        selectorOrderSource,
        ignoreNulls,
        table,
        distinct: false,
        expressionKey: normalizeAggregateExpression(expression),
        ...(cast ? { cast: { targetType: cast.targetType, tryCast: cast.tryCast } } : {}),
        output: {
          id: outputId,
          label: alias ?? `${name.toUpperCase()}(${operand})`,
          type: cast?.targetType ?? source.type
        }
      };
    }
    const predicate = sqlAggregateAcceptsPredicate(name)
      ? sqlCompileBooleanExpression(operand, unsupportedAggregate)
      : undefined;
    const source = predicate || !operand || operand === "*" ? null : resolveColumn(operand, table);
    if (name !== "count" && !source && !predicate) throw unsupportedAggregate();
    if (sqlAggregateRequiresInteger(name) && source?.type !== "long") {
      throw unsupportedAggregate();
    }
    if (sqlAggregateRequiresNumeric(name) && source && !["long", "double"].includes(source.type)) {
      throw unsupportedAggregate();
    }
    const defaultId = source ? `${name}_${source.id}` : name === "count" ? "count_all" : name;
    const outputId = sqlOutputId(alias ?? defaultId);
    const aggregateType = sqlAggregateOutputType(name, source);
    return {
      kind: "aggregate",
      aggregate: name,
      source,
      predicate,
      table,
      distinct,
      ignoreNulls: false,
      expressionKey: normalizeAggregateExpression(expression),
      ...(cast ? { cast: { targetType: cast.targetType, tryCast: cast.tryCast } } : {}),
      output: {
        id: outputId,
        label: alias ?? `${name.toUpperCase()}(${distinct ? "DISTINCT " : ""}${source?.label ?? (operand || "*")})`,
        type: cast?.targetType ?? aggregateType
      }
    };
  }
  if (/[()]/u.test(expression)) return null;
  const source = resolveColumn(expression, table);
  const outputId = sqlOutputId(alias ?? source.id);
  return {
    kind: "group",
    source,
    output: {
      id: outputId,
      label: alias ?? source.label,
      type: source.type
    }
  };
}

function splitAlias(value: string): { expression: string; alias?: string } {
  const trimmed = value.trim();
  const explicit = /^([\s\S]+?)\s+as\s+(`[^`]+`|"[^"]+"|\[[^\]]+\]|[A-Za-z_][\w$]*)$/iu.exec(trimmed);
  if (explicit?.[1] && explicit[2]) {
    return { expression: explicit[1].trim(), alias: unquote(explicit[2]) };
  }
  const implicit = /^([\s\S]*\)|(?:[`"\[]?[A-Za-z_][\w$]*[`"\]]?\.)?[`"\[]?[A-Za-z_][\w$]*[`"\]]?)\s+(`[^`]+`|"[^"]+"|\[[^\]]+\]|[A-Za-z_][\w$]*)$/u.exec(trimmed);
  if (implicit?.[1] && implicit[2]) {
    return { expression: implicit[1].trim(), alias: unquote(implicit[2]) };
  }
  return { expression: trimmed };
}

function resolveColumn(value: string, table: SqlStudioTable): SqlStudioColumn {
  const segment = value.trim().split(".").pop()?.trim() ?? value.trim();
  const id = sqlIdentifier(unquote(segment));
  const column = table.columns.find((candidate) =>
    candidate.id === id || sqlIdentifier(candidate.label) === id
  );
  if (!column) {
    throw new SqlStudioServiceError(
      `Unknown SQL aggregate field: ${id || value.trim()}`,
      400,
      { code: SQL_STUDIO_QUERY_ERROR_CODES.unknownField, field: id || value.trim() }
    );
  }
  return column;
}

function resolveNumericColumn(value: string, table: SqlStudioTable): SqlStudioColumn {
  const column = resolveColumn(value, table);
  if (!["long", "double"].includes(column.type)) throw unsupportedAggregate();
  return column;
}

function aggregateValue(projection: AggregateProjection, rows: SqlRow[]): SqlStudioValue {
  const value = rawAggregateValue(projection, rows);
  if (!projection.cast) return value;
  const sourceType = sqlAggregateOutputType(projection.aggregate, projection.source);
  return sqlEvaluateCast(
    value,
    sourceType,
    projection.cast.targetType,
    projection.cast.tryCast,
    unsupportedAggregate
  );
}

function rawAggregateValue(projection: AggregateProjection, rows: SqlRow[]): SqlStudioValue {
  if (sqlIsPercentileAggregate(projection.aggregate)) {
    return sqlPercentileEvaluate({
      name: projection.aggregate,
      values: rows.map((row) => projection.source ? row[projection.source.id] ?? null : null),
      percentages: projection.percentages ?? [],
      percentageArray: projection.percentageArray ?? false,
      ...(projection.frequencySource
        ? { frequencies: rows.map((row) => row[projection.frequencySource!.id] ?? null) }
        : projection.frequencyLiteral !== undefined
          ? { frequencies: rows.map(() => projection.frequencyLiteral!) }
        : {}),
      ...(projection.accuracy !== undefined ? { accuracy: projection.accuracy } : {})
    }, unsupportedAggregate);
  }
  if (sqlIsBivariateAggregate(projection.aggregate)) {
    return sqlBivariateAggregateEvaluate({
      name: projection.aggregate,
      yValues: rows.map((row) => projection.source ? row[projection.source.id] ?? null : null),
      xValues: rows.map((row) =>
        projection.secondarySource ? row[projection.secondarySource.id] ?? null : null
      )
    }, unsupportedAggregate);
  }
  if (sqlIsSelectorAggregate(projection.aggregate)) {
    return sqlSelectorAggregateEvaluate({
      name: projection.aggregate,
      values: rows.map((row) => projection.source ? row[projection.source.id] ?? null : null),
      ...(projection.selectorOrderSource
        ? { orderValues: rows.map((row) => row[projection.selectorOrderSource!.id] ?? null) }
        : {}),
      ignoreNulls: projection.ignoreNulls
    });
  }
  const values = projection.predicate
    ? rows.map((row) => projection.predicate!(
      (operand) => sqlTableFilterOperandValue(operand, projection.table, row)
    ))
    : projection.source
      ? rows.map((row) => row[projection.source!.id] ?? null)
      : [];
  return sqlAggregateEvaluate({
    name: projection.aggregate,
    values,
    rowCount: rows.length,
    distinct: projection.distinct,
    ...(projection.relativeSd !== undefined ? { relativeSd: projection.relativeSd } : {})
  }, unsupportedAggregate);
}

function parseBooleanArgument(value: string | undefined): boolean {
  if (value === undefined || /^false$/iu.test(value.trim())) return false;
  if (/^true$/iu.test(value.trim())) return true;
  throw unsupportedAggregate();
}

function sqlHavingPredicate(
  sql: string,
  table: SqlStudioTable,
  projections: AggregateProjectionItem[],
  row: SqlRow,
  group: AggregateGroup
): boolean {
  const clause = /\bhaving\s+([\s\S]+?)(?=\s+\b(?:order\s+by|limit|offset)\b|;?\s*$)/iu.exec(sql)?.[1]?.trim();
  if (!clause) return true;
  const conditions = clause.split(/\s+and\s+/iu);
  return conditions.every((condition) => {
    const comparison = /^(.+?)\s*(=|!=|<>|>=|<=|>|<)\s*(.+)$/u.exec(condition.trim());
    if (!comparison?.[1] || !comparison[2] || !comparison[3]) throw unsupportedAggregate();
    const left = aggregateValueForHaving(
      comparison[1],
      table,
      projections,
      row,
      group
    );
    const right = sqlLiteral(comparison[3]);
    return compare(left, comparison[2], right);
  });
}

function aggregateValueForHaving(
  value: string,
  table: SqlStudioTable,
  projections: AggregateProjectionItem[],
  row: SqlRow,
  group: AggregateGroup
): SqlStudioValue {
  const normalized = sqlIdentifier(unquote(value.trim()));
  const byAlias = projections.find((projection) => projection.output.id === normalized);
  if (byAlias) return row[byAlias.output.id] ?? null;
  const expressionKey = normalizeAggregateExpression(value);
  const match = projections.find((projection) =>
    projection.kind !== "group"
    && projection.expressionKey === expressionKey
  );
  if (match) return row[match.output.id] ?? null;
  const parsed = parseProjection(value, table);
  if (!parsed || parsed.kind === "group") throw unsupportedAggregate();
  return parsed.kind === "aggregate"
    ? aggregateValue(parsed, group.rows)
    : projectionValue(parsed, group);
}

function normalizeAggregateExpression(value: string): string {
  return value.trim().replace(/\s+/gu, " ").toLowerCase();
}

function sqlLiteral(value: string): SqlStudioValue {
  const trimmed = value.trim();
  if (/^null$/iu.test(trimmed)) return null;
  if (/^true$/iu.test(trimmed)) return true;
  if (/^false$/iu.test(trimmed)) return false;
  if (/^-?(?:\d+\.?\d*|\.\d+)$/u.test(trimmed)) return Number(trimmed);
  const quoted = /^(['"])([\s\S]*)\1$/u.exec(trimmed);
  if (quoted?.[2] !== undefined) return quoted[2].replace(quoted[1] === "'" ? /''/gu : /""/gu, quoted[1]);
  throw unsupportedAggregate();
}

function numericLiteral(value: string): number {
  const literal = sqlLiteral(value);
  if (typeof literal !== "number" || !Number.isFinite(literal)) throw unsupportedAggregate();
  return literal;
}

function positiveIntegerLiteral(value: string): number {
  const literal = numericLiteral(value);
  if (!Number.isSafeInteger(literal) || literal < 1) throw unsupportedAggregate();
  return literal;
}

function compare(left: SqlStudioValue, operator: string, right: SqlStudioValue): boolean {
  if (left === null || right === null) return false;
  const numeric = typeof left === "number" && typeof right === "number";
  const a = numeric ? left : String(left);
  const b = numeric ? right : String(right);
  if (operator === "=") return a === b;
  if (operator === "!=" || operator === "<>") return a !== b;
  if (operator === ">") return a > b;
  if (operator === ">=") return a >= b;
  if (operator === "<") return a < b;
  return a <= b;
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
    if (character === "," && depth === 0) {
      if (!current.trim()) throw unsupportedAggregate();
      items.push(current.trim());
      current = "";
    } else current += character;
  }
  if (!current.trim()) throw unsupportedAggregate();
  items.push(current.trim());
  return items;
}

function sqlOutputId(value: string): string {
  const id = sqlIdentifier(unquote(value));
  if (!id) throw unsupportedAggregate();
  return id;
}

function unquote(value: string): string {
  return value.replace(/^[`"\[]|[`"\]]$/gu, "").trim();
}

function unsupportedAggregate(): SqlStudioServiceError {
  return new SqlStudioServiceError(
    "SQL Studio preview cannot execute this GROUP BY or aggregate expression.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedQueryShape }
  );
}
