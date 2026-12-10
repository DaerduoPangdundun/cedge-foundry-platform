import {z} from "zod";
import {CAD_HVAC_TAKEOFF_TABLE} from "./quantities/cad_hvac_takeoff.js";
import {cadHvacRoofRouteSummarySchema} from "./quantities/cad_hvac_roof_common_route.js";
import {cadHvacDuctInsulationSummarySchema} from "./quantities/cad_hvac_duct_materials.js";
import {cadDuctSupplementKinds} from "./quantities/cad_hvac_duct_review.js";
import {cadHvacFloorSummarySchema} from "./quantities/cad_hvac_floor_scenario.js";
import {cadHvacTerminalMaterialSummarySchema} from "./quantities/cad_hvac_terminal_materials.js";
import {cadHvacMeasuredLinkSummarySchema,cadHvacOpenCapacitySummarySchema} from "./quantities/cad_hvac_interbranch_materials.js";
import {cadHvacEnglishPlanSummarySchema} from "./quantities/cad_hvac_english_plan.js";
import type {CadJobSummary} from "./cad_contract.js";
import {CAD_TAKEOFF_MEDIA_TYPE,CAD_TAKEOFF_MAX_BYTES,CAD_TAKEOFF_KIND} from "#shared/agents";
export {CAD_TAKEOFF_MEDIA_TYPE,CAD_TAKEOFF_MAX_BYTES,CAD_TAKEOFF_KIND,CAD_TAKEOFF_DOWNLOAD_PATH} from "#shared/agents";

export const cadTakeoffSummarySchema=z.object({
  profile:z.enum(["hvac_inventory","drawing_measurements"]),
  lineCount:z.number().int().nonnegative().max(2000),quantifiedLineCount:z.number().int().nonnegative().max(2000),
  status:z.literal("review_required"),settlementAmount:z.null(),
  situationReview:z.enum(["reviewed","unavailable","not_configured"]).optional(),
  floorScenario:cadHvacFloorSummarySchema.optional(),roofRoute:cadHvacRoofRouteSummarySchema.optional(),
  englishPlan:cadHvacEnglishPlanSummarySchema.optional(),
  drawingPositions:z.strictObject({ductFlanges:z.number().int().positive().max(800).optional(),
    supplyCircuits:z.strictObject({runs:z.number().int().positive().max(800),interfaces:z.number().int().positive().max(1500),
      openEquipment:z.number().int().nonnegative().max(1500),joints:z.number().int().nonnegative().max(2400)}).optional(),
    refrigerantFittings:z.number().int().positive().max(600).optional(),airOutlets:z.strictObject({onSupplyDuct:z.number().int().nonnegative().max(1500),
      onCasing:z.number().int().nonnegative().max(1500),unresolved:z.number().int().nonnegative().max(1500)}).optional()}).optional(),
  pipes:z.strictObject({
    materialReferences:z.array(z.string().min(1).max(260)).min(1).max(32).optional(),
    refrigerant:z.strictObject({drawingMeters:z.number().nonnegative(),directMeters:z.number().nonnegative(),inferredMeters:z.number().nonnegative(),
      crossingMeters:z.number().nonnegative().optional(),terminalConnectionMeters:z.number().nonnegative().optional(),repeatedPlanMeters:z.number().nonnegative().optional(),unassignedMeters:z.number().nonnegative()}).optional(),
    condensate:z.strictObject({geometryMeters:z.number().nonnegative(),routeMeters:z.number().nonnegative(),excludedArcMeters:z.number().nonnegative()}).optional(),
    sizingRuleCount:z.number().int().min(1).max(640).optional(),
    terminals:z.strictObject({equipmentCount:z.number().int().positive().max(1500),planContacts:z.number().int().positive().max(1500),inferredContacts:z.number().int().positive().max(1500).optional()}).optional(),
    conditionalFeed:z.strictObject({count:z.number().int().positive().max(80),routeMeters:z.number().positive()}).optional(),
    terminalMaterials:cadHvacTerminalMaterialSummarySchema.optional(),
    measuredLinks:cadHvacMeasuredLinkSummarySchema.optional(),
    openCapacity:cadHvacOpenCapacitySummarySchema.optional(),
    branches:z.strictObject({sizedSections:z.number().int().nonnegative().max(3000),sizedMeters:z.number().nonnegative(),
      terminalSections:z.number().int().nonnegative().max(3000),terminalMeters:z.number().nonnegative()}).optional(),
  }).optional(),
  ducts:z.object({insulationScenario:cadHvacDuctInsulationSummarySchema.optional(),centerlineMeters:z.number().nonnegative(),surfaceSquareMeters:z.number().nonnegative(),
    supplement:z.strictObject({firstPassUnmatchedMeters:z.number().nonnegative(),confirmedMeters:z.number().nonnegative(),
      confirmedSurfaceSquareMeters:z.number().nonnegative(),unresolvedMeters:z.number().nonnegative(),
      pieceCount:z.number().int().nonnegative(),checkedCenterlineCount:z.number().int().nonnegative(),
      groups:z.array(z.strictObject({kind:z.enum(cadDuctSupplementKinds),pieces:z.number().int().nonnegative(),
        centerlineMeters:z.number().nonnegative(),surfaceSquareMeters:z.number().nonnegative()})).length(3)}).optional()}).strict().optional(),
}).strict().refine(value=>value.quantifiedLineCount<=value.lineCount);
export type CadTakeoffSummary=z.infer<typeof cadTakeoffSummarySchema>;
export const cadTakeoffDeliverySchema=z.object({
  blobRef:z.string().min(1).max(512),
  sha256:z.string().regex(/^[a-f0-9]{64}$/u),sizeBytes:z.number().int().min(1).max(CAD_TAKEOFF_MAX_BYTES),
  mediaType:z.literal(CAD_TAKEOFF_MEDIA_TYPE),summary:cadTakeoffSummarySchema,
}).strict();
export type CadTakeoffDelivery=z.infer<typeof cadTakeoffDeliverySchema>;
export type CadTakeoffFinal={kind:typeof CAD_TAKEOFF_KIND;summary:CadTakeoffSummary;workbook:{
  fileName:string;sha256:string;sizeBytes:number;mediaType:typeof CAD_TAKEOFF_MEDIA_TYPE;downloadPath:string;downloadUrl?:string;
}};
export type CadTakeoffOutcome={job:CadJobSummary;takeoff:CadTakeoffFinal};

export const isCadTakeoffJob=(job:{action:string;table?:string})=>job.action==="quantity_export"||
  job.action==="table_snapshot"&&job.table===CAD_HVAC_TAKEOFF_TABLE;
export const isPrivateCadQuantityArtifact=(job:{action:string;table?:string})=>isCadTakeoffJob(job)||
  job.action==="table_snapshot"&&job.table==="quantity_primitives";
