import {CAD_TAKEOFF_KIND,CAD_TAKEOFF_MAX_BYTES,CAD_TAKEOFF_MEDIA_TYPE} from '../cad_takeoff_delivery_contract.js';
import {cadHvacRoofRouteSummarySchema} from '../quantities/cad_hvac_roof_common_route.js';
import {cadHvacDuctInsulationSummarySchema} from '../quantities/cad_hvac_duct_materials.js';
import {cadDuctSupplementKinds} from '../quantities/cad_hvac_duct_review.js';
import {z} from 'zod';
import {cadHvacFloorSummarySchema} from '../quantities/cad_hvac_floor_scenario.js';
import {cadHvacEnglishPlanSummarySchema} from '../quantities/cad_hvac_english_plan.js';
import {cadHvacTerminalMaterialSummarySchema} from '../quantities/cad_hvac_terminal_materials.js';
import {cadHvacMeasuredLinkSummarySchema,cadHvacOpenCapacitySummarySchema} from '../quantities/cad_hvac_interbranch_materials.js';
export const CAD_EXECUTE_OPERATION="platform.cad.jobs.execute.v1";
export const CAD_COMPLETION_PROVIDER="platform.cad.completion.v1",CAD_COMPLETION_VERSION="1.0.0";
const text={type:"string",minLength:1,maxLength:512},sha={type:"string",pattern:"^[a-f0-9]{64}$"},date={type:"string",format:"date-time"};
const integer=(maximum:number)=>({type:"integer",minimum:0,maximum});
const magnitude={type:"number",minimum:0};
export const cadClosed=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:"object",additionalProperties:false,properties,required});
export const cadSourceSchema=cadClosed({organizationId:text,spaceId:text,projectId:text,resourceId:text,resourceType:{const:"upload-files"},fileId:text,
  fileName:{type:"string",minLength:1,maxLength:4096},sourceSha256:sha,sizeBytes:{type:"integer",minimum:1,maximum:209715200},catalogSha256:sha,unitPolicySha256:sha,
  engine:cadClosed({provider:text,revision:sha})});
const statuses=["queued","running","cancel_requested","canceled","completed","failed","interrupted"];
export const cadPublicJobSchema=cadClosed({provider:{const:"platform.cad.v1"},jobId:text,status:{enum:statuses},attempt:{type:"integer",minimum:1,maximum:5},createdAt:date,updatedAt:date,
  cancellationRequestedAt:date,cancellationCompletedAt:date},["provider","jobId","status","attempt","createdAt","updatedAt"]);
const action={enum:["inspect","table_snapshot","scene","quantity_export"]},failure=cadClosed({code:{type:"string",pattern:"^[a-z][a-z0-9_]{0,127}$"}});
const legacySceneReceipt=cadClosed({version:{enum:["cad-scene.v1","cad-scene.v2"]},complete:{type:"boolean"},completenessScope:{enum:["model_and_reachable_blocks","model_and_all_block_definitions","all_source_entities"]},modelEntityCount:integer(100000000),reachableEntityCount:integer(100000000),layerCount:integer(100000000),blockCount:integer(100000000),uncompressedBytes:{type:"integer",minimum:1,maximum:536870912}});
export const cadSceneReceiptSchema={oneOf:[legacySceneReceipt,cadClosed({...legacySceneReceipt.properties,complete:{const:false},partialReasonCode:{const:"incomplete_source_geometry"},partialReasonSha256:sha})]};
const artifact={oneOf:[cadClosed({sha256:sha,sizeBytes:integer(67108864),mediaType:{enum:["application/json","application/gzip"]},scene:cadSceneReceiptSchema},["sha256","sizeBytes","mediaType"]),
  cadClosed({sha256:sha,sizeBytes:integer(CAD_TAKEOFF_MAX_BYTES),mediaType:{const:CAD_TAKEOFF_MEDIA_TYPE}})]};
const build=cadClosed({jobId:text,status:{enum:statuses},attempt:{type:"integer",minimum:1,maximum:5},revision:{type:"integer",minimum:1},createdAt:date,updatedAt:date,finishedAt:date,
  action,source:cadSourceSchema,canCancel:{type:"boolean"},canRetry:{type:"boolean"},engineStopConfirmed:{type:"boolean"},cancellationRequestedAt:date,cancellationCompletedAt:date,failure,result:artifact},
  ["jobId","status","attempt","revision","createdAt","updatedAt","action","source","canCancel","canRetry","engineStopConfirmed"]);
export const cadExecuteInputSchema=cadClosed({fileId:text,sourceSha256:sha,action,idempotencyKey:{type:"string",minLength:1,maxLength:128,pattern:"^[A-Za-z0-9_.:-]+$"},
  table:{type:"string",minLength:1,maxLength:256},allowPartialDisplay:{type:"boolean"},expectedCatalogSha256:sha,expectedUnitPolicySha256:sha,expectedEngineRevision:sha},
  ["fileId","sourceSha256","action","idempotencyKey","expectedCatalogSha256","expectedUnitPolicySha256","expectedEngineRevision"]);
const evidence=cadClosed({kind:{const:"cad_job_evidence"},source:cadSourceSchema,table:text,snapshotId:text,
  fields:{type:"array",maxItems:1000,items:cadClosed({name:text,type:text})},
  records:{type:"array",maxItems:10000,items:{type:"object",maxProperties:1000,additionalProperties:{type:"string"}}},candidateOnly:{const:true},quantityEligible:{const:false},complete:{type:"boolean"}});
const continuation=cadClosed({operation:{const:"platform.cad.jobs.result.v1"},arguments:cadClosed({jobId:text,offset:integer(67108864),length:{const:196608}})});
export const cadTaskResultSchema={oneOf:[
  cadClosed({kind:{const:"json"},mediaType:{const:"application/json"},sha256:sha,totalBytes:integer(196608),value:evidence}),
  cadClosed({kind:{const:"byte_window"},mediaType:{enum:["application/json","application/gzip"]},encoding:{const:"base64"},sha256:sha,
    offset:integer(67108864),returnedBytes:integer(196608),totalBytes:integer(67108864),content:{type:"string",maxLength:262144},eof:{type:"boolean"},
    nextOffset:{oneOf:[integer(67108864),{type:"null"}]},continuation:{oneOf:[continuation,{type:"null"}]}}),
  cadClosed({kind:{const:CAD_TAKEOFF_KIND},summary:cadClosed({profile:{enum:["drawing_measurements","hvac_inventory"]},
    lineCount:integer(2000),quantifiedLineCount:integer(2000),status:{const:"review_required"},settlementAmount:{type:"null"},
    situationReview:{enum:["reviewed","unavailable","not_configured"]},
    floorScenario:z.toJSONSchema(cadHvacFloorSummarySchema),roofRoute:z.toJSONSchema(cadHvacRoofRouteSummarySchema),
    englishPlan:z.toJSONSchema(cadHvacEnglishPlanSummarySchema),
    drawingPositions:cadClosed({ductFlanges:{...integer(800),minimum:1},refrigerantFittings:{...integer(600),minimum:1},
      supplyCircuits:cadClosed({runs:integer(800),interfaces:integer(1500),openEquipment:integer(1500),joints:integer(2400)}),
      airOutlets:cadClosed({onSupplyDuct:integer(1500),onCasing:integer(1500),unresolved:integer(1500)})},[]),
    pipes:cadClosed({refrigerant:cadClosed({drawingMeters:magnitude,directMeters:magnitude,inferredMeters:magnitude,unassignedMeters:magnitude,
      crossingMeters:magnitude,terminalConnectionMeters:magnitude,repeatedPlanMeters:magnitude},["drawingMeters","directMeters","inferredMeters","unassignedMeters"]),
      condensate:cadClosed({geometryMeters:magnitude,routeMeters:magnitude,excludedArcMeters:magnitude}),sizingRuleCount:{...integer(640),minimum:1},
      terminals:cadClosed({equipmentCount:{...integer(1500),minimum:1},planContacts:{...integer(1500),minimum:1},inferredContacts:integer(1500)},["equipmentCount","planContacts"]),
      conditionalFeed:cadClosed({count:{...integer(80),minimum:1},routeMeters:{type:"number",exclusiveMinimum:0}}),
      branches:cadClosed({sizedSections:integer(3000),sizedMeters:magnitude,terminalSections:integer(3000),terminalMeters:magnitude}),
      terminalMaterials:z.toJSONSchema(cadHvacTerminalMaterialSummarySchema),measuredLinks:z.toJSONSchema(cadHvacMeasuredLinkSummarySchema),
      openCapacity:z.toJSONSchema(cadHvacOpenCapacitySummarySchema)},[]),
    ducts:cadClosed({insulationScenario:z.toJSONSchema(cadHvacDuctInsulationSummarySchema),centerlineMeters:magnitude,surfaceSquareMeters:magnitude,
      supplement:cadClosed({firstPassUnmatchedMeters:magnitude,confirmedMeters:magnitude,confirmedSurfaceSquareMeters:magnitude,
        unresolvedMeters:magnitude,pieceCount:integer(10000),checkedCenterlineCount:integer(10000),
        groups:{type:"array",minItems:3,maxItems:3,items:cadClosed({kind:{enum:cadDuctSupplementKinds},pieces:integer(10000),
          centerlineMeters:magnitude,surfaceSquareMeters:magnitude})}})},["centerlineMeters","surfaceSquareMeters"])},
    ["profile","lineCount","quantifiedLineCount","status","settlementAmount"]),
  workbook:cadClosed({fileName:text,sha256:sha,sizeBytes:integer(CAD_TAKEOFF_MAX_BYTES),mediaType:{const:CAD_TAKEOFF_MEDIA_TYPE},
    downloadPath:{type:"string",maxLength:4096},downloadUrl:{type:"string",maxLength:4096,format:"uri"}},["fileName","sha256","sizeBytes","mediaType","downloadPath"])})
]};
export const cadTaskCompletionSchema={oneOf:(["succeeded","failed","interrupted"] as const).map(outcome=>{
  const status=outcome==="succeeded"?"completed":outcome;
  return cadClosed({phase:{const:"completed"},outcome:{const:outcome},job:{...cadPublicJobSchema,properties:{...cadPublicJobSchema.properties,status:{const:status}}},
    action,source:cadSourceSchema,candidateOnly:{const:true},quantityEligible:{const:false},engineStopConfirmed:{type:"boolean"},
    ...(outcome==="succeeded"?{result:cadTaskResultSchema}:{failure})});
})};
export const cadExecuteOutputSchema={oneOf:[cadClosed({phase:{const:"admitted"},job:cadPublicJobSchema,build}),cadTaskCompletionSchema]};
