import {createHash} from "node:crypto";

type Row = Record<string, unknown>;
export type CadInsertSnapshot = {rows: Row[]; snapshotId: string};
type SymbolLine = {
  sourceSummaryId: string; containerName: string; sourceLayer: string; definitionName: string;
  quantityScope: string; calculation: string; nativeReferenceCount: number; sourceRecordCount: number;
  evidenceEntityIds: string[]; evidenceTruncated: boolean;
};
const tags = new Set(["ASSET_ID", "EQUIPMENT_ID", "设备编号", "設備編號"]);
export const CAD_ASSET_IDENTITY_POLICY = "explicit-asset-id-candidates-v1";
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const string = (value: unknown) => typeof value === "string" ? value.trim() : "";
const object = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
type Member = {entityId: string; handle: string; sourceSummaryId: string; layer: string;
  definitionName: string; containerName: string; attributeHandle: string; tag: string; value: string};
type Group = {id: string; assetId: string; containerName: string; members: Member[]; definitions: Set<string>};

/** Exact declared IDs yield review candidates, never automatic installation approval.
 * Membership is joined by complete native summary IDs, not names or coordinates.
 */
export function reconcileCadAssetIdentities(lines: SymbolLine[], sourceSha256: string, inserts?: CadInsertSnapshot) {
  const sourceSnapshotId = inserts?.snapshotId ?? null;
  if (inserts && !sourceSnapshotId) throw new Error("Missing CAD insert identity snapshot");
  const byId = new Map<string, Row>();
  for (const row of inserts?.rows ?? []) {
    if (row.drawingId !== `cad-drawing:${sourceSha256.slice(0,32)}`)
      throw new Error("Mixed CAD insert identity drawing evidence");
    const id = string(row.entityId);
    if (!id || byId.has(id)) throw new Error("Duplicate or missing CAD insert entity identity");
    byId.set(id, row);
  }
  const groups = new Map<string, Group>(), assigned = new Set<string>();
  const groupsBySummary = new Map<string, Set<string>>();
  const assessments = new Map<string, {reasons: Set<string>; members: Member[]}>();
  for (const line of lines) {
    const assessment = {reasons: new Set<string>(), members: [] as Member[]};
    assessments.set(line.sourceSummaryId, assessment);
    if (!inserts) { assessment.reasons.add("insert_identity_evidence_not_available"); continue; }
    if (line.quantityScope !== "placed_entity") {
      assessment.reasons.add("nested_placement_identity_not_established"); continue;
    }
    if (line.calculation !== "symbol_candidate_count" || line.nativeReferenceCount !== line.sourceRecordCount) {
      assessment.reasons.add("array_cell_identities_not_established"); continue;
    }
    if (line.evidenceTruncated || line.evidenceEntityIds.length !== line.sourceRecordCount) {
      assessment.reasons.add("summary_member_identity_evidence_truncated"); continue;
    }
    for (const id of line.evidenceEntityIds) {
      if (assigned.has(id)) throw new Error("CAD insert identity is assigned to multiple summary groups");
      assigned.add(id);
      const row = byId.get(id);
      if (!row) { assessment.reasons.add("insert_member_missing"); continue; }
      if (row.containerName !== line.containerName || row.layer !== line.sourceLayer || row.blockName !== line.definitionName)
        throw new Error("CAD insert identity does not match its native summary scope");
      if (Number(row.rowCount) !== 1 || Number(row.columnCount) !== 1) {
        assessment.reasons.add("array_cell_identities_not_established"); continue;
      }
      const attrs: unknown = JSON.parse(string(row.attributesJson) || "null");
      const evidence: unknown = JSON.parse(string(row.attributeEvidenceJson) || "null");
      if (!object(attrs) || !Array.isArray(evidence) || evidence.some(entry => !object(entry)))
        throw new Error("Invalid CAD insert attribute identity evidence");
      const ids = Object.entries(attrs).filter(([tag]) => tags.has(tag.toUpperCase()));
      if (!ids.length) { assessment.reasons.add("explicit_asset_id_missing"); continue; }
      const values = new Set(ids.map(([, value]) => string(value)));
      if (values.size !== 1 || values.has("")) { assessment.reasons.add("conflicting_or_empty_asset_ids"); continue; }
      if (new Set(["-","?","N/A","NA","TBD","UNKNOWN","未定","待定","未填写"]).has([...values][0]!.toUpperCase())) {
        assessment.reasons.add("asset_id_is_placeholder"); continue;
      }
      const witnesses: Row[] = [];
      const recognized = (evidence as Row[]).filter(item=>tags.has(string(item.tag).toUpperCase()));
      let valid = recognized.length===ids.length && new Set(ids.map(([tag])=>tag.toUpperCase())).size===ids.length;
      for (const [tag, value] of ids) {
        const matches = (evidence as Row[]).filter(item => item.tag === tag);
        if (matches.length !== 1 || matches[0]!.value !== value || !string(matches[0]!.attributeHandle)
          || matches[0]!.duplicateDecodedTag !== false || matches[0]!.tagEncodingAmbiguous !== false) {
          valid = false; break;
        }
        witnesses.push(matches[0]!);
      }
      // Detect colliding decoded tags and unresolved owner evidence, including
      // entries that were overwritten in the convenient attributesJson map.
      if ((evidence as Row[]).some(item => item.ownershipResolved === false
        || (tags.has(string(item.tag).toUpperCase()) &&
            (item.duplicateDecodedTag !== false || item.tagEncodingAmbiguous !== false)))) valid = false;
      if (!valid) { assessment.reasons.add("attribute_identity_evidence_ambiguous"); continue; }
      const witness = witnesses[0]!;
      const member: Member = {entityId: id, handle: string(row.handle), sourceSummaryId: line.sourceSummaryId,
        layer: line.sourceLayer, definitionName: line.definitionName, containerName: line.containerName,
        attributeHandle: string(witness.attributeHandle), tag: String(witness.tag), value: [...values][0]!};
      if (!member.handle) throw new Error("Missing CAD insert identity source handle");
      assessment.members.push(member);
      // Layouts are independent identity namespaces. Case and punctuation in
      // authored asset values are preserved. Layers do not create identities.
      const key = JSON.stringify([line.containerName, member.value]);
      let group = groups.get(key);
      if (!group) {
        group = {id: "cad-asset-identity:"+digest([sourceSha256,key]).slice(0,32),
          assetId: member.value, containerName: line.containerName, members: [], definitions: new Set()};
        groups.set(key, group);
      }
      group.members.push(member); group.definitions.add(line.definitionName);
      let summaryGroups=groupsBySummary.get(line.sourceSummaryId);
      if (!summaryGroups) {summaryGroups=new Set();groupsBySummary.set(line.sourceSummaryId,summaryGroups);}
      summaryGroups.add(group.id);
    }
  }
  for (const group of groups.values()) if (group.definitions.size !== 1)
    for (const member of group.members) assessments.get(member.sourceSummaryId)!.reasons.add("asset_id_reused_across_block_definitions");
  const publicGroups = [...groups.values()].sort((a,b) => a.id.localeCompare(b.id)).map(group => ({
    identityGroupId: group.id, assetId: group.assetId, containerName: group.containerName,
    definitionNames: [...group.definitions].sort(), referenceCount: group.members.length,
    candidateUniqueAssetCount: group.definitions.size === 1 ? 1 : null,
    status: group.definitions.size === 1 ? "candidate_identity_review_required" : "blocked_conflicting_definitions",
    members: group.members.slice(0,10), membersTruncated: group.members.length > 10,
    installationQuantity: null, physicalIdentityConfirmed: false, requiresHumanReview: true
  }));
  const publicById=new Map(publicGroups.map(group=>[group.identityGroupId,group]));
  const lineAssessments = new Map(lines.map(line => {
    const assessment = assessments.get(line.sourceSummaryId)!;
    const related = [...(groupsBySummary.get(line.sourceSummaryId)??[])].sort().map(id=>publicById.get(id)!);
    const complete = !!inserts && assessment.reasons.size === 0 && assessment.members.length === line.nativeReferenceCount;
    const candidateUniqueAssetCount = complete ? related.length : null;
    return [line.sourceSummaryId, {policyVersion: CAD_ASSET_IDENTITY_POLICY, sourceTable: "inserts" as const, sourceSnapshotId,
      status: complete ? "candidate_identity_review_required" : "unresolved",
      candidateUniqueAssetCount, identifiedAssetIdGroupCount: related.length,
      duplicateReferenceCandidateCount: complete ? line.nativeReferenceCount-related.length : null,
      reconciledReferenceCount: assessment.members.length, nativeReferenceCount: line.nativeReferenceCount,
      reasons: [...assessment.reasons].sort(), identityGroupIds: related.map(group=>group.identityGroupId),
      quantityUnit: "asset_identity_candidate_count", installationQuantity: null, physicalIdentityConfirmed: false,
      automaticPromotionAllowed: false, requiresHumanReview: true,
      crossLineCountsAdditive: false}] as const;
  }));
  return {lineAssessments, summary: {policyVersion: CAD_ASSET_IDENTITY_POLICY, sourceTable: "inserts" as const,
    sourceSnapshotId, sourceRowsRead: inserts?.rows.length ?? 0, sourceTableReadComplete: !!inserts,
    scope: "exact_asset_id_within_source_drawing_and_layout", lineCount: lines.length,
    reconciledLineCount: [...lineAssessments.values()].filter(line=>line.candidateUniqueAssetCount!==null).length,
    identityGroupCount: publicGroups.length, groups: publicGroups.slice(0,20), groupsTruncated: publicGroups.length>20,
    conflictingIdentityGroupCount: publicGroups.filter(group=>group.candidateUniqueAssetCount===null).length,
    installationQuantity: null, physicalIdentityConfirmed: false, automaticPromotionAllowed: false,
    instruction: "Native CAD reference quantities remain unchanged. candidateUniqueAssetCount groups exact declared asset IDs within a drawing/layout; it is a review candidate, not approved installed quantity. Do not add line counts sharing identity groups or merge layouts. Reused local IDs, floor/view scope, visibility and nested/array placements still require review. groups/members may be samples; query source inserts for complete attribute evidence."}};
}
