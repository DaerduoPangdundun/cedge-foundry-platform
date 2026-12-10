type Row=Record<string,unknown>;

// A page must carry its own referenced headers, but never unrelated tables.
export function cadBomPageEvidence(result: Row, lines: Row[], blocked: Row[]): {sourceTablesEvidence?: Row[]} {
  if(result.sourceEvidenceEncoding!=="root_source_context_and_table_refs_v1")return {};
  if(!Array.isArray(result.sourceTablesEvidence))throw Error("Missing BOM table evidence directory");
  const tables=result.sourceTablesEvidence as Row[],ids=new Set<unknown>();
  for(const table of tables){
    if(!table||typeof table!=="object"||typeof table.tableId!=="string"||!table.tableId||ids.has(table.tableId)
      ||!Array.isArray(table.headerEvidence)||table.headerEvidence.length!==5)throw Error("Invalid BOM table evidence directory");
    ids.add(table.tableId);
  }
  const used=new Set<unknown>();
  for(const row of [...lines,...blocked]){
    if(!ids.has(row.sourceTableEvidenceId))throw Error("BOM source row has no matching table evidence");
    used.add(row.sourceTableEvidenceId);
  }
  return {sourceTablesEvidence:tables.filter(table=>used.has(table.tableId))};
}
