import type {
  SqlStudioColumnType,
  SqlStudioValue
} from "#shared/sql-studio";
import type { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";

type InvalidMathExpression = () => SqlStudioServiceError;

export type SqlMathFunctionName =
  | "abs"
  | "acos"
  | "asin"
  | "atan"
  | "atan2"
  | "bin"
  | "cbrt"
  | "ceil"
  | "ceiling"
  | "cos"
  | "cosh"
  | "degrees"
  | "e"
  | "exp"
  | "floor"
  | "isnan"
  | "ln"
  | "log"
  | "log10"
  | "log2"
  | "mod"
  | "nanvl"
  | "pi"
  | "pow"
  | "power"
  | "radians"
  | "rand"
  | "random"
  | "round"
  | "sign"
  | "sin"
  | "sinh"
  | "sqrt"
  | "tan"
  | "tanh";

const MATH_FUNCTIONS = new Set<SqlMathFunctionName>([
  "abs",
  "acos",
  "asin",
  "atan",
  "atan2",
  "bin",
  "cbrt",
  "ceil",
  "ceiling",
  "cos",
  "cosh",
  "degrees",
  "e",
  "exp",
  "floor",
  "isnan",
  "ln",
  "log",
  "log10",
  "log2",
  "mod",
  "nanvl",
  "pi",
  "pow",
  "power",
  "radians",
  "rand",
  "random",
  "round",
  "sign",
  "sin",
  "sinh",
  "sqrt",
  "tan",
  "tanh"
]);

export function sqlMathFunctionName(value: string): SqlMathFunctionName | null {
  const normalized = value.toLowerCase() as SqlMathFunctionName;
  return MATH_FUNCTIONS.has(normalized) ? normalized : null;
}

export function sqlEvaluateMathFunction(
  name: SqlMathFunctionName,
  values: SqlStudioValue[],
  invalid: InvalidMathExpression
): SqlStudioValue {
  if (name === "isnan") return typeof values[0] === "number" && Number.isNaN(values[0]);
  if (name === "rand" || name === "random") {
    return values.length === 0 || values[0] === null
      ? Math.random()
      : seededRandom(integerValue(values[0], invalid));
  }
  if (name === "e") return Math.E;
  if (name === "pi") return Math.PI;
  if (name === "nanvl") {
    const first = nullableNumber(values[0], invalid);
    if (first === null) return null;
    return Number.isNaN(first) ? nullableNumber(values[1], invalid) : first;
  }
  if (values.some((value) => value === null)) return null;

  const numbers = values.map((value) => numericValue(value, invalid));
  const first = numbers[0]!;
  if (name === "abs") return Math.abs(first);
  if (name === "acos") return Math.acos(first);
  if (name === "asin") return Math.asin(first);
  if (name === "atan") return Math.atan(first);
  if (name === "atan2") return Math.atan2(first, numbers[1]!);
  if (name === "bin") return binaryString(first, invalid);
  if (name === "cbrt") return Math.cbrt(first);
  if (name === "ceil" || name === "ceiling") return Math.ceil(first);
  if (name === "cos") return Math.cos(first);
  if (name === "cosh") return Math.cosh(first);
  if (name === "degrees") return first * 180 / Math.PI;
  if (name === "exp") return Math.exp(first);
  if (name === "floor") return Math.floor(first);
  if (name === "ln") return Math.log(first);
  if (name === "log") return Math.log(numbers[1]!) / Math.log(first);
  if (name === "log10") return Math.log10(first);
  if (name === "log2") return Math.log2(first);
  if (name === "mod") {
    if (numbers[1] === 0) throw invalid();
    return first % numbers[1]!;
  }
  if (name === "pow" || name === "power") return Math.pow(first, numbers[1]!);
  if (name === "radians") return first * Math.PI / 180;
  if (name === "round") {
    return roundHalfUp(first, values.length === 2 ? integerValue(values[1], invalid) : 0, invalid);
  }
  if (name === "sign") return Math.sign(first);
  if (name === "sin") return Math.sin(first);
  if (name === "sinh") return Math.sinh(first);
  if (name === "sqrt") return Math.sqrt(first);
  if (name === "tan") return Math.tan(first);
  if (name === "tanh") return Math.tanh(first);
  throw invalid();
}

export function sqlMathFunctionType(
  name: SqlMathFunctionName,
  argumentTypes: SqlStudioColumnType[]
): SqlStudioColumnType {
  if (name === "isnan") return "boolean";
  if (name === "bin") return "string";
  if (["ceil", "ceiling", "floor"].includes(name)) return "long";
  if (name === "mod" || name === "round") {
    return argumentTypes[0] === "double" || argumentTypes[1] === "double" ? "double" : "long";
  }
  if (name === "abs") return argumentTypes[0] ?? "double";
  if (name === "nanvl") {
    return argumentTypes.includes("double") ? "double" : "long";
  }
  return "double";
}

export function sqlValidateMathFunctionArguments(
  name: SqlMathFunctionName,
  argumentTypes: SqlStudioColumnType[],
  invalid: InvalidMathExpression
): void {
  const count = argumentTypes.length;
  if (name === "e" || name === "pi") {
    if (count !== 0) throw invalid();
    return;
  }
  if (name === "rand" || name === "random") {
    if (count > 1 || (count === 1 && !isNumericType(argumentTypes[0]!))) throw invalid();
    return;
  }
  if (name === "round") {
    if (count < 1 || count > 2 || argumentTypes.some((type) => !isNumericType(type))) throw invalid();
    return;
  }
  const expectedCount = ["atan2", "log", "mod", "nanvl", "pow", "power"].includes(name) ? 2 : 1;
  if (count !== expectedCount || argumentTypes.some((type) => !isNumericType(type))) throw invalid();
}

function roundHalfUp(
  value: number,
  scale: number,
  invalid: InvalidMathExpression
): number {
  if (scale < -308 || scale > 308) throw invalid();
  const factor = 10 ** scale;
  const scaled = Math.abs(value) * factor;
  const rounded = Math.floor(scaled + 0.5 + Number.EPSILON) / factor;
  const result = Math.sign(value) * rounded;
  return Object.is(result, -0) ? 0 : result;
}

function binaryString(
  value: number,
  invalid: InvalidMathExpression
): string {
  const integer = Math.trunc(value);
  if (!Number.isSafeInteger(integer)) throw invalid();
  const signed = BigInt(integer);
  return (signed < 0 ? BigInt.asUintN(64, signed) : signed).toString(2);
}

function seededRandom(seed: number): number {
  let state = seed | 0;
  state = Math.imul(state ^ state >>> 16, 0x21f0aaad);
  state = Math.imul(state ^ state >>> 15, 0x735a2d97);
  return ((state ^ state >>> 15) >>> 0) / 0x100000000;
}

function nullableNumber(
  value: SqlStudioValue | undefined,
  invalid: InvalidMathExpression
): number | null {
  if (value === null) return null;
  if (typeof value !== "number") throw invalid();
  return value;
}

function numericValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidMathExpression
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw invalid();
  return value;
}

function integerValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidMathExpression
): number {
  const number = numericValue(value, invalid);
  if (!Number.isSafeInteger(number)) throw invalid();
  return number;
}

function isNumericType(type: SqlStudioColumnType): boolean {
  return type === "long" || type === "double";
}
