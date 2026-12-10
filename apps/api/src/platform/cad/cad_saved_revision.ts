import {z} from "zod";
import {CAD_IMPORTED_STEP_CYLINDER_SPLIT_FACE_LIMIT,CAD_IMPORTED_STEP_DIAMETER_RANGE_FACE_LIMIT,CAD_IMPORTED_STEP_FACE_ID,
  cadImportedStepCylinderRangeFaceIds,cadImportedStepCylinderSplitReceipt,cadImportedStepDiameterReceipt} from "#shared/cad-model-preview";
import {CAD_STEP_BODY_SPLIT_PIECE_LIMIT,CAD_STEP_EDGE_FINISH_RESIZE_LIMIT,CAD_STEP_FACE_SPLIT_RESULT_LIMIT,CAD_STEP_MULTI_FACE_OFFSET_LIMIT,
  cadStepBodySplitMeasurementMatches,cadStepBodySplitMeasurementSchema,cadStepBodySplitPieceSchema,
  cadStepDirectionalExtrusionMeasurementMatches,
  cadStepFaceAlignmentResultMatches,
  cadStepEdgeFinishKindSchema,cadStepEdgeFinishRemovalMeasurementMatches,cadStepEdgeFinishResizeMeasurementMatches,
  cadStepEdgeFinishRestoredEdgeIdsSchema,cadStepFaceMergeMeasurementMatches,cadStepSurfaceEditReceiptMatches} from "#shared/cad-profile";
import {cadDigest} from "./cad_source.js";
import {drawingHandle,drawingRepairRegion} from "./cad_drawing_repair_contract.js";
import {cadDraftingCreateSchema} from "./drafting/cad_drafting_contract.js";
import {CAD_IMPORTED_STEP_BODY_ID,CAD_IMPORTED_STEP_EDIT_OPERATIONS,cadModelingFromSourceSchema,cadModelingPreviewSchema} from "./modeling/cad_modeling_contract.js";
import type {CadImportedStepEdit} from "../mcp/platform_mcp_cad_imported_step.js";

const digest=z.string().regex(/^[a-f0-9]{64}$/u);
const scopeId=z.string().min(1).max(512);
const modelPins=z.strictObject({expectedModelingRuntimeSha256:digest});
const sourcePins=modelPins.extend({expectedCatalogSha256:digest,expectedUnitPolicySha256:digest,expectedEngineRevision:digest});
const common={version:z.literal(1),fileSha256:digest};
const model={...common,parametersSha256:digest};
const drawingTarget=z.strictObject({handle:drawingHandle,fingerprint:digest,vertexIndex:z.number().int().min(0).max(16383).optional()});
const stepTargetFaceId=z.string().regex(CAD_IMPORTED_STEP_FACE_ID);
const stepTargetFaceIds=z.array(stepTargetFaceId).min(1).max(Math.max(
  CAD_STEP_FACE_SPLIT_RESULT_LIMIT,CAD_IMPORTED_STEP_DIAMETER_RANGE_FACE_LIMIT,CAD_IMPORTED_STEP_CYLINDER_SPLIT_FACE_LIMIT))
  .refine(ids=>new Set(ids).size===ids.length);
const stepAlignmentTarget=z.strictObject({bodyId:z.string().regex(CAD_IMPORTED_STEP_BODY_ID),faceId:stepTargetFaceId,geometrySha256:digest});
const stepTarget=z.strictObject({bodyId:z.string().regex(CAD_IMPORTED_STEP_BODY_ID),geometrySha256:digest,
  faceIds:stepTargetFaceIds.optional(),faceOffsetMode:z.enum(["fillets","facets"]).optional(),regionFaceId:stepTargetFaceId.optional(),
  cylinderSplit:z.literal(true).optional(),edgeIds:cadStepEdgeFinishRestoredEdgeIdsSchema.optional(),
  edgeFinishKind:cadStepEdgeFinishKindSchema.optional(),edgeFinishSetbacks:z.literal(true).optional(),
  extrusionToPlane:z.literal(true).optional(),extrusionToInclinedPlane:z.literal(true).optional(),alignmentTarget:stepAlignmentTarget.optional()});
const stepBodySplitPiece=cadStepBodySplitPieceSchema.extend({geometrySha256:digest});
const stepBodySplit=cadStepBodySplitMeasurementSchema.safeExtend({
  pieces:z.array(stepBodySplitPiece).min(2).max(CAD_STEP_BODY_SPLIT_PIECE_LIMIT),
});
const stepGeometry=z.object({valid:z.literal(true),solidCount:z.literal(1),volumeM3:z.number().positive(),
  boundsMetres:z.tuple([z.number(),z.number(),z.number(),z.number(),z.number(),z.number()])});
const schema=z.discriminatedUnion("kind",[
  z.strictObject({...common,kind:z.literal("draft"),recipe:cadDraftingCreateSchema}),
  z.strictObject({...common,kind:z.literal("drawing-repair"),parentSourceSha256:digest,targets:z.array(drawingTarget).max(40),
    selectionRegion:drawingRepairRegion.optional()}),
  z.strictObject({...common,kind:z.literal("step-repair"),parentSourceSha256:digest,runtimeSha256:digest,
    operation:z.enum(CAD_IMPORTED_STEP_EDIT_OPERATIONS),target:stepTarget.optional(),bodySplit:stepBodySplit.optional()}),
  z.strictObject({...model,kind:z.literal("model"),recipe:cadModelingPreviewSchema,pins:modelPins,
    focusComponentId:z.string().regex(/^[A-Za-z0-9_-]{1,64}$/u).optional()}),
  z.strictObject({...model,kind:z.literal("source-model"),recipe:cadModelingFromSourceSchema,pins:sourcePins,
    resourceId:scopeId,resourceType:z.literal("upload-files")}),
]);

export type CadSavedRevision=z.infer<typeof schema>;
export type CadSavedDrawingRevision=Extract<CadSavedRevision,{kind:"drawing-repair"}>;
export type CadSavedStepRevision=Extract<CadSavedRevision,{kind:"step-repair"}>;
export type CadDrawingResumeTarget=z.infer<typeof drawingTarget>;
// Covers the native request contract, including 100 profiles of 256 points.
export const CAD_SAVED_REVISION_MAX_BYTES=2*1024*1024;

export function cadStepBodyFingerprint(value:unknown) {
  const geometry=stepGeometry.safeParse(value);
  return geometry.success?cadDigest(geometry.data):undefined;
}

function stepRevisionFaceCountMatches(operation:CadSavedStepRevision["operation"],count:number) {
  if(operation==="offset-faces")return count>=2&&count<=CAD_STEP_MULTI_FACE_OFFSET_LIMIT;
  if(operation==="split-face")return count>=2&&count<=CAD_STEP_FACE_SPLIT_RESULT_LIMIT;
  if(operation==="resize-cylinder")return count>=1&&count<=CAD_IMPORTED_STEP_DIAMETER_RANGE_FACE_LIMIT;
  if(operation==="resize-edge-finish")return count>=1&&count<=CAD_STEP_EDGE_FINISH_RESIZE_LIMIT;
  return (operation==="offset-face"||operation==="replace-face"||operation==="merge-faces"||operation==="extrude-directional"||operation==="align-body-to-face"||operation==="edit-surface")&&count===1;
}

const measuredFaceId=(value:unknown)=>value&&typeof value==="object"&&"resultFaceId" in value?value.resultFaceId:undefined;

export function cadStepRevisionBodySplit(bodies:ReadonlyArray<{id:string;geometry:unknown}>,edit:CadImportedStepEdit,
  revision:Record<string,unknown>):CadSavedStepRevision["bodySplit"]{
  const {bodySplit,before,after}=revision;
  if(edit.operation!=="split-body-plane"||revision.operation!==edit.operation||revision.bodyId!==edit.bodyId
    ||revision.sourceStepSha256!==edit.stepSha256||!cadStepBodySplitMeasurementMatches(bodySplit,edit,before,after,bodies))return undefined;
  const pieces:Array<z.infer<typeof stepBodySplitPiece>>=[];
  for(const piece of bodySplit.pieces){
    const geometrySha256=cadStepBodyFingerprint(bodies.find(body=>body.id===piece.bodyId)?.geometry);
    if(!geometrySha256)return undefined;
    pieces.push({...piece,geometrySha256});
  }
  return {...bodySplit,pieces};
}

/** Capture the target from the transport-verified receipt of the saved STEP readback. */
export function cadStepRevisionTarget(bodies:ReadonlyArray<{id:string;geometry:unknown}>,edit:CadImportedStepEdit,
  revision:Record<string,unknown>,supportsInclinedExtrusion=false):CadSavedStepRevision["target"] {
  if(edit.operation==="split-body-plane")return undefined;
  const after=stepGeometry.safeParse(revision.after);
  if (!after.success) return undefined;
  // The native writer verifies the precise occurrence with tighter tolerances when it retains assembly order.
  const ordered=revision.assemblyPreserved===true||edit.operation==="extrude-directional";
  const volumeTolerance=ordered?Math.max(1e-12,after.data.volumeM3*1e-9):Math.max(1e-10,after.data.volumeM3*1e-7);
  const boundsTolerance=ordered?1e-8:1e-6;
  const matches=bodies.filter(body=>{
    if(ordered&&body.id!==edit.bodyId)return false;
    const geometry=stepGeometry.safeParse(body.geometry);
    return geometry.success&&Math.abs(geometry.data.volumeM3-after.data.volumeM3)<=volumeTolerance
      &&geometry.data.boundsMetres.every((bound,index)=>Math.abs(bound-after.data.boundsMetres[index]!)<=boundsTolerance);
  });
  const [body]=matches;
  if(!body||matches.length!==1||!CAD_IMPORTED_STEP_BODY_ID.test(body.id))return undefined;
  const target={bodyId:body.id,geometrySha256:cadStepBodyFingerprint(body.geometry)!};
  const {operation}=edit;
  if(operation==="align-body-to-face"){
    const resultFace=stepTargetFaceId.safeParse(measuredFaceId(revision.faceAlignment));
    const geometrySha256=cadStepBodyFingerprint(bodies.find(body=>body.id===edit.target.bodyId)?.geometry);
    return resultFace.success&&geometrySha256&&cadStepFaceAlignmentResultMatches(revision,edit,bodies)
      ?{...target,faceIds:[resultFace.data],alignmentTarget:{...edit.target,geometrySha256}}:target;
  }
  if(operation==="extrude-directional"){
    const measured=revision.directionalExtrusion;
    return revision.operation===operation&&revision.bodyId===edit.bodyId&&revision.sourceStepSha256===edit.stepSha256
      &&cadStepDirectionalExtrusionMeasurementMatches(measured,edit,revision.before,revision.after,supportsInclinedExtrusion)
      ?{...target,faceIds:[measured.resultFaceId],...("target" in edit?{extrusionToPlane:true as const}:{}),
        ...(measured.endOutwardNormal?{extrusionToInclinedPlane:true as const}:{})}:target;
  }
  if(operation==="resize-cylinder"){
    if(edit.axisRange&&cadImportedStepDiameterReceipt(revision,edit)&&cadImportedStepCylinderRangeFaceIds(revision.resultFaceIds))
      return {...target,faceIds:revision.resultFaceIds};
    return target;
  }
  if(operation==="merge-faces"){
    const measured=revision.faceMerge;
    return cadStepFaceMergeMeasurementMatches(measured,edit,revision.before,revision.after)
      ?{...target,faceIds:[measured.resultFaceId]}:target;
  }
  if(operation==="edit-surface"){
    const result=stepTargetFaceId.safeParse(measuredFaceId(revision.surfaceEdit));
    return result.success&&cadStepSurfaceEditReceiptMatches(revision.surfaceEdit,edit)?{...target,faceIds:[result.data]}:target;
  }
  if(operation==="remove-edge-finish"){
    const measured=revision.edgeFinishRemoval;
    return cadStepEdgeFinishRemovalMeasurementMatches(measured,edit,revision.before,revision.after)
      ?{...target,edgeIds:measured.restoredEdges.map(edge=>edge.edgeId)}:target;
  }
  if(operation==="resize-edge-finish"){
    const measured=revision.edgeFinishResize;
    return cadStepEdgeFinishResizeMeasurementMatches(measured,edit,revision.before,revision.after)
      ?{...target,faceIds:measured.resultFaceIds,edgeFinishKind:measured.finish,...("setbacks" in edit?{edgeFinishSetbacks:true as const}:{})}:target;
  }
  if(operation==="split-face"&&"cylinder" in edit){
    const measured=revision.cylinderSplit;
    if(!cadImportedStepCylinderSplitReceipt(measured,edit,revision.before,revision.after))return target;
    const faceIds=measured.bands.flatMap(band=>band.resultFaceIds).sort((left,right)=>Number(left.slice(5))-Number(right.slice(5)));
    return {...target,faceIds,cylinderSplit:true};
  }
  if(operation!=="offset-face"&&operation!=="offset-faces"&&operation!=="replace-face"&&operation!=="split-face")return target;

  const split=operation==="split-face"&&revision.faceSplit&&typeof revision.faceSplit==="object"&&"sourceFaceId" in revision.faceSplit
    &&revision.faceSplit.sourceFaceId===edit.faceId?revision.faceSplit:undefined;
  const measurements=operation==="split-face"?(split&&"faces" in split?split.faces:undefined):operation==="offset-faces"?revision.faceOffsets
    :[operation==="offset-face"?revision.faceOffset:revision.faceReplace];
  const faces=stepTargetFaceIds.safeParse(Array.isArray(measurements)?measurements.map(measuredFaceId):undefined);
  const faceIds=faces.success&&stepRevisionFaceCountMatches(operation,faces.data.length)
    &&(operation!=="offset-faces"||faces.data.length===edit.faces.length)?faces.data:undefined;
  const faceOffsetMode=operation==="offset-face"&&faceIds
    ?(edit.preserveFillets===true?"fillets":edit.preserveFacetLayout===true?"facets":undefined):undefined;
  if(operation==="split-face"&&"profile" in edit){
    const region=stepTargetFaceId.safeParse(split&&"regionFaceId" in split?split.regionFaceId:undefined);
    if(!region.success||faceIds?.length!==2||!faceIds.includes(region.data))return target;
    return {...target,faceIds,regionFaceId:region.data};
  }
  return {...target,...(faceIds?{faceIds}:{}),...(faceOffsetMode?{faceOffsetMode}:{})};
}

export function parseCadSavedRevision(input:unknown,fileSha256:string):CadSavedRevision|undefined {
  const parsed=schema.safeParse(input);
  if (!parsed.success || parsed.data.fileSha256!==fileSha256
      || Buffer.byteLength(JSON.stringify(parsed.data),"utf8")>CAD_SAVED_REVISION_MAX_BYTES) return undefined;
  const revision=parsed.data;
  if (revision.kind==="model") {
    if(cadDigest(revision.recipe)!==revision.parametersSha256)return undefined;
    if(revision.focusComponentId && (revision.recipe.composition!=="assembly"
      || !revision.recipe.components.some(component=>component.id===revision.focusComponentId)))return undefined;
  }
  if (revision.kind==="drawing-repair" && new Set(revision.targets.map(target=>BigInt(`0x${target.handle}`))).size!==revision.targets.length)
    return undefined;
  if(revision.kind==="step-repair"&&(revision.operation==="split-body-plane"?revision.target:revision.bodySplit))return undefined;
  if (revision.kind==="step-repair"&&revision.target) {
    const {faceIds,faceOffsetMode,regionFaceId,cylinderSplit,edgeIds,edgeFinishKind,edgeFinishSetbacks,extrusionToPlane,extrusionToInclinedPlane,alignmentTarget}=revision.target;
    if(faceIds&&!stepRevisionFaceCountMatches(revision.operation,faceIds.length))return undefined;
    if(edgeIds&&revision.operation!=="remove-edge-finish")return undefined;
    if(edgeFinishKind&&(revision.operation!=="resize-edge-finish"||!faceIds))return undefined;
    if(faceIds&&revision.operation==="resize-edge-finish"&&!edgeFinishKind)return undefined;
    if(edgeFinishSetbacks&&(revision.operation!=="resize-edge-finish"||edgeFinishKind!=="chamfer"||faceIds?.length!==1))return undefined;
    if(extrusionToPlane&&(revision.operation!=="extrude-directional"||faceIds?.length!==1))return undefined;
    if(extrusionToInclinedPlane&&!extrusionToPlane)return undefined;
    if(alignmentTarget&&(revision.operation!=="align-body-to-face"||faceIds?.length!==1||alignmentTarget.bodyId===revision.target.bodyId))return undefined;
    if(faceIds&&revision.operation==="resize-cylinder"&&!cadImportedStepCylinderRangeFaceIds(faceIds))return undefined;
    if(faceOffsetMode&&(revision.operation!=="offset-face"||!faceIds))return undefined;
    if(regionFaceId&&(revision.operation!=="split-face"||faceIds?.length!==2||!faceIds.includes(regionFaceId)))return undefined;
    if(cylinderSplit&&(revision.operation!=="split-face"||regionFaceId||!faceIds
      ||!cadImportedStepCylinderRangeFaceIds(faceIds,CAD_IMPORTED_STEP_CYLINDER_SPLIT_FACE_LIMIT)))return undefined;
  }
  return revision;
}
