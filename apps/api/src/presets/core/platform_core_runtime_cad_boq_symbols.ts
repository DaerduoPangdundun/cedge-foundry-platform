import {createHash} from "node:crypto";
import {CAD_BOQ_SCOPE_SEMANTICS} from "../../core/runtime/cad/cad_boq_scope_semantics.js";
import {readCadBoqSourceRows, type CadBoqPage} from "./platform_core_runtime_cad_boq.js";
import {CAD_ASSET_IDENTITY_POLICY, reconcileCadAssetIdentities, type CadInsertSnapshot} from "./platform_core_runtime_cad_asset_identities.js";
import {cadElectricalReferenceRole} from "../../platform/electrical-design/electrical_review.js";
import {nativeSummaryVisibility} from "../../platform/cad/quantities/native_quantity_visibility.js";

type Row = Record<string, unknown>;
type FetchPage = (offset: number, snapshot?: string) => Promise<CadBoqPage>;
type ExpansionAssessment = {
  status: "unknown" | "complete" | "incomplete";
  quantityExpansionComplete: boolean | null;
  reasons: string[];
};
const schema = "cad-boq-symbol-reference-candidates-v1";
const blockedExpansionCounts = [
  "unmatchedDefinitionInstanceCount", "nestedInsertUnmatchedReferenceCount", "nestedInsertCycleCount",
  "nestedInsertDepthTruncatedCount", "definitionInstancesTruncated", "unsupportedAnisotropicLengthEntityCount"
] as const;
const blockedExpansionFlags = ["insertReferenceBudgetExhausted", "sourcePrimitiveBudgetExhausted", "primitiveBudgetExhausted"] as const;

function text(row: Row, key: string): string {
  if (typeof row[key] !== "string" || !(row[key] as string).trim()) throw new Error(`Missing CAD symbol ${key}`);
  return row[key] as string;
}
function count(row: Row, key: string): number {
  const raw = row[key];
  if ((typeof raw !== "number" && typeof raw !== "string") || String(raw).trim() === "")
    throw new Error(`Unknown CAD symbol ${key}`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid CAD symbol ${key}`);
  return value;
}
function boolean(row: Row, key: string): boolean {
  if (row[key] === true || row[key] === "true") return true;
  if (row[key] === false || row[key] === "false") return false;
  throw new Error(`Unknown CAD symbol ${key}`);
}
function boundDrawing(row: Row, sha: string) {
  if (row.drawingSourceSha256 !== sha || row.drawingId !== `cad-drawing:${sha.slice(0, 32)}`)
    throw new Error("Mixed CAD symbol drawing evidence");
}

/** Completeness refers to native definition traversal, never visibility or installation scope. */
function assessExpansion(rows: Row[] | undefined, sha: string): ExpansionAssessment {
  if (!rows?.length) return {status: "unknown", quantityExpansionComplete: null, reasons: ["quantity_coverage_not_available"]};
  if (rows.length !== 1) throw new Error("Expected one CAD quantity coverage row per drawing");
  const row = rows[0]!;
  boundDrawing(row, sha);
  boundDrawing(JSON.parse(text(row, "evidenceJson")) as Row, sha);
  const complete = boolean(row, "quantityExpansionComplete");
  const status = text(row, "quantityExpansionStatus");
  const reasons = new Set<string>();
  for (const key of blockedExpansionCounts) if (count(row, key) !== 0) reasons.add(key);
  for (const key of blockedExpansionFlags) if (boolean(row, key)) reasons.add(key);
  const rawReasons: unknown = JSON.parse(text(row, "quantityIncompleteReasonsJson"));
  if (!Array.isArray(rawReasons) || rawReasons.some(reason => typeof reason !== "string" || !reason.trim())
    || rawReasons.length !== count(row, "quantityIncompleteReasonCount"))
    throw new Error("Inconsistent CAD quantity coverage reasons");
  for (const reason of rawReasons as string[]) reasons.add(reason);
  if (!boolean(row, "nestedInsertExpansionApplied")) reasons.add("nested_insert_expansion_not_applied");
  if (boolean(row, "blockDefinitionTemplatesDirectlyCounted")) reasons.add("block_definition_templates_directly_counted");
  if (!complete || status !== "complete") reasons.add(`native_expansion_${status}`);
  // A contradictory native complete flag cannot establish completeness.
  return {status: reasons.size ? "incomplete" : "complete", quantityExpansionComplete: reasons.size === 0,
    reasons: [...reasons].sort()};
}

/** Read all summary rows before selecting INSERT/count; optional coverage has an independent native snapshot. */
export async function readCadBoqSymbolCandidates(fetch: FetchPage, fetchCoverage?: FetchPage, fetchInserts?: FetchPage) {
  const [summary, coverage, inserts] = await Promise.all([
    readCadBoqSourceRows(fetch, {rowSourceBinding: "drawingSourceSha256"}),
    fetchCoverage ? readCadBoqSourceRows(fetchCoverage, {rowSourceBinding: "drawingSourceSha256"}) : undefined,
    fetchInserts ? readCadBoqSourceRows(fetchInserts, {rowSourceBinding: "drawingId"}) : undefined
  ]);
  if (coverage && coverage.sourceSha256 !== summary.sourceSha256)
    throw new Error("CAD symbol summary and coverage do not share the same source SHA256");
  if (inserts && inserts.sourceSha256 !== summary.sourceSha256)
    throw new Error("CAD symbol summary and inserts do not share the same source SHA256");
  return aggregateCadBoqSymbols(summary.rows, summary.snapshotId, summary.sourceSha256,
    coverage ? {rows: coverage.rows, snapshotId: coverage.snapshotId} : undefined,
    inserts ? {rows: inserts.rows, snapshotId: inserts.snapshotId} : undefined);
}

export function aggregateCadBoqSymbols(
  rows: Row[], sourceSnapshotId: string, sourceSha256: string,
  coverage?: {rows: Row[]; snapshotId: string}, inserts?: CadInsertSnapshot
) {
  if (!sourceSnapshotId || !/^[a-f0-9]{64}$/.test(sourceSha256)) throw new Error("Invalid CAD symbol source identity");
  if (coverage && !coverage.snapshotId) throw new Error("Missing CAD symbol coverage snapshot");
  const coverageSnapshotId = coverage?.snapshotId ?? null;
  const snapshotId = "cad-boq-symbols:" + createHash("sha256")
    .update(JSON.stringify([schema, CAD_ASSET_IDENTITY_POLICY, sourceSha256, sourceSnapshotId, coverageSnapshotId, inserts?.snapshotId??null])).digest("hex");
  const nativeExpansionAssessment = assessExpansion(coverage?.rows, sourceSha256);
  const identities = new Set<string>(), groups = new Set<string>();
  const lines = [];
  const blocked: Array<{sourceSummaryId: string; definitionName: string; containerType: string; containerName: string; quantityScope: string;
    sourceLayer: string; reason: string; nativeReferenceCount: number; candidateQuantity: null; approvedQuantity: null}> = [];
  let candidateSourceRowsRead = 0;
  for (const row of rows) {
    boundDrawing(row, sourceSha256);
    const sourceSummaryId = text(row, "summaryId");
    if (identities.has(sourceSummaryId)) throw new Error("Duplicate CAD symbol summary identity");
    identities.add(sourceSummaryId);
    if (text(row, "entityType") !== "INSERT" || text(row, "metricKind") !== "count") continue;
    candidateSourceRowsRead++;
    const containerType = text(row, "containerType"), containerName = text(row, "containerName");
    const sourceLayer = text(row, "layer"), quantityScope = text(row, "quantityScope"), calculation = text(row, "calculation");
    const definitionName = typeof row.definitionName === "string" ? row.definitionName : "";
    const visibility=nativeSummaryVisibility(row,sourceSha256);
    const inventory=visibility?{...row,sourceValue:visibility.allSource.sourceValue,normalizedValue:visibility.allSource.normalizedValue}:row;
    const nativeReferenceCount = count(inventory, "sourceValue"), sourceRecordCount = count(row, "itemCount");
    const sourceVisibleReferenceCount=visibility?.sourceVisible?count({value:visibility.sourceVisible.normalizedValue},"value"):null;
    const evidenceCount = count(row, "evidenceCount"), evidenceTruncated = boolean(row, "evidenceTruncated");
    // An unevaluated native primary is blank. Its complete count inventory remains in allSource.
    const normalizedUnit = visibility?.status==="not_evaluated"?"count":text(row, "normalizedUnit"), sourceUnitCode = count(row, "sourceUnitCode");
    if (normalizedUnit !== "count" || count(inventory, "normalizedValue") !== nativeReferenceCount
      || evidenceCount !== sourceRecordCount || sourceRecordCount < 1 || nativeReferenceCount < sourceRecordCount
      || (calculation === "symbol_candidate_count" && nativeReferenceCount !== sourceRecordCount))
      throw new Error("Inconsistent CAD symbol native reference count");
    const evidence: unknown = JSON.parse(text(row, "evidenceEntityIdsJson"));
    if (!Array.isArray(evidence) || evidence.some(id => typeof id !== "string" || !id.trim())
      || new Set(evidence).size !== evidence.length || evidence.length > evidenceCount
      || evidenceTruncated !== (evidence.length < evidenceCount))
      throw new Error("Inconsistent CAD symbol member evidence");
    const evidenceEntityIds = evidence as string[];
    const key = JSON.stringify([containerType, containerName, sourceLayer, definitionName, quantityScope,
      "count", sourceUnitCode, normalizedUnit, calculation]);
    if (groups.has(key)) throw new Error("Duplicate CAD symbol native summary group");
    groups.add(key);
    const reason = !definitionName.trim() ? "missing_block_definition_name"
      : containerType !== "layout" ? "block_definition_template_not_placed"
      : quantityScope !== "placed_entity" && quantityScope !== "nested_insert_instance" ? "unsupported_reference_scope"
      : quantityScope === "nested_insert_instance" && calculation !== "nested_insert_instance_count" ? "unsupported_nested_reference_calculation"
      : quantityScope === "placed_entity" && !["symbol_candidate_count", "insert_array_item_count"].includes(calculation)
        ? "unsupported_placed_reference_calculation" : null;
    if (reason) {
      blocked.push({sourceSummaryId, definitionName, containerType, containerName, quantityScope, sourceLayer, reason,
        nativeReferenceCount, candidateQuantity: null, approvedQuantity: null});
      continue;
    }
    const primitiveQuery = {operation: "query_evidence" as const, table: "quantity_primitives" as const,
      drawingId: `cad-drawing:${sourceSha256.slice(0, 32)}`,
      entityType: "INSERT", metricKind: "count", containerType, containerName, layer: sourceLayer, definitionName, quantityScope,
      calculation, sourceUnitCode: String(sourceUnitCode), normalizedUnit};
    lines.push({
      lineId: "boq-symbol:" + createHash("sha256").update(snapshotId + ":" + sourceSummaryId).digest("hex").slice(0, 24),
      sourceSummaryId, definitionName, specification: definitionName, classificationAuthority: "native_block_name_only",
      electricalEvidenceRole: cadElectricalReferenceRole(definitionName), procurementEligible: false,
      componentClassificationConfirmed: false, containerType, containerName, sourceLayer, quantityScope, calculation,
      unit: "cad_reference_count", candidateQuantity: visibility?sourceVisibleReferenceCount:nativeReferenceCount, nativeReferenceCount, sourceRecordCount,
      ...(visibility?{quantityValueBasis:"source_visible",sourceVisibleReferenceCount,sourceEntityVisibilityEvaluated:visibility.status!=="not_evaluated",
        sourceVisibilityEvaluationScope:"inherited_entity_flags_only",drawingSourceSha256:sourceSha256,methodVersion:row.methodVersion,
        metricKind:"count",normalizedUnit:row.normalizedUnit,sourceUnitCode,sourceValue:row.sourceValue,normalizedValue:row.normalizedValue,evidenceJson:row.evidenceJson}:{}),
      quantityStatus: "candidate_review_required", approvedQuantity: null, installationQuantity: null,
      approvedQuantityDisplay: "未确认", installationScopeConfirmed: false, visibilityEvaluated: false,
      visibleReferenceCount: null, crossViewDeduplicationApplied: false, crossScopeQuantitiesAdditive: false,
      nativeExpansionStatus: nativeExpansionAssessment.status,
      quantityLimitations: ["cad_reference_count_not_installation_quantity", "component_classification_unreviewed",
        "visibility_and_clipping_not_evaluated", "view_and_parent_child_duplicates_not_resolved",
        ...(nativeExpansionAssessment.status === "complete" ? [] : ["native_expansion_completeness_not_established", ...nativeExpansionAssessment.reasons])],
      evidenceEntityIds, evidenceCount, evidenceTruncated, returnedEvidenceCount: evidenceEntityIds.length,
      completeMemberEvidenceProvided: !evidenceTruncated, primitiveQuery,
      evidenceInstruction: "Native counts include array multiplicity; sourceRecordCount and member IDs count quantity records, not array cells. Read every matching quantity_primitives page using primitiveQuery; copy quantityId/entityId and sourceInstanceEntityId. A nested handle identifies a definition record, not a unique placement. Truncated member IDs do not truncate the native summary count."
    });
  }
  const reconciliation = reconcileCadAssetIdentities(lines, sourceSha256, inserts);
  const reconciledLines = lines.map(line=>({...line, assetIdentity: reconciliation.lineAssessments.get(line.sourceSummaryId)!}));
  const scopes = new Map<string, {containerType: string; containerName: string; quantityScope: string;
    lineCount: number; nativeReferenceSubtotal: number; blockedLineCount: number}>();
  for (const [entries, accepted] of [[lines, true], [blocked, false]] as const) for (const row of entries) {
    const key = JSON.stringify([row.containerType, row.containerName, row.quantityScope]);
    let group = scopes.get(key);
    if (!group) {
      group = {containerType: row.containerType, containerName: row.containerName, quantityScope: row.quantityScope,
        lineCount: 0, nativeReferenceSubtotal: 0, blockedLineCount: 0};
      scopes.set(key, group);
    }
    if (accepted) {
      const next = group.nativeReferenceSubtotal + row.nativeReferenceCount;
      if (!Number.isSafeInteger(next)) throw new Error("CAD symbol reference subtotal overflow");
      group.nativeReferenceSubtotal = next; group.lineCount++;
    } else group.blockedLineCount++;
  }
  const scopeSummaries = [...scopes.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([, group]) => ({
    ...group, unit: "cad_reference_count", subtotalCoverage: "accepted_summary_rows_only",
    installationQuantity: null, visibleReferenceCount: null, visibilityEvaluated: false,
    crossScopeQuantitiesAdditive: false, physicalHierarchyDepthEstablished: false,
    nativeExpansionStatus: nativeExpansionAssessment.status,
    quantityMeaning: "CAD reference inventory subtotal only. Nested scope may contain multiple hierarchy depths; it is not unique components or installed quantity."
  }));
  return {schema, sourceTable: "takeoff_summary" as const, snapshotId, sourceSnapshotId, coverageSnapshotId, sourceSha256,
    sourceRowsRead: rows.length, candidateSourceRowsRead, selectedSourceRowCount: candidateSourceRowsRead,
    sourceTableReadComplete: true, lines: reconciledLines, blocked, scopeSummaries,
    assetIdentityReconciliation: reconciliation.summary,
    nativeExpansionAssessment, approvedQuantity: null, installationQuantity: null, drawingBoqComplete: false,
    automaticPromotionAllowed: false, visibilityEvaluated: false, crossScopeQuantitiesAdditive: false,
    scopeSemantics: CAD_BOQ_SCOPE_SEMANTICS,
    coverage: "Complete INSERT/count selection from the native takeoff summary. Counts describe CAD references, including native array multiplicity. Placed and nested references, layouts and layers remain separate. Native expansion completeness does not establish visible or installed items.",
    instruction: "For explicit asset-ID-backed device estimates, report assetIdentity.candidateUniqueAssetCount separately from nativeReferenceCount and state its review scope. Null identity counts mean unresolved, not zero. Consult assetIdentityReconciliation for exact source witnesses and conflicts; CAD reference counts do not become installed quantities. Present rows in returned source order; do not claim they are sorted by block name. Names and layers identify source records, not component type, discipline, physical region or parent-child membership. Cross-scope counts cannot be added until physical identities are resolved; a layer difference alone does not establish overlap or non-overlap. Do not merge Model and Paper layouts. Use each line's primitiveQuery for complete member evidence. Missing coverage is unknown; incomplete expansion can omit references. Clipping, visibility, physical deduplication and installation scope remain unreviewed. " + CAD_BOQ_SCOPE_SEMANTICS.referenceScope + " " + CAD_BOQ_SCOPE_SEMANTICS.emptyFamily
  };
}
