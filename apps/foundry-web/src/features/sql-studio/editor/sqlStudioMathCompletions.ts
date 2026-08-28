export const SQL_STUDIO_FURNACE_MATH_FUNCTIONS = [
  "ACOS",
  "ASIN",
  "ATAN",
  "ATAN2",
  "BIN",
  "CBRT",
  "COS",
  "COSH",
  "DEGREES",
  "E",
  "EXP",
  "ISNAN",
  "LN",
  "LOG",
  "LOG10",
  "LOG2",
  "NANVL",
  "PI",
  "POW",
  "RADIANS",
  "RAND",
  "RANDOM",
  "SIGN",
  "SIN",
  "SINH",
  "TAN",
  "TANH"
] as const;

export const SQL_STUDIO_MATH_SNIPPET = "SELECT\n  ${1:numeric_column},\n  ROUND(${1:numeric_column}, ${2:2}) AS ${3:rounded_value},\n  SQRT(ABS(${1:numeric_column})) AS ${4:square_root},\n  LOG(${5:2}, ${1:numeric_column}) AS ${6:logarithm},\n  DEGREES(ATAN2(${7:y_column}, ${8:x_column})) AS ${9:bearing_degrees},\n  BIN(CAST(${10:integer_column} AS LONG)) AS ${11:binary_value}\nFROM `${12:ri.foundry.main.dataset}`\nORDER BY ${1:numeric_column}\nLIMIT 1000;";

export function sqlStudioMathInsertText(
  name: (typeof SQL_STUDIO_FURNACE_MATH_FUNCTIONS)[number]
): string {
  if (["E", "PI"].includes(name)) return `${name}()`;
  if (["RAND", "RANDOM"].includes(name)) return `${name}(\${1:seed})`;
  if (["ATAN2", "LOG", "NANVL", "POW"].includes(name)) {
    return `${name}(\${1:value}, \${2:argument})`;
  }
  return `${name}(\${1:value})`;
}
