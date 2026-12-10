import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";

export type ContourDatasetJoinConfig = {
  keys: { left: string; right: string }[];
  columns: { source: string; output: string }[];
  mode: "left" | "inner" | "right" | "full";
  match: "all" | "any";
  deduplicateRight: boolean;
};

/** Join complete, authorized source tables. Never infer rows or match by position. */
export function contourDatasetJoin(
  left: DatasetPreviewTable,
  right: DatasetPreviewTable,
  config: ContourDatasetJoinConfig
): DatasetPreviewTable {
  for (const table of [left, right]) {
    if (table.totalRows !== table.rows.length) throw new Error("Join requires complete source tables.");
    if (new Set(table.columns.map(c => c.id)).size !== table.columns.length) throw new Error("Duplicate source column identity.");
  }
  const leftColumns = new Map(left.columns.map(c => [c.id, c]));
  const rightColumns = new Map(right.columns.map(c => [c.id, c]));
  if (!config.keys.length || config.keys.some(k => !leftColumns.has(k.left) || !rightColumns.has(k.right))) {
    throw new Error("Join requires valid explicit match columns.");
  }
  if (!config.columns.length || config.columns.some(c => !rightColumns.has(c.source) || !c.output.trim()
    || leftColumns.has(c.output)) || new Set(config.columns.map(c => c.output)).size !== config.columns.length) {
    throw new Error("Incoming columns need unique output names that preserve source columns.");
  }
  if (!["left", "inner", "right", "full"].includes(config.mode) || !["all", "any"].includes(config.match)) {
    throw new Error("Unsupported join semantics.");
  }
  const value = (row: Record<string, string>, key: string) => row[key] ?? "";
  const seen = new Set<string>();
  const rightRows = config.deduplicateRight ? right.rows.filter(row => {
    const key = JSON.stringify(config.keys.map(k => value(row, k.right)));
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }) : right.rows;
  // JSON tuples preserve composite-key boundaries; blank keys never match.
  const indexes = (config.match === "all" ? [config.keys] : config.keys.map(k => [k])).map(keys => {
    const rowsByKey = new Map<string, number[]>();
    rightRows.forEach((row, index) => {
      const values = keys.map(k => value(row, k.right));
      if (values.some(v => v === "")) return;
      const key = JSON.stringify(values);
      const indices = rowsByKey.get(key) ?? [];
      indices.push(index); rowsByKey.set(key, indices);
    });
    return { keys, rowsByKey };
  });
  const used = new Set<number>();
  const rows: Record<string, string>[] = [];
  const append = (source?: Record<string, string>, incoming?: Record<string, string>) => {
    // Define data properties safely, including column names such as __proto__.
    rows.push(Object.fromEntries([
      ...left.columns.map(c => [c.id, source?.[c.id] ?? ""]),
      ...config.columns.map(c => [c.output, incoming?.[c.source] ?? ""])
    ]));
  };
  for (const source of left.rows) {
    const matches = new Set<number>();
    for (const {keys, rowsByKey} of indexes) {
      const values = keys.map(k => value(source, k.left));
      if (values.some(v => v === "")) continue;
      for (const index of rowsByKey.get(JSON.stringify(values)) ?? []) matches.add(index);
    }
    if (!matches.size && (config.mode === "left" || config.mode === "full")) append(source);
    for (const index of [...matches].sort((a,b) => a-b)) {
      used.add(index); append(source, rightRows[index]);
    }
  }
  if (config.mode === "right" || config.mode === "full") rightRows.forEach((row,index) => {
    if (!used.has(index)) append(undefined,row);
  });
  return { ...left,
    columns: [...left.columns, ...config.columns.map(c => ({...rightColumns.get(c.source)!, id:c.output, label:c.output}))],
    rows, totalRows:rows.length
  };
}
