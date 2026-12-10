/** Model-facing descriptions; the authoritative schema and runtime checks stay intact. */
const descriptions: Record<string, string> = {
  operation: "inspect for a drawing overview; boq_candidates for quantities or a source BOM; query_evidence for source rows; measure for measurements; list_drawings for discovery. Literal full source BOM/terminal lists can use deliveryScope=all_rows. Paged lists require both nextOffset cursors with expectedSnapshotId=page.snapshotId. Respect requested row limits.",
  drawingQuery: "Exact source filename/path/objectRef. Current-project uploaded DWG/DXF: sourceScope=project_file and exact filename. This selects a source, unlike the fileName row filter.",
  fileId: "Exact authorized file ID. project_file selects a current-project file; session selects an owned current-session upload. Never invent or substitute an ID.",
  sourceScope: "project_file: authorized current-project uploads; session: owned session uploads; project: configured Data Connection. A named project-upload file requires project_file. Access is still checked.",
  table: "query_evidence source table. takeoff_summary groups measurements; quantity_primitives and entities contain individual records. A bounded sample does not establish whole-drawing totals or absence. Use returned primitiveQuery for source members.",
  entityIds: "query_evidence on table=entities only. Copy exact native entity IDs from this source; preserve source, filters and expectedSnapshotId when paging. Missing IDs do not establish zero installed quantity.",
  candidateSource: "Terminal labels and levels: electrical_connection_points (one witnessed source-symbol record per row, never a physical quantity). Electrical source BOM: electrical_parts_list (qualified source rows only, never geometry). Electrical drawing overview: electrical_review (source BOM or unresolved schematic/property review); explicit schematic: electrical_schematic. Ordinary geometry: all_supported, spec_segments, radial_geometry_candidates or takeoff_summary. all_supported excludes electrical families. AS REQ. and placeholder models stay unresolved; references are not physical devices or approved quantities.",
  quantityUnit: "boq_candidates business quantity filter before paging, e.g. m or m². Not the source specification unit.",
  minQuantity: "boq_candidates inclusive lower quantity bound, not a row count. Requires quantityUnit. Use limit for row counts.",
  maxQuantity: "boq_candidates inclusive upper quantity bound, not a row count. Requires quantityUnit. Use limit for row counts.",
  candidateLabel: "Optional caller-proposed component label for all_supported or radial_geometry_candidates. Not approved classification. Never supply a guessed quantity.",
  annotationHandle: "Exact annotation-side handle on relation tables. A relation's handle identifies geometry instead. An empty result does not establish no relationship.",
  blockedOffset: "boq_candidates unresolved-list offset, independent of lines. Continue blockedPage.nextOffset with expectedSnapshotId=page.snapshotId; preserve the lines offset.",
  expectedSnapshotId: "Required for continuation: copy page.snapshotId. Preserve source, family and filters. Source/query changes restart both offsets at 0.",
  deliveryScope:"Source BOM or terminal records: all_rows seals the full source result for server table delivery; the model sees status only. Start both offsets at zero; respect configured maxRows. For analysis or a sample use page and its cursors."
};

export function cadModelToolSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const properties = schema.properties;
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) return schema;
  return {...schema, properties: Object.fromEntries(Object.entries(properties).map(([name,value]) => [name,
    descriptions[name] && value && typeof value === "object" && !Array.isArray(value)
      ? {...value, description: descriptions[name]} : value]))};
}
