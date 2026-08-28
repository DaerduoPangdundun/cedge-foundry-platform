export const SQL_STUDIO_FURNACE_HASH_FUNCTIONS = [
  "CRC32",
  "MD5",
  "SHA",
  "SHA1",
  "SHA2"
] as const;

export const SQL_STUDIO_HASH_SNIPPET = "SELECT\n  ${1:id},\n  MD5(${2:string_column}) AS ${3:md5_checksum},\n  SHA2(${2:string_column}, ${4:256}) AS ${5:sha256_checksum},\n  CRC32(${2:string_column}) AS ${6:crc32_checksum}\nFROM `${7:ri.foundry.main.dataset}`\nORDER BY ${1:id}\nLIMIT 1000;";

export function sqlStudioHashInsertText(
  name: (typeof SQL_STUDIO_FURNACE_HASH_FUNCTIONS)[number]
): string {
  return name === "SHA2"
    ? "SHA2(${1:string}, ${2:256})"
    : `${name}(\${1:string})`;
}
