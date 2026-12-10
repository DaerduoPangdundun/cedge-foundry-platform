import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {cadHatchReasonKey} from "#shared/agents";
import {CAD_HATCH_SITUATION_MAX_BYTES} from "./cad_hatch_situation_observation.js";
import type {CadJobCheckpoint} from "./cad_job_model.js";
import {isCadQuantityResultMediaType} from "./cad_quantity_export_contract.js";
import {cadQuantityLedgerInventorySchema} from "./cad_quantity_inventory.js";
import {CAD_HVAC_TAKEOFF_TABLE,cadHvacTakeoffSchema,type CadHvacTakeoff} from "./quantities/cad_hvac_takeoff.js";
import {readCadHvacMaterialPayload} from "./cad_hvac_snapshot_payload.js";

export const CAD_INVENTORY_COVERAGE_TABLE = "quantity_coverage";
export const CAD_INVENTORY_SITUATION_APPLICATION = "platform.cad.inventory-review";
export const CAD_INVENTORY_SITUATION_SUBJECT = "platform.cad.inventory-review.v1";
const expectedScope = "placed_entities_and_recursively_nested_insert_definition_geometry";
const countFields = [
  "placedEntityCount", "directQuantityPrimitiveCount", "insertInstanceCount",
  "matchedDefinitionInstanceCount", "unmatchedDefinitionInstanceCount",
  "expandedDefinitionEntityCount", "expandedQuantityPrimitiveCount", "expandedLengthPrimitiveCount", "expandedAreaPrimitiveCount",
  "nestedInsertReferenceCount", "nestedInsertUnmatchedReferenceCount", "nestedInsertCycleCount",
  "nestedInsertDepthTruncatedCount", "sourceHatchFailureCount",
] as const;
const invalid = () => Error("Invalid CAD inventory coverage evidence");
const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const inventoryCaseKey=(source:CadJobCheckpoint["source"])=>hash(JSON.stringify([
  CAD_INVENTORY_SITUATION_SUBJECT,source.organizationId,source.spaceId,source.projectId,source.resourceId,source.fileId,
]));
const unresolvedPhysicalInventory=["physical_object_identity","label_specification_and_model_assignment","installation_and_procurement_quantities"];
const record = (value: unknown): value is Record<string,unknown> => !!value && typeof value === "object" && !Array.isArray(value);
function count(value: unknown): number {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,14})$/u.test(value)) throw invalid();
  return Number(value);
}
function array(value: unknown, byteLimit: number, countLimit: number): unknown[] {
  if (typeof value !== "string" || Buffer.byteLength(value) > byteLimit) throw invalid();
  const parsed:unknown = JSON.parse(value);
  if (!Array.isArray(parsed) || parsed.length > countLimit) throw invalid();
  return parsed;
}

/** This is unfiltered geometric coverage, not a full list of classified materials or physical objects. */
export function projectCadInventorySituation(
  job: Pick<CadJobCheckpoint,"organizationId"|"spaceId"|"projectId"|"resourceId"|"source"|"action"|"table"|"status"|"phase"|"result">,
  bytes: Uint8Array,
) {
  const source = job.source;
  if (job.action !== "table_snapshot" || (job.table !== CAD_INVENTORY_COVERAGE_TABLE && job.table !== CAD_HVAC_TAKEOFF_TABLE) ||
      !(job.status==="completed"&&job.phase==="terminal"||job.status==="reviewing"&&job.phase==="reviewing"&&job.table===CAD_HVAC_TAKEOFF_TABLE) || job.result?.mediaType !== "application/json" ||
      bytes.byteLength > CAD_HATCH_SITUATION_MAX_BYTES || job.result.sizeBytes !== bytes.byteLength || job.result.sha256 !== hash(bytes) ||
      !/^[a-f0-9]{64}$/u.test(source.sourceSha256) ||
      source.organizationId !== job.organizationId || source.spaceId !== job.spaceId ||
      source.projectId !== job.projectId || source.resourceId !== job.resourceId || source.resourceType !== "upload-files") throw invalid();
  const snapshot:unknown = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  if (!record(snapshot) || snapshot.kind !== "cad_job_evidence" || snapshot.table !== job.table ||
      !isDeepStrictEqual(snapshot.source,source) || snapshot.complete !== true ||
      snapshot.candidateOnly !== true || snapshot.quantityEligible !== false ||
      typeof snapshot.snapshotId !== "string" || !snapshot.snapshotId || snapshot.snapshotId.length > 512 ||
      !Array.isArray(snapshot.records)) throw invalid();
  let row:unknown,takeoff:CadHvacTakeoff|undefined;
  if(job.table===CAD_HVAC_TAKEOFF_TABLE){
    const [coverage,materials]=snapshot.records;
    if(snapshot.records.length!==2||!record(coverage)||!record(materials)||coverage.section!=="native_coverage"||
        materials.section!=="takeoff"||typeof coverage.payloadJson!=="string"||typeof materials.payloadJson!=="string")throw invalid();
    row=JSON.parse(coverage.payloadJson);
    takeoff=cadHvacTakeoffSchema.parse(readCadHvacMaterialPayload(materials.payloadJson));
    if(takeoff.sourceSha256!==source.sourceSha256||new Set(takeoff.rows.map(entry=>entry.id)).size!==takeoff.rows.length)throw invalid();
  }else{
    if(snapshot.records.length!==1)throw invalid();
    row=snapshot.records[0];
  }
  if (!record(row) || row.drawingId !== `cad-drawing:${source.sourceSha256.slice(0,32)}` ||
      row.drawingSourceSha256 !== source.sourceSha256 || row.scope !== expectedScope ||
      row.professionalClassificationApplied !== "false" ||
      row.sourceHatchFailureDiagnosticsScope !== "all_decoded_source_hatches" ||
      (row.quantityExpansionComplete !== "true" && row.quantityExpansionComplete !== "false") ||
      (row.sourceHatchFailureSamplesTruncated !== "true" && row.sourceHatchFailureSamplesTruncated !== "false")) throw invalid();
  const counts = Object.fromEntries(countFields.map(key=>[key,count(row[key])])) as Record<(typeof countFields)[number],number>;
  const reasons = array(row.quantityIncompleteReasonsJson,4096,32);
  if (!reasons.every((value):value is string=>typeof value === "string" && /^[a-z][a-z0-9_]{0,95}$/u.test(value)) ||
      new Set(reasons).size !== reasons.length || reasons.length !== count(row.quantityIncompleteReasonCount)) throw invalid();
  const complete = row.quantityExpansionComplete === "true";
  if (complete !== (reasons.length === 0) || row.quantityExpansionStatus !== (complete ? "complete" : "partial") ||
      (counts.sourceHatchFailureCount > 0 && complete)) throw invalid();
  const hatchSamples = array(row.sourceHatchFailureSamplesJson,32*1024,Math.min(16,counts.sourceHatchFailureCount));
  const sampleCounts = new Map<ReturnType<typeof cadHatchReasonKey>,number>();
  for (const sample of hatchSamples) {
    if (!record(sample) || typeof sample.reason !== "string") throw invalid();
    const reason = cadHatchReasonKey(sample.reason);
    sampleCounts.set(reason,(sampleCounts.get(reason) ?? 0)+1);
  }
  const caseKey = inventoryCaseKey(source);
  const projection = {
    kind: "cad-inventory-situation-observation.v1" as const,
    caseKey, table: job.table, sourceSha256:source.sourceSha256, snapshotId:snapshot.snapshotId,
    nativeGeometryCoverage: complete ? "complete_within_native_scope" as const : "partial" as const,
    nativeGeometryScope: expectedScope, counts, unresolvedNativeReasons: reasons,
    hatchDiagnostics: {scope:"all_decoded_source_hatches" as const,
      samplesTruncated: row.sourceHatchFailureSamplesTruncated === "true",
      sampledReasons: [...sampleCounts].sort(([a],[b])=>a.localeCompare(b)).map(([reason,count])=>({reason,count}))},
    physicalInventoryStatus: "not_established" as const,
    unresolvedInventory: takeoff?.openItems??[...unresolvedPhysicalInventory],
    ...(takeoff?{takeoff}:{}),
    quantityEligible: false as const,
  };
  return {...projection,evidenceDigest:hash(JSON.stringify([projection,source.catalogSha256,source.unitPolicySha256,source.engine.provider,source.engine.revision]))};
}

/** A bounded index built during the hash-verified native ledger pass. Its digest binds the private evidence. */
export function projectCadQuantityLedgerSituation(job:CadJobCheckpoint){
  const {source,result}=job;
  if(job.action!=="quantity_export"||!(job.status==="completed"&&job.phase==="terminal"||job.status==="reviewing"&&job.phase==="reviewing")||
    !result||!isCadQuantityResultMediaType(result.mediaType))throw invalid();
  const ledger=cadQuantityLedgerInventorySchema.parse(job.quantityLedgerInventory);
  const snapshotId=`cad-quantity-ledger:${hash(JSON.stringify([job.jobId,result.sha256,source.sourceSha256]))}`;
  const projection={
    kind:"cad-quantity-ledger-situation-observation.v1" as const,
    caseKey:inventoryCaseKey(source),sourceSha256:source.sourceSha256,snapshotId,
    nativeGeometryCoverage:"partial" as const,nativeGeometryScope:"placed_model_measurement_rows" as const,
    ledger,unresolvedNativeReasons:["native_geometry_coverage_not_attached",...(ledger.unresolvedRows?["unverified_measurement_rows"]:[])],
    physicalInventoryStatus:"not_established" as const,unresolvedInventory:[...unresolvedPhysicalInventory],
    quantityEligible:false as const,takeoff:undefined,
  };
  return {...projection,evidenceDigest:hash(JSON.stringify([projection,result.sha256,source.catalogSha256,source.unitPolicySha256,source.engine]))};
}
export type CadInventorySituationObservation=ReturnType<typeof projectCadInventorySituation>|ReturnType<typeof projectCadQuantityLedgerSituation>;
