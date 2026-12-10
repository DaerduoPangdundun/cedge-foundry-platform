/** Portable primitive schema, bound to the exact native file bytes. */
export type PlatformTabularColumnType = "string" | "boolean" | "integer" | "double" | "date" | "timestamp";
export interface PlatformTabularFileSchema {
  version: 1;
  fileName: string;
  sha256: string;
  sizeBytes: number;
  columns: Array<{ name: string; type: PlatformTabularColumnType }>;
}

export function canonicalTabularColumnType(value: string): PlatformTabularColumnType | undefined {
  const type = value.trim().toLowerCase();
  if (["string", "str", "text", "varchar", "enum"].includes(type)) return "string";
  if (["boolean", "bool"].includes(type)) return "boolean";
  if (["integer", "int", "long", "short", "byte"].includes(type)) return "integer";
  if (["double", "float", "decimal", "number"].includes(type)) return "double";
  if (["timestamp", "datetime"].includes(type)) return "timestamp";
  return type === "date" ? "date" : undefined;
}
