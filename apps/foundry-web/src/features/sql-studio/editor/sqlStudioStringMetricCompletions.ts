export const SQL_STUDIO_FURNACE_STRING_METRIC_FUNCTIONS = [
  "BIT_LENGTH",
  "CHAR",
  "CHR",
  "FORMAT_NUMBER",
  "LUHN_CHECK",
  "OCTET_LENGTH",
  "POSITION"
] as const;

export const SQL_STUDIO_STRING_METRIC_SNIPPET = "SELECT\n  ${1:id},\n  BIT_LENGTH(${2:string_column}) AS ${3:bit_length},\n  OCTET_LENGTH(${2:string_column}) AS ${4:byte_length},\n  FORMAT_NUMBER(${5:numeric_column}, ${6:2}) AS ${7:formatted_number},\n  POSITION('${8:term}' IN ${2:string_column}) AS ${9:term_position},\n  LUHN_CHECK(${10:identifier_column}) AS ${11:valid_checksum}\nFROM `${12:ri.foundry.main.dataset}`\nORDER BY ${1:id}\nLIMIT 1000;";

export function sqlStudioStringMetricInsertText(
  name: (typeof SQL_STUDIO_FURNACE_STRING_METRIC_FUNCTIONS)[number]
): string {
  if (name === "POSITION") return "POSITION(${1:substring} IN ${2:string})";
  if (name === "FORMAT_NUMBER") return "FORMAT_NUMBER(${1:number}, ${2:2})";
  return `${name}(\${1:value})`;
}
