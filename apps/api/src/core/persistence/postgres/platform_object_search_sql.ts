import {
  parsePlatformObjectSearch,
  type PlatformObjectSearchExpression
} from "#shared/objects";

export function postgresObjectSearchPredicate(
  query: string,
  params: unknown[],
  column = "search_text"
): string {
  const parsed = parsePlatformObjectSearch(query);
  if (!parsed.ok) throw new Error(parsed.message);
  if (!parsed.expression) return "true";
  return compileExpression(parsed.expression, params, column);
}

export function postgresObjectSearchCandidateSet(
  query: string,
  params: unknown[],
  options: { namespaceParam: number; snapshotParam: number }
): string {
  const parsed = parsePlatformObjectSearch(query);
  if (!parsed.ok) throw new Error(parsed.message);
  if (!parsed.expression) {
    return indexedObjectSearchFunctionSql(
      "platform_search_indexed_object_keys_all",
      options,
      undefined
    );
  }
  return compileCandidateSetExpression(parsed.expression, params, options);
}

function compileCandidateSetExpression(
  expression: PlatformObjectSearchExpression,
  params: unknown[],
  options: { namespaceParam: number; snapshotParam: number }
): string {
  if (expression.kind === "not") {
    const universe = indexedObjectSearchFunctionSql(
      "platform_search_indexed_object_keys_all",
      options,
      undefined
    );
    return `(${universe}) except (${compileCandidateSetExpression(expression.operand, params, options)})`;
  }
  if (expression.kind === "and" || expression.kind === "or") {
    const operator = expression.kind === "and" ? "intersect" : "union";
    return expression.operands
      .map((operand) => `(${compileCandidateSetExpression(operand, params, options)})`)
      .join(` ${operator} `);
  }
  if (expression.mode === "phrase") {
    if (expression.value.includes("'")) {
      params.push(escapeRegex(expression.value));
      return indexedObjectSearchFunctionSql(
        "platform_search_indexed_object_keys_regex", options, params.length
      );
    }
    params.push(`%${escapeLike(expression.value)}%`);
    return indexedObjectSearchFunctionSql(
      "platform_search_indexed_object_keys_like",
      options,
      params.length
    );
  }
  if (expression.mode === "fuzzy") {
    params.push(expression.value);
    return indexedObjectSearchFunctionSql(
      "platform_search_indexed_object_keys_fuzzy",
      options,
      params.length
    );
  }
  const tokenPattern = expression.mode === "wildcard"
    ? wildcardRegex(expression.value)
    : escapeRegex(expression.value);
  params.push(`(^|[^[:alnum:]_.])${tokenPattern}($|[^[:alnum:]_.])`);
  return indexedObjectSearchFunctionSql(
    "platform_search_indexed_object_keys_regex",
    options,
    params.length
  );
}

function indexedObjectSearchFunctionSql(
  functionName: string,
  options: { namespaceParam: number; snapshotParam: number },
  searchParam: number | undefined
): string {
  const args = [`$${options.namespaceParam}`, `$${options.snapshotParam}`];
  if (searchParam !== undefined) args.push(`$${searchParam}`);
  return `select object_key from ${functionName}(${args.join(", ")})`;
}

function compileExpression(
  expression: PlatformObjectSearchExpression,
  params: unknown[],
  column: string
): string {
  if (expression.kind === "not") {
    return `(not ${compileExpression(expression.operand, params, column)})`;
  }
  if (expression.kind === "and" || expression.kind === "or") {
    const operator = expression.kind === "and" ? " and " : " or ";
    return `(${expression.operands.map((operand) => compileExpression(operand, params, column)).join(operator)})`;
  }
  if (expression.mode === "phrase") {
    if (expression.value.includes("'")) {
      params.push(escapeRegex(expression.value));
      return `(${column} ~ $${params.length})`;
    }
    params.push(`%${escapeLike(expression.value)}%`);
    return `(${column} like $${params.length} escape '\\')`;
  }
  if (expression.mode === "fuzzy") {
    params.push(expression.value);
    return `(word_similarity($${params.length}, ${column}) >= 0.6)`;
  }
  const tokenPattern = expression.mode === "wildcard"
    ? wildcardRegex(expression.value)
    : escapeRegex(expression.value);
  params.push(`(^|[^[:alnum:]_.])${tokenPattern}($|[^[:alnum:]_.])`);
  return `(${column} ~ $${params.length})`;
}

function wildcardRegex(value: string): string {
  return [...value].map((character) => {
    if (character === "*") return "[[:alnum:]_.]*";
    if (character === "?") return "[[:alnum:]_.]";
    return escapeRegex(character);
  }).join("");
}

function escapeRegex(value: string): string {
  return value.replace(/[\\^$*?+.[\]{}|()]/gu, "\\$&").replaceAll("'", "['\u2018\u2019]");
}

function escapeLike(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}
