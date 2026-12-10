import {z} from "zod";
import {cadCameraPathSchema,cadCameraPathTimeSchema} from "#shared/cad-camera-path";
import {CAD_ASSEMBLY_COMPONENT_LIMIT,CAD_ASSEMBLY_FEATURE_LIMIT,CAD_FUSED_COMPONENT_LIMIT,cadModelComponentLimit} from "#shared/cad-model-preview";
import {cadRevolutionAngleSchema,cadRevolutionAxisSchema,cadRevolutionProfileSchema} from "#shared/cad-revolution";
import {cadAssemblyFeatureSchema,cadAssemblyFeaturesSchema,checkCadAssemblyFeatures,cadLoftSectionsSchema,cadLoftTransitionSchema,cadModelColorRgbSchema,cadModelComponentIdSchema as identifier,
  cadModelCoordinateSchema as coordinate,cadModelProfileSchema,cadProfilePointSchema as point,cadProfileVectorSchema as vector,cadSweepPathSchema} from "#shared/cad-profile";

export const CAD_MODELING_PREVIEW_BYTES=16*1024*1024;
export const CAD_IMPORTED_STEP_MAX_BYTES=12*1024*1024-4097;
export const CAD_IMPORTED_STEP_MAX_BODIES=256;
export {CAD_IMPORTED_STEP_BODY_ID} from "#shared/cad-model-preview";
export const CAD_IMPORTED_STEP_GENERAL_EDIT_OPERATIONS=["move","rotate","cut-box","trim-plane","extrude-face","extrude-profile","fillet-edges","chamfer-edges","shell-faces","resize-cylinder","edit-surface"] as const;
export const CAD_IMPORTED_STEP_EDIT_OPERATIONS=[...CAD_IMPORTED_STEP_GENERAL_EDIT_OPERATIONS,"drill-holes","heal-hole","draft-faces","offset-face","offset-faces",
  "replace-face","split-face","split-body-plane","extrude-directional","merge-faces","remove-edge-finish","resize-edge-finish","align-body-to-face"] as const;
export const CAD_IMPORTED_STEP_MAX_REFERENCE_SURFACES=128;
const referenceBound=z.number().finite();
const referenceBounds=z.tuple([referenceBound,referenceBound,referenceBound,referenceBound,referenceBound,referenceBound])
  .refine(value=>value[0]<=value[3]&&value[1]<=value[4]&&value[2]<=value[5]);
export const cadImportedStepReferenceSurfacesSchema=z.array(z.strictObject({
  id:z.string().regex(/^surface-[1-9][0-9]{0,2}$/u),faceCount:z.number().int().positive(),areaM2:z.number().finite().positive(),boundsMetres:referenceBounds,
})).max(CAD_IMPORTED_STEP_MAX_REFERENCE_SURFACES).refine(surfaces=>surfaces.every((surface,index)=>surface.id===`surface-${index+1}`));
export type CadImportedStepReferenceSurface=z.infer<typeof cadImportedStepReferenceSurfacesSchema>[number];

// Transport validation only. Geometry construction and geometric validation belong to the CAD service.
const positive=z.number().finite().min(0.001).max(100000);
const radialSize=coordinate.nonnegative();
const transform=z.strictObject({location:vector,rotation:vector,scale:z.tuple([z.number().finite().min(0.000001).max(10000),z.number().finite().min(0.000001).max(10000),z.number().finite().min(0.000001).max(10000)])}).optional();
const colorRgb=cadModelColorRgbSchema.optional();
const componentFields={id:identifier,transform,colorRgb};
const primitive=z.strictObject({...componentFields,kind:z.literal("primitive"),primitive:z.enum(["cube","sphere","cylinder","cone","torus"]),
  size:positive.optional(),radius:positive.optional(),radius2:radialSize.optional(),depth:positive.optional(),minorRadius:positive.optional()}).superRefine((value,context)=>{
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
export const cadModelingLiveSessionIdSchema=z.uuid().describe("Viewer session ID from live.open.");
export const cadModelingLiveOpenSchema=z.strictObject({
  title:z.string().trim().min(1).max(120).optional(),
  cameraPath:cadCameraPathSchema.describe("Optional camera route in model-world metres. Play it in the live viewer after the model is ready.").optional(),
});
export const cadModelingCameraPathSampleSchema=z.strictObject({cameraPath:cadCameraPathSchema,timeSeconds:cadCameraPathTimeSchema});
const opening=z.strictObject({kind:z.enum(["door","window"]),offset:coordinate.nonnegative(),width:positive,sill:coordinate.nonnegative(),height:positive});
const openings=z.array(opening).max(16).optional();
const polygonPoints=z.array(point).min(3).max(256);
const subtractiveCut=z.discriminatedUnion("kind",[
  z.strictObject({kind:z.literal("bore"),origin:vector,axis:z.enum(["x","y","z"]),diameter:positive,depth:positive}),
  z.strictObject({kind:z.literal("slot"),origin:vector,width:positive,length:positive,depth:positive})
]).refine(cut=>cut.kind!=="slot"||cut.length>cut.width,{path:["length"],message:"Slot length must exceed its width."});
const cuts=z.array(subtractiveCut).max(16).optional();
const revolution={profile:cadRevolutionProfileSchema,axis:cadRevolutionAxisSchema.optional(),angleDegrees:cadRevolutionAngleSchema.optional()};
export const cadModelingComponentSchema=z.discriminatedUnion("kind",[
  z.strictObject({...componentFields,kind:z.literal("wall"),start:point,end:point,base:coordinate,height:positive,thickness:positive,openings}),
  z.strictObject({...componentFields,kind:z.literal("slab"),x:coordinate,y:coordinate,base:coordinate,width:positive,depth:positive,height:positive,cuts}),
  z.strictObject({...componentFields,kind:z.literal("profile_extrusion"),points:polygonPoints,base:coordinate,height:positive,cuts}),
  z.strictObject({...componentFields,kind:z.literal("profile_revolution"),...revolution,cuts}),
  z.strictObject({...componentFields,kind:z.literal("profile_sweep"),profile:cadModelProfileSchema,path:cadSweepPathSchema,cuts}),
  z.strictObject({...componentFields,kind:z.literal("profile_loft"),sections:cadLoftSectionsSchema,transition:cadLoftTransitionSchema.optional(),cuts}),
  primitive
]);
export const cadModelingPreviewSchema=z.strictObject({units:z.literal("m"),
  composition:z.literal("assembly").optional(),features:cadAssemblyFeaturesSchema,
  components:z.array(cadModelingComponentSchema).min(1).max(CAD_ASSEMBLY_COMPONENT_LIMIT)}).superRefine((value,context)=>{
  if(value.components.length>cadModelComponentLimit(value.composition))
    context.addIssue({code:"custom",path:["components"],message:`Models over ${CAD_FUSED_COMPONENT_LIMIT} components require assembly composition.`});
  if(new Set(value.components.map(component=>component.id)).size!==value.components.length)
    context.addIssue({code:"custom",message:"Component IDs must be unique."});
  if(value.composition!=="assembly"&&value.components.some(component=>component.colorRgb!==undefined))
    context.addIssue({code:"custom",path:["composition"],message:"Component colors require assembly composition."});
  checkCadAssemblyFeatures(value,context);
});
const sourceFields={fileId:z.string().min(1).max(320),sourceSha256:sha};
export const cadModelingSourceSchema=z.strictObject({...sourceFields,kind:z.enum(['wall','profile_extrusion','circle_extrusion']).optional(),limit:z.number().int().min(1).max(200).optional(),
  layer:z.string().min(1).max(256).optional(),handle:z.string().regex(/^[0-9A-Fa-f]{1,32}$/u).optional(),
  offset:z.number().int().min(0).max(1000000).optional(),expectedSnapshotId:sha.optional()}).superRefine((value,context)=>{
  if((value.offset??0)>0&&!value.expectedSnapshotId)context.addIssue({code:"custom",message:"Continuation requires the native snapshot identity."});
});
const sourceDimensions=z.strictObject({
  height:positive.optional(),thickness:positive.optional(),
  baseOffset:coordinate.optional().describe("Metre offset added to scaled original source Z. Use the offset from inspection, not the component's absolute base.")
}).refine(value=>Object.keys(value).length>0,"At least one source dimension is required.");
const selection=z.strictObject({entityId:z.string().min(1).max(256),handle:z.string().min(1).max(256),fingerprint:sha,
  expectedSnapshotId:sha.optional(),dimensions:sourceDimensions.optional().describe("Optional dimensions for this original entity. Omitted dimensions use the source group's defaults.")});
export const cadModelingFromSourceSchema=z.strictObject({...sourceFields,selections:z.array(selection).min(1).max(100),
  confirmedScaleToMeters:z.number().finite().min(1e-9).max(1000),kind:z.enum(['wall','profile_extrusion','circle_extrusion']),base:coordinate,height:positive,thickness:positive.optional()
}).superRefine((value,context)=>{
  if(value.kind==='wall'&&value.thickness===undefined||value.kind!=='wall'&&(value.thickness!==undefined||value.selections.some(item=>item.dimensions?.thickness!==undefined)))
    context.addIssue({code:'custom',message:'Wall axes require thickness; source profiles use height only.'});
  if(new Set(value.selections.map(item=>item.entityId)).size!==value.selections.length
    ||new Set(value.selections.map(item=>item.handle)).size!==value.selections.length)
    context.addIssue({code:"custom",message:"Source entity selections must be unique."});
});
// Viewer metadata belongs to the platform operation, never the native geometry request.
export const cadModelingPreviewOperationSchema=cadModelingPreviewSchema.safeExtend({liveSessionId:z.uuid().optional()});
export const cadModelingFromSourceOperationSchema=cadModelingFromSourceSchema.safeExtend({liveSessionId:cadModelingLiveSessionIdSchema.optional()});
const reference={modelId:z.string().min(1).max(320).describe("Parent modelId from preview or inspect."),
  expectedRequestDigest:sha.describe("Parent requestDigest from preview or inspect.")};
export const cadModelingInspectSchema=z.strictObject({...reference,componentId:identifier.optional(),partId:identifier.optional(),
  offset:z.number().int().min(0).max(CAD_ASSEMBLY_COMPONENT_LIMIT).optional(),limit:z.number().int().min(1).max(50).optional()
}).refine(input=>!input.componentId||(input.partId===undefined&&(input.offset??0)===0),
  {path:["componentId"],message:"Inspect an exact component by ID or page the components in a model or part."});
const changes=z.strictObject({start:point.optional(),end:point.optional(),base:coordinate.optional(),height:positive.optional(),thickness:positive.optional(),
  openings,x:coordinate.optional(),y:coordinate.optional(),width:positive.optional(),depth:positive.optional(),
  points:polygonPoints.optional(),size:positive.optional(),radius:positive.optional(),radius2:radialSize.optional(),minorRadius:positive.optional(),
  ...revolution,profile:cadModelProfileSchema.optional(),path:cadSweepPathSchema.optional(),sections:cadLoftSectionsSchema.optional(),
  transition:cadLoftTransitionSchema.optional(),cuts,transform,colorRgb}).refine(value=>Object.keys(value).length>0,"At least one explicit component parameter must change.");
const replaceOriginal=z.boolean().optional().describe("Replace the parent on success. False keeps both previews.");
const commands=z.array(z.discriminatedUnion("op",[
  z.strictObject({op:z.literal("update"),componentId:identifier,changes}),
  z.strictObject({op:z.literal("add"),component:cadModelingComponentSchema}),
  z.strictObject({op:z.literal("remove"),componentId:identifier})
])).max(100);
export const cadModelingManualReviseSchema=z.strictObject({...reference,liveSessionId:cadModelingLiveSessionIdSchema.optional(),replaceOriginal,
  commands,features:z.array(cadAssemblyFeatureSchema).max(CAD_ASSEMBLY_FEATURE_LIMIT).optional()
}).refine(input=>input.commands.length>0||input.features!==undefined,
  {path:["commands"],message:"Supply component commands, a replacement assembly feature list, or both."});
export const cadModelingSourceReviseSchema=z.strictObject({...reference,liveSessionId:cadModelingLiveSessionIdSchema.optional(),replaceOriginal,
  componentId:identifier.optional().describe("Use the exact componentId from source model inspection or the part selected in the CAD card. Omit only for a change to the whole source group."),
  changes:sourceDimensions});
export type CadModelingManualRevision=z.infer<typeof cadModelingManualReviseSchema>;
export type CadModelingSourceRevision=z.infer<typeof cadModelingSourceReviseSchema>;
export type CadModelingPreviewRequest=z.infer<typeof cadModelingPreviewSchema>;
export type CadModelingSourceRequest=z.infer<typeof cadModelingSourceSchema>;
export type CadModelingFromSourceRequest=z.infer<typeof cadModelingFromSourceSchema>;
export type CadModelingSourceParameters=Omit<CadModelingFromSourceRequest,"fileId">;
export interface CadModelingEntity {
  entityId:string;handle:string;fingerprint:string;entityType:"LINE"|'LWPOLYLINE'|'CIRCLE';layer:string;containerType:"layout";containerName:"Model";
  sourceGeometry?:{type:'LINE';coordinateSpace:'source_xyz';start:[number,number,number];end:[number,number,number]}
    |{type:'LWPOLYLINE';coordinateSpace:'source_ocs';points:Array<[number,number]>;closed:boolean;elevation:number;extrusion:[number,number,number]}
    |{type:'CIRCLE';coordinateSpace:'source_ocs';center:[number,number,number];radius:number;extrusion:[number,number,number]};
  sourceCircle?:{horizontal:boolean};
  sourceProfile?:{closed:boolean;vertexCount:number;curved:boolean;hasWidth:boolean;horizontal:boolean};
}
export class CadModelingGatewayError extends Error {
  readonly publicMessage:string;
  constructor(readonly code:string,message:string,readonly status=502){super(message);this.publicMessage=message;}
}
