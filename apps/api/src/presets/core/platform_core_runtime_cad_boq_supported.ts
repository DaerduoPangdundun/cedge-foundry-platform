import {createHash} from "node:crypto";
import {CAD_BOQ_SCOPE_SEMANTICS} from "../../core/runtime/cad/cad_boq_scope_semantics.js";
import {readCadBoqCandidates,type CadBoqPage} from "./platform_core_runtime_cad_boq.js";
import {readCadBoqComponentCandidates} from "./platform_core_runtime_cad_boq_components.js";
import {readCadBoqSymbolCandidates} from "./platform_core_runtime_cad_boq_symbols.js";

export type CadBoqCandidateFamily="spec_segments"|"radial_geometry_candidates"|"takeoff_summary";

/** Reads each supported family completely; joins checklists without mixing their quantity units. */
export async function readCadBoqSupportedCandidates(
 fetch:(family:CadBoqCandidateFamily,offset:number,snapshot?:string)=>Promise<CadBoqPage>,
 options:{label?:string;expectedSnapshotId?:string;fetchQuantityCoverage?:(offset:number,snapshot?:string)=>Promise<CadBoqPage>;
  fetchInserts?:(offset:number,snapshot?:string)=>Promise<CadBoqPage>}={}
){
 const [segments,components,symbols]=await Promise.all([
  readCadBoqCandidates((offset,snapshot)=>fetch("spec_segments",offset,snapshot)),
  readCadBoqComponentCandidates((offset,snapshot)=>fetch("radial_geometry_candidates",offset,snapshot),options.label),
  readCadBoqSymbolCandidates((offset,snapshot)=>fetch("takeoff_summary",offset,snapshot),options.fetchQuantityCoverage,options.fetchInserts)
 ]);
 if(!segments.sourceSha256||segments.sourceSha256!==components.sourceSha256||segments.sourceSha256!==symbols.sourceSha256)
  throw new Error("CAD BoQ supported families do not share the same source SHA256");
 const sourceSha256=segments.sourceSha256;
 const sourceTables:CadBoqCandidateFamily[]=["spec_segments","radial_geometry_candidates","takeoff_summary"];
 const familySummaries=[segments,components,symbols].map(family=>({
  sourceTable:family.sourceTable,snapshotId:family.snapshotId,sourceSha256:family.sourceSha256,
  sourceRowsRead:family.sourceRowsRead,sourceTableReadComplete:family.sourceTableReadComplete,
  sourceTableStatus:family.sourceRowsRead===0?"empty":"nonempty",
  candidateFamilyStatus:(family.sourceTable==="takeoff_summary"?symbols.selectedSourceRowCount:family.sourceRowsRead)===0?"empty":"nonempty",
  ...((family.sourceTable==="takeoff_summary"?symbols.selectedSourceRowCount:family.sourceRowsRead)===0?{emptyResultMeaning:"no_candidates_in_this_family"}:{}),
  lineCount:family.lines.length,blockedCount:family.blocked.length,
  ...(family.sourceTable==="spec_segments"?{
   quantityInterpretation:segments.quantityInterpretation,
   blockedScope:segments.blockedScope
  }:{}),
  ...(family.sourceTable==="radial_geometry_candidates"?{
   assignedSourceCandidateCount:components.assignedSourceCandidateCount,
   unassignedSourceCandidateCount:components.unassignedSourceCandidateCount,
   candidateGroupSubtotal:components.candidateGroupSubtotal
  }:{}),
  ...(family.sourceTable==="takeoff_summary"?{
   selection:{entityType:"INSERT",metricKind:"count"},
   selectedSourceRowCount:symbols.selectedSourceRowCount,
   scopeSummaries:symbols.scopeSummaries,
   nativeExpansionAssessment:symbols.nativeExpansionAssessment,
   assetIdentityReconciliation:symbols.assetIdentityReconciliation,
   crossScopeQuantitiesAdditive:false,visibilityEvaluated:false
  }:{}),
  approvedQuantity:null,drawingQuantityEstablished:false
 }));
 const schema="cad-boq-supported-candidates-v2";
 const snapshotId="cad-boq-supported:"+createHash("sha256").update(JSON.stringify([
  schema,sourceSha256,familySummaries.map(family=>[family.sourceTable,family.snapshotId]),options.label?.trim()??null
 ])).digest("hex");
 if(options.expectedSnapshotId!==undefined&&options.expectedSnapshotId!==snapshotId)
  throw new Error("CAD BoQ supported-family snapshot changed; restart both offsets at zero without expectedSnapshotId");
 const lines=[...segments.lines.map(line=>({...line,sourceTable:"spec_segments" as const})),
  ...components.lines.map(line=>({...line,sourceTable:"radial_geometry_candidates" as const})),
  ...symbols.lines.map(line=>({...line,sourceTable:"takeoff_summary" as const}))];
 const blocked=[...segments.blocked.map(entry=>({...entry,sourceTable:"spec_segments" as const})),
  ...components.blocked.map(entry=>({...entry,sourceTable:"radial_geometry_candidates" as const})),
  ...symbols.blocked.map(entry=>({...entry,sourceTable:"takeoff_summary" as const}))];
 return {schema,snapshotId,sourceSha256,sourceTables,familySummaries,
  sourceRowsRead:segments.sourceRowsRead+components.sourceRowsRead+symbols.sourceRowsRead,sourceTableReadComplete:true,
  selectedSourceRowCount:segments.sourceRowsRead+components.sourceRowsRead+symbols.selectedSourceRowCount,
  lines,blocked,approvedQuantity:null,drawingBoqComplete:false,automaticPromotionAllowed:false,
  scopeSemantics:CAD_BOQ_SCOPE_SEMANTICS,
  coverage:"Complete current supported candidate families, not complete drawing BoQ. sourceRowsRead is the sum of family evidence rows, not a deduplicated physical component count; family rows may overlap in source geometry. Never add candidateQuantity values with different units. "+CAD_BOQ_SCOPE_SEMANTICS.emptyFamily,
  instruction:"All three supported native source families were read by the tool. For block-reference questions select candidateSource=takeoff_summary; for a named block use query_evidence on takeoff_summary with definitionName, then its primitiveQuery if full member review is requested. For summaries or first N entries use familySummaries/scopeSummaries and the requested subset; do not page unrelated blocked entries. For a full checklist continue both lists with the top-level page or blockedPage snapshotId. Parent and nested references are separate non-additive CAD scopes, not installed items. Entry sourceTable and segmentIds/sourceCandidateIds/sourceSummaryId locate its evidence. Blocked entries and approved quantities remain unresolved. Cross-family component ownership and deduplication are not established. "+CAD_BOQ_SCOPE_SEMANTICS.referenceScope
 };
}
