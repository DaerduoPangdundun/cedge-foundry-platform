export interface SqlStudioReferenceCompletionTable {
  name: string;
  path: string;
  rid: string;
  references?: Array<{
    name: string;
    type: "branch" | "tag";
    snapshotVersion: number;
  }>;
}

export interface SqlStudioReferenceCompletion {
  label: string;
  detail: string;
  filterText: string;
  insertText: string;
}

export function sqlStudioReferenceCompletions(
  tables: SqlStudioReferenceCompletionTable[]
): SqlStudioReferenceCompletion[] {
  return tables.flatMap((table) => (table.references ?? []).map((reference) => {
    const suffix = `${reference.type}_${reference.name}`;
    return {
      label: `${table.name}.${suffix}`,
      detail: `${reference.type} at snapshot v${reference.snapshotVersion} · ${table.path}`,
      filterText: [
        reference.name,
        reference.type,
        table.name,
        table.path,
        table.rid
      ].join(" "),
      insertText: `\`${table.path}\`.\`${suffix}\``
    };
  }));
}
