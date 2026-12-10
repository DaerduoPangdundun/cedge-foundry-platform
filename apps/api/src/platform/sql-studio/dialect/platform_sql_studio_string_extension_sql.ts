import type {
  SqlStudioColumnType,
  SqlStudioValue
} from "#shared/sql-studio";
import type { SqlStudioServiceError } from "../support/platform_sql_studio_internal.js";

type InvalidStringExpression = () => SqlStudioServiceError;

export type SqlStringExtensionFunctionName =
  | "concat_ws"
  | "endswith"
  | "initcap"
  | "instr"
  | "locate"
  | "lpad"
  | "rpad"
  | "ltrim"
  | "rtrim"
  | "reverse"
  | "right"
  | "substring_index"
  | "split"
  | "split_part"
  | "regexp_like"
  | "regexp_extract_all"
  | "regexp_count"
  | "rlike"
  | "regexp";

const STRING_EXTENSION_FUNCTIONS = new Set<SqlStringExtensionFunctionName>([
  "concat_ws",
  "endswith",
  "initcap",
  "instr",
  "locate",
  "lpad",
  "rpad",
  "ltrim",
  "rtrim",
  "reverse",
  "right",
  "substring_index",
  "split",
  "split_part",
  "regexp_like",
  "regexp_extract_all",
  "regexp_count",
  "rlike",
  "regexp"
]);

export function sqlStringExtensionFunctionName(
  value: string
): SqlStringExtensionFunctionName | null {
  const normalized = value.toLowerCase() as SqlStringExtensionFunctionName;
  return STRING_EXTENSION_FUNCTIONS.has(normalized) ? normalized : null;
}

export function sqlEvaluateStringExtensionFunction(
  name: SqlStringExtensionFunctionName,
  values: SqlStudioValue[],
  invalid: InvalidStringExpression
): SqlStudioValue {
  if (name === "concat_ws") {
    if (values[0] === null) return null;
    const separator = stringValue(values[0], invalid);
    return values.slice(1)
      .filter((value): value is Exclude<SqlStudioValue, null> => value !== null)
      .map((value) => stringValue(value, invalid))
      .join(separator);
  }
  if (values.some((value) => value === null)) return null;
  if (name === "reverse") {
    const value = values[0]!;
    if (typeof value === "string") return [...value].reverse().join("");
    if (Array.isArray(value)) return [...value].reverse();
    throw invalid();
  }

  const source = stringValue(values[0], invalid);
  if (name === "endswith") return source.endsWith(stringValue(values[1], invalid));
  if (name === "initcap") {
    return source.replace(/\S+/gu, (word) =>
      `${[...word][0]?.toLocaleUpperCase() ?? ""}${[...word].slice(1).join("").toLocaleLowerCase()}`
    );
  }
  if (name === "instr") {
    return codePointPosition(source, stringValue(values[1], invalid), 1);
  }
  if (name === "locate") {
    const needle = source;
    const haystack = stringValue(values[1], invalid);
    const position = values[2] === undefined ? 1 : integerValue(values[2], invalid);
    if (position < 1) return 0;
    return codePointPosition(haystack, needle, position);
  }
  if (name === "ltrim") return source.replace(/^\s+/u, "");
  if (name === "rtrim") return source.replace(/\s+$/u, "");
  if (name === "lpad" || name === "rpad") {
    return paddedValue(name, source, values, invalid);
  }
  if (name === "right") {
    const length = integerValue(values[1], invalid);
    return length <= 0 ? "" : [...source].slice(-length).join("");
  }
  if (name === "substring_index") {
    return substringIndexValue(source, values, invalid);
  }
  if (name === "split") {
    return source.split(regularExpression(values[1], false, invalid));
  }
  if (name === "split_part") {
    return splitPartValue(source, values, invalid);
  }

  const expression = regularExpression(values[1], name === "regexp_extract_all" || name === "regexp_count", invalid);
  if (name === "regexp_like" || name === "rlike" || name === "regexp") {
    return expression.test(source);
  }
  if (name === "regexp_count") return [...source.matchAll(expression)].length;
  const group = values[2] === undefined ? 0 : integerValue(values[2], invalid);
  if (group < 0) throw invalid();
  return [...source.matchAll(expression)].map((match) => match[group] ?? "");
}

export function sqlStringExtensionFunctionType(
  name: SqlStringExtensionFunctionName,
  argumentTypes: SqlStudioColumnType[]
): SqlStudioColumnType {
  if (["endswith", "regexp_like", "rlike", "regexp"].includes(name)) return "boolean";
  if (["instr", "locate", "regexp_count"].includes(name)) return "long";
  if (["split", "regexp_extract_all"].includes(name)) return "array";
  if (name === "reverse") return argumentTypes[0] ?? "string";
  return "string";
}

export function sqlValidateStringExtensionFunctionArguments(
  name: SqlStringExtensionFunctionName,
  argumentTypes: SqlStudioColumnType[],
  invalid: InvalidStringExpression
): void {
  const count = argumentTypes.length;
  if (name === "concat_ws") {
    if (count < 1 || argumentTypes.some((type) => type !== "string")) throw invalid();
    return;
  }
  if (name === "locate") {
    if (count < 2 || count > 3) throw invalid();
  } else if (name === "regexp_extract_all") {
    if (count < 2 || count > 3) throw invalid();
  } else {
    const expected = ["lpad", "rpad", "substring_index", "split_part"].includes(name)
      ? 3
      : ["initcap", "ltrim", "rtrim", "reverse"].includes(name) ? 1 : 2;
    if (count !== expected) throw invalid();
  }
  if (name === "reverse") {
    if (!["string", "array"].includes(argumentTypes[0]!)) throw invalid();
    return;
  }
  const numericIndexes = numericArgumentIndexes(name);
  for (const [index, type] of argumentTypes.entries()) {
    const expectedNumeric = numericIndexes.includes(index);
    if (expectedNumeric ? !isNumericType(type) : type !== "string") throw invalid();
  }
}

function numericArgumentIndexes(name: SqlStringExtensionFunctionName): number[] {
  if (name === "locate") return [2];
  if (name === "lpad" || name === "rpad" || name === "right" || name === "substring_index") {
    return [1 + Number(name === "substring_index")];
  }
  if (name === "split_part" || name === "regexp_extract_all") return [2];
  return [];
}

function paddedValue(
  name: "lpad" | "rpad",
  source: string,
  values: SqlStudioValue[],
  invalid: InvalidStringExpression
): string | null {
  const length = integerValue(values[1], invalid);
  if (length < 0) return null;
  const sourceCharacters = [...source];
  if (sourceCharacters.length >= length) return sourceCharacters.slice(0, length).join("");
  const pad = [...stringValue(values[2], invalid)];
  if (!pad.length) return "";
  const needed = length - sourceCharacters.length;
  const padding = Array.from({ length: needed }, (_, index) => pad[index % pad.length]).join("");
  return name === "lpad" ? `${padding}${source}` : `${source}${padding}`;
}

function substringIndexValue(
  source: string,
  values: SqlStudioValue[],
  invalid: InvalidStringExpression
): string {
  const delimiter = stringValue(values[1], invalid);
  const count = integerValue(values[2], invalid);
  if (!delimiter || count === 0) return "";
  const parts = source.split(delimiter);
  if (count > 0) return parts.slice(0, count).join(delimiter);
  return parts.slice(count).join(delimiter);
}

function splitPartValue(
  source: string,
  values: SqlStudioValue[],
  invalid: InvalidStringExpression
): string {
  const delimiter = stringValue(values[1], invalid);
  const part = integerValue(values[2], invalid);
  if (part === 0) throw invalid();
  const parts = delimiter ? source.split(delimiter) : [source];
  return parts[part > 0 ? part - 1 : parts.length + part] ?? "";
}

function codePointPosition(haystack: string, needle: string, start: number): number {
  const source = [...haystack];
  const target = [...needle];
  if (!target.length) return Math.min(source.length + 1, start);
  for (let index = start - 1; index <= source.length - target.length; index += 1) {
    if (target.every((character, offset) => source[index + offset] === character)) {
      return index + 1;
    }
  }
  return 0;
}

function regularExpression(
  value: SqlStudioValue | undefined,
  global: boolean,
  invalid: InvalidStringExpression
): RegExp {
  try {
    return new RegExp(stringValue(value, invalid), global ? "gu" : "u");
  } catch {
    throw invalid();
  }
}

function stringValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidStringExpression
): string {
  if (typeof value !== "string") throw invalid();
  return value;
}

function integerValue(
  value: SqlStudioValue | undefined,
  invalid: InvalidStringExpression
): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw invalid();
  return value;
}

function isNumericType(type: SqlStudioColumnType): boolean {
  return type === "long" || type === "double";
}
