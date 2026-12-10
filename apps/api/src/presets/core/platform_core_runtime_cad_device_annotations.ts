/** Summarizes returned native relations only. No geometry, source lookup or quantity mutation. */
export function cadDeviceAnnotationSummary(rows: Array<Record<string, string>>): Record<string, unknown> {
  const required = ["evidenceId", "subjectEntityId", "subjectHandle", "subjectEntityType", "subjectLayer",
    "annotationEntityId", "annotationHandle", "annotationLayer", "annotationText", "annotationPattern"];
  const seen = new Map<string, string>();
  const groups = new Map<string, { sourceEntityId: string; sourceHandle: string; sourceLayer: string;
    candidates: Array<{ evidenceId: string; annotationEntityId: string; annotationHandle: string; text: string }> }>();
  let missingFields = 0, otherContextRows = 0, repeatedEvidenceRows = 0;
  for (const row of rows) {
    if (required.some(key => !row[key])) { missingFields++; continue; }
    const content = JSON.stringify(required.map(key => row[key]));
    const previous = seen.get(row.evidenceId!);
    if (previous !== undefined) {
      if (previous !== content) throw new Error("CAD annotation evidence identity has conflicting content.");
      repeatedEvidenceRows++; continue;
    }
    seen.set(row.evidenceId!, content);
    const suffix = row.subjectLayer!.startsWith("EQUIP_") ? row.subjectLayer!.slice(6) : "";
    if (row.subjectEntityType !== "INSERT" || !suffix || row.annotationLayer !== `TEXT_${suffix}` || row.annotationPattern !== "general_literal") {
      otherContextRows++; continue;
    }
    const id = row.subjectEntityId!;
    let group = groups.get(id);
    if (!group) {
      group = { sourceEntityId: id, sourceHandle: row.subjectHandle!, sourceLayer: row.subjectLayer!, candidates: [] };
      groups.set(id, group);
    }
    if (group.sourceHandle !== row.subjectHandle || group.sourceLayer !== row.subjectLayer) throw new Error("CAD source entity identity has conflicting metadata.");
    group.candidates.push({ evidenceId: row.evidenceId!, annotationEntityId: row.annotationEntityId!, annotationHandle: row.annotationHandle!, text: row.annotationText! });
  }
  const items = [...groups.values()].map(group => {
    const texts = [...new Set(group.candidates.map(c => c.text))];
    return { ...group, distinctLabelTexts: texts, status: texts.length > 1 ? "conflicting_label_candidates" : "label_candidate_requires_review",
      specification: null, installationQuantity: null };
  });
  return { schemaVersion: "agent-cad-device-annotation-window-v1", scope: "returned_rows_only",
    layerConvention: "literal_EQUIP_suffix_TEXT_suffix", items, sourceEntitiesWithCandidates: items.length,
    rowsMissingRequiredFields: missingFields, otherContextRows, repeatedEvidenceRows,
    drawingWideCountEstablished: false, drawingWideAbsenceEstablished: false, quantityMultiplier: null,
    instruction: "These are source-layer label candidates from this response window. Do not set specifications, multiply counts, or merge physical devices from shared labels. Missing projected fields or absent candidates do not establish absence." };
}
