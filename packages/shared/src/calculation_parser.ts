import type {
  CalculationExpression,
  CalculationOperator,
  CalculationPrimitive
} from "./calculation.js";

export class CalculationParseError extends Error {
  constructor(
    message: string,
    readonly offset: number
  ) {
    super(`${message} at offset ${offset}.`);
    this.name = "CalculationParseError";
  }
}

export type CalculationParseResult =
  | { ok: true; expression: CalculationExpression }
  | { ok: false; error: string; offset: number };

type TokenKind = "eof" | "identifier" | "number" | "string" | "symbol";

interface Token {
  kind: TokenKind;
  value: string;
  offset: number;
}

const MAX_SOURCE_LENGTH = 100_000;
const MAX_TOKENS = 4_096;

const FUNCTION_OPERATORS = new Map<string, CalculationOperator>([
  ["abs", "abs"],
  ["angularDifferenceDegrees", "angular_difference_degrees"],
  ["atan2Degrees", "atan2_degrees"],
  ["ceil", "ceil"],
  ["clamp", "clamp"],
  ["coalesce", "coalesce"],
  ["concat", "concat"],
  ["convertUnit", "convert_unit"],
  ["cosDegrees", "cos_degrees"],
  ["degreesToRadians", "degrees_to_radians"],
  ["dateAddDays", "date_add_days"],
  ["dateDifferenceDays", "date_difference_days"],
  ["day", "extract_day"],
  ["hour", "extract_hour"],
  ["floor", "floor"],
  ["exp", "exp"],
  ["greatCircleDistanceMeters", "great_circle_distance_meters"],
  ["if", "if"],
  ["isNull", "is_null"],
  ["initialBearingDegrees", "initial_bearing_degrees"],
  ["hypot", "hypot"],
  ["log", "log"],
  ["log10", "log10"],
  ["lowercase", "lowercase"],
  ["max", "max"],
  ["min", "min"],
  ["minute", "extract_minute"],
  ["month", "extract_month"],
  ["normalizeDegrees", "normalize_degrees"],
  ["pow", "power"],
  ["round", "round"],
  ["radiansToDegrees", "radians_to_degrees"],
  ["replaceAll", "replace_all"],
  ["sign", "sign"],
  ["sinDegrees", "sin_degrees"],
  ["sqrt", "sqrt"],
  ["stringContains", "string_contains"],
  ["stringEndsWith", "string_ends_with"],
  ["stringLength", "string_length"],
  ["stringStartsWith", "string_starts_with"],
  ["substring", "substring"],
  ["tanDegrees", "tan_degrees"],
  ["timestampAddDays", "timestamp_add_days"],
  ["timestampAddHours", "timestamp_add_hours"],
  ["timestampAddMinutes", "timestamp_add_minutes"],
  ["timestampAddSeconds", "timestamp_add_seconds"],
  ["timestampDifferenceSeconds", "timestamp_difference_seconds"],
  ["toBoolean", "to_boolean"],
  ["toDate", "to_date"],
  ["toNumber", "to_number"],
  ["toString", "to_string"],
  ["toTimestamp", "to_timestamp"],
  ["trim", "trim"],
  ["uppercase", "uppercase"],
  ["second", "extract_second"],
  ["year", "extract_year"]
]);

export function parseCalculationExpression(source: string): CalculationExpression {
  if (source.length > MAX_SOURCE_LENGTH) {
    throw new CalculationParseError(`Calculation source exceeds ${MAX_SOURCE_LENGTH} characters`, MAX_SOURCE_LENGTH);
  }
  const parser = new CalculationParser(tokenize(source));
  return parser.parse();
}

export function tryParseCalculationExpression(source: string): CalculationParseResult {
  try {
    return { ok: true, expression: parseCalculationExpression(source) };
  } catch (error) {
    if (error instanceof CalculationParseError) {
      return { ok: false, error: error.message, offset: error.offset };
    }
    throw error;
  }
}

class CalculationParser {
  private index = 0;

  constructor(private readonly tokens: Token[]) {}

  parse(): CalculationExpression {
    const expression = this.parseOr();
    const token = this.current();
    if (token.kind !== "eof") {
      throw new CalculationParseError(`Unexpected token ${token.value}`, token.offset);
    }
    return expression;
  }

  private parseOr(): CalculationExpression {
    let left = this.parseAnd();
    while (this.match("||")) {
      left = operation("or", [left, this.parseAnd()]);
    }
    return left;
  }

  private parseAnd(): CalculationExpression {
    let left = this.parseEquality();
    while (this.match("&&")) {
      left = operation("and", [left, this.parseEquality()]);
    }
    return left;
  }

  private parseEquality(): CalculationExpression {
    let left = this.parseComparison();
    while (this.current().value === "==" || this.current().value === "!=") {
      const operator = this.advance().value === "==" ? "equal" : "not_equal";
      left = operation(operator, [left, this.parseComparison()]);
    }
    return left;
  }

  private parseComparison(): CalculationExpression {
    let left = this.parseAdditive();
    while ([">", ">=", "<", "<="].includes(this.current().value)) {
      const token = this.advance();
      const operators: Record<string, CalculationOperator> = {
        ">": "greater_than",
        ">=": "greater_than_or_equal",
        "<": "less_than",
        "<=": "less_than_or_equal"
      };
      left = operation(operators[token.value]!, [left, this.parseAdditive()]);
    }
    return left;
  }

  private parseAdditive(): CalculationExpression {
    let left = this.parseMultiplicative();
    while (this.current().value === "+" || this.current().value === "-") {
      const operator = this.advance().value === "+" ? "add" : "subtract";
      left = operation(operator, [left, this.parseMultiplicative()]);
    }
    return left;
  }

  private parseMultiplicative(): CalculationExpression {
    let left = this.parsePower();
    while (["*", "/", "%"].includes(this.current().value)) {
      const token = this.advance();
      const operators: Record<string, CalculationOperator> = {
        "*": "multiply",
        "/": "divide",
        "%": "modulo"
      };
      left = operation(operators[token.value]!, [left, this.parsePower()]);
    }
    return left;
  }

  private parsePower(): CalculationExpression {
    const left = this.parseUnary();
    return this.match("^") || this.match("**")
      ? operation("power", [left, this.parsePower()])
      : left;
  }

  private parseUnary(): CalculationExpression {
    if (this.match("!")) return operation("not", [this.parseUnary()]);
    if (this.match("-")) return operation("negate", [this.parseUnary()]);
    if (this.match("+")) return this.parseUnary();
    return this.parsePrimary();
  }

  private parsePrimary(): CalculationExpression {
    const token = this.current();
    if (this.match("(")) {
      const expression = this.parseOr();
      this.expect(")");
      return expression;
    }
    if (token.kind === "number") {
      this.advance();
      return literal(Number(token.value));
    }
    if (token.kind === "string") {
      this.advance();
      return literal(token.value);
    }
    if (token.kind === "identifier") {
      this.advance();
      if (token.value === "true" || token.value === "false") return literal(token.value === "true");
      if (token.value === "null") return literal(null);
      if (this.match("(")) return this.parseFunctionCall(token);
      return { kind: "input", path: token.value };
    }
    throw new CalculationParseError(`Expected an expression, received ${token.value || "end of input"}`, token.offset);
  }

  private parseFunctionCall(functionToken: Token): CalculationExpression {
    const operator = FUNCTION_OPERATORS.get(functionToken.value);
    if (!operator) {
      throw new CalculationParseError(`Unsupported calculation function ${functionToken.value}`, functionToken.offset);
    }
    const args: CalculationExpression[] = [];
    if (!this.match(")")) {
      do {
        args.push(this.parseOr());
      } while (this.match(","));
      this.expect(")");
    }
    return operation(operator, args);
  }

  private current(): Token {
    return this.tokens[this.index]!;
  }

  private advance(): Token {
    const token = this.current();
    if (token.kind !== "eof") this.index += 1;
    return token;
  }

  private match(value: string): boolean {
    if (this.current().kind !== "symbol" || this.current().value !== value) return false;
    this.advance();
    return true;
  }

  private expect(value: string): void {
    const token = this.current();
    if (!this.match(value)) {
      throw new CalculationParseError(`Expected ${value}, received ${token.value || "end of input"}`, token.offset);
    }
  }
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let offset = 0;
  while (offset < source.length) {
    const character = source[offset]!;
    if (/\s/u.test(character)) {
      offset += 1;
      continue;
    }
    if (tokens.length >= MAX_TOKENS) {
      throw new CalculationParseError(`Calculation token count exceeds ${MAX_TOKENS}`, offset);
    }
    if (/[0-9.]/u.test(character)) {
      const token = numericToken(source, offset);
      tokens.push(token);
      offset = token.offset + token.value.length;
      continue;
    }
    if (character === "'" || character === "\"") {
      const parsed = stringToken(source, offset);
      tokens.push({ kind: "string", value: parsed.value, offset });
      offset = parsed.nextOffset;
      continue;
    }
    if (/[A-Za-z_$]/u.test(character)) {
      const match = source.slice(offset).match(/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/u);
      const value = match?.[0];
      if (!value) throw new CalculationParseError("Invalid identifier", offset);
      tokens.push({ kind: "identifier", value, offset });
      offset += value.length;
      continue;
    }
    const pair = source.slice(offset, offset + 2);
    if (["&&", "||", ">=", "<=", "==", "!=", "**"].includes(pair)) {
      tokens.push({ kind: "symbol", value: pair, offset });
      offset += 2;
      continue;
    }
    if ("+-*/%^!><(),".includes(character)) {
      tokens.push({ kind: "symbol", value: character, offset });
      offset += 1;
      continue;
    }
    throw new CalculationParseError(`Unexpected character ${character}`, offset);
  }
  tokens.push({ kind: "eof", value: "", offset });
  return tokens;
}

function numericToken(source: string, offset: number): Token {
  const match = source.slice(offset).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/u);
  const value = match?.[0];
  if (!value || !Number.isFinite(Number(value))) {
    throw new CalculationParseError("Invalid numeric literal", offset);
  }
  return { kind: "number", value, offset };
}

function stringToken(source: string, offset: number): { value: string; nextOffset: number } {
  const quote = source[offset]!;
  let value = "";
  let cursor = offset + 1;
  while (cursor < source.length) {
    const character = source[cursor]!;
    if (character === quote) return { value, nextOffset: cursor + 1 };
    if (character === "\\") {
      const escaped = source[cursor + 1];
      if (escaped === undefined) break;
      const escapes: Record<string, string> = {
        "\\": "\\",
        "\"": "\"",
        "'": "'",
        n: "\n",
        r: "\r",
        t: "\t"
      };
      if (!(escaped in escapes)) {
        throw new CalculationParseError(`Unsupported escape sequence \\${escaped}`, cursor);
      }
      value += escapes[escaped];
      cursor += 2;
      continue;
    }
    value += character;
    cursor += 1;
  }
  throw new CalculationParseError("Unterminated string literal", offset);
}

function operation(operator: CalculationOperator, args: CalculationExpression[]): CalculationExpression {
  return { kind: "operator", operator, args };
}

function literal(value: CalculationPrimitive): CalculationExpression {
  return { kind: "literal", value };
}
