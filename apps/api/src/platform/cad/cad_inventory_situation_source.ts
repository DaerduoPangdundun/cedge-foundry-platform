import type {AgentGoalScope} from "#shared/agents";
import type {PlatformAgentOperationContext} from "../agents/platform_agent_contract.js";
import type {SituationEvidenceSource} from "../agent-supervision/platform_agent_supervision.js";
import type {PlatformCadService} from "./cad_contract.js";
import {CAD_INVENTORY_SITUATION_APPLICATION,CAD_INVENTORY_SITUATION_SUBJECT} from "./cad_inventory_situation_observation.js";
import {cadHvacRoofRouteSummary} from "./quantities/cad_hvac_roof_common_route.js";
import {cadHvacDuctInsulationSummary} from "./quantities/cad_hvac_duct_materials.js";
import {reviewCadDuctSupplement} from "./quantities/cad_hvac_duct_review.js";
import {cadHvacDrawingPositions,cadHvacPipeSummary} from "./quantities/cad_hvac_takeoff.js";
import {CAD_TAKEOFF_INVESTIGATION_TASK} from "./cad_takeoff_situation_review.js";
import {cadHvacReviewPriorities} from "./cad_takeoff_component_review.js";
import {cadHvacEnglishPlanSummary} from "./quantities/cad_hvac_english_plan.js";
import {summarizeCadHvacEnglishPipes} from "./quantities/cad_hvac_english_pipes.js";

export {CAD_INVENTORY_SITUATION_APPLICATION,CAD_INVENTORY_SITUATION_SUBJECT};
const JOB_ID = /^[a-f0-9]{64}$/u;

function situationEvidence(evidence:Awaited<ReturnType<NonNullable<PlatformCadService["readInventorySituation"]>>>) {
  const {takeoff,automaticTakeoffReview,...coverage}=evidence;
  if(!takeoff)return coverage;
  // Goal reviews bounded coverage and the settlement gates. The exact snapshot
  // retains the rows for authorized delivery without conditioning on model output.
  const rowsByFamily:Record<string,number>={};
  const drawingLengths=[];
  const layerCandidates=[];
  let rowsWithDrawingQuantity=0;
  for(const {family,id,quantity,basis,specification,unit} of takeoff.rows){
    rowsByFamily[family]=(rowsByFamily[family]??0)+1;
    if(quantity!==null)rowsWithDrawingQuantity++;
    if(basis==="visible_drawing_length"||basis==="source_pipe_route_length")drawingLengths.push({id,meters:quantity});
    if(basis==="source_layer_candidate")layerCandidates.push({family,layer:specification,quantity,unit});
  }
  const {ductSurface,ductFittings}=takeoff,ductInsulationScenario=cadHvacDuctInsulationSummary(takeoff);
  const drawingPositions=cadHvacDrawingPositions(takeoff),roofRoute=cadHvacRoofRouteSummary(takeoff);
  const pipeTotals=cadHvacPipeSummary(takeoff);
  // Per-interval material derivations and repeated-floor inputs stay in the pinned workbook.
  // Give the investigator the chief tracing and selection figures in one read.
  const pipes=pipeTotals&&{

    refrigerant:pipeTotals.refrigerant&&{drawingMeters:pipeTotals.refrigerant.drawingMeters,directMeters:pipeTotals.refrigerant.directMeters,
      inferredMeters:pipeTotals.refrigerant.inferredMeters,unassignedMeters:pipeTotals.refrigerant.unassignedMeters},
    condensate:pipeTotals.condensate,sizingRuleCount:pipeTotals.sizingRuleCount,
    terminals:pipeTotals.terminals,conditionalFeed:pipeTotals.conditionalFeed,branches:pipeTotals.branches,
    ...(pipeTotals.openCapacity?{openCapacity:{inletCount:pipeTotals.openCapacity.inletCount,inletMeters:pipeTotals.openCapacity.inletMeters,
      exposedPorts:pipeTotals.openCapacity.exposedPorts,metersByRow:Object.fromEntries(pipeTotals.openCapacity.contributions.map(r=>[r.id,r.meters]))}}:{}),
    ...(pipeTotals.measuredLinks?{measuredLinks:{count:pipeTotals.measuredLinks.count,routeMeters:pipeTotals.measuredLinks.routeMeters}}:{}),
    ...(pipeTotals.terminalMaterials?{terminalMaterials:{partialCount:pipeTotals.terminalMaterials.partialCount,
      partialMeters:pipeTotals.terminalMaterials.partialMeters,modelTableInsulation:pipeTotals.terminalMaterials.modelTableInsulation}}:{}),
  };
  const componentReview=cadHvacReviewPriorities(takeoff).map(({examples,...issue})=>({...issue,examples:examples.slice(0,1)}));
  const ductSurfaceSummary=ductSurface?{segmentCount:ductSurface.segments.length,lengthMeters:ductSurface.lengthMeters,
    areaSquareMeters:ductSurface.areaSquareMeters,unmatchedCenterlineLengthMeters:ductSurface.unmatchedCenterlineLengthMeters}:undefined;
  const ductFittingsSummary=ductFittings?{pieceCount:ductFittings.pieces.length,lengthMeters:ductFittings.lengthMeters,areaSquareMeters:ductFittings.areaSquareMeters,
    unmatchedCenterlineLengthMeters:ductFittings.unmatchedCenterlineLengthMeters}:undefined;
  const ductSupplement=automaticTakeoffReview?reviewCadDuctSupplement(takeoff):undefined;
  // Keep the complete centerline keys when they fit. The workbook holds the full boundary proof.
  const witnesses=new Map<string,Array<readonly string[]>>(),boundaryExamples=new Map();let witnessBytes=0,witnessCount=0;
  for(const piece of (ductSupplement?ductFittings?.pieces:undefined)??[]){
    const {kind,widthsMm,heightMm,centerlineHandles,wallHandles,openingHandles,adjacentHandles,lengthMeters,areaSquareMeters}=piece;
    witnessBytes+=Buffer.byteLength(JSON.stringify(centerlineHandles),"utf8")+1;
    if(witnessBytes>8_000)break;
    const group=witnesses.get(kind)??[];group.push(centerlineHandles);witnesses.set(kind,group);witnessCount++;
    if(!boundaryExamples.has(kind))boundaryExamples.set(kind,{kind,centerlineHandles,widthsMm,heightMm,wallHandles,openingHandles,adjacentHandles,
      meters:Number(lengthMeters.toFixed(6)),squareMeters:Number(areaSquareMeters.toFixed(6))});
  }
  // The governed case already carries the receipt digest and every unresolved inventory item.
  const {sourceSha256,snapshotId,nativeGeometryCoverage,physicalInventoryStatus,reviewSource,quantityEligible}=coverage;
  // The complete expansion counters are in the pinned native observation. Give the worker the
  // drawing-level counts and failures relevant to checking this material inventory.
  const counts="counts" in coverage?{
    placedEntityCount:coverage.counts.placedEntityCount,directQuantityPrimitiveCount:coverage.counts.directQuantityPrimitiveCount,
    sourceHatchFailureCount:coverage.counts.sourceHatchFailureCount,
  }:undefined;
  const hatch="hatchDiagnostics" in coverage?coverage.hatchDiagnostics:undefined;
  return {sourceSha256,snapshotId,nativeGeometryCoverage,physicalInventoryStatus,reviewSource,quantityEligible,
    ...(counts?{counts}:{}),...(hatch?{hatchDiagnostics:{sampledReasons:hatch.sampledReasons,...(hatch.samplesTruncated?{samplesTruncated:true}:{})}}:{}),
    takeoff:{layout:takeoff.layout,checks:takeoff.checks,settlement:takeoff.settlement,
    rowCount:takeoff.rows.length,rowsWithDrawingQuantity,...(!pipes||layerCandidates.length?{rowsByFamily}:{}),drawingLengths,
    ...(drawingPositions?{drawingPositions}:{}),
    ...(pipes?{pipes}:{}),
    ...(takeoff.sheetScope?{referenceSheetAdoption:{status:"unconfirmed",
      sheets:takeoff.sheetScope.referenceSheets.map(s=>s.project.value+" "+s.number.value),
      affectedRows:takeoff.rows.filter(r=>r.referenceSheetFrames).length}}:{}),

    ...(componentReview.length?{componentReview}:{}),...(layerCandidates.length?{layerCandidates,openItems:takeoff.openItems}:{}),
    ...(takeoff.englishPlan?{englishPlan:cadHvacEnglishPlanSummary(takeoff.englishPlan),openItems:takeoff.openItems}:{}),
    ...(takeoff.englishPipes?{englishPipes:summarizeCadHvacEnglishPipes(takeoff.englishPipes),openItems:takeoff.openItems}:{}),
    ...(takeoff.floorScenario?{floorScenario:{frameCount:takeoff.floorScenario.views.length,floorCount:takeoff.floorScenario.floorCount,basis:takeoff.floorScenario.basis}}:{}),
    ...(roofRoute?{roofRoute:{commonOutsideMeters:roofRoute.commonOutsideMeters,matchedRims:roofRoute.matchedRims,endsOpen:roofRoute.endsOpen,
      sharedRouteScenario:{systems:roofRoute.sharedRouteScenario.systems,bySize:roofRoute.sharedRouteScenario.bySize.map(({mm,meters})=>({mm,meters}))}}}:{}),
    ...(ductInsulationScenario?{ductInsulationScenario:{basis:ductInsulationScenario.basis,note:ductInsulationScenario.note,thicknessMm:ductInsulationScenario.thicknessMm,
      drawing:{pieces:ductInsulationScenario.drawing.pieces,netCubicMeters:ductInsulationScenario.drawing.netCubicMeters}}}:{}),
    ...(ductSurfaceSummary?{ductSurface:ductSurfaceSummary}:{}),...(ductFittingsSummary?{ductFittings:ductFittingsSummary}:{}),
    ...(ductSupplement?{ductSupplement:{...ductSupplement,centerlineUniqueness:{checked:ductSupplement.checkedCenterlineCount,duplicates:0},
      centerlinesByPieceKind:Object.fromEntries(witnesses),
      witnessesComplete:witnessCount===ductSupplement.pieceCount,boundaryExamples:[...boundaryExamples.values()]}}:{})}};
}

/** Adapts an existing primary-credential CAD job; it cannot start or retry CAD work. */
export function createCadInventorySituationSource(cad:()=>Pick<PlatformCadService,"readInventorySituation">|undefined):SituationEvidenceSource{
  async function read(scope:AgentGoalScope,context:PlatformAgentOperationContext,resourceId:string,jobId:string,signal?:AbortSignal){
    const service=cad(),access=context.objectAccess;
    if(!resourceId||!JOB_ID.test(jobId)||!service?.readInventorySituation||
        !access||access.organizationId!==scope.organizationId||access.spaceId!==scope.spaceId||
        access.projectId!==scope.projectId||access.principal?.id!==scope.actor)
      throw Error("CAD inventory situation source is unavailable");
    return service.readInventorySituation({actor:scope.actor,organizationId:scope.organizationId,spaceId:scope.spaceId,
      surface:"http",signal,access:{...access,resourceId,resourceType:"upload-files",scope:"project",mode:"read"}},jobId);
  }
  const binding=(source:Parameters<SituationEvidenceSource["snapshot"]>[1])=>{
    const {applicationResourceId:resourceId,objectSetId:jobId}=source;
    if(source.applicationId!==CAD_INVENTORY_SITUATION_APPLICATION||source.applicationVersion!==1||
        source.bindingId!==undefined||source.applicationResourceType!=="upload-files"||!resourceId||!JOB_ID.test(jobId))
      throw Error("An exact CAD inventory coverage job and upload resource are required");
    return {resourceId,jobId,objectId:`${resourceId}/${jobId}`};
  };
  return {
    applicationId:CAD_INVENTORY_SITUATION_APPLICATION,
    applicationVersion:1 as const,
    subjectObjectTypeId:CAD_INVENTORY_SITUATION_SUBJECT,
    investigationTask:CAD_TAKEOFF_INVESTIGATION_TASK,
    async snapshot(scope,source,context,signal){
      const {resourceId,jobId,objectId}=binding(source);
      const evidence=await read(scope,context,resourceId,jobId,signal);
      // The configured evidence selection is complete; the evidence makes no claim
      // that native geometric expansion or professional inventory is complete.
      return {coverage:"complete",operationalRole:"risk",members:[{
        key:evidence.caseKey,digest:evidence.evidenceDigest,objectTypeId:CAD_INVENTORY_SITUATION_SUBJECT,
        objectId,title:"CAD drawing inventory review",
      }]};
    },
    async readSubject(scope,source,subject,context,signal){
      try{
        const {resourceId,jobId,objectId}=binding(source);
        if(subject.objectTypeId!==CAD_INVENTORY_SITUATION_SUBJECT||subject.objectId!==objectId)return;
        const evidence=await read(scope,context,resourceId,jobId,signal);
        const ref=`cad-job:${jobId}:${evidence.evidenceDigest}`;
        const nativeComplete=evidence.nativeGeometryCoverage==="complete_within_native_scope";
        const nativeUnit="native_coverage_issues";
        const physicalUnit="physical_material_inventory";
        return {evidenceDigest:evidence.evidenceDigest,...(evidence.automaticTakeoffReview?{recordNativeRead:true as const}:{}),evidence:situationEvidence(evidence),inventory:{
          sourceId:evidence.sourceSha256,
          snapshotId:evidence.snapshotId,
          requiredUnitIds:[nativeUnit,physicalUnit],
          units:[
            {id:nativeUnit,quality:nativeComplete?"complete":"partial",evidence:nativeComplete?[ref]:[],
              items:evidence.unresolvedNativeReasons.map(id=>({id,status:"unresolved",evidence:[]}))},
            {id:physicalUnit,quality:"unknown",evidence:[],
              items:evidence.unresolvedInventory.map(id=>({id,status:"unresolved",evidence:[]}))},
          ],
          facts:nativeComplete?[{kind:"enumeration",ref,quality:"complete",unitId:nativeUnit,itemCount:0,itemIds:[]}]:[],
          canContinue:false,
        }};
      }
      catch{return undefined;}
    },
  };
}
