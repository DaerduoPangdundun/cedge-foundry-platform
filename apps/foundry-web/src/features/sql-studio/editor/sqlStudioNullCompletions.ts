export const SQL_STUDIO_FURNACE_NULL_FUNCTIONS = [
  "NVL",
  "IFNULL",
  "NVL2"
] as const;

export const SQL_STUDIO_NULL_SNIPPET = "SELECT\n  ${1:id},\n  NVL(${2:nullable_column}, ${3:fallback_value}) AS ${4:normalized_value},\n  IFNULL(${5:optional_label}, '${6:missing}') AS ${7:normalized_label},\n  NVL2(${8:presence_column}, '${9:present}', '${10:missing}') AS ${11:presence_state}\nFROM `${12:ri.foundry.main.dataset}`\nORDER BY ${1:id}\nLIMIT 1000;";

export function sqlStudioNullInsertText(
  name: (typeof SQL_STUDIO_FURNACE_NULL_FUNCTIONS)[number]
): string {
  return name === "NVL2"
    ? "NVL2(${1:value}, ${2:when_present}, ${3:when_missing})"
    : `${name}(\${1:value}, \${2:fallback})`;
}
