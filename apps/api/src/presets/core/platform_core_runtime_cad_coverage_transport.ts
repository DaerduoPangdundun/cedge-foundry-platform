/** Native quantity_coverage schema meanings; these describe fields, not computed results. */
export const cadQuantityCoverageFieldMeanings = {
  maximumNestedInsertDepth: "Configured recursion depth limit; not the observed depth or a count of instances.",
  maximumNestedInsertDepthReached: "Maximum recursion depth actually reached; a depth, not a count of instances.",
  nestedInsertDepthTruncatedCount: "Number of nested references cut off by the recursion depth limit.",
  unmatchedDefinitionInstanceCount: "Root INSERT instances whose block definition could not be matched. Their missing geometry is not included in expanded quantities.",
  nestedInsertUnmatchedReferenceCount: "Unmatched references encountered inside block definitions; separate from root unmatched instances.",
  quantityExpansionComplete: "Completeness of supported quantity expansion under the recorded limits; not completeness of the design, drawing set, or installed work."
} as const;

/** Lossless transport projection only; does not compute CAD geometry or totals. */
export function cadCoverageTransport(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const result = { ...value as Record<string, unknown> };
  const raw = result.footprintSearchCoverageByContainer;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const entries = Object.entries(raw);
    if (entries.length > 100 && entries.every(([, row]) => row && typeof row === "object" && !Array.isArray(row))) {
      const columns = Object.keys(entries[0]![1] as object).sort();
      if (entries.every(([, row]) => JSON.stringify(Object.keys(row as object).sort()) === JSON.stringify(columns))) {
        result.footprintSearchCoverageTable = {
          encoding: "cad-container-coverage-columns.v1", sourceField: "footprintSearchCoverageByContainer",
          columns: ["containerKey", ...columns],
          rows: entries.map(([key, row]) => [key, ...columns.map(column => (row as Record<string, unknown>)[column])]),
          rowCount: entries.length, complete: true,
          reconstruction: "Each row maps containerKey to an object formed by pairing the remaining columns and values. No rows or values were omitted."
        };
        delete result.footprintSearchCoverageByContainer;
      }
    }
  }
  if (result.geometricTopology) result.geometricTopology = cadCoverageTransport(result.geometricTopology);
  return result;
}
