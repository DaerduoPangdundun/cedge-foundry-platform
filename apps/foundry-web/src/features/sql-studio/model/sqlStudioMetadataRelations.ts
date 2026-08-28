export type SqlStudioIcebergMetadataKind = "history" | "snapshots" | "refs";

export interface SqlStudioIcebergMetadataRelation {
  kind: SqlStudioIcebergMetadataKind;
  description: string;
}

export const SQL_STUDIO_ICEBERG_METADATA_RELATIONS: readonly SqlStudioIcebergMetadataRelation[] = [
  { kind: "history", description: "snapshot history" },
  { kind: "snapshots", description: "snapshots" },
  { kind: "refs", description: "branch and tag references" }
];

export function sqlStudioMetadataRelationPath(
  table: { path: string },
  kind: SqlStudioIcebergMetadataKind
): string {
  return `\`${table.path}\`.${kind}`;
}
