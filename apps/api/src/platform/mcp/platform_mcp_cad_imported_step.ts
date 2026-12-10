import type {McpCallToolResult,McpToolDefinition} from "#shared/mcp-protocol";
import {gzipSync} from "node:zlib";
import {z} from "zod";
import {CAD_STEP_MULTI_FACE_OFFSET_LIMIT,cadNonzeroDirectionSchema,cadProfileVectorSchema,cadSignedStepDistanceSchema,cadStepBodySplitParametersSchema,cadStepCylinderAxisRangeSchema,cadStepDraftParametersSchema,
  cadStepChamferSetbackInspectionMatches,cadStepChamferSetbackQuerySchema,cadStepDirectionalExtrusionEditSchema,
  cadStepDirectionalExtrusionTargetEditSchema,cadStepDirectionalExtrusionVectorEditSchema,
  cadStepEdgeFinishRemovalParametersSchema,cadStepEdgeFinishResizeEditSchema,
  cadStepFaceMergeParametersSchema,cadStepFaceOffsetParametersSchema,
  cadStepFaceReplaceParametersSchema,cadStepFaceSplitParametersWith,
  cadStepFindEdgesNearPointQuerySchema,cadStepFindEdgesNearPointResultMatches,cadStepFindFacesNearPointQuerySchema,cadStepFindFacesNearPointResultMatches,
  cadStepFaceDistanceQuerySchema,cadStepFaceDistanceResultMatches,cadStepFaceAlignmentEditSchema,
  cadStepHoleHealParametersSchema,cadStepHoleParametersSchema,cadStepMultiFaceOffsetParametersSchema,
  cadStepProfileEditFields,cadStepSurfaceEditSchema,type CadStepChamferSetbackQuery} from "#shared/cad-profile";
import {CAD_IMPORTED_STEP_FACE_ID,CAD_IMPORTED_STEP_FACE_MAX_OFFSET,CAD_IMPORTED_STEP_FACE_PAGE_SIZE,
  CAD_IMPORTED_STEP_EDGE_ID,CAD_IMPORTED_STEP_EDGE_PAGE_SIZE,CAD_IMPORTED_STEP_EDGE_SELECTION_LIMIT,CAD_IMPORTED_STEP_EDGE_MIN_METRES,
  CAD_IMPORTED_STEP_SHELL_FACE_LIMIT,CAD_IMPORTED_STEP_SHELL_MIN_METRES,CAD_IMPORTED_STEP_DIAMETER_MIN_METRES,
  type CadImportedStepFaceQuery,type CadImportedStepEdgeQuery} from "#shared/cad-model-preview";
import type {renderCadPreviewImage} from "../cad/cad_preview_image.js";
import {cadDigest} from "../cad/cad_source.js";
import {CAD_IMPORTED_STEP_BODY_ID,type CadImportedStepReferenceSurface} from "../cad/modeling/cad_modeling_contract.js";
import {modelingJsonSchema,modelingStepEditJsonSchema} from "../cad/modeling/cad_modeling_public_schema.js";
import {CAD_DELIVERY_META,CAD_DELIVERY_URI,CAD_SAVE_META,parseCadDelivery,type CadDeliveryAccess,type CadDeliveryLink} from "./platform_mcp_cad_delivery.js";
import {platformMcpToolResultFits} from "./platform_mcp_content.js";
import {compressIndexedViewport,STEP_VIEWPORT_DELTA_ENCODING,STEP_VIEWPORT_INLINE_BYTES,STEP_VIEWPORT_MAX_BYTES,STEP_VIEWPORT_PAGE_BYTES,type StepViewportAsset} from "./platform_mcp_step_viewport.js";

export const CAD_IMPORTED_STEP_TOOL="cedge_edit_step";
export const CAD_IMPORTED_STEP_FIND_FACES_TOOL="cedge_find_step_faces";
export const CAD_IMPORTED_STEP_FIND_EDGES_TOOL="cedge_find_step_edges";
export const CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL="cedge_measure_step_face_distance";
export const CAD_IMPORTED_STEP_FACE_ALIGNMENT_TOOL="cedge_align_step_body_to_face";
export const CAD_IMPORTED_STEP_HOLE_TOOL="cedge_drill_step";
export const CAD_IMPORTED_STEP_HOLE_HEAL_TOOL="cedge_heal_step_hole";
export const CAD_IMPORTED_STEP_DRAFT_TOOL="cedge_draft_step_faces";
export const CAD_IMPORTED_STEP_FACE_OFFSET_TOOL="cedge_offset_step_face";
export const CAD_IMPORTED_STEP_FACE_REPLACE_TOOL="cedge_replace_step_face";
export const CAD_IMPORTED_STEP_FACE_SPLIT_TOOL="cedge_split_step_face";
export const CAD_IMPORTED_STEP_BODY_SPLIT_TOOL="cedge_split_step_body";
export const CAD_IMPORTED_STEP_DIRECTIONAL_EXTRUSION_TOOL="cedge_extrude_step_directional";
export const CAD_IMPORTED_STEP_FACE_MERGE_TOOL="cedge_merge_step_faces";
export const CAD_IMPORTED_STEP_EDGE_FINISH_REMOVAL_TOOL="cedge_remove_step_edge_finish";
export const CAD_IMPORTED_STEP_EDGE_FINISH_RESIZE_TOOL="cedge_resize_step_edge_finish";
export type ImportedStepSpecialist="drill-holes"|"heal-hole"|"draft-faces"|"offset-face"|"replace-face"|"split-face"|"split-body-plane"|"extrude-directional"|"merge-faces"
  |"remove-edge-finish"|"resize-edge-finish"|"align-body-to-face";
export function importedStepSpecialistMatches(specialist:ImportedStepSpecialist,operation:unknown):boolean {
  return operation===specialist||(specialist==="offset-face"&&operation==="offset-faces");
}
export const CAD_IMPORTED_STEP_IMAGE_META="cedge/stepImage";
export const CAD_STEP_VIEWPORT_META="cedge/stepViewport";
export const CAD_STEP_VIEWPORT_CHUNK_META="cedge/stepViewportChunk";
export const CAD_STEP_EDGE_POLYLINES_META="cedge/stepEdgePolylines";
const sha=z.string().regex(/^[a-f0-9]{64}$/u);
const distance=z.number().min(0.001).max(100000);
const vector=cadProfileVectorSchema;
const angle=z.union([z.number().min(-359.999999).max(-0.000001),z.number().min(0.000001).max(359.999999)]);
const pick={bodyId:z.string().regex(CAD_IMPORTED_STEP_BODY_ID),stepSha256:sha,runtimeSha256:sha};
const enabled=z.literal(true);
const faceId=z.string().regex(CAD_IMPORTED_STEP_FACE_ID);
const topologyOffset=z.number().int().min(0).max(CAD_IMPORTED_STEP_FACE_MAX_OFFSET).optional();
const edgeSize=z.number().min(CAD_IMPORTED_STEP_EDGE_MIN_METRES).max(100000);
const edgeSelection={...pick,
  edgeIds:z.array(z.string().regex(CAD_IMPORTED_STEP_EDGE_ID)).min(1).max(CAD_IMPORTED_STEP_EDGE_SELECTION_LIMIT)
    .refine(ids=>new Set(ids).size===ids.length),
  includeTangentChain:enabled.optional(),
};
const editSchema=z.discriminatedUnion("operation",[
  z.strictObject({...pick,operation:z.literal("move"),deltaMetres:vector}),
  z.strictObject({...pick,operation:z.literal("rotate"),axis:z.enum(["x","y","z"]),angleDegrees:angle,
    pivotMetres:vector.optional()}),
  z.strictObject({...pick,operation:z.literal("cut-box"),originMetres:vector,sizeMetres:z.tuple([distance,distance,distance])}),
  z.strictObject({...pick,operation:z.literal("trim-plane"),pointMetres:vector,
    normal:cadNonzeroDirectionSchema,keepSide:z.enum(["positive","negative"])}),
  z.strictObject({...pick,operation:z.literal("extrude-face"),faceId,distanceMetres:cadSignedStepDistanceSchema}),
  z.strictObject({...pick,operation:z.literal("extrude-profile"),faceId,...cadStepProfileEditFields}),
  z.strictObject({...edgeSelection,operation:z.literal("fillet-edges"),radiusMetres:edgeSize}),
  z.strictObject({...edgeSelection,operation:z.literal("chamfer-edges"),distanceMetres:edgeSize}),
  z.strictObject({...pick,operation:z.literal("shell-faces"),
    faceIds:z.array(faceId).min(1).max(CAD_IMPORTED_STEP_SHELL_FACE_LIMIT).refine(ids=>new Set(ids).size===ids.length),
    thicknessMetres:z.number().min(CAD_IMPORTED_STEP_SHELL_MIN_METRES).max(100000),
    direction:z.enum(["inward","outward"]),
  }),
  z.strictObject({...pick,operation:z.literal("resize-cylinder"),
    faceId,diameterMetres:z.number().min(CAD_IMPORTED_STEP_DIAMETER_MIN_METRES).max(100000),axisRange:cadStepCylinderAxisRangeSchema.optional(),
  }),
  cadStepSurfaceEditSchema.safeExtend({...pick,operation:z.literal("edit-surface")}),
]);
const uri=z.string().max(8192).regex(/^foundry:\/\/cad-downloads\/v1\//u);
const findFacesInputSchema=cadStepFindFacesNearPointQuerySchema.extend({uri});
const findEdgesInputSchema=cadStepFindEdgesNearPointQuerySchema.extend({uri});
const viewportIdentity={sha256:sha,runtimeSha256:sha};
const deliveryOptions={uri,presentation:z.literal("app-viewport").optional(),
  viewportEncoding:z.enum(["gzip+base64",STEP_VIEWPORT_DELTA_ENCODING]).optional()};
const inputSchema=z.strictObject({...deliveryOptions,edit:editSchema.optional(),
  inspectFaces:z.strictObject({...pick,offset:topologyOffset,
    limit:z.number().int().min(1).max(CAD_IMPORTED_STEP_FACE_PAGE_SIZE).optional(),includeCurved:enabled.optional(),
    controlNetFaceId:faceId.optional()}).refine(query=>!query.controlNetFaceId||query.includeCurved===true).optional(),
  inspectEdges:z.strictObject({...pick,offset:topologyOffset,
    limit:z.number().int().min(1).max(CAD_IMPORTED_STEP_EDGE_PAGE_SIZE).optional(),faceId:faceId.optional(),includePolyline:enabled.optional()}).optional(),
  viewport:z.strictObject({...viewportIdentity,offset:z.number().int().min(0).max(STEP_VIEWPORT_MAX_BYTES-1)}).optional(),
  previewImage:z.strictObject(viewportIdentity).optional(),
  defer:enabled.optional(),
  jobId:z.uuid().optional()
}).refine(input=>{
    const reads=[input.viewport,input.previewImage,input.inspectFaces,input.inspectEdges].filter(Boolean).length;
    return reads===0||reads===1&&!input.edit&&!input.presentation&&!input.defer&&!input.jobId;
  })
  .refine(input=>!input.viewportEncoding||input.presentation==="app-viewport")
  .refine(input=>!input.jobId||(!input.edit&&!input.defer));
const holeEditSchema=cadStepHoleParametersSchema.safeExtend({...pick,operation:z.literal("drill-holes"),faceId});
const holeHealEditSchema=cadStepHoleHealParametersSchema.safeExtend({...pick,operation:z.literal("heal-hole")});
const draftEditSchema=cadStepDraftParametersSchema.safeExtend({...pick,operation:z.literal("draft-faces")});
const faceOffsetEditSchema=cadStepFaceOffsetParametersSchema.safeExtend({...pick,operation:z.literal("offset-face")});
const faceReplaceEditSchema=cadStepFaceReplaceParametersSchema.safeExtend({...pick,operation:z.literal("replace-face")});
const faceSplitEditSchema=cadStepFaceSplitParametersWith({...pick,operation:z.literal("split-face")});
const bodySplitEditSchema=cadStepBodySplitParametersSchema.safeExtend({...pick,operation:z.literal("split-body-plane")});
const faceAlignmentEditSchema=cadStepFaceAlignmentEditSchema.safeExtend({operation:z.literal("align-body-to-face")});
const faceMergeEditSchema=cadStepFaceMergeParametersSchema.safeExtend({...pick,operation:z.literal("merge-faces")});
const edgeFinishRemovalEditSchema=cadStepEdgeFinishRemovalParametersSchema.safeExtend({...pick,operation:z.literal("remove-edge-finish")});
const multiFaceOffsetEditSchema=cadStepMultiFaceOffsetParametersSchema.safeExtend({...pick,operation:z.literal("offset-faces")});
const offsetEditSchema=z.discriminatedUnion("operation",[faceOffsetEditSchema,multiFaceOffsetEditSchema]);
function specialistInput<T extends z.ZodType>(edit:T){
  return z.union([
    z.strictObject({...deliveryOptions,edit,defer:enabled.optional()}),
    z.strictObject({...deliveryOptions,jobId:z.uuid()}),
  ]).refine(input=>!input.viewportEncoding||input.presentation==="app-viewport");
}
const holeInputSchema=specialistInput(holeEditSchema),holeHealInputSchema=specialistInput(holeHealEditSchema),draftInputSchema=specialistInput(draftEditSchema),
  faceOffsetInputSchema=specialistInput(offsetEditSchema),faceReplaceInputSchema=specialistInput(faceReplaceEditSchema),
  faceSplitInputSchema=specialistInput(faceSplitEditSchema),faceMergeInputSchema=specialistInput(faceMergeEditSchema),
  bodySplitInputSchema=specialistInput(bodySplitEditSchema),directionalExtrusionInputSchema=specialistInput(cadStepDirectionalExtrusionEditSchema),
  edgeFinishRemovalInputSchema=specialistInput(edgeFinishRemovalEditSchema),faceAlignmentInputSchema=specialistInput(faceAlignmentEditSchema);
const edgeFinishResizeInputSchema=z.union([
  specialistInput(cadStepEdgeFinishResizeEditSchema),z.strictObject({uri,inspectChamfer:cadStepChamferSetbackQuerySchema}),
]);
export type CadImportedStepEdit=z.infer<typeof editSchema>|z.infer<typeof holeEditSchema>|z.infer<typeof holeHealEditSchema>
  |z.infer<typeof draftEditSchema>|z.infer<typeof offsetEditSchema>|z.infer<typeof faceReplaceEditSchema>|z.infer<typeof faceSplitEditSchema>
  |z.infer<typeof bodySplitEditSchema>|z.infer<typeof cadStepDirectionalExtrusionEditSchema>
  |z.infer<typeof faceAlignmentEditSchema>
  |z.infer<typeof faceMergeEditSchema>|z.infer<typeof edgeFinishRemovalEditSchema>|z.infer<typeof cadStepEdgeFinishResizeEditSchema>;
type ImportedStepRequest=Omit<z.infer<typeof inputSchema>,"edit">&{edit?:CadImportedStepEdit;inspectChamfer?:CadStepChamferSetbackQuery};
const specialistSchemas:Record<ImportedStepSpecialist,z.ZodType<ImportedStepRequest>>={
  "drill-holes":holeInputSchema,"heal-hole":holeHealInputSchema,"draft-faces":draftInputSchema,"offset-face":faceOffsetInputSchema,"replace-face":faceReplaceInputSchema,
  "split-face":faceSplitInputSchema,"split-body-plane":bodySplitInputSchema,"extrude-directional":directionalExtrusionInputSchema,
  "merge-faces":faceMergeInputSchema,"remove-edge-finish":edgeFinishRemovalInputSchema,
  "resize-edge-finish":edgeFinishResizeInputSchema,"align-body-to-face":faceAlignmentInputSchema,
};
export type CadImportedStepPending={jobId:string;edit?:CadImportedStepEdit};
export type CadImportedStepImage=Awaited<ReturnType<typeof renderCadPreviewImage>>;
export type CadImportedStepReceipt={file:CadDeliveryLink;stepSha256:string;nativeRuntimeSha256:string;geometry:unknown;
  bodies:Array<{id:string;geometry:unknown}>;referenceSurfaces?:CadImportedStepReferenceSurface[];
  revision?:Record<string,unknown>;image?:CadImportedStepImage;previewMissingFaces?:number;previewSimplified?:true;stepPlanarEdits?:true;
  stepEdgeEdits?:true;stepShellEdits?:true;stepDiameterEdits?:true;stepCylinderRangeEdits?:true;stepProfileEdits?:true;stepHoleEdits?:true;stepDraftEdits?:true;
  stepHoleHealEdits?:true;stepHoleHealCurvedOpenings?:true;
  stepFaceOffsetEdits?:true;stepFaceOffsetFilletEdits?:true;stepFaceOffsetFacetEdits?:true;stepMultiFaceOffsetEdits?:true;
  stepFaceReplaceEdits?:true;stepFaceReplaceReferenceEdits?:true;stepFaceSplitEdits?:true;stepFaceSplitProfileEdits?:true;stepFaceSplitCylinderEdits?:true;
  stepBodySplitEdits?:true;stepDirectionalExtrusionEdits?:true;stepExtrusionToPlaneEdits?:true;stepExtrusionToInclinedPlaneEdits?:true;
  stepSurfaceEdits?:true;stepToroidalTangencyEdits?:true;
  stepFaceMergeEdits?:true;stepEdgeFinishRemovalEdits?:true;stepEdgeFinishResizeEdits?:true;stepChamferSetbackEdits?:true;
  stepFindFacesNearPoint?:true;stepFindEdgesNearPoint?:true;stepFaceDistanceMeasurements?:true;stepFaceAlignmentEdits?:true;stepFaceAlignmentClockingEdits?:true;
  draft:boolean;viewport?:StepViewportAsset};

export function importedStepToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_STEP_TOOL,title:"Preview and repair a STEP solid",
    description:"Open a project STEP or repair URI. Use its current body ID and both hashes. Inputs use metres and degrees. Move, rotate (default pivot is the bounds centre), or cut a box. With stepPlanarEdits, trim by a plane or extrude a planar face from inspectFaces. With stepProfileEdits, extrude-profile uses a local 2D profile with optional arcs and holes for pockets, slots and bosses. The origin is the face centroid unless originMetres is set on the face plane. Local X follows referenceDirection projected onto the plane, or projected world X by default (world Y near an X normal). Local Y follows outward normal cross local X. Set extent to signed metres (positive adds material) or 'through' for an inward through cut. With stepEdgeEdits, use inspectEdges before rounding or beveling. Use fillet-edges to add a fillet to a STEP edge and chamfer-edges to add a chamfer to a STEP edge. Allow a tangent chain explicitly. With stepShellEdits, select openings for shelling or use includeCurved to measure surfaces. When present, analyticSupport reports the cone apex or sphere or torus centre in world metres. A cone axis points towards increasing radius. With stepDiameterEdits, resize a complete cylindrical bore or outer face. If stepCylinderRangeEdits is available, axisRange.startMetres and axisRange.endMetres project onto the cylinder axis and resize only the bounded axial segment. With stepSurfaceEdits, edit-surface accepts signed distanceMetres for analytic normal push/pull, or controlMoves with one-based u, v and a world XYZ deltaMetres. Toroidal push/pull keeps adjacent support planes fixed by default. With stepToroidalTangencyEdits, preserveTangency: true lets independent tangent plane caps move along the axis and reports their new positions. For spline controls, use inspectFaces with includeCurved and controlNetFaceId for the requested face page. If controlNet.normalPull is true, normalPull accepts pointMetres on or near that face and a signed distanceMetres along the original local outward normal. The face point snaps within snapToleranceMetres (default 0.001 m). Positive values pull outward. This moves the chosen point locally while preserving protected boundaries. The readback returns beforeMetres, afterMetres, outwardNormal and the snap distance. A compact, trimmed or periodic spline may return a shape-preserving refined net. Pass only the returned indices marked editable. Boundary controls protect trims, holes and both sides of closed seams. Closed splines also protect internal knot lines with no guaranteed tangency. This includes eligible single-face solids. STEP readback reports boundary position and tangency checks. Continue inspection at nextOffset. For large jobs set defer, then poll with uri and jobId. Save the revised copy when ready. Cards can request app-viewport.",
    inputSchema:modelingStepEditJsonSchema(inputSchema),
    annotations:{destructiveHint:false,readOnlyHint:false,idempotentHint:false,openWorldHint:false},
    ...(apps?{_meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}}:{})};
}

export function importedStepHoleToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_STEP_HOLE_TOOL,title:"Drill STEP holes, counterbores and countersinks",
    description:"Create blind or through holes and finish a matching pilot bore on a planar STEP face. Use cedge_edit_step and inspectFaces to obtain the current body, planar face ID and both hashes. Set edit.operation to drill-holes. Supply bore diameter and a positive depth from the face or 'through'. Optional seat takes a counterbore diameter and depth, or a countersink diameter and included angle. Up to 32 centers use world XYZ metres on that face. The centroid is used when centersMetres is omitted. All dimensions are metres or degrees. Save the validated revised copy with cedge_save_cad_export. For background work set defer then use the original URI and jobId.",
    inputSchema:{...modelingJsonSchema(holeInputSchema),type:"object",required:["uri"]},
    annotations:{destructiveHint:false,readOnlyHint:false,idempotentHint:false,openWorldHint:false},
    ...(apps?{_meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}}:{})};
}

export function importedStepHoleHealToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_STEP_HOLE_HEAL_TOOL,title:"Heal a STEP hole and restore its openings",
    description:"Fill a plain, stepped or countersunk blind or through hole with planar openings in one STEP solid. With stepHoleHealCurvedOpenings, an eligible blind hole can also open on a cylindrical outer wall whose axis is perpendicular to the bore. With stepHoleHealEdits, inspect faces with includeCurved and select one internal cylindrical bore wall as faceId for heal-hole. Use the current body ID and both version hashes from cedge_edit_step. The verified preview reports the removed hole faces, surfaces restored at the openings and added material in cubic metres. For a cylindrical opening, it also gives the restored area in square metres. Save with cedge_save_cad_export. For background work, set defer and then poll with the original URI and jobId.",
    inputSchema:{...modelingJsonSchema(holeHealInputSchema),type:"object",required:["uri"]},
    annotations:{destructiveHint:false,readOnlyHint:false,idempotentHint:false,openWorldHint:false},
    ...(apps?{_meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}}:{})};
}

export function importedStepDraftToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_STEP_DRAFT_TOOL,title:"Taper STEP side faces about a neutral plane",
    description:"Set the absolute, nonzero draft angle in degrees on STEP side faces while preserving the neutral face footprint. Use inspectFaces to obtain source face IDs and both version hashes. Select one planar neutral face and distinct planar sides, axial cylinders or cones. A positive angle tilts the wall into the solid along the pull direction from the neutral face. A negative angle tilts it outward. Allow includeTangentChain only when connected faces should also be tapered. The preview reports measured angles from the revised STEP. Save the revised copy with cedge_save_cad_export. For background work use defer, then poll with the original URI and jobId.",
    inputSchema:{...modelingJsonSchema(draftInputSchema),type:"object",required:["uri"]},
    annotations:{destructiveHint:false,readOnlyHint:false,idempotentHint:false,openWorldHint:false},
    ...(apps?{_meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}}:{})};
}

export function importedStepFaceOffsetToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_STEP_FACE_OFFSET_TOOL,title:"Offset STEP planar faces and rejoin adjacent surfaces",
    description:`Push or pull STEP planar faces along their own outward normals. Distances in metres are positive outward and negative inward. Use offset-face for one face or offset-faces with stepMultiFaceOffsetEdits for 2–${CAD_STEP_MULTI_FACE_OFFSET_LIMIT} distinct faces of one solid. For a shared push/pull, add the same signed delta to each face's draft distance and send each resulting distanceMetres with its faceId. You can specify different distances for individual faces. Adjacent surfaces retain their supports by default. Single-face edits can use preserveFillets: true with stepFaceOffsetFilletEdits to retain compatible tangent cylindrical fillet radii, or preserveFacetLayout: true with stepFaceOffsetFacetEdits to retain a straight-edged end outline and its facet layout. Triangular transitions that touch only an end vertex may change angle. Obtain the face IDs and both version hashes with cedge_edit_step and inspectFaces. The preview measures each group movement in faceOffsets and reports any retained fillet radii or changes in facet angles for single-face edits. Save it with cedge_save_cad_export. For background work, set defer, then poll with the original URI and jobId.`,
    inputSchema:{...modelingJsonSchema(faceOffsetInputSchema),type:"object",required:["uri"]},
    annotations:{destructiveHint:false,readOnlyHint:false,idempotentHint:false,openWorldHint:false},
    ...(apps?{_meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}}:{})};
}

export function importedStepFaceReplaceToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_STEP_FACE_REPLACE_TOOL,title:"Replace a planar STEP face",
    description:"With stepFaceReplaceEdits, replace one planar face on a STEP solid and rejoin neighboring faces on their existing supports. Specify targetPlane.pointMetres and a nonzero targetPlane.normal of either sign. When stepFaceReplaceReferenceEdits is available, targetPlane can instead contain reference with the bodyId and faceId of a different planar face in the same pinned STEP. An optional signed offsetMetres moves the target along the reference face's outward normal and defaults to zero. Obtain the face IDs and both version hashes with cedge_edit_step and inspectFaces. The verified preview reports the new plane, turn angle, and material added and removed in cubic metres. Save with cedge_save_cad_export. For background work, set defer and then poll with the original URI and jobId.",
    inputSchema:{...modelingJsonSchema(faceReplaceInputSchema),type:"object",required:["uri"]},
    annotations:{destructiveHint:false,readOnlyHint:false,idempotentHint:false,openWorldHint:false},
    ...(apps?{_meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}}:{})};
}

export function importedStepFaceSplitToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_STEP_FACE_SPLIT_TOOL,title:"Split a STEP face into patches",
    description:"Split a planar face or a complete cylindrical band into selectable patches. With stepFaceSplitEdits, use an infinite straight line through line.startMetres and line.endMetres on the selected plane. With stepFaceSplitProfileEdits, use a closed profile inside the face. A polygon has 3 to 64 pointsMetres and closes automatically. A circle takes centerMetres and radiusMetres. Use at least 0.001 mm between line points or adjacent polygon vertices. With stepFaceSplitCylinderEdits, cylinder.stationsMetres takes one to eight world XYZ points projected onto the cylinder axis. Keep at least 0.001 mm between projected cuts and from both band ends. Points use world XYZ metres. Use cedge_edit_step and inspectFaces for the body, face and hashes. The verified faceSplit reports planar patch IDs, areas and split length. A closed profile also reports regionFaceId. A cylindrical split reports stations and band face IDs in cylinderSplit. Save with cedge_save_cad_export. For background work, set defer and poll with the same URI and jobId.",
    inputSchema:{...modelingJsonSchema(faceSplitInputSchema),type:"object",required:["uri"]},
    annotations:{destructiveHint:false,readOnlyHint:false,idempotentHint:false,openWorldHint:false},
    ...(apps?{_meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}}:{})};
}

export function importedStepBodySplitToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_STEP_BODY_SPLIT_TOOL,title:"Split a STEP solid by a plane and keep both sides",
    description:"With stepBodySplitEdits, divide one existing STEP solid by a plane and retain every resulting solid. Give the current body ID, both hashes, a world pointMetres and a nonzero normal. The plane must cross the interior. Its normal defines the positive and negative sides. The verified bodySplit lists the pieces, their volumes and cut areas, and the exact cut face IDs. Other parts are preserved. For background previews, set defer and poll with the same URI and jobId. Save the verified result with cedge_save_cad_export.",
    inputSchema:{...modelingJsonSchema(bodySplitInputSchema),type:"object",required:["uri"]},
    annotations:{destructiveHint:false,readOnlyHint:false,idempotentHint:false,openWorldHint:false},
    ...(apps?{_meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}}:{})};
}

export function importedStepDirectionalExtrusionToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_STEP_DIRECTIONAL_EXTRUSION_TOOL,title:"Extrude a STEP face or profile along a vector or to a plane",
    description:"Use the chosen source body, planar face and both hashes. With stepDirectionalExtrusionEdits, supply a finite world XYZ deltaMetres. With stepExtrusionToPlaneEdits, target can identify another parallel face in this STEP by bodyId and faceId. With stepExtrusionToInclinedPlaneEdits, target can also identify an inclined plane. The default follows the signed source normal. Optional target.direction defines a forward world XYZ ray. Normal travel must be at least 0.001 mm. Outward adds material and inward cuts it. A closed profile can include arcs, holes and placement. The verified directionalExtrusion reports the actual vector, end face and material change. An inclined cap also includes its measured normal and area. Save with cedge_save_cad_export. For background work, set defer and poll with the same URI and jobId.",
    inputSchema:{...modelingJsonSchema(directionalExtrusionInputSchema),type:"object",required:["uri"]},
    annotations:{destructiveHint:false,readOnlyHint:false,idempotentHint:false,openWorldHint:false},
    ...(apps?{_meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}}:{})};
}

export function importedStepFaceAlignmentToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_STEP_FACE_ALIGNMENT_TOOL,title:"Align a STEP body to another body's planar face",
    description:"Rigidly rotate and move the chosen STEP body by matching one of its planar faces to a planar datum on another body. Use the current body and face IDs and both hashes. Set orientation to opposed or same, and placement to project for transverse position or center for centroid alignment. With stepFaceAlignmentClockingEdits, optional nonzero clockingDegrees adds a right-hand in-plane rotation around the datum's outward normal after aligning the face normals. Signed gapMetres follows that same normal. The result reports the verified face and measured rotations and gap. Save with cedge_save_cad_export. For background work, set defer and poll with the same URI and jobId.",
    inputSchema:{...modelingJsonSchema(faceAlignmentInputSchema),type:"object",required:["uri"]},
    annotations:{destructiveHint:false,readOnlyHint:false,idempotentHint:false,openWorldHint:false},
    ...(apps?{_meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}}:{})};
}

export function importedStepFaceMergeToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_STEP_FACE_MERGE_TOOL,title:"Join adjacent STEP faces",
    description:"With stepFaceMergeEdits, merge 2 to 16 distinct faces from one solid along their shared edges. All selected faces must lie on the same plane, cylinder, cone, sphere or torus and form an edge-connected selection. Use cedge_edit_step and inspectFaces with includeCurved to obtain the body ID, face IDs and both version hashes. The verified faceMerge reports the merged face ID, area, and the count and total length of the removed dividing edges. Save with cedge_save_cad_export. For background work, set defer and poll with the same URI and jobId.",
    inputSchema:{...modelingJsonSchema(faceMergeInputSchema),type:"object",required:["uri"]},
    annotations:{destructiveHint:false,readOnlyHint:false,idempotentHint:false,openWorldHint:false},
    ...(apps?{_meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}}:{})};
}

export function importedStepEdgeFinishRemovalToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_STEP_EDGE_FINISH_REMOVAL_TOOL,title:"Restore sharp STEP edges",
    description:"With stepEdgeFinishRemovalEdits, restore the sharp intersection behind selected existing rounded or bevelled transition faces. Use cedge_edit_step and inspectFaces with includeCurved to obtain the current body ID, face IDs and both hashes. Set finish to fillet or chamfer, and select one to sixteen distinct transition face IDs on the same solid. Each selected transition must join two compatible supporting surfaces. The verified edgeFinishRemoval reports restored edge IDs and lengths and material added and removed in cubic metres. Use inspectEdges on the revised STEP to examine the restored sharp edges. Save with cedge_save_cad_export. For background work, set defer and poll with the same URI and jobId.",
    inputSchema:{...modelingJsonSchema(edgeFinishRemovalInputSchema),type:"object",required:["uri"]},
    annotations:{destructiveHint:false,readOnlyHint:false,idempotentHint:false,openWorldHint:false},
    ...(apps?{_meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}}:{})};
}

export function importedStepEdgeFinishResizeToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_STEP_EDGE_FINISH_RESIZE_TOOL,title:"Change an existing STEP transition size",
    description:"With stepEdgeFinishResizeEdits, resize an existing fillet or chamfer in one STEP edit. Use cedge_edit_step and inspectFaces with includeCurved to get the current IDs and hashes. Set sizeMetres to the fillet radius or the equal chamfer setback for up to sixteen transitions. With stepChamferSetbackEdits, read one chamfer's two support IDs and current distances with inspectChamfer, then provide one transition and two independent setbacks in metres. The verified edgeFinishResize reports the source and result dimensions in selection order and material added and removed in cubic metres. Save with cedge_save_cad_export. For background edits, set defer and poll with the same URI and jobId.",
    inputSchema:{...modelingJsonSchema(edgeFinishResizeInputSchema),type:"object",required:["uri"]},
    annotations:{destructiveHint:false,readOnlyHint:false,idempotentHint:false,openWorldHint:false},
    ...(apps?{_meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}}:{})};
}

export const importedStepAction=(link:CadDeliveryLink)=>({operation:CAD_IMPORTED_STEP_TOOL,arguments:{uri:link.uri}});

const messages:Record<string,string>={
  cad_step_surface_unavailable:"当前 STEP 内核未启用曲面推拉与控制点编辑。",
  cad_step_surface_invalid:"本次曲面编辑无法保留有效实体与相邻接缝。请选可编辑的内部控制点，或缩小推拉距离。",
  cad_step_normal_pull_point:"拾取点无法唯一定位到所选自由曲面的内部。请在曲面内重新拾取。",
  cad_step_normal_pull_locked:"这个点的位移会影响受保护的边界。请向曲面内部重新拾取，或缩小位移。",
  cad_step_surface_toroidal_tangency_unavailable:"当前 STEP 内核未启用圆环面保相切推拉。",
  cad_step_surface_torus_misses_plane:"偏移后的圆环面无法接到固定端面。可缩小位移，或在允许端面随动时选保留相切。",
  cad_step_surface_torus_tangency_invalid:"保留相切需要能独立移动的相切平面端盖。请选择可随动的端盖，或尝试固定相邻端面。",
  cad_step_edge_finish_resize_unavailable:"当前 STEP 内核未启用已有圆角或倒角的尺寸修改。",
  cad_step_edge_finish_resize_target:"请选择要改尺寸的已有圆角面或倒角面。",
  cad_step_edge_finish_resize_support:"所选过渡面必须连接两个兼容的支撑面。",
  cad_step_edge_finish_resize_size:"请输入与当前尺寸不同且适合相邻支撑面的尺寸。单一尺寸模式适用于等距倒角。两侧退距不同时，请分别输入。",
  cad_step_chamfer_setback_unavailable:"当前 STEP 内核尚未启用倒角两侧独立退距。",
  cad_step_edge_finish_resize_invalid:"改变尺寸后的圆角或倒角未通过验证。请调整尺寸或选面。",
  cad_step_edge_finish_removal_unavailable:"当前 STEP 内核未启用去圆角和去倒角。",
  cad_step_edge_finish_removal_target:"请选择要去除的圆角面或倒角面。",
  cad_step_edge_finish_removal_support:"所选过渡面必须连接两个可以恢复共边的支撑面。",
  cad_step_edge_finish_removal_invalid:"未能在保留有效实体的情况下恢复原锐边。请调整选面。",
  cad_step_face_merge_unavailable:"当前 STEP 内核未启用相邻面合并。",
  cad_step_face_merge_target:"请选择同一个实体上的不同面。",
  cad_step_face_merge_support:"请选择同一个解析曲面上的面，例如同一个平面或圆柱面。",
  cad_step_face_merge_adjacency:"请选择能通过共边相连的面。",
  cad_step_face_merge_invalid:"合并后无法保留原实体的几何。请调整选面。",
  cad_step_face_split_unavailable:"当前 STEP 内核未启用平面分割。",
  cad_step_body_split_unavailable:"当前 STEP 内核未启用平面分割实体。",
  cad_step_body_split_plane:"请提供有效的切割平面，法向量长度必须大于零。",
  cad_step_body_split_outside:"请调整切割平面，使它穿过所选实体的内部。",
  cad_step_body_split_limit:"这次切割产生的独立实体过多。请调整切割平面。",
  cad_step_body_split_invalid:"这次分割无法同时保留装配和切割两侧。请调整切割平面。",
  cad_step_directional_extrusion_unavailable:"当前 STEP 内核未启用定向拉伸。",
  cad_step_directional_extrusion_target:"请选择实体上可用于定向拉伸的平面。",
  cad_step_directional_extrusion_direction:"请输入穿过所选平面的位移，法向分量至少为 0.001 毫米。",
  cad_step_directional_extrusion_profile:"请检查封闭轮廓及其在所选平面上的位置。",
  cad_step_directional_extrusion_invalid:"定向拉伸后无法验证完整端面。请检查位移和轮廓。",
  cad_step_face_alignment_unavailable:"当前 STEP 内核未启用按基准面对齐。",
  cad_step_face_alignment_clocking_unavailable:"当前 STEP 内核未启用面内转角，请更新内核后再试。",
  cad_step_face_alignment_target:"请分别从两个不同实体上选择平面。",
  cad_step_face_alignment_placement:"请检查面朝向、横向对齐方式、指定间隙和面内转角。",
  cad_step_face_alignment_unchanged:"当前两个面已满足所选朝向、位置和间隙。",
  cad_step_face_alignment_invalid:"对齐后无法核对两个面或装配，请重新选择基准面。",
  cad_step_extrusion_to_plane_unavailable:"当前 STEP 内核未启用到指定面拉伸。",
  cad_step_extrusion_to_plane_target:"请选择同一 STEP 中另一个可到达的平面，并检查拉伸方向。",
  cad_step_face_split_profile_unavailable:"当前 STEP 内核未启用封闭轮廓分面。",
  cad_step_face_split_profile_invalid:"请输入有效的圆形或不自交的封闭多边形。",
  cad_step_face_split_profile_plane:"请让封闭轮廓落在所选平面上。",
  cad_step_face_split_profile_boundary:"请把封闭轮廓放在所选面的内部，离开外缘和孔边。",
  cad_step_face_split_cylinder_unavailable:"当前 STEP 内核未启用圆柱分段。",
  cad_step_face_split_cylinder_target:"请选择可完整环切的直圆柱段，可选外圆或圆孔。",
  cad_step_face_split_cylinder_bounds:"请将每处轴向分割位置选在圆柱段的两端之间。",
  cad_step_face_split_cylinder_spacing:"请让各分割位置之间，以及分割位置与两端之间，至少相距 0.001 毫米。",
  cad_step_face_split_cylinder_invalid:"这次圆柱分段无法保留原实体的几何。请调整分割位置。",
  cad_step_face_split_target:"请选择要分割的平面。",
  cad_step_face_split_line:"请让分割线的两个参考点落在所选平面上。",
  cad_step_face_split_no_change:"请让分割线穿过所选面的内部，将它分成多个区域。",
  cad_step_face_split_invalid:"这次分割无法保留原实体的几何。请调整分割线。",
  cad_step_face_replace_unavailable:"当前 STEP 内核未启用平面换面。",
  cad_step_face_replace_reference_unavailable:"当前 STEP 内核未启用参考面换面。",
  cad_step_face_replace_reference:"请在当前 STEP 中选取另一张平面作为参考面。",
  cad_step_face_replace_no_change:"目标平面与原平面重合。请调整位置或角度。",
  cad_step_face_replace_target:"请选择要替换的平面。",
  cad_step_face_replace_invalid:"目标平面无法保留相邻面的曲面和实体结构。请调整目标平面或重新选面。",
  cad_step_hole_heal_unavailable:"当前 STEP 内核未启用封孔补面。",
  cad_step_hole_heal_target:"请选择要封闭的孔的圆柱内壁。",
  cad_step_hole_heal_unsupported:"所选孔无法识别为完整的同轴孔。请重新选孔。",
  cad_step_hole_heal_invalid:"无法封闭该孔并恢复孔口平面。请重新选孔。",
  cad_step_face_offset_unavailable:"当前 STEP 内核未启用平面移面。",
  cad_step_face_offset_fillet_unavailable:"当前 STEP 内核未启用保圆角移面。",
  cad_step_face_offset_fillet:"当前端面和距离无法保住相切圆角与相邻直壁。请调整移动量或重新选面。",
  cad_step_face_offset_facet_unavailable:"当前 STEP 内核未启用保留分面的端面移动。",
  cad_step_face_offset_facet:"当前端面和距离无法保住端面轮廓和分面。请调整移动量或重新选面。",
  cad_step_multi_face_offset_unavailable:"当前 STEP 内核未启用多面推拉。",
  cad_step_multi_face_offset_invalid:"所选平面无法按指定距离一起移动并保住相邻面与实体结构。请调整移动量或重新选面。",
  cad_step_job_mismatch:"请使用启动该 STEP 修改任务的工具查询。",
  cad_step_face_offset_size:"移动距离低于当前平面的精度，请增大移动量。",
  cad_step_face_offset_coupled:"移动这个面会同时改变其他特征，请改选可独立移动的端面。",
  cad_step_face_offset_topology:"移动会合并、拆分或移除已有面，请调整距离或重新选面。",
  cad_step_face_offset_invalid:"这个距离无法保留相邻曲面和实体结构。请缩小距离或重新选面。",
  cad_step_draft_unavailable:"当前 STEP 内核未启用侧壁拔模。",
  cad_step_draft_tangent_chain:"所选侧壁与其他面相切。请选择整组相切面，或允许相切面一同调整。",
  cad_step_draft_no_change:"所选侧壁已达到指定斜度。",
  cad_step_draft_neutral:"请选择能够保留原轮廓的平面作为基准面。",
  cad_step_draft_face:"请选择平面侧壁，或轴线垂直于基准面的圆柱面或圆锥面。",
  cad_step_draft_invalid:"指定角度无法形成有效的侧壁交接。请调整角度或重新选面。",
  cad_step_hole_unavailable:"当前 STEP 内核未启用工程孔。",
  cad_step_hole_position:"请把孔中心和孔口放在所选平面内。",
  cad_step_hole_overlap:"孔口相交或相切。请增大孔位间距，或减小孔径。",
  cad_step_hole_seat:"当前材料厚度或孔深不足以形成指定孔座和孔底。请检查孔深和孔座尺寸。",
  cad_step_hole_invalid:"指定孔位和尺寸无法生成有效实体。",
  cad_step_profile_unavailable:"当前 STEP 内核未启用轮廓拉伸。",
  cad_step_profile_outside:"轮廓需要与选中的平面有面积重叠。请调整轮廓位置或重新选面。",
  cad_step_profile_frame:"请把轮廓原点放在选定平面上，并指定沿该平面有投影的参考方向。",
  cad_step_profile_invalid:"轮廓或拉伸范围无法生成有效实体。请检查轮廓、尺寸和深度。",
  cad_step_job_expired:"修改任务已过期，请从当前版本重新提交。",
  cad_step_solid_count:"这个 STEP 的实体数量超过当前内核上限。可以从原 CAD 导出需要修改的子装配。",
  cad_step_assembly_unavailable:"当前修改无法保留源装配结构。原版本可以继续查看和下载。",
  cad_step_readback_failed:"STEP 导出的几何未通过复核。仍可查看和下载当前版本。",
  cad_step_stale:"版本或内核已变化。请重新打开 STEP 并选择实体。",
  cad_step_target_missing:"所选实体、面或边不在当前版本中。请重新选择。",
  cad_step_planar_unavailable:"当前 STEP 内核还未启用平面编辑。",
  cad_step_face_not_planar:"请选择实体上的平面。",
  cad_step_edge_unavailable:"当前 STEP 内核还未启用圆角和倒角。",
  cad_step_edge_unsupported:"请选择两面相交且可编辑的边。",
  cad_step_edge_tangent_chain:"该边需要与相切边一起处理。请选择完整边链，或允许沿相切边延续。",
  cad_step_edge_size:"指定的圆角半径或倒角距离放不下。请减小尺寸或调整选边。",
  cad_step_shell_unavailable:"当前 STEP 内核还未启用抽壳和曲面测量。",
  cad_step_shell_openings:"抽壳需要保留至少一个面形成壳壁。",
  cad_step_shell_invalid:"当前开口和壁厚无法生成有效的壳体。请减小壁厚或调整开口面。",
  cad_step_diameter_unavailable:"当前 STEP 内核尚未启用圆柱面改径。",
  cad_step_diameter_range_unavailable:"当前 STEP 内核尚未启用指定轴段改径。",
  cad_step_diameter_range_bounds:"请将两处轴向位置选在当前圆柱形段的两端之间。",
  cad_step_diameter_range_length:"请让两处轴向位置至少相距 0.001 毫米。",
  cad_step_diameter_range_invalid:"指定直径无法保留其余轴段，请调整直径或轴段范围。",
  cad_step_diameter_face:"请选择两端由平面限定的完整圆柱面，可选择孔壁或外圆。",
  cad_step_diameter_size:"请输入与当前尺寸不同、且高于零件几何公差的目标直径。",
  cad_step_diameter_invalid:"指定直径无法保留这里的端面或相邻几何，请调整直径后重试。",
  cad_step_unsupported:"这个 STEP 包含当前无法读取的几何。可以继续下载原文件。",
  cad_step_invalid:"文件内容无法作为 STEP 读取。",
  cad_step_edit_failed:"没有生成有效修复。请检查选中的实体、偏移量或切除范围。",
  cad_model_budget:"这个 STEP 或预览超过当前大小限制。",
  cad_model_timeout:"STEP 处理超时。请重试当前版本。",
  cad_model_busy:"CAD 处理繁忙。请稍后重试当前版本。",
  cad_image_busy:"模型预览繁忙。请重试当前版本。",
  cad_image_timeout:"静态模型预览超时，请重试预览。",
};
const failed=(message:string,kind="foundry_cad_step_failed",expired=false):McpCallToolResult=>({isError:true,content:[{type:"text",text:message}],
  structuredContent:{kind,ok:false,...(expired?{expired:true}:{})}});
function codedStepFailure(code:string,message:string):McpCallToolResult{
  const result=failed(message);
  return {...result,structuredContent:{...result.structuredContent,failure:{code}}};
}
export function importedStepFindTopologyToolDefinition(apps:boolean,geometry:"faces"|"edges"):McpToolDefinition {
  const edges=geometry==="edges";
  return {name:edges?CAD_IMPORTED_STEP_FIND_EDGES_TOOL:CAD_IMPORTED_STEP_FIND_FACES_TOOL,title:`Find STEP ${geometry} near a world point`,
    description:(edges?"Find the nearest points on editable STEP edges of one body for fillet or chamfer selection. Newer workers also return the two adjacent face IDs. Optional faceId limits matches to edges of that current face. A corner may return multiple edges. ":
      "Find the nearest points on the trimmed STEP faces of one body. Newer workers identify each surface type and report its outward world normal where defined. A shared edge can match multiple faces. ")+
      `Use the current STEP URI, body ID and both hashes from cedge_edit_step. Enter world XYZ and a search tolerance in metres. Return up to 16 ${geometry} in distance order. Confirm a candidate before editing and refresh the query after an edit or reopen.`,
    inputSchema:modelingJsonSchema(edges?findEdgesInputSchema:findFacesInputSchema),
    annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true},
    ...(apps?{_meta:{ui:{visibility:["model","app"]},"openai/widgetAccessible":true}}:{})};
}

export async function findImportedStepTopology(value:unknown,access:CadDeliveryAccess,geometry:"faces"|"edges",signal?:AbortSignal):Promise<McpCallToolResult> {
  const edges=geometry==="edges",label=edges?"边":"面",failurePrefix=`cad_step_find_${geometry}_`;
  const parsed=(edges?findEdgesInputSchema:findFacesInputSchema).safeParse(value);
  if(!parsed.success)return codedStepFailure(failurePrefix+"input","请填写当前 STEP 版本、实体、XYZ 坐标和米制搜索公差。");
  const find=edges?access.importedStepFindEdgesNearPoint?.bind(access):access.importedStepFindFacesNearPoint?.bind(access);
  if(!find)return codedStepFailure(failurePrefix+"unavailable",`当前连接暂未启用坐标查${label}。`);
  const {uri:sourceUri,...query}=parsed.data;
  try{
    const reference=parseCadDelivery(sourceUri);
    if((reference.kind!=="project-file"&&reference.kind!=="step-repair")||!(/\.(step|stp)$/iu.test(reference.name)))
      return codedStepFailure(failurePrefix+"input","请选择当前 STEP 文件。");
    if(reference.sha256!==query.stepSha256)return codedStepFailure("cad_step_stale",messages.cad_step_stale!);
    const result=await find(reference,query,signal);
    const matchesQuery=edges?cadStepFindEdgesNearPointResultMatches(result,query):cadStepFindFacesNearPointResultMatches(result,query);
    if(result.nativeRuntimeSha256!==query.runtimeSha256||!matchesQuery)
      return codedStepFailure(failurePrefix+"unverified","无法核对查找结果，请重新打开当前 STEP。");
    const {bodyId,pointMetres,toleranceMetres,stepSha256,nativeRuntimeSha256,matches,truncated}=result;
    return {content:[{type:"text",text:matches.length
      ?`找到 ${matches.length} 个候选${label}。${truncated?`还有候选${label}，可缩小搜索公差。`:""}`:`搜索公差范围内没有${label}。`}],
      structuredContent:{kind:`foundry_cad_step_${geometry}_near_point`,ok:true,bodyId,pointMetres,toleranceMetres,
        stepSha256,nativeRuntimeSha256,matches,truncated,...(edges&&"faceId" in result&&result.faceId?{faceId:result.faceId}:{})}};
  }catch(error){
    signal?.throwIfAborted();
    const code=String((error as {code?:unknown})?.code??"");
    if(code===failurePrefix+"unavailable")return codedStepFailure(code,`当前 CAD 内核暂未启用坐标查${label}。`);
    if(code===failurePrefix+"failed")return codedStepFailure(code,`当前 STEP 无法完成坐标查${label}，请确认所选实体和坐标。`);
    if(code==="cad_step_stale")return codedStepFailure(code,messages.cad_step_stale!);
    return codedStepFailure(failurePrefix+"failed",`无法读取这版 STEP 的${label}，请重新打开文件后再试。`);
  }
}

const faceDistanceInputSchema=cadStepFaceDistanceQuerySchema.safeExtend({uri});
export function importedStepFaceDistanceToolDefinition(apps:boolean):McpToolDefinition {
  return {name:CAD_IMPORTED_STEP_FACE_DISTANCE_TOOL,title:"Measure STEP face distance and planar angle",
    description:"Measure the least distance between two distinct trimmed faces in one STEP file, including faces on different bodies. Use current body IDs, face IDs and both hashes from cedge_edit_step or the coordinate face lookup. The two nearest world points and distance are in metres. For two planar faces a supported worker also reports the smaller plane angle and the angle between the outward normals in degrees.",
    inputSchema:modelingJsonSchema(faceDistanceInputSchema),
    annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true},
    ...(apps?{_meta:{ui:{visibility:["model","app"]},"openai/widgetAccessible":true}}:{})};
}

export async function measureImportedStepFaceDistance(value:unknown,access:CadDeliveryAccess,signal?:AbortSignal):Promise<McpCallToolResult> {
  const parsed=faceDistanceInputSchema.safeParse(value);
  if(!parsed.success)return codedStepFailure("cad_step_face_distance_input","请选择当前 STEP 上两个不同的面，并提供当前版本标识。");
  if(!access.importedStepFaceDistance)
    return codedStepFailure("cad_step_face_distance_unavailable","当前连接暂未启用面间距测量。");
  const {uri:sourceUri,...query}=parsed.data;
  try{
    const reference=parseCadDelivery(sourceUri);
    if((reference.kind!=="project-file"&&reference.kind!=="step-repair")||!(/\.(step|stp)$/iu.test(reference.name)))
      return codedStepFailure("cad_step_face_distance_input","请选择当前 STEP 文件。");
    if(reference.sha256!==query.stepSha256)return codedStepFailure("cad_step_stale",messages.cad_step_stale!);
    const result=await access.importedStepFaceDistance(reference,query,signal);
    if(result.nativeRuntimeSha256!==query.runtimeSha256||!cadStepFaceDistanceResultMatches(result,query))
      return codedStepFailure("cad_step_face_distance_unverified","无法核对这两个面的测量结果，请重新打开 STEP。");
    const {first,second,stepSha256,nativeRuntimeSha256,firstPointMetres,secondPointMetres,distanceMetres,planeAngle}=result;
    const angleText=planeAngle?` 平面夹角 ${Number(planeAngle.degrees.toPrecision(9))}°，外法向夹角 ${Number(planeAngle.normalDegrees.toPrecision(9))}°。`:"";
    return {content:[{type:"text",text:`两个面的最小距离为 ${Number((distanceMetres*1000).toPrecision(9))} mm。${angleText}`}],
      structuredContent:{kind:"foundry_cad_step_face_distance",ok:true,first,second,stepSha256,nativeRuntimeSha256,
        firstPointMetres,secondPointMetres,distanceMetres,...(planeAngle?{planeAngle}:{})}};
  }catch(error){
    signal?.throwIfAborted();
    const code=String((error as {code?:unknown})?.code??"");
    if(code==="cad_step_face_distance_unavailable")return codedStepFailure(code,"当前 CAD 内核暂未启用面间距测量。");
    if(code==="cad_step_stale")return codedStepFailure(code,messages.cad_step_stale!);
    if(code==="cad_step_target_missing")return codedStepFailure(code,"当前 STEP 版本里找不到所选的面，请重新选面。");
    return codedStepFailure("cad_step_face_distance_failed","无法测量这两个面，请检查所选面或重新打开 STEP。");
  }
}
const picture=(image:CadImportedStepImage)=>({type:"image" as const,mimeType:image.mimeType,data:image.data});

function pendingStep(uri:string,job:CadImportedStepPending):McpCallToolResult {
  if(!job.edit)return {content:[{type:"text",text:"正在打开 STEP 模型。"}],structuredContent:{
    kind:"foundry_cad_step_open_pending",ok:true,uri,jobId:job.jobId,retryAfterMs:1500}};
  let edit:Record<string,unknown>=job.edit;
  if((job.edit.operation==="extrude-profile"||job.edit.operation==="extrude-directional")&&job.edit.profile){
    const {profile,...placement}=job.edit;
    edit={...placement,profileSha256:cadDigest(profile)};
  }
  return {content:[{type:"text",text:"正在生成 STEP 修改预览。"}],structuredContent:{
    kind:"foundry_cad_step_edit_pending",ok:true,uri,jobId:job.jobId,edit,retryAfterMs:2500}};
}

function compressedStepViewport(bytes:Buffer){
  try{
    // Keep the compressed inline payload within the budget of one existing mesh page.
    const compressed=gzipSync(bytes,{level:1,maxOutputLength:STEP_VIEWPORT_PAGE_BYTES});
    return {encoding:"gzip+base64",sizeBytes:compressed.length,data:compressed.toString("base64")};
  }catch{return undefined;}
}

export async function callImportedStep(value:unknown,access:CadDeliveryAccess,signal?:AbortSignal,specialist?:ImportedStepSpecialist):Promise<McpCallToolResult&{_meta?:Record<string,unknown>}> {
  const schema:z.ZodType<ImportedStepRequest>=specialist?specialistSchemas[specialist]:inputSchema;
  const parsed=schema.safeParse(value);
  if(!parsed.success||!access.importedStep){
    if(!parsed.success&&access.importedStep&&specialist==="align-body-to-face"&&value&&typeof value==="object"&&"edit" in value){
      const issue=faceAlignmentEditSchema.safeParse(value.edit).error?.issues;
      if(issue?.length===1&&issue[0]?.path[0]==="target")
        return codedStepFailure("cad_step_face_alignment_target",messages.cad_step_face_alignment_target!);
      if(issue?.length===1&&issue[0]?.path[0]==="clockingDegrees")
        return codedStepFailure("cad_step_face_alignment_placement",messages.cad_step_face_alignment_placement!);
    }
    if(!parsed.success&&access.importedStep&&specialist==="split-body-plane"&&value&&typeof value==="object"&&"edit" in value){
      const invalid=bodySplitEditSchema.safeParse(value.edit).error?.issues;
      if(invalid?.length===1&&invalid[0]?.code==="custom"&&invalid[0].path[0]==="normal")
        return codedStepFailure("cad_step_body_split_plane",messages.cad_step_body_split_plane!);
    }
    if(!parsed.success&&access.importedStep&&specialist==="extrude-directional"&&value&&typeof value==="object"&&"edit" in value){
      const target=value.edit&&typeof value.edit==="object"&&"target" in value.edit;
      const invalid=(target?cadStepDirectionalExtrusionTargetEditSchema:cadStepDirectionalExtrusionVectorEditSchema).safeParse(value.edit).error?.issues;
      if(target&&invalid?.length===1&&invalid[0]?.code==="custom"&&invalid[0].path[0]==="target")
        return codedStepFailure("cad_step_extrusion_to_plane_target",messages.cad_step_extrusion_to_plane_target!);
      if(!target&&invalid?.length===1&&invalid[0]?.code==="custom"&&invalid[0].path[0]==="deltaMetres")
        return codedStepFailure("cad_step_directional_extrusion_direction",messages.cad_step_directional_extrusion_direction!);
    }
    return failed("请选择 STEP 版本，并使用当前实体和米制参数。");
  }
  try{
    const reference=parseCadDelivery(parsed.data.uri);
    if((reference.kind!=="project-file"&&reference.kind!=="step-repair")||!(/\.(step|stp)$/iu.test(reference.name)))return failed("请选择 STEP 文件。");
    if(parsed.data.inspectChamfer){
      const query=parsed.data.inspectChamfer;
      if(query.stepSha256!==reference.sha256)return failed(messages.cad_step_stale!);
      if(!access.importedStepChamferSetbacks)
        return codedStepFailure("cad_step_chamfer_setback_unavailable",messages.cad_step_chamfer_setback_unavailable!);
      const measured=await access.importedStepChamferSetbacks(reference,query,signal);
      if(measured.nativeRuntimeSha256!==query.runtimeSha256||!cadStepChamferSetbackInspectionMatches(measured,query))
        return failed("无法核对当前倒角的两侧退距。请重新打开 STEP。");
      const {bodyId,stepSha256,nativeRuntimeSha256,faceId,supports}=measured;
      return {content:[{type:"text",text:"已读取倒角两侧的退距。"}],structuredContent:{
        kind:"foundry_cad_step_chamfer_setbacks",ok:true,bodyId,stepSha256,nativeRuntimeSha256,faceId,supports}};
    }
    if(parsed.data.inspectFaces){
      const {offset=0,limit=CAD_IMPORTED_STEP_FACE_PAGE_SIZE,...body}=parsed.data.inspectFaces;
      if(body.stepSha256!==reference.sha256)return failed(messages.cad_step_stale!);
      if(!access.importedStepFaces)return failed(messages.cad_step_planar_unavailable!);
      const query:CadImportedStepFaceQuery={...body,offset,limit};
      const {faces,nextOffset,stepCylinderRangeEdits}=await access.importedStepFaces(reference,query,signal);
      return {content:[{type:"text",text:`读取到 ${faces.length} 个${query.includeCurved?"面":"平面"}。`}],structuredContent:{kind:"foundry_cad_step_faces",ok:true,
        bodyId:query.bodyId,stepSha256:query.stepSha256,runtimeSha256:query.runtimeSha256,offset,faces,nextOffset,includeCurved:query.includeCurved,stepCylinderRangeEdits}};
    }
    if(parsed.data.inspectEdges){
      const {offset=0,limit=CAD_IMPORTED_STEP_EDGE_PAGE_SIZE,...body}=parsed.data.inspectEdges;
      if(body.stepSha256!==reference.sha256)return failed(messages.cad_step_stale!);
      if(!access.importedStepEdges)return failed(messages.cad_step_edge_unavailable!);
      const query:CadImportedStepEdgeQuery={...body,offset,limit};
      const {edges,nextOffset}=await access.importedStepEdges(reference,query,signal);
      return {content:[{type:"text",text:`读取到 ${edges.length} 条可编辑边。`}],structuredContent:{kind:"foundry_cad_step_edges",ok:true,
        bodyId:query.bodyId,stepSha256:query.stepSha256,runtimeSha256:query.runtimeSha256,offset,faceId:query.faceId,nextOffset,
        edges:edges.map(({polylineMetres:_display,...edge})=>edge)},
        ...(query.includePolyline?{_meta:{[CAD_STEP_EDGE_POLYLINES_META]:edges.map(edge=>({id:edge.id,points:edge.polylineMetres}))}}:{})};
    }
    if(parsed.data.viewport){
      const target=parsed.data.viewport;
      if(target.offset%STEP_VIEWPORT_PAGE_BYTES!==0)return failed("三维视图的数据位置无效。","foundry_step_viewport_failed");
      const asset=await access.importedStepViewport?.(reference,target,signal);
      if(!asset||asset.mesh.sha256!==target.sha256||target.offset>=asset.bytes.length)
        return failed("三维视图已过期，请重新打开该版本。","foundry_step_viewport_failed",true);
      const end=Math.min(asset.bytes.length,target.offset+STEP_VIEWPORT_PAGE_BYTES);
      return {content:[{type:"text",text:"STEP 三维视图数据已就绪。"}],structuredContent:{kind:"foundry_step_viewport_chunk",ok:true,
        stepSha256:reference.sha256,runtimeSha256:target.runtimeSha256,sha256:target.sha256,offset:target.offset,sizeBytes:asset.bytes.length},
        _meta:{[CAD_STEP_VIEWPORT_CHUNK_META]:asset.bytes.subarray(target.offset,end).toString("base64")}};
    }
    if(parsed.data.previewImage){
      const target=parsed.data.previewImage, image=await access.importedStepImage?.(reference,target,signal);
      if(!image)return failed("静态预览已过期，请重新打开该版本。","foundry_step_image_failed",true);
      return {content:[picture(image)],structuredContent:{kind:"foundry_step_image",ok:true,
        stepSha256:reference.sha256,runtimeSha256:target.runtimeSha256,viewportSha256:target.sha256,imageSha256:image.sha256},
        _meta:{[CAD_IMPORTED_STEP_IMAGE_META]:picture(image)}};
    }
    if(parsed.data.edit&&parsed.data.edit.stepSha256!==reference.sha256)
      return specialist==="align-body-to-face"?codedStepFailure("cad_step_stale",messages.cad_step_stale!):failed(messages.cad_step_stale!);
    if(parsed.data.defer){
      if(!access.startImportedStepJob)return failed("当前连接暂不支持后台处理 STEP。");
      return pendingStep(parsed.data.uri,await access.startImportedStepJob(reference,parsed.data.edit,signal,parsed.data.presentation));
    }
    const receipt=parsed.data.jobId
      ?await access.readImportedStepJob?.(reference,parsed.data.jobId,signal,parsed.data.presentation,specialist)
      :await access.importedStep(reference,parsed.data.edit,signal,parsed.data.presentation);
    if(specialist&&receipt&&!importedStepSpecialistMatches(specialist,"jobId" in receipt?receipt.edit?.operation:receipt.revision?.operation))
      return failed(messages.cad_step_job_mismatch!);
    if(!receipt)return failed("STEP 任务已过期，请重试当前操作。",undefined,true);
    if("jobId" in receipt)return pendingStep(parsed.data.uri,receipt);
    const {file,image,stepSha256,nativeRuntimeSha256,geometry,bodies,referenceSurfaces,revision,draft,viewport,previewMissingFaces,previewSimplified,
      stepPlanarEdits,stepEdgeEdits,stepShellEdits,stepDiameterEdits,stepCylinderRangeEdits,stepProfileEdits,stepHoleEdits,stepHoleHealEdits,stepHoleHealCurvedOpenings,stepDraftEdits,stepFaceOffsetEdits,
      stepFaceOffsetFilletEdits,stepFaceOffsetFacetEdits,stepMultiFaceOffsetEdits,stepFaceReplaceEdits,stepFaceReplaceReferenceEdits,stepSurfaceEdits,stepToroidalTangencyEdits,
      stepFaceSplitEdits,stepFaceSplitProfileEdits,stepFaceSplitCylinderEdits,stepBodySplitEdits,stepDirectionalExtrusionEdits,stepExtrusionToPlaneEdits,stepExtrusionToInclinedPlaneEdits,
      stepFaceMergeEdits,stepEdgeFinishRemovalEdits,stepEdgeFinishResizeEdits,stepChamferSetbackEdits,stepFindFacesNearPoint,stepFindEdgesNearPoint,stepFaceDistanceMeasurements,
      stepFaceAlignmentEdits,stepFaceAlignmentClockingEdits}=receipt;
    if(!image&&(!viewport||parsed.data.presentation!=="app-viewport"))return failed("STEP 预览暂不可用，请重试。");
    const preview=image?{imageSha256:image.sha256}:{previewImage:{sha256:viewport!.mesh.sha256,runtimeSha256:nativeRuntimeSha256}};
    const result:McpCallToolResult&{_meta:Record<string,unknown>}={content:[{type:"text",text:(revision?"STEP 修复预览已生成。":"STEP 模型已打开。")
        +(previewSimplified?"三维预览已简化，STEP 仍保留精确实体。":"")
        +(previewMissingFaces?`预览有 ${previewMissingFaces} 个面未显示。`:"")},
      ...(image?[picture(image)]:[]),file],
      structuredContent:{kind:"foundry_cad_step_preview",ok:true,uri:file.uri,file,stepSha256,nativeRuntimeSha256,geometry,bodies,referenceSurfaces,
        revision,previewMissingFaces,previewSimplified,stepPlanarEdits,stepEdgeEdits,stepShellEdits,stepDiameterEdits,stepCylinderRangeEdits,stepProfileEdits,stepHoleEdits,stepHoleHealEdits,stepHoleHealCurvedOpenings,stepDraftEdits,
        stepFaceOffsetEdits,stepFaceOffsetFilletEdits,stepFaceOffsetFacetEdits,stepMultiFaceOffsetEdits,stepFaceReplaceEdits,stepFaceReplaceReferenceEdits,stepSurfaceEdits,stepToroidalTangencyEdits,
        stepFaceSplitEdits,stepFaceSplitProfileEdits,stepFaceSplitCylinderEdits,stepBodySplitEdits,stepDirectionalExtrusionEdits,stepExtrusionToPlaneEdits,stepExtrusionToInclinedPlaneEdits,
        stepFaceMergeEdits,stepEdgeFinishRemovalEdits,stepEdgeFinishResizeEdits,stepChamferSetbackEdits,stepFindFacesNearPoint,stepFindEdgesNearPoint,stepFaceDistanceMeasurements,
        stepFaceAlignmentEdits,stepFaceAlignmentClockingEdits,
        units:"m",geometryOnly:true,...preview},
      _meta:{[CAD_DELIVERY_META]:file,...(image?{[CAD_IMPORTED_STEP_IMAGE_META]:picture(image)}:{}),
        ...(draft?{[CAD_SAVE_META]:{tool:"cedge_save_cad_export",uri:file.uri}}:{})}};
    if(viewport){
      const mesh={...viewport.mesh,stepSha256,runtimeSha256:nativeRuntimeSha256,pageBytes:STEP_VIEWPORT_PAGE_BYTES};
      if(viewport.bytes.length<=STEP_VIEWPORT_INLINE_BYTES){
        result._meta[CAD_STEP_VIEWPORT_META]={...mesh,data:viewport.bytes.toString("base64")};
        if(platformMcpToolResultFits(result))return result;
      }else if(parsed.data.viewportEncoding){
        const compressed=parsed.data.viewportEncoding===STEP_VIEWPORT_DELTA_ENCODING
          ?compressIndexedViewport(viewport):compressedStepViewport(viewport.bytes);
        if(compressed){
          result._meta[CAD_STEP_VIEWPORT_META]={...mesh,compressed};
          if(platformMcpToolResultFits(result))return result;
        }
        result._meta[CAD_STEP_VIEWPORT_META]={...mesh,firstPage:viewport.bytes.subarray(0,STEP_VIEWPORT_PAGE_BYTES).toString("base64")};
        if(platformMcpToolResultFits(result))return result;
      }
      result._meta[CAD_STEP_VIEWPORT_META]=mesh;
      if(!platformMcpToolResultFits(result))delete result._meta[CAD_STEP_VIEWPORT_META];
    }
    return result;
  }catch(error){
    signal?.throwIfAborted();
    const code=String((error as {code?:unknown})?.code??"");
    const known=Object.hasOwn(messages,code)?messages[code]:undefined;
    if(code==="cad_step_job_expired")return failed(known!,undefined,true);
    if(parsed.data.viewport)return failed("暂时无法读取三维视图，请重试。","foundry_step_viewport_failed");
    if(parsed.data.previewImage)return failed(known??"静态模型预览暂不可用，请重试。","foundry_step_image_failed");
    if(known&&(specialist==="offset-face"||specialist==="heal-hole"||specialist==="replace-face"||specialist==="split-face"||specialist==="split-body-plane"
      ||specialist==="extrude-directional"||specialist==="merge-faces"||specialist==="remove-edge-finish"||specialist==="resize-edge-finish"
      ||specialist==="align-body-to-face"||code.startsWith("cad_step_diameter_range_")||code.startsWith("cad_step_surface_"))){
      return codedStepFailure(code,known);
    }
    return failed(known??"暂时无法读取或处理这个 STEP 版本。请检查当前项目权限后重试。");
  }
}
