export type PlatformObjectSearchTermMode = "token" | "phrase" | "wildcard" | "fuzzy";

export type PlatformObjectSearchExpression =
  | { kind: "term"; mode: PlatformObjectSearchTermMode; value: string }
  | { kind: "not"; operand: PlatformObjectSearchExpression }
  | { kind: "and"; operands: PlatformObjectSearchExpression[] }
  | { kind: "or"; operands: PlatformObjectSearchExpression[] };

export type PlatformObjectSearchParseFailure = {
  ok: false;
  code: string;
  message: string;
  position: number;
};

export type PlatformObjectSearchParseResult =
  | { ok: true; expression: PlatformObjectSearchExpression | null }
  | PlatformObjectSearchParseFailure;

type Token =
  | { kind: "term" | "phrase"; value: string; position: number }
  | { kind: "and" | "or" | "not" | "left" | "right"; position: number };

/** Make adjacency explicit without changing quoted phrases or Boolean operators. */
export function withPlatformObjectSearchDefaultOperator(query: string, operator: "and" | "or"): string {
  // Leave invalid syntax intact so the normal query validator reports it.
  if (!parsePlatformObjectSearch(query).ok) return query;
  const parsed = tokenize(query);
  if (!parsed.ok) return query;
  const insertions: number[] = [];
  for (let index = 1; index < parsed.tokens.length; index += 1) {
    const previous = parsed.tokens[index - 1]!;
    const current = parsed.tokens[index]!;
    if (["term", "phrase", "right"].includes(previous.kind)
      && ["term", "phrase", "not", "left"].includes(current.kind)) {
      insertions.push(current.position);
    }
  }
  let result = query;
  for (const position of insertions.reverse()) {
    result = result.slice(0, position) + ` ${operator.toUpperCase()} ` + result.slice(position);
  }
  return result;
}

export function parsePlatformObjectSearch(query: string): PlatformObjectSearchParseResult {
  const tokenized = tokenize(query);
  if (!tokenized.ok) return tokenized;
  const tokens = tokenized.tokens;
  if (!tokens.length) return { ok: true, expression: null };
  let cursor = 0;

  function current(): Token | undefined {
    return tokens[cursor];
  }

  function parsePrimary(): PlatformObjectSearchParseResult {
    const token = current();
    if (!token) return failure("missing_operand", "Search expression is missing an operand.", query.length);
    if (token.kind === "left") {
      cursor += 1;
      const nested = parseOr();
      if (!nested.ok) return nested;
      const closing = current();
      if (!closing || closing.kind !== "right") {
        return failure("unclosed_parenthesis", "Search expression has an unclosed parenthesis.", token.position);
      }
      cursor += 1;
      if (!nested.expression) return failure("empty_group", "Search groups cannot be empty.", token.position);
      return nested;
    }
    if (token.kind !== "term" && token.kind !== "phrase") {
      return failure("unexpected_operator", "Search expression contains an unexpected operator.", token.position);
    }
    cursor += 1;
    return termExpression(token);
  }

  function parseUnary(): PlatformObjectSearchParseResult {
    const token = current();
    if (token?.kind === "not") {
      cursor += 1;
      const operand = parseUnary();
      if (!operand.ok || !operand.expression) return operand;
      return { ok: true, expression: { kind: "not", operand: operand.expression } };
    }
    return parsePrimary();
  }

  function parseAnd(): PlatformObjectSearchParseResult {
    const first = parseUnary();
    if (!first.ok || !first.expression) return first;
    const operands = [first.expression];
    while (current()?.kind === "and") {
      cursor += 1;
      const next = parseUnary();
      if (!next.ok || !next.expression) return next;
      operands.push(next.expression);
    }
    return { ok: true, expression: operands.length === 1 ? operands[0]! : { kind: "and", operands } };
  }

  function parseOr(): PlatformObjectSearchParseResult {
    const first = parseAnd();
    if (!first.ok || !first.expression) return first;
    const operands = [first.expression];
    while (true) {
      const token = current();
      const implicitOr = token && ["term", "phrase", "not", "left"].includes(token.kind);
      if (token?.kind !== "or" && !implicitOr) break;
      if (token?.kind === "or") cursor += 1;
      const next = parseAnd();
      if (!next.ok || !next.expression) return next;
      operands.push(next.expression);
    }
    return { ok: true, expression: operands.length === 1 ? operands[0]! : { kind: "or", operands } };
  }

  const parsed = parseOr();
  if (!parsed.ok) return parsed;
  const trailing = current();
  if (trailing) {
    return failure("unexpected_token", "Search expression contains an unexpected token.", trailing.position);
  }
  return parsed;
}

export function matchesPlatformObjectSearch(query: string, values: unknown[]): boolean {
  const parsed = parsePlatformObjectSearch(query);
  if (!parsed.ok || !parsed.expression) return parsed.ok;
  const text = normalizeApostrophes(values.map((value) => String(value ?? "")).join("\n")).toLowerCase();
  const tokens = standardTokens(text);
  return evaluate(parsed.expression, text, tokens);
}

function tokenize(query: string): { ok: true; tokens: Token[] } | PlatformObjectSearchParseFailure {
  const tokens: Token[] = [];
  let index = 0;
  while (index < query.length) {
    const character = query[index]!;
    if (/\s/u.test(character)) {
      index += 1;
      continue;
    }
    if (character === "(" || character === ")") {
      tokens.push({ kind: character === "(" ? "left" : "right", position: index });
      index += 1;
      continue;
    }
    if (character === "\"") {
      const start = index++;
      let value = "";
      while (index < query.length && query[index] !== "\"") value += query[index++]!;
      if (index >= query.length) {
        return failure("unclosed_quote", "Search expression has an unclosed quotation mark.", start);
      }
      index += 1;
      if (!value.trim()) return failure("empty_phrase", "Quoted search phrases cannot be empty.", start);
      tokens.push({ kind: "phrase", value: value.trim(), position: start });
      continue;
    }
    const start = index;
    let value = "";
    while (index < query.length && !/[\s()]/u.test(query[index]!)) value += query[index++]!;
    const operator = value.toUpperCase();
    if (operator === "AND" || operator === "OR" || operator === "NOT") {
      tokens.push({ kind: operator.toLowerCase() as "and" | "or" | "not", position: start });
    } else {
      tokens.push({ kind: "term", value, position: start });
    }
  }
  return { ok: true, tokens };
}

function termExpression(token: Extract<Token, { kind: "term" | "phrase" }>): PlatformObjectSearchParseResult {
  const raw = normalizeApostrophes(token.value.trim());
  if (token.kind === "phrase") {
    return { ok: true, expression: { kind: "term", mode: "phrase", value: raw.toLowerCase() } };
  }
  if (raw.startsWith("*")) {
    return failure(
      "leading_wildcard_unsupported",
      "Leading wildcards are not supported in Object Explorer global search.",
      token.position
    );
  }
  if (raw.endsWith("~")) {
    const value = raw.slice(0, -1);
    if (!value || value.includes("*") || value.includes("?")) {
      return failure("invalid_fuzzy_term", "Fuzzy search requires one plain term before ~.", token.position);
    }
    return { ok: true, expression: { kind: "term", mode: "fuzzy", value: value.toLowerCase() } };
  }
  if (raw.includes("*") || raw.includes("?")) {
    return { ok: true, expression: { kind: "term", mode: "wildcard", value: raw.toLowerCase() } };
  }
  return { ok: true, expression: { kind: "term", mode: "token", value: raw.toLowerCase() } };
}

function evaluate(expression: PlatformObjectSearchExpression, text: string, tokens: string[]): boolean {
  if (expression.kind === "not") return !evaluate(expression.operand, text, tokens);
  if (expression.kind === "and") return expression.operands.every((operand) => evaluate(operand, text, tokens));
  if (expression.kind === "or") return expression.operands.some((operand) => evaluate(operand, text, tokens));
  if (expression.mode === "phrase") return text.includes(expression.value);
  if (expression.mode === "wildcard") {
    const pattern = new RegExp(`^${wildcardRegex(expression.value)}$`, "u");
    return tokens.some((token) => pattern.test(token));
  }
  if (expression.mode === "fuzzy") {
    const distance = expression.value.length <= 4 ? 1 : 2;
    return tokens.some((token) => levenshteinWithin(token, expression.value, distance));
  }
  return tokens.includes(expression.value);
}

function standardTokens(text: string): string[] {
  // Preserve component searches while also matching names with internal apostrophes.
  return [...new Set([
    ...(text.match(/[\p{L}\p{N}_.]+/gu) ?? []),
    ...(text.match(/[\p{L}\p{N}_.]+(?:'[\p{L}\p{N}_.]+)+/gu) ?? [])
  ])];
}

function normalizeApostrophes(value: string): string {
  return value.replace(/[\u2018\u2019]/gu, "'");
}

function escapeRegex(value: string): string {
  return value.replace(/[\\^$+.[\]{}|()]/gu, "\\$&");
}

function wildcardRegex(value: string): string {
  return [...value].map((character) => {
    if (character === "*") return ".*";
    if (character === "?") return ".";
    return escapeRegex(character);
  }).join("");
}

function levenshteinWithin(left: string, right: string, maximum: number): boolean {
  if (Math.abs(left.length - right.length) > maximum) return false;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    let rowMinimum = leftIndex;
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const value = Math.min(
        current[rightIndex - 1]! + 1,
        previous[rightIndex]! + 1,
        previous[rightIndex - 1]! + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1)
      );
      current.push(value);
      rowMinimum = Math.min(rowMinimum, value);
    }
    if (rowMinimum > maximum) return false;
    previous = current;
  }
  return previous[right.length]! <= maximum;
}

function failure(code: string, message: string, position: number): PlatformObjectSearchParseFailure {
  return { ok: false, code, message, position };
}
