import {z} from "zod";
import {CAD_IMPORTED_STEP_MAX_BYTES,CAD_IMPORTED_STEP_MAX_BODIES,CAD_ASSEMBLY_COMPONENT_LIMIT,CAD_FUSED_COMPONENT_LIMIT,CAD_IMPORTED_STEP_BODY_ID,CAD_IMPORTED_STEP_FACE_ID,CAD_IMPORTED_STEP_FACE_MAX_OFFSET,
  CAD_IMPORTED_STEP_FACE_PAGE_SIZE,CAD_IMPORTED_STEP_EDGE_ID,CAD_IMPORTED_STEP_EDGE_PAGE_SIZE,CAD_IMPORTED_STEP_EDGE_SELECTION_LIMIT,
  CAD_IMPORTED_STEP_EDGE_MIN_METRES,CAD_IMPORTED_STEP_SHELL_FACE_LIMIT,CAD_IMPORTED_STEP_SHELL_MIN_METRES,CAD_IMPORTED_STEP_DIAMETER_MIN_METRES,cadModelComponentLimit} from "#shared/cad-model-preview";
import {cadRevolutionAngleSchema,cadRevolutionAxisSchema,cadRevolutionProfileSchema} from "#shared/cad-revolution";
import {cadAssemblyFeaturesSchema,checkCadAssemblyFeatures,cadLoftSectionsSchema,cadLoftTransitionSchema,cadModelColorRgbSchema,cadModelComponentIdSchema as identifier,
  cadModelCoordinateSchema as coordinate,cadModelProfileSchema,cadSignedStepDistanceSchema,cadStepCylinderAxisRangeSchema,cadStepDraftParametersSchema,
  cadStepBodySplitParametersSchema,cadStepChamferSetbackQuerySchema,cadStepDirectionalExtrusionEditSchema,
  cadStepEdgeFinishRemovalParametersSchema,cadStepEdgeFinishResizeEditSchema,
  cadStepFaceAlignmentEditSchema,cadStepFaceDistanceQuerySchema,cadStepFaceMergeParametersSchema,cadStepFaceOffsetParametersSchema,cadStepFaceReplaceParametersSchema,
  cadStepFaceSplitParametersWith,cadStepFindFacesNearPointQuerySchema,
  cadStepFindEdgesNearPointQuerySchema,
  cadStepHoleHealParametersSchema,cadStepHoleParametersSchema,cadStepMultiFaceOffsetParametersSchema,
  cadStepProfileEditFields,cadStepSurfaceEditSchema,cadSweepPathSchema} from "#shared/cad-profile";
export class BuildingModelError extends Error {
  constructor(readonly code:string,message:string,readonly status=400){super(message);}
}
export const BUILDING_MODEL_PROTOCOL="cad-building-model.v2";
export const BUILDING_MODEL_OCCT_VERSION="8.0.1";
export const BUILDING_MODEL_INPUT_LIMIT=1024*1024;
export const BUILDING_MODEL_OUTPUT_LIMIT=8*1024*1024;
export const BUILDING_MODEL_PREVIEW_LIMIT=16*1024*1024;
export const BUILDING_MODEL_PREVIEW_ENCODING="gzip.v1";
export const BUILDING_MODEL_PREVIEW_MEDIA_TYPE="application/vnd.cedge.cad-preview+gzip";
export const IMPORTED_STEP_NATIVE_PREVIEW_MEDIA_TYPE="application/vnd.cedge.cad-imported-step+gzip";
export const IMPORTED_STEP_PROTOCOL="cad-imported-step.v1";
export const IMPORTED_STEP_HEADER_LIMIT=4096;
export const IMPORTED_STEP_PROFILE_HEADER_LIMIT=512*1024;
export const IMPORTED_STEP_INPUT_LIMIT=CAD_IMPORTED_STEP_MAX_BYTES;
export const IMPORTED_STEP_REQUEST_LIMIT=IMPORTED_STEP_INPUT_LIMIT+IMPORTED_STEP_PROFILE_HEADER_LIMIT+1;
export const IMPORTED_STEP_MAX_BODIES=CAD_IMPORTED_STEP_MAX_BODIES;
export const IMPORTED_STEP_MAX_REFERENCE_SURFACES=128;
const positive=z.number().finite().min(0.001).max(100000);
const point=z.tuple([coordinate,coordinate]);
const vector=z.tuple([coordinate,coordinate,coordinate]);
const factor=z.number().finite().min(0.000001).max(10000);
const transform=z.object({location:vector,rotation:vector,scale:z.tuple([factor,factor,factor])}).strict().optional();
const colorRgb=cadModelColorRgbSchema.optional();
const componentFields={id:identifier,transform,colorRgb};
const primitive=z.object({...componentFields,kind:z.literal("primitive"),primitive:z.enum(["cube","sphere","cylinder","cone","torus"]),
  size:positive.optional(),radius:positive.optional(),radius2:coordinate.nonnegative().optional(),depth:positive.optional(),minorRadius:positive.optional()}).strict().superRefine((value,context)=>{
  const dimensions:Record<string,string[]>={cube:["size"],sphere:["radius"],cylinder:["radius","depth"],cone:["radius","radius2","depth"],torus:["radius","minorRadius"]};
  const fields=dimensions[value.primitive]!;
  for(const field of fields)if(value[field as keyof typeof value]===undefined)context.addIssue({code:"custom",path:[field],message:`${field} is required for ${value.primitive}.`});
  for(const field of ["size","radius","radius2","depth","minorRadius"])if(!fields.includes(field)&&value[field as keyof typeof value]!==undefined)
    context.addIssue({code:"custom",path:[field],message:`${field} does not belong to ${value.primitive}.`});
  if(value.primitive==="torus"&&value.radius!==undefined&&value.minorRadius!==undefined&&value.minorRadius>=value.radius)
    context.addIssue({code:"custom",path:["minorRadius"],message:"Torus minor radius must be smaller than its major radius."});
  if(value.primitive==="cone"&&value.radius===value.radius2)context.addIssue({code:"custom",path:["radius2"],message:"Use a cylinder for equal cone radii."});
});
const sha=z.string().regex(/^[a-f0-9]{64}$/u);
const stepBody={stepSha256:sha,runtimeSha256:sha,bodyId:z.string().regex(CAD_IMPORTED_STEP_BODY_ID)};
const angle=z.union([z.number().min(-359.999999).max(-0.000001),z.number().min(0.000001).max(359.999999)]);
const edgeSize=z.number().min(CAD_IMPORTED_STEP_EDGE_MIN_METRES).max(100000);
const edgeSelection={...stepBody,edgeIds:z.array(z.string().regex(CAD_IMPORTED_STEP_EDGE_ID)).min(1).max(CAD_IMPORTED_STEP_EDGE_SELECTION_LIMIT)
  .refine(ids=>new Set(ids).size===ids.length),includeTangentChain:z.literal(true).optional()};
export const importedStepBodySplitCommandSchema=cadStepBodySplitParametersSchema.safeExtend({...stepBody,operation:z.literal("split-body-plane")});
const importedStepStandardCommandSchema=z.discriminatedUnion("operation",[
  z.strictObject({operation:z.literal("review"),stepSha256:sha}),
  z.strictObject({...stepBody,operation:z.literal("inspect-faces"),offset:z.number().int().min(0).max(CAD_IMPORTED_STEP_FACE_MAX_OFFSET),
    limit:z.number().int().min(1).max(CAD_IMPORTED_STEP_FACE_PAGE_SIZE),includeCurved:z.literal(true).optional(),
    controlNetFaceId:z.string().regex(CAD_IMPORTED_STEP_FACE_ID).optional()}).refine(query=>!query.controlNetFaceId||query.includeCurved===true),
  z.strictObject({...stepBody,operation:z.literal("inspect-edges"),offset:z.number().int().min(0).max(CAD_IMPORTED_STEP_FACE_MAX_OFFSET),
    limit:z.number().int().min(1).max(CAD_IMPORTED_STEP_EDGE_PAGE_SIZE),faceId:z.string().regex(CAD_IMPORTED_STEP_FACE_ID).optional(),
    includePolyline:z.literal(true).optional()}),
  cadStepChamferSetbackQuerySchema.safeExtend({operation:z.literal("inspect-chamfer-setbacks")}),
  cadStepFindFacesNearPointQuerySchema.extend({operation:z.literal("find-faces-near-point")}),
  cadStepFindEdgesNearPointQuerySchema.extend({operation:z.literal("find-edges-near-point")}),
  cadStepFaceDistanceQuerySchema.safeExtend({operation:z.literal("measure-face-distance")}),
  cadStepFaceAlignmentEditSchema.safeExtend({operation:z.literal("align-body-to-face")}),
  z.strictObject({...stepBody,operation:z.literal("move"),deltaMetres:vector}),
  z.strictObject({...stepBody,operation:z.literal("rotate"),axis:z.enum(["x","y","z"]),angleDegrees:angle,pivotMetres:vector.optional()}),
  z.strictObject({...stepBody,operation:z.literal("cut-box"),originMetres:vector,sizeMetres:z.tuple([positive,positive,positive])}),
  z.strictObject({...stepBody,operation:z.literal("trim-plane"),pointMetres:vector,
    normal:vector.refine(normal=>Math.hypot(...normal)>=1e-9),keepSide:z.enum(["positive","negative"])}),
  importedStepBodySplitCommandSchema,
  z.strictObject({...stepBody,operation:z.literal("extrude-face"),faceId:z.string().regex(CAD_IMPORTED_STEP_FACE_ID),distanceMetres:cadSignedStepDistanceSchema}),
  z.strictObject({...stepBody,operation:z.literal("extrude-profile"),faceId:z.string().regex(CAD_IMPORTED_STEP_FACE_ID),...cadStepProfileEditFields}),
  cadStepHoleParametersSchema.safeExtend({...stepBody,operation:z.literal("drill-holes"),faceId:z.string().regex(CAD_IMPORTED_STEP_FACE_ID)}),
  cadStepHoleHealParametersSchema.safeExtend({...stepBody,operation:z.literal("heal-hole")}),
  cadStepDraftParametersSchema.safeExtend({...stepBody,operation:z.literal("draft-faces")}),
  cadStepFaceOffsetParametersSchema.safeExtend({...stepBody,operation:z.literal("offset-face")}),
  cadStepSurfaceEditSchema.safeExtend({...stepBody,operation:z.literal("edit-surface")}),
  cadStepMultiFaceOffsetParametersSchema.safeExtend({...stepBody,operation:z.literal("offset-faces")}),
  cadStepFaceReplaceParametersSchema.safeExtend({...stepBody,operation:z.literal("replace-face")}),
  cadStepFaceMergeParametersSchema.safeExtend({...stepBody,operation:z.literal("merge-faces")}),
  cadStepEdgeFinishRemovalParametersSchema.safeExtend({...stepBody,operation:z.literal("remove-edge-finish")}),
  z.strictObject({...edgeSelection,operation:z.literal("fillet-edges"),radiusMetres:edgeSize}),
  z.strictObject({...edgeSelection,operation:z.literal("chamfer-edges"),distanceMetres:edgeSize}),
  z.strictObject({...stepBody,operation:z.literal("shell-faces"),faceIds:z.array(z.string().regex(CAD_IMPORTED_STEP_FACE_ID)).min(1).max(CAD_IMPORTED_STEP_SHELL_FACE_LIMIT)
    .refine(ids=>new Set(ids).size===ids.length),thicknessMetres:z.number().min(CAD_IMPORTED_STEP_SHELL_MIN_METRES).max(100000),direction:z.enum(["inward","outward"])}),
  z.strictObject({...stepBody,operation:z.literal("resize-cylinder"),faceId:z.string().regex(CAD_IMPORTED_STEP_FACE_ID),
    diameterMetres:z.number().min(CAD_IMPORTED_STEP_DIAMETER_MIN_METRES).max(100000),axisRange:cadStepCylinderAxisRangeSchema.optional()}),
]);
export const importedStepCommandSchema=z.union([
  importedStepStandardCommandSchema,cadStepDirectionalExtrusionEditSchema,cadStepFaceSplitParametersWith({...stepBody,operation:z.literal("split-face")}),
  cadStepEdgeFinishResizeEditSchema,
]);
const opening=z.object({kind:z.enum(["door","window"]),offset:coordinate.nonnegative(),width:positive,sill:coordinate.nonnegative(),height:positive}).strict();
const subtractiveCut=z.discriminatedUnion("kind",[
  z.strictObject({kind:z.literal("bore"),origin:vector,axis:z.enum(["x","y","z"]),diameter:positive,depth:positive}),
  z.strictObject({kind:z.literal("slot"),origin:vector,width:positive,length:positive,depth:positive})
]).refine(cut=>cut.kind!=="slot"||cut.length>cut.width,{path:["length"],message:"Slot length must exceed its width."});
const cuts=z.array(subtractiveCut).max(16).optional();
export const buildingModelRevolutionComponent=z.strictObject({...componentFields,kind:z.literal("profile_revolution"),
  profile:cadRevolutionProfileSchema,axis:cadRevolutionAxisSchema.optional(),angleDegrees:cadRevolutionAngleSchema.optional(),cuts});
export const buildingModelSweepComponent=z.strictObject({...componentFields,kind:z.literal("profile_sweep"),
  profile:cadModelProfileSchema,path:cadSweepPathSchema,cuts});
export const buildingModelLoftComponent=z.strictObject({...componentFields,kind:z.literal("profile_loft"),
  sections:cadLoftSectionsSchema,transition:cadLoftTransitionSchema.optional(),cuts});
export const buildingModelSchema=z.object({units:z.literal("m"),composition:z.literal("assembly").optional(),features:cadAssemblyFeaturesSchema,components:z.array(z.discriminatedUnion("kind",[
  z.object({...componentFields,kind:z.literal("wall"),start:point,end:point,base:coordinate,height:positive,thickness:positive,openings:z.array(opening).max(16).optional()}).strict(),
  z.object({...componentFields,kind:z.literal("slab"),x:coordinate,y:coordinate,base:coordinate,width:positive,depth:positive,height:positive,cuts}).strict(),
  z.object({...componentFields,kind:z.literal("profile_extrusion"),points:z.array(point).min(3).max(256),base:coordinate,height:positive,cuts}).strict(),
  primitive,buildingModelRevolutionComponent,buildingModelSweepComponent,buildingModelLoftComponent
])).min(1).max(CAD_ASSEMBLY_COMPONENT_LIMIT)}).strict().refine(
  model=>model.components.length<=cadModelComponentLimit(model.composition),
  {path:["components"],message:`Models over ${CAD_FUSED_COMPONENT_LIMIT} components require assembly composition.`}).refine(
  model=>model.composition==="assembly"||model.components.every(component=>component.colorRgb===undefined),
  {path:["composition"],message:"Component colors require assembly composition."}).superRefine(checkCadAssemblyFeatures);
export function buildingModelParameters(value:unknown){
  const result=buildingModelSchema.safeParse(value);
  if(!result.success)throw new BuildingModelError("cad_model_invalid","Invalid model parameters: explicit metre units and supported component fields are required.");
  return result.data;
}
/** Only the CAD source adapter may construct this input after resolving source-token authority. */
export const modelSourceDimensionsSchema=z.strictObject({height:positive.optional(),thickness:positive.optional(),baseOffset:coordinate.optional()})
  .refine(value=>Object.keys(value).length>0,"At least one source dimension is required.");
export const nativeModelSourceSelectionSchema=z.object({
  sourceSha256:sha,
  scaleToMeters:z.number().finite().positive().max(1000),
  kind:z.enum(["wall","profile_extrusion","circle_extrusion"]),base:coordinate,height:positive,thickness:positive.optional(),
  entities:z.array(z.object({
    entityId:z.string().min(1).max(256),handle:z.string().min(1).max(256),
    containerType:z.literal("layout"),containerName:z.literal("Model"),
    entityType:z.enum(["LINE","LWPOLYLINE","CIRCLE"]),layer:z.string().max(1024),
    geometryJson:z.string().min(2).max(512*1024),fingerprint:sha,dimensions:modelSourceDimensionsSchema.optional()
  }).strict()).min(1).max(100)
}).strict().superRefine((value,context)=>{
  if(value.kind==="wall"&&value.thickness===undefined)context.addIssue({code:"custom",message:"Wall thickness is required."});
  if(value.kind!=='wall'&&(value.thickness!==undefined||value.entities.some(entity=>entity.dimensions?.thickness!==undefined)))
    context.addIssue({code:'custom',message:'Only source walls accept thickness.'});
  const identities=value.entities.map(entity=>entity.entityId);
  if(new Set(identities).size!==identities.length)context.addIssue({code:"custom",message:"Source entities must be unique."});
});
export type NativeModelSourceSelection=z.infer<typeof nativeModelSourceSelectionSchema>;
export function buildingModelSourceSelection(value:unknown):NativeModelSourceSelection {
  const parsed=nativeModelSourceSelectionSchema.safeParse(value);
  if(!parsed.success)throw new BuildingModelError("cad_model_source_invalid","Selected native source geometry is invalid or exceeds the supported scope.");
  return parsed.data;
}
export const buildingModelCapabilities={version:BUILDING_MODEL_PROTOCOL,units:["m"],components:["straight_wall","rectangular_slab","profile_extrusion","cube","sphere","cylinder","cone","torus"],openings:["door_void","window_void"],
  transforms:{location:"metres",rotation:"XYZ Euler degrees",scale:"positive XYZ factors",order:"scale, rotate XYZ, translate",pivot:"component origin"},
  representation:"occt_brep",exports:["obj","brep","step"],exportUnits:"mm",exportUnitsByFormat:{obj:"m",step:"mm",brep:"mm"},parameterOrigin:"explicit_user_parameters",engineeringValidated:false,
  limits:{components:100,openingsPerWall:16,profileVertices:256,inputBytes:BUILDING_MODEL_INPUT_LIMIT,outputBytes:BUILDING_MODEL_OUTPUT_LIMIT,decodedPreviewBytes:BUILDING_MODEL_PREVIEW_LIMIT,concurrentNativeProcesses:2},
  limitations:["Source selection requires explicit scale and construction dimensions; whole-drawing reconstruction is not provided.",
    "Openings are voids without door/window frame geometry.",
    "The preview mesh and exports use the final combined shape; componentMeshes retain separate selection geometry.",
    "Geometric validity and volume checks are not professional engineering quantity or BIM acceptance."]};
export function buildingModelComponentKinds(features?:{profileRevolution?:true;profileSweep?:true;profileLoft?:true}):string[]{
  return [...buildingModelCapabilities.components,...(features?.profileRevolution?["profile_revolution"]:[]),
    ...(features?.profileSweep?["profile_sweep"]:[]),...(features?.profileLoft?["profile_loft"]:[])];
}
