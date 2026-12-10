import type { LogicValueType } from "../logic/logic_value_types.js";

export const ONTOLOGY_SQL_PARAMETER_TYPES = [
  "STRING",
  "BOOLEAN",
  "BYTE",
  "SHORT",
  "INTEGER",
  "LONG",
  "FLOAT",
  "DOUBLE",
  "DECIMAL",
  "DATE",
  "TIMESTAMP"
] as const;

export type OntologySqlParameterType = typeof ONTOLOGY_SQL_PARAMETER_TYPES[number];

export interface OntologySqlFunctionParameter {
  name: string;
  inputId: string;
  sqlType: OntologySqlParameterType;
  valueType: LogicValueType;
  defaultValue: string | number | boolean;
}

export interface OntologySqlFunctionSource {
  statement: string;
  query: string;
  parameters: OntologySqlFunctionParameter[];
}

export class OntologySqlFunctionSyntaxError extends Error {
  constructor(
    message: string,
    readonly code: string
  ) {
    super(message);
  }
}

export function parseOntologySqlFunctionSource(statement: string): OntologySqlFunctionSource {
  if (typeof statement !== "string" || !statement.trim()) {
    throw syntaxError("Ontology SQL function source is required.", "ontology_sql_source_required");
  }
  let remaining = statement.trim();
  const parameters: OntologySqlFunctionParameter[] = [];
  const parameterNames = new Set<string>();
  while (/^DECLARE\b/iu.test(remaining)) {
    const declaration = remaining.match(
      /^DECLARE\s+@([A-Za-z][A-Za-z0-9_]*)\s+(STRING|BOOLEAN|BYTE|SHORT|INTEGER|LONG|FLOAT|DOUBLE|DECIMAL|DATE|TIMESTAMP)(?:\s*\(\s*\d+(?:\s*,\s*\d+)?\s*\))?\s*=\s*('(?:''|[^'])*'|TRUE|FALSE|[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][-+]?\d+)?)\s*;\s*/iu
    );
    if (!declaration) {
      throw syntaxError(
        "Each Ontology SQL parameter must use DECLARE @name TYPE = literal;",
        "ontology_sql_declaration_invalid"
      );
    }
    const name = declaration[1]!;
    const normalizedName = name.toLowerCase();
    if (parameterNames.has(normalizedName)) {
      throw syntaxError(`Ontology SQL parameter @${name} is declared more than once.`, "ontology_sql_parameter_duplicate");
    }
    const sqlType = declaration[2]!.toUpperCase() as OntologySqlParameterType;
    const defaultValue = parseDefaultLiteral(declaration[3]!, sqlType, name);
    parameters.push({
      name,
      inputId: name,
      sqlType,
      valueType: ontologySqlLogicValueType(sqlType),
      defaultValue
    });
    parameterNames.add(normalizedName);
    remaining = remaining.slice(declaration[0].length);
  }
  const query = normalizedReadOnlyQuery(remaining);
  const referencedNames = ontologySqlParameterReferences(query);
  for (const name of referencedNames) {
    if (!parameterNames.has(name.toLowerCase())) {
      throw syntaxError(`Ontology SQL parameter @${name} is not declared.`, "ontology_sql_parameter_unknown");
    }
  }
  for (const parameter of parameters) {
    if (!referencedNames.some((name) => name.toLowerCase() === parameter.name.toLowerCase())) {
      throw syntaxError(
        `Ontology SQL parameter @${parameter.name} is declared but not used.`,
        "ontology_sql_parameter_unused"
      );
    }
  }
  return {
    statement: statement.trim(),
    query,
    parameters
  };
}

export function bindOntologySqlFunctionQuery(
  source: Pick<OntologySqlFunctionSource, "query" | "parameters">,
  input: Record<string, unknown>
): string {
  const parametersByName = new Map(source.parameters.map((parameter) => [
    parameter.name.toLowerCase(),
    parameter
  ]));
  return transformSql(source.query, (name) => {
    const parameter = parametersByName.get(name.toLowerCase());
    if (!parameter) {
      throw syntaxError(`Ontology SQL parameter @${name} is not declared.`, "ontology_sql_parameter_unknown");
    }
    if (!Object.prototype.hasOwnProperty.call(input, parameter.inputId)) {
      throw syntaxError(
        `Ontology SQL function input ${parameter.inputId} is required.`,
        "ontology_sql_parameter_required"
      );
    }
    return ontologySqlLiteral(input[parameter.inputId], parameter);
  }).text;
}

export function ontologySqlLogicValueType(type: OntologySqlParameterType): LogicValueType {
  if (type === "STRING") return "string";
  if (type === "BOOLEAN") return "boolean";
  if (type === "BYTE" || type === "SHORT" || type === "INTEGER") return "integer";
  if (type === "LONG") return "long";
  if (type === "FLOAT") return "float";
  if (type === "DOUBLE" || type === "DECIMAL") return "double";
  if (type === "DATE") return "date";
  return "timestamp";
}

function normalizedReadOnlyQuery(value: string): string {
  const query = value.trim();
  const transformed = transformSql(query);
  const keywords = transformed.tokens
    .filter((token) => /^[A-Za-z_]+$/u.test(token))
    .map((token) => token.toUpperCase());
  const firstKeyword = keywords[0];
  if (firstKeyword !== "SELECT" && firstKeyword !== "WITH") {
    throw syntaxError("Ontology SQL functions must contain one read-only SELECT query.", "ontology_sql_read_only_required");
  }
  const mutatingKeyword = keywords.find((keyword) =>
    ["INSERT", "UPDATE", "DELETE", "MERGE", "CREATE", "ALTER", "DROP", "TRUNCATE", "CALL", "EXECUTE"].includes(keyword)
  );
  if (mutatingKeyword) {
    throw syntaxError(
      `Ontology SQL functions cannot contain ${mutatingKeyword}.`,
      "ontology_sql_read_only_required"
    );
  }
  const semicolons = transformed.tokens.filter((token) => token === ";").length;
  if (semicolons > 1 || (semicolons === 1 && transformed.tokens.at(-1) !== ";")) {
    throw syntaxError("Ontology SQL functions must contain exactly one query.", "ontology_sql_multiple_statements");
  }
  return semicolons === 1 ? query.replace(/;\s*$/u, "") : query;
}

function ontologySqlParameterReferences(query: string): string[] {
  const references = transformSql(query).parameters;
  return [...new Map(references.map((name) => [name.toLowerCase(), name])).values()];
}

function parseDefaultLiteral(
  literal: string,
  type: OntologySqlParameterType,
  name: string
): string | number | boolean {
  if (type === "BOOLEAN") {
    if (!/^(?:TRUE|FALSE)$/iu.test(literal)) {
      throw syntaxError(`Default for @${name} must be BOOLEAN.`, "ontology_sql_default_type_mismatch");
    }
    return literal.toUpperCase() === "TRUE";
  }
  if (["STRING", "DATE", "TIMESTAMP"].includes(type)) {
    if (!literal.startsWith("'")) {
      throw syntaxError(`Default for @${name} must be a quoted ${type} literal.`, "ontology_sql_default_type_mismatch");
    }
    const value = literal.slice(1, -1).replace(/''/gu, "'");
    assertTemporalValue(value, type, name);
    return value;
  }
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/u.test(literal)) {
    throw syntaxError(`Default for @${name} must be numeric.`, "ontology_sql_default_type_mismatch");
  }
  const value = Number(literal);
  if (!Number.isFinite(value) || (["BYTE", "SHORT", "INTEGER", "LONG"].includes(type) && !Number.isInteger(value))) {
    throw syntaxError(`Default for @${name} is outside the supported ${type} domain.`, "ontology_sql_default_type_mismatch");
  }
  return value;
}

function ontologySqlLiteral(value: unknown, parameter: OntologySqlFunctionParameter): string {
  const { sqlType, name } = parameter;
  if (sqlType === "BOOLEAN") {
    if (typeof value !== "boolean") throw inputTypeError(name, sqlType);
    return value ? "TRUE" : "FALSE";
  }
  if (["STRING", "DATE", "TIMESTAMP"].includes(sqlType)) {
    if (typeof value !== "string") throw inputTypeError(name, sqlType);
    assertTemporalValue(value, sqlType, name);
    return `'${value.replace(/'/gu, "''")}'`;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) throw inputTypeError(name, sqlType);
  if (["BYTE", "SHORT", "INTEGER", "LONG"].includes(sqlType) && !Number.isInteger(value)) {
    throw inputTypeError(name, sqlType);
  }
  return String(value);
}

function assertTemporalValue(value: string, type: OntologySqlParameterType, name: string): void {
  if (type === "DATE" && !/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    throw syntaxError(`Value for @${name} must use YYYY-MM-DD.`, "ontology_sql_default_type_mismatch");
  }
  if (type === "TIMESTAMP" && Number.isNaN(Date.parse(value))) {
    throw syntaxError(`Value for @${name} must be an ISO timestamp.`, "ontology_sql_default_type_mismatch");
  }
}

function transformSql(query: string, replaceParameter?: (name: string) => string): {
  text: string;
  tokens: string[];
  parameters: string[];
} {
  let text = "";
  const tokens: string[] = [];
  const parameters: string[] = [];
  let index = 0;
  while (index < query.length) {
    const char = query[index]!;
    const next = query[index + 1];
    if (char === "'" || char === '"' || char === "`") {
      const end = quotedSqlEnd(query, index, char);
      text += query.slice(index, end);
      index = end;
      continue;
    }
    if (char === "[") {
      const end = query.indexOf("]", index + 1);
      if (end < 0) throw syntaxError("Ontology SQL contains an unterminated identifier.", "ontology_sql_query_invalid");
      text += query.slice(index, end + 1);
      index = end + 1;
      continue;
    }
    if (char === "-" && next === "-") {
      const end = query.indexOf("\n", index + 2);
      const stop = end < 0 ? query.length : end;
      text += query.slice(index, stop);
      index = stop;
      continue;
    }
    if (char === "/" && next === "*") {
      const end = query.indexOf("*/", index + 2);
      if (end < 0) throw syntaxError("Ontology SQL contains an unterminated comment.", "ontology_sql_query_invalid");
      text += query.slice(index, end + 2);
      index = end + 2;
      continue;
    }
    if (char === "@") {
      const match = query.slice(index + 1).match(/^[A-Za-z][A-Za-z0-9_]*/u);
      if (!match) throw syntaxError("Ontology SQL contains an invalid parameter reference.", "ontology_sql_parameter_invalid");
      const name = match[0];
      parameters.push(name);
      const replacement = replaceParameter?.(name) ?? `@${name}`;
      text += replacement;
      tokens.push(`@${name}`);
      index += name.length + 1;
      continue;
    }
    const word = query.slice(index).match(/^[A-Za-z_][A-Za-z0-9_]*/u);
    if (word) {
      text += word[0];
      tokens.push(word[0]);
      index += word[0].length;
      continue;
    }
    text += char;
    if (char === ";") tokens.push(char);
    index += 1;
  }
  return { text, tokens, parameters };
}

function quotedSqlEnd(query: string, start: number, quote: string): number {
  let index = start + 1;
  while (index < query.length) {
    if (query[index] !== quote) {
      index += 1;
      continue;
    }
    if (query[index + 1] === quote) {
      index += 2;
      continue;
    }
    return index + 1;
  }
  throw syntaxError("Ontology SQL contains an unterminated quoted value.", "ontology_sql_query_invalid");
}

function inputTypeError(name: string, type: OntologySqlParameterType): OntologySqlFunctionSyntaxError {
  return syntaxError(`Input for @${name} must be ${type}.`, "ontology_sql_parameter_type_mismatch");
}

function syntaxError(message: string, code: string): OntologySqlFunctionSyntaxError {
  return new OntologySqlFunctionSyntaxError(message, code);
}
