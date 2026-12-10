import type {
  SqlStudioColumn,
  SqlStudioColumnType,
  SqlStudioTable,
  SqlStudioValue
} from "#shared/sql-studio";
import { SQL_STUDIO_QUERY_ERROR_CODES } from "#shared/sql-studio";
import {
  sqlIdentifier,
  SqlStudioServiceError
} from "../support/platform_sql_studio_internal.js";
import { assertSqlResultWithinHardLimit } from "../read/platform_sql_studio_execution_budget.js";
import {
  sqlParseCaseExpression,
  sqlParseIfExpression,
  type SqlCaseExpression,
  type SqlIfExpression
} from "./platform_sql_studio_case_sql.js";
import {
  sqlCompileBooleanExpression,
  sqlLooksLikeBooleanExpression,
  sqlTableFilterOperandValue,
  type SqlCompiledBooleanPredicate
} from "./platform_sql_studio_filter_sql.js";
import {
  sqlEvaluateCast,
  sqlParseCastExpression,
  type SqlCastExpression
} from "./platform_sql_studio_cast_sql.js";
import {
  sqlEvaluateScalarFunction,
  sqlScalarFunctionName,
  sqlScalarFunctionType,
  sqlValidateScalarFunctionArguments,
  type SqlScalarFunctionName
} from "./platform_sql_studio_scalar_sql.js";
import { sqlIsGeospatialGeometryValue } from "./platform_sql_studio_geospatial_sql.js";
import {
  sqlEvaluateTemporalFunction,
  sqlTemporalFunctionName,
  sqlTemporalFunctionType,
  sqlTemporalLiteral,
  sqlValidateTemporalFunctionArguments,
  type SqlTemporalFunctionName
} from "./platform_sql_studio_temporal_sql.js";
import { sqlHasAggregateFunction } from "./platform_sql_studio_aggregate_kernel.js";
import {
  sqlCollectionFunctionName,
  sqlCollectionFunctionType,
  sqlEvaluateCollectionFunction,
  sqlValidateCollectionFunctionArguments,
  type SqlCollectionFunctionName
} from "./platform_sql_studio_collection_sql.js";

type SqlValue = SqlStudioValue;
type SqlRow = Record<string, SqlValue>;

type ExpressionNode =
  | { kind: "literal"; value: SqlValue; type: SqlStudioColumnType }
  | { kind: "column"; column: SqlStudioColumn }
  | { kind: "unary"; operator: "+" | "-"; operand: ExpressionNode }
  | { kind: "binary"; operator: "+" | "-" | "*" | "/" | "%"; left: ExpressionNode; right: ExpressionNode }
  | { kind: "function"; name: SqlScalarFunctionName; args: ExpressionNode[] }
  | { kind: "collection"; name: SqlCollectionFunctionName; args: ExpressionNode[] }
  | { kind: "temporal"; name: SqlTemporalFunctionName; args: ExpressionNode[] }
  | { kind: "case"; expression: SqlCaseExpression<ExpressionNode>; table: SqlStudioTable }
  | { kind: "if"; expression: SqlIfExpression<ExpressionNode>; table: SqlStudioTable }
  | { kind: "predicate"; predicate: SqlCompiledBooleanPredicate; table: SqlStudioTable }
  | { kind: "cast"; expression: SqlCastExpression<ExpressionNode> };

interface ExpressionProjection {
  expression: ExpressionNode;
  output: SqlStudioColumn;
}

interface Token {
  kind: "number" | "string" | "identifier" | "operator" | "leftParen" | "rightParen" | "comma";
  value: string;
}

export function sqlExpressionPreviewTable(
  table: SqlStudioTable,
  sql: string,
  sourceRows: SqlRow[],
  options: { evaluationTimestampMs?: number } = {}
): SqlStudioTable | null {
  const selectClause = /^\s*select\s+(?:distinct\s+)?([\s\S]+?)\s+from\s+/iu.exec(sql)?.[1]?.trim();
  if (!selectClause || /\bover\b/iu.test(selectClause)) return null;
  if (sqlHasAggregateFunction(selectClause)) return null;
  const items = splitSqlList(selectClause);
  if (!items.some((item) => requiresExpressionProjection(item, table))) return null;

  const projections: ExpressionProjection[] = [];
  for (const [index, item] of items.entries()) {
    if (item.trim() === "*") {
      projections.push(...table.columns.map((column) => ({
        expression: { kind: "column" as const, column },
        output: { ...column }
      })));
      continue;
    }
    const { expression: expressionSql, alias } = splitAlias(item);
    const expression = parseExpression(expressionSql, table);
    const outputId = sqlIdentifier(alias ?? defaultExpressionId(expression, index));
    if (!outputId || projections.some((projection) => projection.output.id === outputId)) {
      throw unsupportedExpression();
    }
    projections.push({
      expression,
      output: {
        id: outputId,
        label: alias ?? expressionSql.trim(),
        type: expressionType(expression)
      }
    });
  }
  if (!projections.length) throw unsupportedExpression();
  const evaluationTimestampMs = options.evaluationTimestampMs ?? Date.now();
  const generators = projections.filter((projection) => containsExplode(projection.expression));
  if (
    generators.length > 1
    || generators.some((projection) =>
      projection.expression.kind !== "collection" || projection.expression.name !== "explode"
    )
  ) throw unsupportedExpression();
  const generator = generators[0];
  const rows = generator
    ? sourceRows.flatMap((row) => {
        const generated = evaluateExpression(generator.expression, row, evaluationTimestampMs);
        if (generated === null) return [];
        if (!Array.isArray(generated)) throw unsupportedExpression();
        return generated.map((value) => Object.fromEntries(projections.map((projection) => [
          projection.output.id,
          projection === generator
            ? value
            : displayableExpressionValue(
              evaluateExpression(projection.expression, row, evaluationTimestampMs)
            )
        ])));
      })
    : sourceRows.map((row) => Object.fromEntries(projections.map((projection) => [
        projection.output.id,
        displayableExpressionValue(
          evaluateExpression(projection.expression, row, evaluationTimestampMs)
        )
      ])));
  return {
    ...table,
    columns: projections.map((projection) => projection.output),
    rows,
    rowCount: rows.length
  };
}

/**
 * Evaluates a single SELECT projection without a relation. This is the
 * scalar-query shape used by Spark SQL for literals and scalar functions.
 */
export function sqlStandaloneExpressionPreviewTable(
  sql: string,
  rowLimit: number | undefined,
  options: { evaluationTimestampMs?: number } = {}
): SqlStudioTable | null {
  const parsed = parseStandaloneSelect(sql);
  if (!parsed) return null;
  const table = standaloneExpressionTable(options.evaluationTimestampMs ?? Date.now());
  const projections: ExpressionProjection[] = [];
  for (const [index, item] of splitSqlList(parsed.selectClause).entries()) {
    const { expression: expressionSql, alias } = splitAlias(item);
    const expression = parseExpression(expressionSql, table);
    const outputId = sqlIdentifier(alias ?? defaultExpressionId(expression, index));
    if (!outputId || projections.some((projection) => projection.output.id === outputId)) {
      throw unsupportedExpression();
    }
    projections.push({
      expression,
      output: {
        id: outputId,
        label: alias ?? expressionSql.trim(),
        type: expressionType(expression)
      }
    });
  }
  if (!projections.length) throw unsupportedExpression();
  const evaluationTimestampMs = options.evaluationTimestampMs ?? Date.now();
  const row: SqlRow = {};
  const generators = projections.filter((projection) => containsExplode(projection.expression));
  if (
    generators.length > 1
    || generators.some((projection) =>
      projection.expression.kind !== "collection" || projection.expression.name !== "explode"
    )
  ) throw unsupportedExpression();
  const generator = generators[0];
  const rows = generator
    ? (() => {
      const generated = evaluateExpression(generator.expression, row, evaluationTimestampMs);
      if (generated === null) return [];
      if (!Array.isArray(generated)) throw unsupportedExpression();
      return generated.map((value) => Object.fromEntries(projections.map((projection) => [
        projection.output.id,
        projection === generator
          ? value
          : displayableExpressionValue(
            evaluateExpression(projection.expression, row, evaluationTimestampMs)
          )
      ])));
    })()
    : [Object.fromEntries(projections.map((projection) => [
      projection.output.id,
      displayableExpressionValue(
        evaluateExpression(projection.expression, row, evaluationTimestampMs)
      )
    ]))];
  const distinctRows = parsed.distinct ? distinctExpressionRows(rows) : rows;
  assertSqlResultWithinHardLimit(distinctRows.length, rowLimit, /\blimit\s+\d+\b/iu.test(sql));
  const limitedRows = rowLimit === undefined
    ? distinctRows
    : distinctRows.slice(0, Math.max(0, rowLimit));
  return {
    ...table,
    columns: projections.map((projection) => projection.output),
    rows: limitedRows,
    rowCount: limitedRows.length,
    updatedAt: new Date(evaluationTimestampMs).toISOString()
  };
}

function parseStandaloneSelect(sql: string): { selectClause: string; distinct: boolean } | null {
  const normalized = sql.trim().replace(/;\s*$/u, "").trim();
  const select = /^select\b/iu.exec(normalized);
  if (!select) return null;
  let start = select[0].length;
  const distinct = /^\s+distinct\b/iu.test(normalized.slice(start));
  if (distinct) start += /^\s+distinct\b/iu.exec(normalized.slice(start))?.[0].length ?? 0;
  const clauses = [
    "from", "join", "where", "group by", "having", "order by",
    "union", "intersect", "except", "offset", "window", "limit"
  ].map((phrase) => ({ phrase, index: sqlStandaloneTopLevelPhraseIndex(normalized, phrase, start) }));
  const limit = clauses.find((clause) => clause.phrase === "limit")?.index ?? -1;
  const firstClause = clauses
    .filter((clause) => clause.index >= 0)
    .sort((left, right) => left.index - right.index)[0];
  if (firstClause && firstClause.phrase !== "limit") return null;
  let end = normalized.length;
  if (limit >= 0) {
    const limitMatch = /^limit\s+([0-9]+)$/iu.exec(normalized.slice(limit));
    if (!limitMatch) return null;
    end = limit;
  }
  const selectClause = normalized.slice(start, end).trim();
  return selectClause ? { selectClause, distinct } : null;
}

function sqlStandaloneTopLevelPhraseIndex(sql: string, phrase: string, from = 0): number {
  let depth = 0;
  let quote: "'" | "\"" | "`" | "]" | null = null;
  const expression = new RegExp(`^${phrase.replace(" ", "\\s+")}\\b`, "iu");
  for (let index = from; index < sql.length; index += 1) {
    const character = sql[index] ?? "";
    if (quote) {
      if (quote === "'" && character === "'" && sql[index + 1] === "'") {
        index += 1;
      } else if (quote === "]" ? character === "]" : character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") quote = character;
    else if (character === "[") quote = "]";
    else if (character === "(") depth += 1;
    else if (character === ")") depth = Math.max(0, depth - 1);
    const startsAtBoundary = index === 0 || !/[\w$]/u.test(sql[index - 1] ?? "");
    if (depth === 0 && startsAtBoundary && expression.test(sql.slice(index))) return index;
  }
  return -1;
}

function standaloneExpressionTable(evaluationTimestampMs: number): SqlStudioTable {
  const timestamp = new Date(evaluationTimestampMs).toISOString();
  return {
    id: "sql-studio-scalar-query",
    name: "Scalar query result",
    path: "sql-studio://scalar-query",
    folder: "analytics_tables",
    rid: "ri.foundry.sql-studio.scalar-query",
    columns: [],
    rows: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    rowCount: 0,
    sizeLabel: "0 rows",
    updatedVia: "SQL Studio scalar query"
  };
}

function distinctExpressionRows(rows: Array<Record<string, SqlStudioValue>>): Array<Record<string, SqlStudioValue>> {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = JSON.stringify(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export interface SqlCompiledRowExpression {
  type: SqlStudioColumnType;
  evaluate: (row: SqlRow) => SqlStudioValue;
}

export function sqlCompileRowExpression(
  table: SqlStudioTable,
  expressionSql: string,
  evaluationTimestampMs = Date.now()
): SqlCompiledRowExpression {
  const expression = parseExpression(expressionSql, table);
  if (containsExplode(expression)) throw unsupportedExpression();
  return {
    type: expressionType(expression),
    evaluate: (row) => displayableExpressionValue(
      evaluateExpression(expression, row, evaluationTimestampMs)
    )
  };
}

function displayableExpressionValue(value: SqlStudioValue): SqlStudioValue {
  if (sqlIsGeospatialGeometryValue(value)) throw unsupportedExpression();
  return value;
}

function requiresExpressionProjection(value: string, table: SqlStudioTable): boolean {
  if (value.trim() === "*") return false;
  const { expression, alias } = splitAlias(value);
  if (alias) {
    const direct = directColumn(expression, table);
    return !direct || sqlIdentifier(alias) !== direct.id;
  }
  return !directColumn(expression, table);
}

function parseExpression(value: string, table: SqlStudioTable): ExpressionNode {
  const caseExpression = sqlParseCaseExpression(
    value,
    (result) => parseExpression(result, table),
    unsupportedExpression
  );
  if (caseExpression) {
    const result: ExpressionNode = { kind: "case", expression: caseExpression, table };
    validateExpressionTypes(result);
    return result;
  }
  const ifExpression = sqlParseIfExpression(
    value,
    (result) => parseExpression(result, table),
    unsupportedExpression
  );
  if (ifExpression) {
    const result: ExpressionNode = { kind: "if", expression: ifExpression, table };
    validateExpressionTypes(result);
    return result;
  }
  const castExpression = sqlParseCastExpression(
    value,
    (operand) => parseExpression(operand, table),
    unsupportedExpression
  );
  if (castExpression) {
    const result: ExpressionNode = { kind: "cast", expression: castExpression };
    validateExpressionTypes(result);
    return result;
  }
  if (sqlLooksLikeBooleanExpression(value)) {
    return {
      kind: "predicate",
      predicate: sqlCompileBooleanExpression(value, unsupportedExpression),
      table
    };
  }

  const tokens = tokenize(value);
  let index = 0;
  const peek = () => tokens[index];
  const consume = () => tokens[index++];

  function parseAdditive(): ExpressionNode {
    let node = parseMultiplicative();
    while (peek()?.kind === "operator" && ["+", "-"].includes(peek()!.value)) {
      const operator = consume()!.value as "+" | "-";
      node = { kind: "binary", operator, left: node, right: parseMultiplicative() };
    }
    return node;
  }

  function parseMultiplicative(): ExpressionNode {
    let node = parseUnary();
    while (peek()?.kind === "operator" && ["*", "/", "%"].includes(peek()!.value)) {
      const operator = consume()!.value as "*" | "/" | "%";
      node = { kind: "binary", operator, left: node, right: parseUnary() };
    }
    return node;
  }

  function parseUnary(): ExpressionNode {
    if (peek()?.kind === "operator" && ["+", "-"].includes(peek()!.value)) {
      const operator = consume()!.value as "+" | "-";
      return { kind: "unary", operator, operand: parseUnary() };
    }
    return parsePrimary();
  }

  function parsePrimary(): ExpressionNode {
    const token = consume();
    if (!token) throw unsupportedExpression();
    if (token.kind === "number") {
      const number = Number(token.value);
      if (!Number.isFinite(number)) throw unsupportedExpression();
      return { kind: "literal", value: number, type: Number.isInteger(number) ? "long" : "double" };
    }
    if (token.kind === "string") return { kind: "literal", value: token.value, type: "string" };
    if (token.kind === "leftParen") {
      const expression = parseAdditive();
      if (consume()?.kind !== "rightParen") throw unsupportedExpression();
      return expression;
    }
    if (token.kind !== "identifier") throw unsupportedExpression();
    if (/^null$/iu.test(token.value)) return { kind: "literal", value: null, type: "string" };
    if (/^true$/iu.test(token.value)) return { kind: "literal", value: true, type: "boolean" };
    if (/^false$/iu.test(token.value)) return { kind: "literal", value: false, type: "boolean" };
    if (/^(?:date|timestamp)$/iu.test(token.value) && peek()?.kind === "string") {
      const type = token.value.toLowerCase() as "date" | "timestamp";
      const literal = consume()!;
      return {
        kind: "literal",
        value: sqlTemporalLiteral(type, literal.value, unsupportedExpression),
        type
      };
    }
    if (peek()?.kind === "leftParen") {
      consume();
      const args: ExpressionNode[] = [];
      if (/^position$/iu.test(token.value)) {
        args.push(parseAdditive());
        const inToken = consume();
        if (inToken?.kind !== "identifier" || !/^in$/iu.test(inToken.value)) {
          throw unsupportedExpression();
        }
        args.push(parseAdditive());
      } else if (peek()?.kind !== "rightParen") {
        do {
          args.push(parseAdditive());
          if (peek()?.kind !== "comma") break;
          consume();
        } while (true);
      }
      if (consume()?.kind !== "rightParen") throw unsupportedExpression();
      const scalarName = sqlScalarFunctionName(token.value);
      if (scalarName) {
        sqlValidateScalarFunctionArguments(
          scalarName,
          args.map(expressionType),
          unsupportedExpression
        );
        return { kind: "function", name: scalarName, args };
      }
      const collectionName = sqlCollectionFunctionName(token.value);
      if (collectionName) {
        sqlValidateCollectionFunctionArguments(
          collectionName,
          args.map(expressionType),
          args.map((argument) => argument.kind === "literal" && argument.value === null),
          unsupportedExpression
        );
        return { kind: "collection", name: collectionName, args };
      }
      const temporalName = sqlTemporalFunctionName(token.value);
      if (!temporalName) throw unsupportedExpression();
      sqlValidateTemporalFunctionArguments(
        temporalName,
        args.map(expressionType),
        args.map((argument) => argument.kind === "literal" && argument.value === null),
        unsupportedExpression
      );
      return { kind: "temporal", name: temporalName, args };
    }
    const column = directColumn(token.value, table);
    if (!column) {
      throw new SqlStudioServiceError(
        `Unknown SQL expression field: ${token.value}`,
        400,
        { code: SQL_STUDIO_QUERY_ERROR_CODES.unknownField, field: token.value }
      );
    }
    return { kind: "column", column };
  }

  const result = parseAdditive();
  if (index !== tokens.length) throw unsupportedExpression();
  validateExpressionTypes(result);
  return result;
}

function tokenize(value: string): Token[] {
  const tokens: Token[] = [];
  for (let index = 0; index < value.length;) {
    const character = value[index] ?? "";
    if (/\s/u.test(character)) {
      index += 1;
      continue;
    }
    if (character === "'") {
      let text = "";
      index += 1;
      let closed = false;
      while (index < value.length) {
        const current = value[index] ?? "";
        if (current === "'" && value[index + 1] === "'") {
          text += "'";
          index += 2;
        } else if (current === "'") {
          index += 1;
          closed = true;
          break;
        } else {
          text += current;
          index += 1;
        }
      }
      if (!closed) throw unsupportedExpression();
      tokens.push({ kind: "string", value: text });
      continue;
    }
    if (/[\d.]/u.test(character)) {
      const match = /^(?:\d+\.?\d*|\.\d+)/u.exec(value.slice(index));
      if (!match?.[0]) throw unsupportedExpression();
      tokens.push({ kind: "number", value: match[0] });
      index += match[0].length;
      continue;
    }
    if (character === "`" || character === "\"" || character === "[") {
      const closing = character === "[" ? "]" : character;
      const end = value.indexOf(closing, index + 1);
      if (end < 0) throw unsupportedExpression();
      tokens.push({ kind: "identifier", value: value.slice(index + 1, end) });
      index = end + 1;
      continue;
    }
    if (/[A-Za-z_$]/u.test(character)) {
      const match = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?/u.exec(value.slice(index));
      if (!match?.[0]) throw unsupportedExpression();
      tokens.push({ kind: "identifier", value: match[0] });
      index += match[0].length;
      continue;
    }
    const kind = character === "("
      ? "leftParen"
      : character === ")"
        ? "rightParen"
        : character === ","
          ? "comma"
          : "+-*/%".includes(character)
            ? "operator"
            : null;
    if (!kind) throw unsupportedExpression();
    tokens.push({ kind, value: character });
    index += 1;
  }
  if (!tokens.length) throw unsupportedExpression();
  return tokens;
}

function evaluateExpression(
  expression: ExpressionNode,
  row: SqlRow,
  evaluationTimestampMs: number
): SqlValue {
  if (expression.kind === "literal") return expression.value;
  if (expression.kind === "column") return row[expression.column.id] ?? null;
  if (expression.kind === "case") {
    const resolver = (operand: string) =>
      sqlTableFilterOperandValue(operand, expression.table, row);
    for (const branch of expression.expression.branches) {
      if (branch.predicate(resolver) === true) {
        return evaluateExpression(branch.result, row, evaluationTimestampMs);
      }
    }
    return expression.expression.elseResult
      ? evaluateExpression(expression.expression.elseResult, row, evaluationTimestampMs)
      : null;
  }
  if (expression.kind === "if") {
    const condition = expression.expression.predicate((operand) =>
      sqlTableFilterOperandValue(operand, expression.table, row)
    );
    return evaluateExpression(
      condition === true
        ? expression.expression.thenResult
        : expression.expression.elseResult,
      row,
      evaluationTimestampMs
    );
  }
  if (expression.kind === "predicate") {
    return expression.predicate((operand) =>
      sqlTableFilterOperandValue(operand, expression.table, row)
    );
  }
  if (expression.kind === "cast") {
    return sqlEvaluateCast(
      evaluateExpression(expression.expression.operand, row, evaluationTimestampMs),
      expressionType(expression.expression.operand),
      expression.expression.targetType,
      expression.expression.tryCast,
      unsupportedExpression
    );
  }
  if (expression.kind === "unary") {
    const value = evaluateExpression(expression.operand, row, evaluationTimestampMs);
    if (value === null) return null;
    const number = numericValue(value);
    return expression.operator === "-" ? -number : number;
  }
  if (expression.kind === "binary") {
    const left = evaluateExpression(expression.left, row, evaluationTimestampMs);
    const right = evaluateExpression(expression.right, row, evaluationTimestampMs);
    if (left === null || right === null) return null;
    const a = numericValue(left);
    const b = numericValue(right);
    if ((expression.operator === "/" || expression.operator === "%") && b === 0) throw unsupportedExpression();
    if (expression.operator === "+") return a + b;
    if (expression.operator === "-") return a - b;
    if (expression.operator === "*") return a * b;
    if (expression.operator === "/") return a / b;
    return a % b;
  }
  const values = expression.args.map((argument) =>
    evaluateExpression(argument, row, evaluationTimestampMs)
  );
  if (expression.kind === "collection") {
    return sqlEvaluateCollectionFunction(
      expression.name,
      values,
      expression.args.map(expressionType),
      unsupportedExpression
    );
  }
  return expression.kind === "temporal"
    ? sqlEvaluateTemporalFunction(
      expression.name,
      values,
      unsupportedExpression,
      evaluationTimestampMs
    )
    : sqlEvaluateScalarFunction(expression.name, values, unsupportedExpression);
}

function expressionType(expression: ExpressionNode): SqlStudioColumnType {
  if (expression.kind === "literal") return expression.type;
  if (expression.kind === "column") return expression.column.type;
  if (expression.kind === "case") {
    const results = expression.expression.branches.map((branch) => branch.result);
    if (expression.expression.elseResult) results.push(expression.expression.elseResult);
    return mergedExpressionType(results);
  }
  if (expression.kind === "if") {
    return mergedExpressionType([
      expression.expression.thenResult,
      expression.expression.elseResult
    ]);
  }
  if (expression.kind === "predicate") return "boolean";
  if (expression.kind === "cast") return expression.expression.targetType;
  if (expression.kind === "unary") return expressionType(expression.operand);
  if (expression.kind === "binary") {
    return expression.operator === "/" || [expressionType(expression.left), expressionType(expression.right)].includes("double")
      ? "double"
      : "long";
  }
  if (expression.kind === "temporal") return sqlTemporalFunctionType(expression.name);
  if (expression.kind === "collection") return collectionExpressionType(expression);
  const activeArguments = expression.args.filter((argument) =>
    argument.kind !== "literal" || argument.value !== null
  );
  return sqlScalarFunctionType(
    expression.name,
    (activeArguments.length ? activeArguments : expression.args).map(expressionType)
  );
}

function validateExpressionTypes(expression: ExpressionNode): void {
  if (expression.kind === "case") {
    expression.expression.branches.forEach((branch) => validateExpressionTypes(branch.result));
    if (expression.expression.elseResult) validateExpressionTypes(expression.expression.elseResult);
  }
  if (expression.kind === "if") {
    validateExpressionTypes(expression.expression.thenResult);
    validateExpressionTypes(expression.expression.elseResult);
  }
  if (expression.kind === "cast") validateExpressionTypes(expression.expression.operand);
  if (expression.kind === "unary") {
    validateExpressionTypes(expression.operand);
    if (!isNumericType(expressionType(expression.operand))) throw unsupportedExpression();
  }
  if (expression.kind === "binary") {
    validateExpressionTypes(expression.left);
    validateExpressionTypes(expression.right);
    if (!isNumericType(expressionType(expression.left)) || !isNumericType(expressionType(expression.right))) {
      throw unsupportedExpression();
    }
  }
  if (expression.kind === "function" || expression.kind === "temporal" || expression.kind === "collection") {
    expression.args.forEach(validateExpressionTypes);
  }
}

function collectionExpressionType(
  expression: Extract<ExpressionNode, { kind: "collection" }>
): SqlStudioColumnType {
  if (["explode", "get", "element_at", "array_max", "array_min"].includes(expression.name)) {
    return collectionElementExpressionType(expression.args[0]);
  }
  return sqlCollectionFunctionType(expression.name, expression.args.map(expressionType));
}

function collectionElementExpressionType(
  expression: ExpressionNode | undefined
): SqlStudioColumnType {
  if (!expression || expression.kind !== "collection") return "string";
  if (expression.name === "array") {
    return mergedExpressionType(expression.args);
  }
  if (expression.name === "sequence") return "long";
  if (expression.name === "array_repeat") return expression.args[0]
    ? expressionType(expression.args[0])
    : "string";
  if ([
    "array_distinct",
    "array_intersect",
    "array_union",
    "array_except",
    "array_remove",
    "shuffle",
    "slice",
    "sort_array",
    "array_sort"
  ].includes(expression.name)) {
    return collectionElementExpressionType(expression.args[0]);
  }
  return "string";
}

function containsExplode(expression: ExpressionNode): boolean {
  if (expression.kind === "collection") {
    return expression.name === "explode" || expression.args.some(containsExplode);
  }
  if (expression.kind === "function" || expression.kind === "temporal") {
    return expression.args.some(containsExplode);
  }
  if (expression.kind === "unary") return containsExplode(expression.operand);
  if (expression.kind === "binary") {
    return containsExplode(expression.left) || containsExplode(expression.right);
  }
  if (expression.kind === "cast") return containsExplode(expression.expression.operand);
  if (expression.kind === "case") {
    return expression.expression.branches.some((branch) => containsExplode(branch.result))
      || Boolean(expression.expression.elseResult && containsExplode(expression.expression.elseResult));
  }
  if (expression.kind === "if") {
    return containsExplode(expression.expression.thenResult)
      || containsExplode(expression.expression.elseResult);
  }
  return false;
}

function directColumn(value: string, table: SqlStudioTable): SqlStudioColumn | null {
  const normalized = value.trim().replace(/[`"\[\]]/gu, "");
  if (!/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?$/u.test(normalized)) return null;
  const id = sqlIdentifier(normalized.split(".").pop() ?? normalized);
  return table.columns.find((column) =>
    column.id === id || sqlIdentifier(column.label) === id
  ) ?? null;
}

function splitAlias(value: string): { expression: string; alias?: string } {
  const trimmed = value.trim();
  const explicit = /^([\s\S]+?)\s+as\s+(`[^`]+`|"[^"]+"|\[[^\]]+\]|[A-Za-z_][\w$]*)$/iu.exec(trimmed);
  if (explicit?.[1] && explicit[2]) {
    return { expression: explicit[1].trim(), alias: unquote(explicit[2]) };
  }
  const implicit = /^([\s\S]+?)\s+(`[^`]+`|"[^"]+"|\[[^\]]+\]|[A-Za-z_][\w$]*)$/u.exec(trimmed);
  if (implicit?.[1] && implicit[2]) {
    return { expression: implicit[1].trim(), alias: unquote(implicit[2]) };
  }
  return { expression: trimmed };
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
    if (depth < 0) throw unsupportedExpression();
    if (character === "," && depth === 0) {
      if (!current.trim()) throw unsupportedExpression();
      items.push(current.trim());
      current = "";
    } else current += character;
  }
  if (quote || depth !== 0 || !current.trim()) throw unsupportedExpression();
  items.push(current.trim());
  return items;
}

function defaultExpressionId(expression: ExpressionNode, index: number): string {
  return expression.kind === "column" ? expression.column.id : `expression_${index + 1}`;
}

function mergedType(types: SqlStudioColumnType[]): SqlStudioColumnType {
  if (types.every((type) => type === "boolean")) return "boolean";
  if (types.every((type) => type === "array")) return "array";
  if (types.every((type) => type === "map")) return "map";
  if (types.every((type) => type === "struct")) return "struct";
  if (types.includes("string")) return "string";
  if (types.includes("timestamp")) return "timestamp";
  return types.includes("double") ? "double" : "long";
}

function mergedExpressionType(expressions: ExpressionNode[]): SqlStudioColumnType {
  const active = expressions.filter((expression) =>
    expression.kind !== "literal" || expression.value !== null
  );
  return mergedType((active.length ? active : expressions).map(expressionType));
}

function numericValue(value: SqlValue): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw unsupportedExpression();
  return value;
}

function isNumericType(type: SqlStudioColumnType): boolean {
  return type === "long" || type === "double";
}

function unquote(value: string): string {
  return value.replace(/^[`"\[]|[`"\]]$/gu, "").trim();
}

function unsupportedExpression(): SqlStudioServiceError {
  return new SqlStudioServiceError(
    "SQL Studio preview cannot execute this named expression.",
    400,
    { code: SQL_STUDIO_QUERY_ERROR_CODES.unsupportedProjection }
  );
}
