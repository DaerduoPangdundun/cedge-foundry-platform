import {z} from "zod";
import {CAD_IMPORTED_STEP_BODY_ID,CAD_IMPORTED_STEP_EDGE_CURVE_KINDS,CAD_IMPORTED_STEP_EDGE_ID,CAD_IMPORTED_STEP_EDGE_MIN_METRES,CAD_IMPORTED_STEP_FACE_ID,CAD_IMPORTED_STEP_FACE_SURFACE_KINDS,
  CAD_IMPORTED_STEP_CYLINDER_SPLIT_STATION_LIMIT,CAD_ASSEMBLY_FEATURE_LIMIT,CAD_ASSEMBLY_FEATURE_TOOL_LIMIT,cadModelBounds,cadModelGeometry,cadStepControlRefinementCounts,cadStepControlTrimBoundary,type CadSolidGeometry}
  from "./cad_model_preview.js";

export const cadModelCoordinateSchema=z.number().finite().min(-100000).max(100000);
const coordinate=cadModelCoordinateSchema;
export const cadProfilePointSchema=z.tuple([coordinate,coordinate]);
export const cadProfileVectorSchema=z.tuple([coordinate,coordinate,coordinate]);
const colorChannel=z.number().finite().min(0).max(1);
export const cadModelColorRgbSchema=z.tuple([colorChannel,colorChannel,colorChannel]);
export const cadModelComponentIdSchema=z.string().regex(/^[A-Za-z0-9_-]{1,64}$/u);
export const cadAssemblyFeatureSchema=z.strictObject({
  op:z.enum(["join","cut","imprint"]),target:cadModelComponentIdSchema,tools:z.array(cadModelComponentIdSchema).min(1).max(CAD_ASSEMBLY_FEATURE_TOOL_LIMIT),
});
export const cadAssemblyFeaturesSchema=z.array(cadAssemblyFeatureSchema).min(1).max(CAD_ASSEMBLY_FEATURE_LIMIT).optional();
export function checkCadAssemblyFeatures(model:{composition?:string;components:Array<{id:string}>;features?:z.infer<typeof cadAssemblyFeaturesSchema>},context:z.RefinementCtx) {
  if(!model.features)return;
  const ids=new Set(model.components.map(component=>component.id));
  const targets=new Set(model.features.map(feature=>feature.target));
  const tools=new Set<string>();
  const issue=(path:Array<string|number>,message:string)=>context.addIssue({code:"custom",path:["features",...path],message});
  if(model.composition!=="assembly")issue([],"Assembly features require assembly composition.");
  for(const [index,feature] of model.features.entries()){
    if(!ids.has(feature.target))issue([index,"target"],"The feature target must name a model component.");
    for(const [offset,tool] of feature.tools.entries()){
      if(!ids.has(tool)||targets.has(tool)||tools.has(tool))
        issue([index,"tools",offset],"A feature tool must name a distinct component that is neither a target nor already consumed.");
      tools.add(tool);
    }
  }
}
export const cadNonzeroDirectionSchema=cadProfileVectorSchema.refine(value=>Math.hypot(...value)>=1e-9,"Use a nonzero direction.");
const edge=z.number().int().min(0).max(255);

function checkArcs(arcs:ReadonlyArray<{edge:number}>|undefined,edgeCount:number,context:z.RefinementCtx){
  const used=new Set<number>();
  for(const [index,arc] of (arcs??[]).entries()){
    if(arc.edge>=edgeCount||used.has(arc.edge))
      context.addIssue({code:"custom",path:["arcs",index,"edge"],message:"Each arc must reference a distinct edge."});
    used.add(arc.edge);
  }
}

const loopFields={points:z.array(cadProfilePointSchema).min(2).max(256),arcs:z.array(z.strictObject({edge,through:cadProfilePointSchema})).max(256).optional()};
function checkLoop(loop:{points:unknown[];arcs?:Array<{edge:number}>},context:z.RefinementCtx){
  if(loop.points.length===2&&!loop.arcs?.length)
    context.addIssue({code:"custom",path:["points"],message:"A two-point loop must include at least one arc."});
  checkArcs(loop.arcs,loop.points.length,context);
}
const loop=z.strictObject(loopFields).superRefine(checkLoop);
export const cadModelProfileSchema=z.strictObject({...loopFields,holes:z.array(loop).max(8).optional()}).superRefine(checkLoop);

export const cadSweepPathSchema=z.strictObject({
  points:z.array(cadProfileVectorSchema).min(2).max(256),
  arcs:z.array(z.strictObject({edge,through:cadProfileVectorSchema})).max(256).optional(),
  beziers:z.array(z.strictObject({edge,controlPoints:z.tuple([cadProfileVectorSchema,cadProfileVectorSchema])})).min(1).max(32).optional(),
  closed:z.boolean().optional(),
  corner:z.enum(["tangent","miter"]).optional(),
  referenceDirection:cadNonzeroDirectionSchema.optional(),
}).superRefine((path,context)=>{
  if(path.closed&&path.points.length===2&&!path.arcs?.length)
    context.addIssue({code:"custom",path:["points"],message:"A two-point closed path must include an arc."});
  const edgeCount=path.points.length-(path.closed?0:1);
  checkArcs(path.arcs,edgeCount,context);
  if(path.beziers&&(path.closed||path.corner==="miter"))
    context.addIssue({code:"custom",path:["beziers"],message:"Cubic Bézier sweeps require open paths with tangent joins."});
  const occupied=new Set(path.arcs?.map(arc=>arc.edge));
  for(const [index,segment] of (path.beziers??[]).entries()){
    if(segment.edge>=edgeCount||occupied.has(segment.edge))
      context.addIssue({code:"custom",path:["beziers",index,"edge"],message:"Each cubic Bézier must reference a distinct path edge without an arc."});
    occupied.add(segment.edge);
  }
});

const loftSection=z.strictObject({
  origin:cadProfileVectorSchema,profile:cadModelProfileSchema.optional(),tip:z.literal(true).optional(),
  normal:cadNonzeroDirectionSchema.optional(),referenceDirection:cadNonzeroDirectionSchema.optional(),
}).superRefine((section,context)=>{
  if(Boolean(section.profile)===Boolean(section.tip))
    context.addIssue({code:"custom",message:"Use one closed profile or an endpoint tip."});
  if(section.tip&&(section.normal||section.referenceDirection))
    context.addIssue({code:"custom",message:"A loft tip only needs its origin."});
  if(section.referenceDirection){
    const [x,y,z]=section.normal??[0,0,1], [u,v,w]=section.referenceDirection;
    const cross=Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u);
    if(cross<=Math.hypot(x,y,z)*Math.hypot(u,v,w)*1e-7)
      context.addIssue({code:"custom",path:["referenceDirection"],message:"The section reference direction cannot be parallel to its normal."});
  }
});

export const cadLoftSectionsSchema=z.array(loftSection).min(2).max(32).superRefine((sections,context)=>{
  const first=sections.find(section=>section.profile)?.profile;
  if(!first)context.addIssue({code:"custom",message:"A loft needs at least one closed profile."});
  const holes=first?.holes?.length??0;
  for(const [index,section] of sections.entries()){
    if(section.tip&&(holes>0||index!==0&&index!==sections.length-1))
      context.addIssue({code:"custom",path:[index,"tip"],message:"A tip must be at an end of a loft without through holes."});
    if(section.profile&&(section.profile.holes?.length??0)!==holes)
      context.addIssue({code:"custom",path:[index,"profile","holes"],message:"Loft holes must correspond in the same order across sections."});
    const previous=sections[index-1]?.origin;
    if(previous&&previous.every((value,axis)=>value===section.origin[axis]))
      context.addIssue({code:"custom",path:[index,"origin"],message:"Consecutive sections need different origins."});
  }
});
export const cadLoftTransitionSchema=z.enum(["smooth","ruled","radial-faceted"]);

export const cadSignedStepDistanceSchema=z.union([coordinate.max(-1e-6),coordinate.min(1e-6)]);
const stepProfilePlacementFields={
  originMetres:cadProfileVectorSchema.optional(),
  referenceDirection:cadNonzeroDirectionSchema.optional(),
};
export const cadStepProfileEditFields={
  profile:cadModelProfileSchema,
  ...stepProfilePlacementFields,
  extent:z.union([cadSignedStepDistanceSchema,z.literal("through")]),
};
export const cadStepCylinderAxisRangeSchema=z.strictObject({startMetres:cadProfileVectorSchema,endMetres:cadProfileVectorSchema})
  .refine(({startMetres,endMetres})=>startMetres.some((coordinate,index)=>coordinate!==endMetres[index]),
    {path:["endMetres"],message:"Choose two distinct points on the cylinder's axial range."});

export const CAD_STEP_HOLE_CENTER_LIMIT=32;
const holeLength=coordinate.min(1e-6);
const holeExtent=z.union([holeLength,z.literal("through")]);
const holeAngle=z.number().gt(0).lt(180);
const counterbore=z.strictObject({kind:z.literal("counterbore"),diameterMetres:holeLength,depthMetres:holeLength});
const countersink=z.strictObject({kind:z.literal("countersink"),diameterMetres:holeLength,includedAngleDegrees:holeAngle});
const holeSeat=z.discriminatedUnion("kind",[counterbore,countersink]);
function stepHoleSeatDepth(seat:z.infer<typeof holeSeat>,diameterMetres:number){
  return seat.kind==="counterbore"?seat.depthMetres:(seat.diameterMetres-diameterMetres)/(2*Math.tan(seat.includedAngleDegrees*Math.PI/360));
}
export const cadStepHoleParametersSchema=z.strictObject({
  diameterMetres:holeLength,extent:holeExtent,seat:holeSeat.optional(),
  centersMetres:z.array(cadProfileVectorSchema).min(1).max(CAD_STEP_HOLE_CENTER_LIMIT).optional(),
}).superRefine((hole,context)=>{
  if(!hole.seat)return;
  if(hole.seat.diameterMetres<=hole.diameterMetres)
    context.addIssue({code:"custom",path:["seat","diameterMetres"],message:"The seat diameter must be larger than the bore."});
  const seatDepth=stepHoleSeatDepth(hole.seat,hole.diameterMetres);
  if(!Number.isFinite(seatDepth)||seatDepth>100000||typeof hole.extent==="number"&&seatDepth>=hole.extent)
    context.addIssue({code:"custom",path:["seat"],message:"The seat must leave depth for the cylindrical bore."});
});
const measuredLength=z.number().positive();
const measuredPoint=z.tuple([z.number(),z.number(),z.number()]);
const measuredUnitVector=measuredPoint.refine(direction=>Math.abs(Math.hypot(...direction)-1)<=1e-8,"A measured STEP direction must be a unit vector.");
const stepHoleMeasurement=z.strictObject({
  centerMetres:measuredPoint,axisDirection:measuredPoint,diameterMetres:measuredLength,extent:z.union([measuredLength,z.literal("through")]),
  seat:z.discriminatedUnion("kind",[
    counterbore.extend({diameterMetres:measuredLength,depthMetres:measuredLength}),
    countersink.extend({diameterMetres:measuredLength,depthMetres:measuredLength}),
  ]).optional(),
});
const stepHoleMeasurements=z.array(stepHoleMeasurement).min(1).max(CAD_STEP_HOLE_CENTER_LIMIT);

export function cadStepHoleMeasurementsMatch(value:unknown,requested:z.infer<typeof cadStepHoleParametersSchema>):boolean{
  const parsed=stepHoleMeasurements.safeParse(value),centers=requested.centersMetres;
  if(!parsed.success||parsed.data.length!==(centers?.length??1))return false;
  const near=(actual:number,expected:number)=>Math.abs(actual-expected)<=Math.max(1e-7,Math.abs(expected)*1e-8);
  return parsed.data.every((hole,index)=>{
    if(Math.abs(Math.hypot(...hole.axisDirection)-1)>1e-8||!near(hole.diameterMetres,requested.diameterMetres)||
      centers&&!hole.centerMetres.every((value,axis)=>near(value,centers[index]![axis]!)))return false;
    if(requested.extent==="through"?hole.extent!=="through":typeof hole.extent!=="number"||!near(hole.extent,requested.extent))return false;
    const expected=requested.seat,actual=hole.seat;
    if(!expected||!actual)return expected===actual;
    return actual.kind===expected.kind&&near(actual.diameterMetres,expected.diameterMetres)&&near(actual.depthMetres,stepHoleSeatDepth(expected,requested.diameterMetres))
      &&(expected.kind==="counterbore"||actual.kind==="countersink"&&near(actual.includedAngleDegrees,expected.includedAngleDegrees));
  });
}

const stepFaceId=z.string().regex(CAD_IMPORTED_STEP_FACE_ID);
const stepFacePositionTolerance=1e-8;
const stepFaceAreaTolerance=(area:number)=>Math.max(1e-14,area*1e-6);
function sameSolidAfterFaceEdit(before:unknown,after:unknown):before is CadSolidGeometry{
  return cadModelGeometry(before)&&cadModelGeometry(after)&&before.solidCount===1&&after.solidCount===1
    &&Math.abs(before.volumeM3-after.volumeM3)<=Math.max(1e-12,before.volumeM3*1e-9)
    &&before.boundsMetres.every((bound,axis)=>Math.abs(bound-after.boundsMetres[axis]!)<=stepFacePositionTolerance);
}

export const CAD_STEP_BODY_SPLIT_PIECE_LIMIT=16;
export const CAD_STEP_BODY_SPLIT_CAP_FACE_LIMIT=32;
export const cadStepBodySplitParametersSchema=z.strictObject({
  pointMetres:cadProfileVectorSchema,normal:cadNonzeroDirectionSchema,
});
export type CadStepBodySplitParameters=z.infer<typeof cadStepBodySplitParametersSchema>;
const stepTopologyOrdinal=(id:string)=>Number(id.slice(5));
const bodySplitSide=z.enum(["negative","positive"]);
export const cadStepBodySplitPieceSchema=z.strictObject({
  bodyId:z.string().regex(CAD_IMPORTED_STEP_BODY_ID),side:bodySplitSide,volumeM3:measuredLength,cutAreaM2:measuredLength,
  cutFaceIds:z.array(stepFaceId).min(1).max(CAD_STEP_BODY_SPLIT_CAP_FACE_LIMIT)
    .refine(ids=>ids.every((id,index)=>index===0||stepTopologyOrdinal(id)>stepTopologyOrdinal(ids[index-1]!))),
});
export const cadStepBodySplitMeasurementSchema=z.strictObject({
  pointMetres:cadProfileVectorSchema,
  normal:cadProfileVectorSchema.refine(normal=>Math.abs(Math.hypot(...normal)-1)<=1e-8),
  pieces:z.array(cadStepBodySplitPieceSchema).min(2).max(CAD_STEP_BODY_SPLIT_PIECE_LIMIT),
}).refine(({pieces})=>{
  if(pieces[0]?.side!=="negative"||pieces.at(-1)?.side!=="positive"
    ||new Set(pieces.map(piece=>piece.bodyId)).size!==pieces.length)return false;
  if(!pieces.slice(1).every((piece,index)=>{
    const previous=pieces[index]!;
    return piece.side===previous.side?stepTopologyOrdinal(piece.bodyId)>stepTopologyOrdinal(previous.bodyId):piece.side==="positive";
  }))return false;
  const negative=pieces.reduce((area,piece)=>area+(piece.side==="negative"?piece.cutAreaM2:0),0);
  const positive=pieces.reduce((area,piece)=>area+(piece.side==="positive"?piece.cutAreaM2:0),0);
  return Math.abs(negative-positive)<=stepFaceAreaTolerance(Math.max(negative,positive));
});
export type CadStepBodySplitMeasurement=z.infer<typeof cadStepBodySplitMeasurementSchema>;

const bodySplitVolumeTolerance=(volume:number)=>Math.max(1e-12,volume*1e-9);
const splitVolumeMatches=(left:number,right:number)=>Math.abs(left-right)<=bodySplitVolumeTolerance(Math.max(left,right));
const splitBoundsMatch=(left:number[],right:number[])=>left.every((bound,index)=>Math.abs(bound-right[index]!)<=stepFacePositionTolerance);
const oneSolid=z.custom<CadSolidGeometry>(value=>cadModelGeometry(value)&&value.solidCount===1);
const stepReadbackComponent=z.object({id:z.string().regex(CAD_IMPORTED_STEP_BODY_ID),geometry:oneSolid});
function combinedSplitGeometryMatches(solids:readonly CadSolidGeometry[],geometry:CadSolidGeometry,referenceBounds:readonly number[][]=[]):boolean{
  const combinedBounds=[...solids.map(solid=>solid.boundsMetres),...referenceBounds];
  return solids.length===geometry.solidCount&&splitVolumeMatches(solids.reduce((total,solid)=>total+solid.volumeM3,0),geometry.volumeM3)
    &&geometry.boundsMetres.every((bound,index)=>{
      const values=combinedBounds.map(bounds=>bounds[index]!);
      return Math.abs(bound-(index<3?Math.min(...values):Math.max(...values)))<=stepFacePositionTolerance;
    });
}

function splitPieceTouchesPlane(bounds:number[],{pointMetres,normal}:CadStepBodySplitParameters,side:"negative"|"positive"):boolean{
  let low=0,high=0;
  for(let axis=0;axis<3;axis++){
    const coordinate=pointMetres[axis]!,direction=normal[axis]!;
    const distanceA=(bounds[axis]!-coordinate)*direction,distanceB=(bounds[axis+3]!-coordinate)*direction;
    low+=Math.min(distanceA,distanceB);high+=Math.max(distanceA,distanceB);
  }
  return side==="negative"?low<0&&high>=-stepFacePositionTolerance:high>0&&low<=stepFacePositionTolerance;
}

export function cadStepBodySplitMeasurementMatches(value:unknown,requested:CadStepBodySplitParameters,before:unknown,after:unknown,
  bodies:ReadonlyArray<{id:string;geometry:unknown}>):value is CadStepBodySplitMeasurement{
  const measured=cadStepBodySplitMeasurementSchema.safeParse(value);
  if(!measured.success||!cadModelGeometry(before)||!cadModelGeometry(after)||before.solidCount!==1
    ||!splitVolumeMatches(before.volumeM3,after.volumeM3)||!splitBoundsMatch(before.boundsMetres,after.boundsMetres))return false;
  const {pointMetres,normal,pieces}=measured.data,norm=Math.hypot(...requested.normal);
  if(norm<1e-9||Math.hypot(...pointMetres.map((coordinate,index)=>coordinate-requested.pointMetres[index]!))>stepFacePositionTolerance
    ||Math.hypot(...normal.map((direction,index)=>direction-requested.normal[index]!/norm))>1e-8)return false;
  const geometries:CadSolidGeometry[]=[];
  for(const piece of pieces){
    const matches=bodies.filter(body=>body.id===piece.bodyId);
    const geometry=matches.length===1?matches[0]!.geometry:undefined;
    if(!cadModelGeometry(geometry)||geometry.solidCount!==1||!splitVolumeMatches(geometry.volumeM3,piece.volumeM3)
      ||!splitPieceTouchesPlane(geometry.boundsMetres,measured.data,piece.side))return false;
    geometries.push(geometry);
  }
  return splitVolumeMatches(pieces.reduce((total,piece)=>total+piece.volumeM3,0),after.volumeM3)
    &&combinedSplitGeometryMatches(geometries,after);
}

type CadStepBodySplitInventory={geometry:unknown;components:unknown;referenceSurfaces?:unknown};
type CadStepBodySplitSourceInventory={bodyGeometries:unknown;referenceCount?:number};
const bodySplitRevision=z.object({
  bodyId:z.string().regex(CAD_IMPORTED_STEP_BODY_ID),before:oneSolid,after:z.unknown(),bodySplit:z.unknown(),
  assemblyPreserved:z.literal(true).optional(),referenceSurfacesPreserved:z.literal(true).optional(),
});
const stepReadbackComponents=z.array(stepReadbackComponent).max(256);
const bodySplitReferences=z.array(z.object({boundsMetres:z.custom<number[]>(cadModelBounds)})).max(128);
const stepReadbackSourceGeometries=z.array(oneSolid).min(1).max(256);

/** Verifies the complete STEP inventory and, when read earlier on this runtime, the untouched source peers. */
export function cadStepBodySplitRevisionMatches(value:unknown,requested:CadStepBodySplitParameters&{bodyId:string},
  output:CadStepBodySplitInventory,source?:CadStepBodySplitSourceInventory):boolean{
  const revision=bodySplitRevision.safeParse(value),components=stepReadbackComponents.safeParse(output.components);
  const references=bodySplitReferences.safeParse(output.referenceSurfaces===undefined?[]:output.referenceSurfaces);
  if(!revision.success||!components.success||!references.success||!cadModelGeometry(output.geometry))return false;
  const {bodyId,bodySplit,before,after,assemblyPreserved,referenceSurfacesPreserved}=revision.data,bodies=components.data;
  if(bodyId!==requested.bodyId||!bodies.every((body,index)=>body.id===`body-${index+1}`)
    ||!combinedSplitGeometryMatches(bodies.map(body=>body.geometry),output.geometry,references.data.map(reference=>reference.boundsMetres))
    ||!cadStepBodySplitMeasurementMatches(bodySplit,requested,before,after,bodies))return false;
  const priorCount=bodies.length-bodySplit.pieces.length+1,originalIndex=stepTopologyOrdinal(bodyId)-1;
  const referenceCount=references.data.length;
  if(priorCount<=originalIndex||priorCount>1&&assemblyPreserved!==true||referenceCount>0&&referenceSurfacesPreserved!==true
    ||source?.referenceCount!==undefined&&source.referenceCount!==referenceCount)return false;
  if(!source)return true;
  const original=stepReadbackSourceGeometries.safeParse(source.bodyGeometries);
  if(!original.success||original.data.length!==priorCount)return false;
  const sourceBody=original.data[originalIndex]!;
  if(!splitVolumeMatches(sourceBody.volumeM3,before.volumeM3)||!splitBoundsMatch(sourceBody.boundsMetres,before.boundsMetres))return false;
  const pieceIds=new Set(bodySplit.pieces.map(piece=>piece.bodyId)),peers=bodies.filter(body=>!pieceIds.has(body.id));
  return original.data.filter((_geometry,index)=>index!==originalIndex).every((geometry,index)=>
    splitVolumeMatches(geometry.volumeM3,peers[index]!.geometry.volumeM3)&&splitBoundsMatch(geometry.boundsMetres,peers[index]!.geometry.boundsMetres));
}

function materialChangeMatches(before:CadSolidGeometry,after:CadSolidGeometry,addedVolumeM3:number,removedVolumeM3:number):boolean{
  const tolerance=Math.max(1e-14,Math.max(addedVolumeM3,removedVolumeM3)*1e-5);
  const changedVolume=addedVolumeM3+removedVolumeM3,netVolume=addedVolumeM3-removedVolumeM3;
  return Number.isFinite(changedVolume)&&changedVolume>0&&removedVolumeM3<=before.volumeM3+tolerance
    &&addedVolumeM3<=after.volumeM3+tolerance&&Math.abs(after.volumeM3-before.volumeM3-netVolume)<=tolerance;
}

export const CAD_STEP_DIRECTIONAL_EXTRUSION_MIN_METRES=1e-6;
const directionalExtrusionVector=cadProfileVectorSchema.refine(delta=>Math.hypot(...delta)>=CAD_STEP_DIRECTIONAL_EXTRUSION_MIN_METRES,
  "Use a displacement at least 0.001 mm long.");
const directionalExtrusionProfile=z.strictObject({
  faceId:stepFaceId,profile:cadModelProfileSchema.optional(),...stepProfilePlacementFields,
}).refine(({profile,originMetres,referenceDirection})=>Boolean(profile)||!originMetres&&!referenceDirection,
  {path:["profile"],message:"Placement requires a closed profile."});
const stepFaceSelectorFields={bodyId:z.string().regex(CAD_IMPORTED_STEP_BODY_ID),faceId:stepFaceId};
const vectorExtrusion=directionalExtrusionProfile.safeExtend({deltaMetres:directionalExtrusionVector});
const targetExtrusion=directionalExtrusionProfile.safeExtend({
  target:z.strictObject({...stepFaceSelectorFields,direction:cadNonzeroDirectionSchema.optional()}),
});
export const cadStepDirectionalExtrusionParametersSchema=z.union([vectorExtrusion,targetExtrusion]);
export type CadStepDirectionalExtrusionParameters=z.infer<typeof cadStepDirectionalExtrusionParametersSchema>;
const extrusionSha=z.string().regex(/^[a-f0-9]{64}$/u);
const directionalExtrusionEdit={operation:z.literal("extrude-directional"),bodyId:stepFaceSelectorFields.bodyId,
  stepSha256:extrusionSha,runtimeSha256:extrusionSha};
export const cadStepDirectionalExtrusionVectorEditSchema=vectorExtrusion.safeExtend(directionalExtrusionEdit);
export const cadStepDirectionalExtrusionTargetEditSchema=targetExtrusion.safeExtend(directionalExtrusionEdit)
  .refine(({bodyId,faceId,target})=>bodyId!==target.bodyId||faceId!==target.faceId,
    {path:["target","faceId"],message:"Choose a different planar target face."});
export const cadStepDirectionalExtrusionEditSchema=z.union([cadStepDirectionalExtrusionVectorEditSchema,cadStepDirectionalExtrusionTargetEditSchema]);

const directionalExtrusionMeasurement=z.strictObject({
  sourceFaceId:stepFaceId,resultFaceId:stepFaceId,sourceKind:z.enum(["face","profile"]),deltaMetres:directionalExtrusionVector,
  baseCenterMetres:measuredPoint,endCenterMetres:measuredPoint,outwardNormal:measuredPoint,baseAreaM2:measuredLength,
  signedDepthMetres:z.number(),addedVolumeM3:z.number().nonnegative(),removedVolumeM3:z.number().nonnegative(),
  target:z.strictObject({...stepFaceSelectorFields,pointMetres:measuredPoint,normal:measuredPoint}).optional(),
  endOutwardNormal:measuredPoint.optional(),endAreaM2:measuredLength.optional(),
});
export type CadStepDirectionalExtrusionMeasurement=z.infer<typeof directionalExtrusionMeasurement>;
const directionalPositionsMatch=(left:readonly number[],right:readonly number[])=>
  Math.hypot(...left.map((coordinate,index)=>coordinate-right[index]!))<=stepFacePositionTolerance;
const stepPointInBounds=(point:readonly number[],bounds:readonly number[])=>point.every((coordinate,index)=>
  coordinate>=bounds[index]!-stepFacePositionTolerance&&coordinate<=bounds[index+3]!+stepFacePositionTolerance);
const vectorDot=(left:readonly number[],right:readonly number[])=>left.reduce((sum,entry,index)=>sum+entry*right[index]!,0);
const unitExtrusionNormal=(normal:readonly number[])=>Math.abs(Math.hypot(...normal)-1)<=1e-7;
const parallelExtrusionNormals=([x,y,z]:[number,number,number],[u,v,w]:[number,number,number])=>
  Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u)<=1e-7;
function directionalExtrusionTargetMatches(requested:CadStepDirectionalExtrusionParameters&{bodyId?:string},
  measured:CadStepDirectionalExtrusionMeasurement,inclinedCapability:boolean):boolean{
  const {target,deltaMetres,endCenterMetres,outwardNormal,endOutwardNormal,endAreaM2,baseAreaM2}=measured;
  const hasCapCertificate=endOutwardNormal!==undefined||endAreaM2!==undefined;
  if(!("target" in requested))return target===undefined&&!hasCapCertificate&&directionalPositionsMatch(deltaMetres,requested.deltaMetres);
  if(!target||target.bodyId!==requested.target.bodyId||target.faceId!==requested.target.faceId
    ||target.bodyId===requested.bodyId&&target.faceId===requested.faceId)return false;
  const residual=Math.abs(vectorDot(endCenterMetres.map((coordinate,index)=>coordinate-target.pointMetres[index]!),target.normal));
  if(!unitExtrusionNormal(target.normal)||!Number.isFinite(residual)||residual>stepFacePositionTolerance)return false;
  const direction=requested.target.direction??outwardNormal,length=Math.hypot(...direction);
  if(length<1e-9)return false;
  const axis=direction.map(value=>value/length),travel=vectorDot(deltaMetres,axis);
  if(requested.target.direction&&travel<=0||!directionalPositionsMatch(deltaMetres,axis.map(value=>value*travel)))return false;
  if(parallelExtrusionNormals(target.normal,outwardNormal))return !hasCapCertificate;
  if(!inclinedCapability||!endOutwardNormal||endAreaM2===undefined
    ||!unitExtrusionNormal(endOutwardNormal)||!parallelExtrusionNormals(endOutwardNormal,target.normal))return false;
  const sourceTravel=vectorDot(deltaMetres,outwardNormal),targetTravel=vectorDot(deltaMetres,target.normal);
  const expectedEndArea=baseAreaM2*Math.abs(sourceTravel/targetTravel);
  return Number.isFinite(expectedEndArea)&&expectedEndArea>0
    &&Math.sign(vectorDot(deltaMetres,endOutwardNormal))===Math.sign(sourceTravel)
    &&Math.abs(endAreaM2-expectedEndArea)<=Math.max(1e-14,expectedEndArea*1e-7);
}
export function cadStepDirectionalExtrusionMeasurementMatches(value:unknown,requested:CadStepDirectionalExtrusionParameters&{bodyId?:string},
  before:unknown,after:unknown,inclinedCapability=false)
  :value is CadStepDirectionalExtrusionMeasurement{
  const receipt=directionalExtrusionMeasurement.safeParse(value);
  if(!receipt.success||!cadModelGeometry(before)||!cadModelGeometry(after)||before.solidCount!==1||after.solidCount!==1)return false;
  const {sourceFaceId,sourceKind,deltaMetres,baseCenterMetres,endCenterMetres,outwardNormal,baseAreaM2,signedDepthMetres,addedVolumeM3,removedVolumeM3}=receipt.data;
  const movement="deltaMetres" in requested?requested.deltaMetres:deltaMetres;
  if(sourceFaceId!==requested.faceId||sourceKind!==(requested.profile?"profile":"face")
    ||!unitExtrusionNormal(outwardNormal)||!directionalExtrusionTargetMatches(requested,receipt.data,inclinedCapability)
    ||!directionalPositionsMatch(endCenterMetres,baseCenterMetres.map((center,index)=>center+movement[index]!))
    ||!stepPointInBounds(baseCenterMetres,before.boundsMetres)||!stepPointInBounds(endCenterMetres,after.boundsMetres))return false;
  const projection=vectorDot(outwardNormal,movement);
  const depth=Math.abs(signedDepthMetres),depthEpsilon=Number.EPSILON*Math.max(1,Math.hypot(...movement))*4;
  if(depth+depthEpsilon<CAD_STEP_DIRECTIONAL_EXTRUSION_MIN_METRES||Math.sign(projection)!==Math.sign(signedDepthMetres)
    ||Math.abs(projection-signedDepthMetres)>stepFacePositionTolerance)return false;
  const adds=signedDepthMetres>0;
  if(adds?(addedVolumeM3<=0||removedVolumeM3!==0):(removedVolumeM3<=0||addedVolumeM3!==0))return false;
  if(adds?after.volumeM3<=before.volumeM3:after.volumeM3>=before.volumeM3)return false;
  const sweptVolume=baseAreaM2*depth,materialVolume=adds?addedVolumeM3:removedVolumeM3;
  if(!Number.isFinite(sweptVolume)||materialVolume>sweptVolume+Math.max(1e-14,sweptVolume*1e-5))return false;
  const outer=adds?after.boundsMetres:before.boundsMetres,inner=adds?before.boundsMetres:after.boundsMetres;
  return inner.every((bound,index)=>index<3?bound>=outer[index]!-stepFacePositionTolerance:bound<=outer[index]!+stepFacePositionTolerance)
    &&materialChangeMatches(before,after,addedVolumeM3,removedVolumeM3);
}

const directionalExtrusionRevision=z.object({bodyId:z.string().regex(CAD_IMPORTED_STEP_BODY_ID),assemblyPreserved:z.literal(true).optional(),
  before:oneSolid,after:oneSolid,directionalExtrusion:z.unknown()});
/** The cap ID is assigned by OCCT on STEP readback. Bind it to the same verified body occurrence. */
export function cadStepDirectionalExtrusionResultMatches(value:unknown,requested:CadStepDirectionalExtrusionParameters&{bodyId:string},
  resultComponents:unknown,sourceGeometries?:unknown,inclinedCapability=false):boolean{
  const revision=directionalExtrusionRevision.safeParse(value),components=stepReadbackComponents.safeParse(resultComponents);
  if(!revision.success||!components.success)return false;
  const {bodyId,before,after,directionalExtrusion,assemblyPreserved}=revision.data,bodies=components.data;
  if(bodyId!==requested.bodyId||bodies.length>1&&assemblyPreserved!==true
    ||!bodies.every((body,index)=>body.id===`body-${index+1}`)
    ||!cadStepDirectionalExtrusionMeasurementMatches(directionalExtrusion,requested,before,after,inclinedCapability))return false;
  const originalIndex=stepTopologyOrdinal(bodyId)-1,edited=bodies[originalIndex]?.geometry;
  if(!edited||!splitVolumeMatches(after.volumeM3,edited.volumeM3)||!splitBoundsMatch(after.boundsMetres,edited.boundsMetres))return false;
  if(directionalExtrusion.target){
    const targetBody=bodies[stepTopologyOrdinal(directionalExtrusion.target.bodyId)-1]?.geometry;
    if(!targetBody||!stepPointInBounds(directionalExtrusion.target.pointMetres,targetBody.boundsMetres))return false;
  }
  if(sourceGeometries===undefined)return true;
  const original=stepReadbackSourceGeometries.safeParse(sourceGeometries);
  if(!original.success||original.data.length!==bodies.length)return false;
  return original.data.every((geometry,index)=>{
    const current=index===originalIndex?before:bodies[index]!.geometry;
    return splitVolumeMatches(geometry.volumeM3,current.volumeM3)&&splitBoundsMatch(geometry.boundsMetres,current.boundsMetres);
  });
}

export const CAD_STEP_EDGE_FINISH_REMOVAL_LIMIT=16;
export const CAD_STEP_EDGE_FINISH_RESTORED_EDGE_LIMIT=64;
export const cadStepEdgeFinishKindSchema=z.enum(["fillet","chamfer"]);
const finishedFaceIds=z.array(stepFaceId).min(1).max(CAD_STEP_EDGE_FINISH_REMOVAL_LIMIT)
  .refine(ids=>new Set(ids).size===ids.length,"Select each transition face once.").meta({uniqueItems:true});
export const cadStepEdgeFinishRemovalParametersSchema=z.strictObject({finish:cadStepEdgeFinishKindSchema,faceIds:finishedFaceIds});
export type CadStepEdgeFinishRemovalParameters=z.infer<typeof cadStepEdgeFinishRemovalParametersSchema>;

const sharpEdgeId=z.string().regex(CAD_IMPORTED_STEP_EDGE_ID);
export const cadStepEdgeFinishRestoredEdgeIdsSchema=z.array(sharpEdgeId).min(1).max(CAD_STEP_EDGE_FINISH_RESTORED_EDGE_LIMIT)
  .refine(ids=>ids.every((id,index)=>index===0||Number(id.slice(5))>Number(ids[index-1]!.slice(5))));
const stepEdgeFinishRemovalMeasurement=z.strictObject({
  finish:cadStepEdgeFinishKindSchema,sourceFaceIds:finishedFaceIds,sourceAreasM2:z.array(measuredLength).min(1).max(CAD_STEP_EDGE_FINISH_REMOVAL_LIMIT),
  restoredEdges:z.array(z.strictObject({edgeId:sharpEdgeId,curve:z.enum(["line","circle"]),lengthMetres:measuredLength}))
    .min(1).max(CAD_STEP_EDGE_FINISH_RESTORED_EDGE_LIMIT),
  addedVolumeM3:z.number().nonnegative(),removedVolumeM3:z.number().nonnegative(),
});

export function cadStepEdgeFinishRemovalMeasurementMatches(value:unknown,requested:CadStepEdgeFinishRemovalParameters,before:unknown,after:unknown)
  :value is z.infer<typeof stepEdgeFinishRemovalMeasurement>{
  const measured=stepEdgeFinishRemovalMeasurement.safeParse(value);
  if(!measured.success||!cadModelGeometry(before)||!cadModelGeometry(after)||before.solidCount!==1||after.solidCount!==1)return false;
  const {finish,sourceFaceIds,sourceAreasM2,restoredEdges,addedVolumeM3,removedVolumeM3}=measured.data;
  return finish===requested.finish&&sourceFaceIds.length===requested.faceIds.length&&sourceAreasM2.length===sourceFaceIds.length
    &&sourceFaceIds.every((id,index)=>id===requested.faceIds[index])
    &&cadStepEdgeFinishRestoredEdgeIdsSchema.safeParse(restoredEdges.map(edge=>edge.edgeId)).success
    &&materialChangeMatches(before,after,addedVolumeM3,removedVolumeM3);
}

export const CAD_STEP_EDGE_FINISH_RESIZE_LIMIT=CAD_STEP_EDGE_FINISH_REMOVAL_LIMIT;
const edgeFinishSize=coordinate.min(CAD_IMPORTED_STEP_EDGE_MIN_METRES);
const chamferTransition=z.tuple([stepFaceId]);
const requestedChamferSetback=z.strictObject({faceId:stepFaceId,distanceMetres:edgeFinishSize});
const measuredChamferSetback=z.strictObject({faceId:stepFaceId,surface:z.enum(["plane","cylinder"]),distanceMetres:measuredLength});
const measuredChamferSetbacks=z.tuple([measuredChamferSetback,measuredChamferSetback]);
function isChamferSupportPair(rows:readonly {faceId:string}[],transition:string):boolean{
  return rows.length===2&&rows[0]!.faceId!==rows[1]!.faceId&&rows.every(row=>row.faceId!==transition);
}
const scalarEdgeFinishResize=cadStepEdgeFinishRemovalParametersSchema.extend({sizeMetres:edgeFinishSize});
const pairedChamferResize=z.strictObject({
  finish:z.literal("chamfer"),faceIds:chamferTransition,setbacks:z.tuple([requestedChamferSetback,requestedChamferSetback]),
}).refine(({faceIds,setbacks})=>isChamferSupportPair(setbacks,faceIds[0]),{path:["setbacks"],message:"Select two distinct chamfer support faces."});
export const cadStepEdgeFinishResizeParametersSchema=z.union([scalarEdgeFinishResize,pairedChamferResize]);
export type CadStepEdgeFinishResizeParameters=z.infer<typeof cadStepEdgeFinishResizeParametersSchema>;
const chamferStepSha256=z.string().regex(/^[a-f0-9]{64}$/u);
const edgeFinishResizeTarget={bodyId:z.string().regex(CAD_IMPORTED_STEP_BODY_ID),stepSha256:chamferStepSha256,runtimeSha256:chamferStepSha256};
const edgeFinishResizeEdit={...edgeFinishResizeTarget,operation:z.literal("resize-edge-finish")};
export const cadStepEdgeFinishResizeEditSchema=z.union([
  scalarEdgeFinishResize.safeExtend(edgeFinishResizeEdit),pairedChamferResize.safeExtend(edgeFinishResizeEdit),
]);
export const cadStepChamferSetbackQuerySchema=z.strictObject({...edgeFinishResizeTarget,faceId:stepFaceId});
export type CadStepChamferSetbackQuery=z.infer<typeof cadStepChamferSetbackQuerySchema>;
const chamferSetbackInspection=z.object({
  bodyId:edgeFinishResizeTarget.bodyId,stepSha256:chamferStepSha256,faceId:stepFaceId,supports:measuredChamferSetbacks,
});
export type CadStepChamferSetbackInspection=z.infer<typeof chamferSetbackInspection>;
export function cadStepChamferSetbackInspectionMatches(value:unknown,requested:CadStepChamferSetbackQuery)
  :value is CadStepChamferSetbackInspection{
  const measured=chamferSetbackInspection.safeParse(value);
  if(!measured.success)return false;
  const {bodyId,stepSha256,faceId,supports}=measured.data;
  return bodyId===requested.bodyId&&stepSha256===requested.stepSha256&&faceId===requested.faceId
    &&isChamferSupportPair(supports,faceId)&&Number(supports[0].faceId.slice(5))<Number(supports[1].faceId.slice(5));
}

export const CAD_STEP_FIND_FACES_NEAR_POINT_LIMIT=16;
export const CAD_STEP_FIND_FACES_NEAR_POINT_MIN_TOLERANCE_METRES=1e-7;
export const CAD_STEP_FIND_FACES_NEAR_POINT_MAX_TOLERANCE_METRES=.05;
const stepTopologyDigest=z.string().regex(/^[a-f0-9]{64}$/u);
const nearPointSelection={
  bodyId:z.string().regex(CAD_IMPORTED_STEP_BODY_ID),stepSha256:stepTopologyDigest,pointMetres:cadProfileVectorSchema,
  toleranceMetres:z.number().min(CAD_STEP_FIND_FACES_NEAR_POINT_MIN_TOLERANCE_METRES).max(CAD_STEP_FIND_FACES_NEAR_POINT_MAX_TOLERANCE_METRES),
};
export const cadStepFindFacesNearPointQuerySchema=z.strictObject({
  ...nearPointSelection,runtimeSha256:stepTopologyDigest,maxMatches:z.number().int().min(1).max(CAD_STEP_FIND_FACES_NEAR_POINT_LIMIT),
});
export type CadStepFindFacesNearPointQuery=z.infer<typeof cadStepFindFacesNearPointQuerySchema>;
export const cadStepFindEdgesNearPointQuerySchema=cadStepFindFacesNearPointQuerySchema.extend({faceId:stepFaceId.optional()});
export type CadStepFindEdgesNearPointQuery=z.infer<typeof cadStepFindEdgesNearPointQuerySchema>;
const nearPointResultFields={...nearPointSelection,truncated:z.boolean()};
const nearPointMeasurementFields={nearestPointMetres:measuredPoint,distanceMetres:z.number().nonnegative()};
const nearPointFaceMatch=z.strictObject({
  faceId:stepFaceId,...nearPointMeasurementFields,surface:z.enum(CAD_IMPORTED_STEP_FACE_SURFACE_KINDS).optional(),
  outwardNormal:measuredUnitVector.optional(),
}).refine(match=>match.outwardNormal===undefined||match.surface!==undefined,{path:["surface"],message:"A face normal requires a surface type."});
const nearPointEdgeMatch=z.strictObject({
  edgeId:sharpEdgeId,curve:z.enum(CAD_IMPORTED_STEP_EDGE_CURVE_KINDS),...nearPointMeasurementFields,
  adjacentFaceIds:z.tuple([stepFaceId,stepFaceId]).refine(([first,second])=>stepTopologyOrdinal(first)<stepTopologyOrdinal(second)).optional(),
});
const findFacesNearPointResult=z.object({
  ...nearPointResultFields,
  matches:z.array(nearPointFaceMatch).max(CAD_STEP_FIND_FACES_NEAR_POINT_LIMIT),
});
export type CadStepFindFacesNearPointResult=z.infer<typeof findFacesNearPointResult>;
const findEdgesNearPointResult=z.object({
  ...nearPointResultFields,faceId:stepFaceId.optional(),
  matches:z.array(nearPointEdgeMatch).max(CAD_STEP_FIND_FACES_NEAR_POINT_LIMIT),
});
export type CadStepFindEdgesNearPointResult=z.infer<typeof findEdgesNearPointResult>;

/** Check the pinned measurement independently of the native closest-point computation. */
function nearPointResultMatches(result:CadStepFindFacesNearPointResult|CadStepFindEdgesNearPointResult,requested:CadStepFindFacesNearPointQuery):boolean{
  const {bodyId,stepSha256,pointMetres,toleranceMetres,matches,truncated}=result;
  if(bodyId!==requested.bodyId||stepSha256!==requested.stepSha256||toleranceMetres!==requested.toleranceMetres
    ||!pointMetres.every((coordinate,index)=>coordinate===requested.pointMetres[index])
    ||matches.length>requested.maxMatches||truncated&&matches.length!==requested.maxMatches)return false;
  // Millimetre conversion near the radius boundary admits arithmetic roundoff only.
  const radiusSlack=8*Number.EPSILON*Math.max(.001,toleranceMetres,...pointMetres.map(Math.abs));
  const seenIds=new Set<string>();
  let previousDistance=-1,previousOrdinal=0;
  for(const match of matches){
    const {nearestPointMetres,distanceMetres}=match,id="faceId" in match?match.faceId:match.edgeId;
    const ordinal=stepTopologyOrdinal(id);
    if(seenIds.has(id)||distanceMetres>toleranceMetres+radiusSlack||distanceMetres<previousDistance
      ||distanceMetres===previousDistance&&ordinal<=previousOrdinal)return false;
    const measuredDistance=Math.hypot(...nearestPointMetres.map((coordinate,index)=>coordinate-pointMetres[index]!));
    const roundoff=8*Number.EPSILON*Math.max(.001,toleranceMetres,...pointMetres.map(Math.abs),...nearestPointMetres.map(Math.abs));
    if(!Number.isFinite(measuredDistance)||measuredDistance>toleranceMetres+roundoff||Math.abs(distanceMetres-measuredDistance)>roundoff)return false;
    seenIds.add(id);
    previousDistance=distanceMetres;
    previousOrdinal=ordinal;
  }
  return true;
}

export function cadStepFindFacesNearPointResultMatches(value:unknown,requested:CadStepFindFacesNearPointQuery)
  :value is CadStepFindFacesNearPointResult{
  const result=findFacesNearPointResult.safeParse(value);
  return result.success&&nearPointResultMatches(result.data,requested);
}

export function cadStepFindEdgesNearPointResultMatches(value:unknown,requested:CadStepFindEdgesNearPointQuery)
  :value is CadStepFindEdgesNearPointResult{
  const result=findEdgesNearPointResult.safeParse(value);
  const faceId=requested.faceId;
  return result.success&&result.data.faceId===faceId
    &&(faceId===undefined||result.data.matches.every(match=>match.adjacentFaceIds===undefined||match.adjacentFaceIds.includes(faceId)))
    &&nearPointResultMatches(result.data,requested);
}

const stepFaceSelector=z.strictObject(stepFaceSelectorFields);
type StepFaceSelector=z.infer<typeof stepFaceSelector>;
const sameStepFace=(left:StepFaceSelector,right:StepFaceSelector)=>left.bodyId===right.bodyId&&left.faceId===right.faceId;
type StepVector=z.infer<typeof measuredPoint>;
const vectorCross=([x,y,z]:StepVector,[u,v,w]:StepVector):StepVector=>[y*w-z*v,z*u-x*w,x*v-y*u];
const crossLength=(left:StepVector,right:StepVector)=>Math.hypot(...vectorCross(left,right));
const stepFaceDistanceScope={stepSha256:stepTopologyDigest,first:stepFaceSelector,second:stepFaceSelector};
export const cadStepFaceDistanceQuerySchema=z.strictObject({...stepFaceDistanceScope,runtimeSha256:stepTopologyDigest})
  .refine(({first,second})=>!sameStepFace(first,second),{path:["second"],message:"Select two distinct STEP faces."});
export type CadStepFaceDistanceQuery=z.infer<typeof cadStepFaceDistanceQuerySchema>;
const stepFacePlaneAngle=z.strictObject({
  degrees:z.number().min(0).max(90),normalDegrees:z.number().min(0).max(180),
  firstOutwardNormal:measuredUnitVector,secondOutwardNormal:measuredUnitVector,
}).refine(({degrees,normalDegrees,firstOutwardNormal,secondOutwardNormal})=>{
  const cross=crossLength(firstOutwardNormal,secondOutwardNormal),dot=vectorDot(firstOutwardNormal,secondOutwardNormal);
  const angleToleranceDegrees=1e-7;
  return Math.abs(degrees-Math.atan2(cross,Math.abs(dot))*180/Math.PI)<=angleToleranceDegrees
    &&Math.abs(normalDegrees-Math.atan2(cross,dot)*180/Math.PI)<=angleToleranceDegrees;
},"The STEP plane angles must agree with the outward normals.");
const stepFaceDistanceResult=z.object({
  ...stepFaceDistanceScope,firstPointMetres:measuredPoint,secondPointMetres:measuredPoint,distanceMetres:z.number().nonnegative(),
  planeAngle:stepFacePlaneAngle.optional(),
});
export type CadStepFaceDistanceResult=z.infer<typeof stepFaceDistanceResult>;

/** Verify closest points in world metres and any optional plane angles from their world normals. */
export function cadStepFaceDistanceResultMatches(value:unknown,requested:CadStepFaceDistanceQuery):value is CadStepFaceDistanceResult{
  const result=stepFaceDistanceResult.safeParse(value);
  if(!result.success)return false;
  const {stepSha256,first,second,firstPointMetres,secondPointMetres,distanceMetres}=result.data;
  if(stepSha256!==requested.stepSha256||!sameStepFace(first,requested.first)||!sameStepFace(second,requested.second)||sameStepFace(first,second))
    return false;
  const measuredDistance=Math.hypot(...firstPointMetres.map((coordinate,index)=>coordinate-secondPointMetres[index]!));
  if(!Number.isFinite(measuredDistance))return false;
  if(measuredDistance===0||distanceMetres===0)return measuredDistance===distanceMetres;
  // Workspace coordinates round independently when the native millimetre witnesses are converted to metres.
  const roundoff=8*Number.EPSILON*Math.max(.001,measuredDistance,distanceMetres,...firstPointMetres.map(Math.abs),...secondPointMetres.map(Math.abs));
  return Math.abs(measuredDistance-distanceMetres)<=roundoff;
}

const stepFaceAlignmentModes={orientation:z.enum(["opposed","same"]),placement:z.enum(["project","center"])};
const signedClockingDegrees=z.number().min(-180).max(180);
export const cadStepFaceAlignmentEditSchema=z.strictObject({
  ...stepFaceSelectorFields,stepSha256:stepTopologyDigest,runtimeSha256:stepTopologyDigest,
  target:stepFaceSelector,...stepFaceAlignmentModes,gapMetres:coordinate,
  clockingDegrees:signedClockingDegrees.refine(degrees=>degrees!==0,"Use a nonzero clocking angle or omit it.").optional(),
}).refine(({bodyId,target})=>bodyId!==target.bodyId,{path:["target","bodyId"],message:"Choose a target face on a different STEP body."});
export type CadStepFaceAlignmentEdit=z.infer<typeof cadStepFaceAlignmentEditSchema>;
export const cadStepFaceAlignmentMeasurementSchema=z.strictObject({
  sourceFaceId:stepFaceId,resultFaceId:stepFaceId,target:stepFaceSelector,...stepFaceAlignmentModes,
  gapMetres:z.number(),rotationDegrees:z.number().min(0).max(180),beforeCenterMetres:measuredPoint,afterCenterMetres:measuredPoint,
  sourceOutwardNormal:measuredUnitVector,resultOutwardNormal:measuredUnitVector,
  targetCenterMetres:measuredPoint,targetOutwardNormal:measuredUnitVector,
  clocking:z.strictObject({degrees:signedClockingDegrees,baseDirection:measuredUnitVector,resultDirection:measuredUnitVector}).optional(),
});
export type CadStepFaceAlignmentMeasurement=z.infer<typeof cadStepFaceAlignmentMeasurementSchema>;
const faceAlignmentRevision=z.object({
  operation:z.literal("align-body-to-face"),sourceStepSha256:stepTopologyDigest,bodyId:stepFaceSelectorFields.bodyId,
  assemblyPreserved:z.literal(true),before:oneSolid,after:oneSolid,faceAlignment:cadStepFaceAlignmentMeasurementSchema,
});

function alignedFacePlacementMatches(measured:CadStepFaceAlignmentMeasurement,requestedGap:number):boolean{
  const {gapMetres,rotationDegrees,beforeCenterMetres,afterCenterMetres,sourceOutwardNormal,resultOutwardNormal,targetCenterMetres,
    targetOutwardNormal,placement,orientation}=measured;
  const targetFacing=orientation==="same"?1:-1;
  const resultNormalResidual=resultOutwardNormal.map((normal,index)=>normal-targetFacing*targetOutwardNormal[index]!);
  const angle=Math.atan2(crossLength(sourceOutwardNormal,resultOutwardNormal),vectorDot(sourceOutwardNormal,resultOutwardNormal))*180/Math.PI;
  const separation=vectorDot(afterCenterMetres.map((center,index)=>center-targetCenterMetres[index]!),targetOutwardNormal);
  const anchor=placement==="center"?targetCenterMetres:beforeCenterMetres;
  const normalTravel=requestedGap-vectorDot(anchor.map((center,index)=>center-targetCenterMetres[index]!),targetOutwardNormal);
  const expected=anchor.map((center,index)=>center+normalTravel*targetOutwardNormal[index]!);
  return Math.hypot(...resultNormalResidual)<=1e-7&&Math.abs(angle-rotationDegrees)<=1e-6
    &&Math.abs(gapMetres-requestedGap)<=stepFacePositionTolerance&&Math.abs(separation-gapMetres)<=stepFacePositionTolerance
    &&directionalPositionsMatch(afterCenterMetres,expected);
}

function alignedFaceClockingMatches(measured:CadStepFaceAlignmentMeasurement,requestedDegrees:number|undefined):boolean{
  const {clocking,targetOutwardNormal}=measured;
  if(requestedDegrees===undefined)return clocking===undefined;
  if(!clocking||requestedDegrees===0||Math.abs(requestedDegrees)>180)return false;
  const {baseDirection,resultDirection,degrees}=clocking;
  const tangentTolerance=1e-7;
  if(Math.abs(vectorDot(baseDirection,targetOutwardNormal))>tangentTolerance
    ||Math.abs(vectorDot(resultDirection,targetOutwardNormal))>tangentTolerance)return false;
  const sine=vectorDot(targetOutwardNormal,vectorCross(baseDirection,resultDirection));
  const measuredDegrees=Math.atan2(sine,vectorDot(baseDirection,resultDirection))*180/Math.PI;
  const angleMatches=(left:number,right:number)=>{
    const difference=Math.abs(left-right);
    return Math.min(difference,360-difference)<=1e-6;
  };
  return angleMatches(measuredDegrees,requestedDegrees)&&angleMatches(measuredDegrees,degrees)&&angleMatches(degrees,requestedDegrees);
}

/** Bind placement and the unchanged assembly to one rigidly positioned source occurrence. */
export function cadStepFaceAlignmentResultMatches(value:unknown,requested:CadStepFaceAlignmentEdit,
  resultComponents:unknown,sourceGeometries?:unknown):boolean{
  const revision=faceAlignmentRevision.safeParse(value),components=stepReadbackComponents.safeParse(resultComponents);
  if(!revision.success||!components.success)return false;
  const {bodyId,sourceStepSha256,before,after,faceAlignment}=revision.data,bodies=components.data;
  if(bodyId!==requested.bodyId||sourceStepSha256!==requested.stepSha256||requested.target.bodyId===bodyId
    ||faceAlignment.sourceFaceId!==requested.faceId||!sameStepFace(faceAlignment.target,requested.target)
    ||faceAlignment.orientation!==requested.orientation||faceAlignment.placement!==requested.placement
    ||!alignedFaceClockingMatches(faceAlignment,requested.clockingDegrees)
    ||!bodies.every((body,index)=>body.id===`body-${index+1}`)||!alignedFacePlacementMatches(faceAlignment,requested.gapMetres))return false;
  const originalIndex=stepTopologyOrdinal(bodyId)-1,edited=bodies[originalIndex]?.geometry;
  const target=bodies[stepTopologyOrdinal(requested.target.bodyId)-1]?.geometry;
  if(!edited||!target||!splitVolumeMatches(before.volumeM3,after.volumeM3)||!splitVolumeMatches(edited.volumeM3,after.volumeM3)
    ||!splitBoundsMatch(edited.boundsMetres,after.boundsMetres)||!stepPointInBounds(faceAlignment.beforeCenterMetres,before.boundsMetres)
    ||!stepPointInBounds(faceAlignment.afterCenterMetres,after.boundsMetres)||!stepPointInBounds(faceAlignment.targetCenterMetres,target.boundsMetres))return false;
  if(sourceGeometries===undefined)return true;
  const original=stepReadbackSourceGeometries.safeParse(sourceGeometries);
  return original.success&&original.data.length===bodies.length&&original.data.every((geometry,index)=>{
    const current=index===originalIndex?before:bodies[index]!.geometry;
    return splitVolumeMatches(geometry.volumeM3,current.volumeM3)&&splitBoundsMatch(geometry.boundsMetres,current.boundsMetres);
  });
}

const edgeFinishSizes=z.array(measuredLength).min(1).max(CAD_STEP_EDGE_FINISH_RESIZE_LIMIT);
const stepEdgeFinishResizeMeasurement=z.strictObject({
  finish:cadStepEdgeFinishKindSchema,sourceFaceIds:finishedFaceIds,sourceSizesMetres:edgeFinishSizes,
  resultFaceIds:finishedFaceIds,resultSizesMetres:edgeFinishSizes,
  addedVolumeM3:z.number().nonnegative(),removedVolumeM3:z.number().nonnegative(),
});
const stepChamferSetbackMeasurement=z.strictObject({
  finish:z.literal("chamfer"),sourceFaceIds:chamferTransition,resultFaceIds:chamferTransition,
  sourceSetbacks:measuredChamferSetbacks,resultSetbacks:measuredChamferSetbacks,
  addedVolumeM3:z.number().nonnegative(),removedVolumeM3:z.number().nonnegative(),
});
const edgeFinishSizeTolerance=(requestedMetres:number)=>Math.max(1e-8,requestedMetres*1e-7);

export function cadStepEdgeFinishResizeMeasurementMatches(value:unknown,requested:CadStepEdgeFinishResizeParameters,before:unknown,after:unknown)
  :value is z.infer<typeof stepEdgeFinishResizeMeasurement>|z.infer<typeof stepChamferSetbackMeasurement>{
  if(!cadModelGeometry(before)||!cadModelGeometry(after)||before.solidCount!==1||after.solidCount!==1)return false;
  if("setbacks" in requested){
    const measured=stepChamferSetbackMeasurement.safeParse(value);
    if(!measured.success)return false;
    const {sourceFaceIds,resultFaceIds,sourceSetbacks,resultSetbacks,addedVolumeM3,removedVolumeM3}=measured.data;
    return sourceFaceIds[0]===requested.faceIds[0]&&isChamferSupportPair(sourceSetbacks,sourceFaceIds[0])
      &&isChamferSupportPair(resultSetbacks,resultFaceIds[0])
      &&requested.setbacks.every(({faceId,distanceMetres},index)=>{
        const source=sourceSetbacks[index]!,result=resultSetbacks[index]!;
        return source.faceId===faceId&&source.surface===result.surface
          &&Math.abs(result.distanceMetres-distanceMetres)<=edgeFinishSizeTolerance(distanceMetres);
      })
      &&requested.setbacks.some(({distanceMetres},index)=>Math.abs(resultSetbacks[index]!.distanceMetres-sourceSetbacks[index]!.distanceMetres)>edgeFinishSizeTolerance(distanceMetres))
      &&materialChangeMatches(before,after,addedVolumeM3,removedVolumeM3);
  }
  const measured=stepEdgeFinishResizeMeasurement.safeParse(value);
  if(!measured.success)return false;
  const {finish,sourceFaceIds,sourceSizesMetres,resultFaceIds,resultSizesMetres,addedVolumeM3,removedVolumeM3}=measured.data;
  const count=requested.faceIds.length,sizeTolerance=edgeFinishSizeTolerance(requested.sizeMetres);
  return finish===requested.finish&&sourceFaceIds.length===count&&resultFaceIds.length===count
    &&sourceSizesMetres.length===count&&resultSizesMetres.length===count&&sourceFaceIds.every((id,index)=>id===requested.faceIds[index])
    &&resultSizesMetres.every(size=>Math.abs(size-requested.sizeMetres)<=sizeTolerance)
    &&resultSizesMetres.some((size,index)=>Math.abs(size-sourceSizesMetres[index]!)>sizeTolerance)
    &&materialChangeMatches(before,after,addedVolumeM3,removedVolumeM3);
}

export const CAD_STEP_FACE_MERGE_LIMIT=16;
const stepFaceMergeIds=z.array(stepFaceId).min(2).max(CAD_STEP_FACE_MERGE_LIMIT)
  .refine(faceIds=>new Set(faceIds).size===faceIds.length,"Select each face once.").meta({uniqueItems:true});
export const cadStepFaceMergeParametersSchema=z.strictObject({faceIds:stepFaceMergeIds});
export type CadStepFaceMergeParameters=z.infer<typeof cadStepFaceMergeParametersSchema>;
const stepFaceMergeMeasurement=z.strictObject({
  sourceFaceIds:stepFaceMergeIds,
  sourceAreasM2:z.array(measuredLength).min(2).max(CAD_STEP_FACE_MERGE_LIMIT),
  resultFaceId:stepFaceId,surface:z.enum(["plane","cylinder","cone","sphere","torus"]),
  areaM2:measuredLength,removedEdgeCount:z.number().int().positive(),removedLengthMetres:measuredLength,
});

export function cadStepFaceMergeMeasurementMatches(value:unknown,requested:CadStepFaceMergeParameters,before:unknown,after:unknown)
  :value is z.infer<typeof stepFaceMergeMeasurement>{
  const measured=stepFaceMergeMeasurement.safeParse(value);
  if(!measured.success||!sameSolidAfterFaceEdit(before,after))return false;
  const {sourceFaceIds,sourceAreasM2,areaM2}=measured.data;
  if(sourceFaceIds.length!==requested.faceIds.length||sourceAreasM2.length!==sourceFaceIds.length
    ||sourceFaceIds.some((id,index)=>id!==requested.faceIds[index]))return false;
  const totalArea=sourceAreasM2.reduce((sum,area)=>sum+area,0);
  return Number.isFinite(totalArea)&&Math.abs(areaM2-totalArea)<=stepFaceAreaTolerance(totalArea);
}

export const cadStepHoleHealParametersSchema=z.strictObject({faceId:stepFaceId});
export type CadStepHoleHealParameters=z.infer<typeof cadStepHoleHealParametersSchema>;
const stepHoleHealPlanarOpening=z.strictObject({sourceFaceId:stepFaceId,resultFaceId:stepFaceId,centerMetres:measuredPoint,radiusMetres:measuredLength});
const stepHoleHealCylinderOpening=stepHoleHealPlanarOpening.extend({surface:z.literal("cylinder"),areaAddedM2:z.number().positive()});
const stepHoleHealMeasurement=z.strictObject({
  sourceFaceId:stepFaceId,removedFaceIds:z.array(stepFaceId).min(1).max(64),
  openings:z.union([z.array(stepHoleHealPlanarOpening).min(1).max(2),z.tuple([stepHoleHealCylinderOpening])]),
  addedVolumeM3:z.number().positive(),
});
export function cadStepHoleHealMeasurementMatches(value:unknown,requested:CadStepHoleHealParameters,before:unknown,after:unknown,
  curvedOpenings=false):boolean{
  const parsed=stepHoleHealMeasurement.safeParse(value);
  if(!parsed.success||!cadModelGeometry(before)||!cadModelGeometry(after)||before.solidCount!==1||after.solidCount!==1)return false;
  const {sourceFaceId,removedFaceIds,openings,addedVolumeM3}=parsed.data;
  if(!curvedOpenings&&openings.some(opening=>"surface" in opening))return false;
  const removed=new Set(removedFaceIds),sourceMouths=new Set(openings.map(opening=>opening.sourceFaceId));
  const resultMouths=new Set(openings.map(opening=>opening.resultFaceId)),change=after.volumeM3-before.volumeM3;
  return sourceFaceId===requested.faceId&&removed.has(sourceFaceId)&&removed.size===removedFaceIds.length
    &&sourceMouths.size===openings.length&&resultMouths.size===openings.length&&openings.every(opening=>!removed.has(opening.sourceFaceId))
    &&change>0&&Math.abs(change-addedVolumeM3)<=Math.max(1e-14,addedVolumeM3*1e-5);
}

export const CAD_STEP_DRAFT_FACE_LIMIT=32;
const stepDraftAngle=z.union([z.number().gt(-90).max(-.0001),z.number().min(.0001).lt(90)]);
export const cadStepDraftParametersSchema=z.strictObject({
  neutralFaceId:stepFaceId,faceIds:z.array(stepFaceId).min(1).max(CAD_STEP_DRAFT_FACE_LIMIT),
  angleDegrees:stepDraftAngle,includeTangentChain:z.literal(true).optional(),
}).superRefine((parameters,context)=>{
  if(new Set(parameters.faceIds).size!==parameters.faceIds.length||parameters.faceIds.includes(parameters.neutralFaceId))
    context.addIssue({code:"custom",path:["faceIds"],message:"Select distinct side faces and a separate planar neutral face."});
});
const stepDraftMeasurement=z.strictObject({
  neutral:z.strictObject({sourceFaceId:stepFaceId,resultFaceId:stepFaceId,centerMetres:measuredPoint,areaM2:z.number().positive()}),
  pullDirection:measuredPoint,
  faces:z.array(z.strictObject({sourceFaceId:stepFaceId,resultFaceId:stepFaceId,surface:z.enum(["plane","cylinder","cone"]),
    centerMetres:measuredPoint,angleBeforeDegrees:z.number().gte(-90).lte(90),angleDegrees:z.number().gt(-90).lt(90),propagated:z.boolean()}))
    .min(1).max(CAD_STEP_DRAFT_FACE_LIMIT),
});
export function cadStepDraftMeasurementsMatch(value:unknown,requested:z.infer<typeof cadStepDraftParametersSchema>):boolean{
  const parsed=stepDraftMeasurement.safeParse(value);
  if(!parsed.success)return false;
  const {neutral,pullDirection,faces}=parsed.data;
  if(neutral.sourceFaceId!==requested.neutralFaceId||Math.abs(Math.hypot(...pullDirection)-1)>1e-8)return false;
  const source=new Set([neutral.sourceFaceId]),result=new Set([neutral.resultFaceId]),selected=new Set(requested.faceIds);
  for(const face of faces){
    if(source.has(face.sourceFaceId)||result.has(face.resultFaceId)||Math.abs(face.angleDegrees-requested.angleDegrees)>1e-5
      ||face.propagated===selected.has(face.sourceFaceId)||face.propagated&&!requested.includeTangentChain)return false;
    source.add(face.sourceFaceId);
    result.add(face.resultFaceId);
  }
  return requested.faceIds.every(id=>source.has(id));
}

const stepFaceOffsetFields={faceId:stepFaceId,distanceMetres:cadSignedStepDistanceSchema};
export const CAD_STEP_NORMAL_PULL_DEFAULT_SNAP_METRES=.001;
const stepSplineNormalPull=z.strictObject({pointMetres:cadProfileVectorSchema,distanceMetres:cadSignedStepDistanceSchema,
  snapToleranceMetres:z.number().min(CAD_STEP_FIND_FACES_NEAR_POINT_MIN_TOLERANCE_METRES)
    .max(CAD_STEP_FIND_FACES_NEAR_POINT_MAX_TOLERANCE_METRES).optional()});
export const cadStepSurfaceEditSchema=z.strictObject({faceId:stepFaceId,distanceMetres:cadSignedStepDistanceSchema.optional(),
  preserveTangency:z.literal(true).optional(),
  normalPull:stepSplineNormalPull.optional(),
  controlMoves:z.array(z.strictObject({u:z.number().int().min(3).max(254),v:z.number().int().min(3).max(254),
    deltaMetres:cadProfileVectorSchema.refine(delta=>Math.hypot(...delta)>=1e-6&&Math.hypot(...delta)<=100000)}))
    .min(1).max(32).refine(points=>new Set(points.map(({u,v})=>`${u},${v}`)).size===points.length).optional(),
}).refine(edit=>[edit.distanceMetres,edit.normalPull,edit.controlMoves].filter(mode=>mode!==undefined).length===1)
  .refine(edit=>!edit.preserveTangency||edit.distanceMetres!==undefined,{path:["preserveTangency"],message:"Use tangency preservation with a signed torus offset."});
export type CadStepSurfaceEdit=z.infer<typeof cadStepSurfaceEditSchema>;

const surfaceTorusJoin=z.strictObject({beforeCenterMetres:measuredPoint,centerMetres:measuredPoint,beforeTangent:z.boolean(),
  radiusMetres:z.number().positive(),angleDegrees:z.number().gte(0).lte(90)});
const surfaceToroidalTrim=z.strictObject({mode:z.enum(["fixed-planes","preserve-tangency"]),
  beforeMinorRadiusMetres:z.number().positive(),minorRadiusMetres:z.number().positive(),majorRadiusMetres:z.number().positive(),
  joins:z.tuple([surfaceTorusJoin,surfaceTorusJoin])});
const controlRefinementCounts=z.tuple([z.number().int(),z.number().int()]);
const controlBoundaryMeasurements={maxBoundaryDeviationMetres:z.number().gte(0).lte(1e-8),maxBoundaryNormalAngleDegrees:z.number().gte(0).lte(1e-5)};
const surfaceControlRefinement=z.strictObject({sourceCounts:controlRefinementCounts,resultCounts:controlRefinementCounts,
  maxDeviationMetres:z.number().gte(0).lte(1e-8),...controlBoundaryMeasurements});
const surfaceControlTrim=z.strictObject({loopCount:z.number(),edgeCount:z.number(),seamCount:z.number().optional(),
  ...controlBoundaryMeasurements}).refine(cadStepControlTrimBoundary);
const surfaceNormalPull=z.strictObject({distanceMetres:cadSignedStepDistanceSchema,beforeMetres:cadProfileVectorSchema,
  afterMetres:cadProfileVectorSchema,outwardNormal:cadProfileVectorSchema.refine(normal=>Math.abs(Math.hypot(...normal)-1)<=1e-8),
  snapDistanceMetres:z.number().min(0),...controlBoundaryMeasurements});
const surfaceControlMove=z.strictObject({u:z.number().int().min(3).max(254),v:z.number().int().min(3).max(254),
  beforeMetres:cadProfileVectorSchema,afterMetres:cadProfileVectorSchema});

function splineNormalPullMatches(proof:z.infer<typeof surfaceNormalPull>,request:z.infer<typeof stepSplineNormalPull>,
  controls:Array<z.infer<typeof surfaceControlMove>>):boolean{
  const tolerance=1e-8,{distanceMetres,beforeMetres,afterMetres,outwardNormal,snapDistanceMetres}=proof;
  const snap=Math.hypot(...beforeMetres.map((value,axis)=>value-request.pointMetres[axis]!));
  if(distanceMetres!==request.distanceMetres||snap>(request.snapToleranceMetres??CAD_STEP_NORMAL_PULL_DEFAULT_SNAP_METRES)+tolerance
    ||Math.abs(snap-snapDistanceMetres)>tolerance
    ||!afterMetres.every((value,axis)=>Math.abs(value-beforeMetres[axis]!-outwardNormal[axis]!*distanceMetres)<=tolerance))return false;
  return controls.every(point=>{
    const shift=point.afterMetres.map((value,axis)=>value-point.beforeMetres[axis]!);
    const along=shift.reduce((sum,value,axis)=>sum+value*outwardNormal[axis]!,0);
    return Math.sign(distanceMetres)*along>=-tolerance
      &&shift.every((value,axis)=>Math.abs(value-along*outwardNormal[axis]!)<=tolerance);
  });
}
function toroidalTrimMatches(trim:z.infer<typeof surfaceToroidalTrim>,request:CadStepSurfaceEdit,distanceMetres:number):boolean{
  const tolerance=1e-8;
  const preserve=request.preserveTangency===true;
  const {mode,majorRadiusMetres,minorRadiusMetres,beforeMinorRadiusMetres,joins}=trim;
  if((mode==="preserve-tangency")!==preserve||Math.max(minorRadiusMetres,beforeMinorRadiusMetres)>=majorRadiusMetres
    ||Math.abs(Math.abs(minorRadiusMetres-beforeMinorRadiusMetres)-Math.abs(distanceMetres))>tolerance
    ||preserve&&!joins.some(join=>join.beforeTangent))return false;
  return joins.every(join=>{
    const movement=Math.hypot(...join.centerMetres.map((value,i)=>value-join.beforeCenterMetres[i]!));
    return preserve&&join.beforeTangent
      ?Math.abs(movement-Math.abs(distanceMetres))<=tolerance&&join.angleDegrees<=1e-5
      :movement<=tolerance;
  });
}

export function cadStepSurfaceEditReceiptMatches(value:unknown,request:CadStepSurfaceEdit):boolean{
  const parsed=z.object({sourceFaceId:stepFaceId,resultFaceId:stepFaceId,verifiedNeighbors:z.number().int().nonnegative(),
    distanceMetres:z.number().optional(),surface:z.enum(["cylinder","cone","sphere","torus"]).optional(),
    controlMoves:z.array(surfaceControlMove).min(1).max(32).optional(),normalPull:surfaceNormalPull.optional(),
    toroidalTrim:surfaceToroidalTrim.optional(),controlRefinement:surfaceControlRefinement.optional(),trimBoundary:surfaceControlTrim.optional(),
  }).safeParse(value);
  if(!parsed.success||parsed.data.sourceFaceId!==request.faceId)return false;
  const {distanceMetres,surface,controlMoves,toroidalTrim,controlRefinement,trimBoundary,verifiedNeighbors,normalPull}=parsed.data;
  if(request.distanceMetres!==undefined)return verifiedNeighbors>0&&distanceMetres===request.distanceMetres&&surface!==undefined
    &&controlMoves===undefined&&controlRefinement===undefined&&!trimBoundary&&!normalPull
    &&(toroidalTrim?surface==="torus"&&verifiedNeighbors===2&&toroidalTrimMatches(toroidalTrim,request,distanceMetres):!request.preserveTangency);
  if(trimBoundary&&verifiedNeighbors>trimBoundary.edgeCount-(trimBoundary.seamCount??0))return false;
  if(!verifiedNeighbors&&(!trimBoundary||trimBoundary.edgeCount<2||trimBoundary.edgeCount!==trimBoundary.seamCount))return false;
  if(controlRefinement&&(!cadStepControlRefinementCounts(controlRefinement.sourceCounts,controlRefinement.resultCounts,trimBoundary!==undefined)
    ||trimBoundary&&(trimBoundary.maxBoundaryDeviationMetres!==controlRefinement.maxBoundaryDeviationMetres
      ||trimBoundary.maxBoundaryNormalAngleDegrees!==controlRefinement.maxBoundaryNormalAngleDegrees)))return false;
  if(distanceMetres!==undefined||surface!==undefined||toroidalTrim!==undefined||!controlMoves
    ||new Set(controlMoves.map(({u,v})=>`${u},${v}`)).size!==controlMoves.length)return false;
  if(controlRefinement&&controlMoves.some(point=>point.u>controlRefinement.resultCounts[0]-2||point.v>controlRefinement.resultCounts[1]-2))
    return false;
  if(request.normalPull)return normalPull!==undefined
    &&[trimBoundary,controlRefinement].every(boundary=>!boundary||boundary.maxBoundaryDeviationMetres===normalPull.maxBoundaryDeviationMetres
      &&boundary.maxBoundaryNormalAngleDegrees===normalPull.maxBoundaryNormalAngleDegrees)
    &&splineNormalPullMatches(normalPull,request.normalPull,controlMoves);
  return !normalPull&&controlMoves.length===request.controlMoves?.length
    &&controlMoves.every((point,index)=>{
      const move=request.controlMoves?.[index];
      return move?.u===point.u&&move.v===point.v&&point.afterMetres.every((value,axis)=>
        Math.abs(value-point.beforeMetres[axis]!-move.deltaMetres[axis]!)<=1e-8);
    });
}
export const cadStepFaceOffsetParametersSchema=z.strictObject({
  ...stepFaceOffsetFields,preserveFillets:z.literal(true).optional(),
  preserveFacetLayout:z.literal(true).optional(),
}).superRefine((parameters,context)=>{
  if(parameters.preserveFillets&&parameters.preserveFacetLayout)
    context.addIssue({code:"custom",path:["preserveFacetLayout"],message:"Choose either fillet preservation or facet layout preservation."});
});
export const CAD_STEP_MULTI_FACE_OFFSET_LIMIT=16;
export const cadStepMultiFaceOffsetParametersSchema=z.strictObject({
  faces:z.array(z.strictObject(stepFaceOffsetFields)).min(2).max(CAD_STEP_MULTI_FACE_OFFSET_LIMIT),
}).refine(({faces})=>new Set(faces.map(face=>face.faceId)).size===faces.length,{path:["faces"],message:"Select each planar face once."});
export type CadStepMultiFaceOffsetParameters=z.infer<typeof cadStepMultiFaceOffsetParametersSchema>;

const stepOffsetMeasurement=z.strictObject({
  sourceFaceId:stepFaceId,resultFaceId:stepFaceId,distanceMetres:z.number(),
  beforeCenterMetres:measuredPoint,centerMetres:measuredPoint,outwardNormal:measuredPoint,
  areaBeforeM2:z.number().positive(),areaM2:z.number().positive(),rejoinedFaceCount:z.number().int().positive(),
  filletRadiiMetres:z.array(z.number().positive()).min(1).optional(),
  facetAdjustment:z.strictObject({count:z.number().int().nonnegative(),maxAngleChangeDegrees:z.number().gte(0).lte(180)}).optional(),
});
function stepOffsetMatches(measured:z.infer<typeof stepOffsetMeasurement>,requested:z.infer<typeof cadStepFaceOffsetParametersSchema>):boolean{
  const {sourceFaceId,distanceMetres,beforeCenterMetres,centerMetres,outwardNormal,filletRadiiMetres,facetAdjustment,
    rejoinedFaceCount,areaBeforeM2,areaM2}=measured;
  const movement=centerMetres.map((value,axis)=>value-beforeCenterMetres[axis]!);
  const projection=movement.reduce((sum,value,axis)=>sum+value*outwardNormal[axis]!,0);
  if(Boolean(facetAdjustment)!==(requested.preserveFacetLayout===true))return false;
  if(facetAdjustment&&(facetAdjustment.count>rejoinedFaceCount
    ||facetAdjustment.count===0&&facetAdjustment.maxAngleChangeDegrees!==0
    ||Math.abs(areaBeforeM2-areaM2)>Math.max(1e-12,areaBeforeM2*1e-6)
    ||Math.hypot(...movement.map((value,axis)=>value-distanceMetres*outwardNormal[axis]!))>1e-8))return false;
  return sourceFaceId===requested.faceId&&Math.abs(Math.hypot(...outwardNormal)-1)<=1e-8
    &&Math.abs(distanceMetres-requested.distanceMetres)<=1e-8&&Math.abs(projection-distanceMetres)<=1e-8
    &&Boolean(filletRadiiMetres)===(requested.preserveFillets===true)&&(!filletRadiiMetres||filletRadiiMetres.length<=rejoinedFaceCount);
}
export function cadStepFaceOffsetMeasurementMatches(value:unknown,requested:z.infer<typeof cadStepFaceOffsetParametersSchema>):boolean{
  const parsed=stepOffsetMeasurement.safeParse(value);
  return parsed.success&&stepOffsetMatches(parsed.data,requested);
}

const multiFaceOffsetMeasurements=z.array(stepOffsetMeasurement).min(2).max(CAD_STEP_MULTI_FACE_OFFSET_LIMIT);
export function cadStepMultiFaceOffsetMeasurementsMatch(value:unknown,requested:CadStepMultiFaceOffsetParameters):boolean{
  const parsed=multiFaceOffsetMeasurements.safeParse(value);
  if(!parsed.success||parsed.data.length!==requested.faces.length)return false;
  const remaining=new Map(requested.faces.map(face=>[face.faceId,face]));
  const resultIds=new Set<string>();
  for(const measurement of parsed.data){
    const target=remaining.get(measurement.sourceFaceId);
    if(!target||resultIds.has(measurement.resultFaceId)||!stepOffsetMatches(measurement,target))return false;
    remaining.delete(measurement.sourceFaceId);
    resultIds.add(measurement.resultFaceId);
  }
  return remaining.size===0;
}

const stepReplaceReferenceId={bodyId:z.string().regex(CAD_IMPORTED_STEP_BODY_ID),faceId:stepFaceId};
export const cadStepFaceReplaceParametersSchema=z.strictObject({
  faceId:stepFaceId,targetPlane:z.union([
    z.strictObject({pointMetres:cadProfileVectorSchema,normal:cadNonzeroDirectionSchema}),
    z.strictObject({reference:z.strictObject({...stepReplaceReferenceId,offsetMetres:coordinate.optional()})}),
  ]),
});
export type CadStepFaceReplaceParameters=z.infer<typeof cadStepFaceReplaceParametersSchema>;
const stepFaceReplaceMeasurement=z.strictObject({
  sourceFaceId:stepFaceId,resultFaceId:stepFaceId,beforeCenterMetres:measuredPoint,centerMetres:measuredPoint,
  beforeOutwardNormal:measuredPoint,outwardNormal:measuredPoint,angleDegrees:z.number().gte(0).lte(180),
  areaBeforeM2:measuredLength,areaM2:measuredLength,rejoinedFaceCount:z.number().int().positive(),
  addedVolumeM3:z.number().nonnegative(),removedVolumeM3:z.number().nonnegative(),
  reference:z.strictObject({...stepReplaceReferenceId,resultFaceId:stepFaceId,centerMetres:measuredPoint,
    outwardNormal:measuredPoint,offsetMetres:coordinate}).optional(),
});

export function cadStepFaceReplaceMeasurementMatches(value:unknown,requested:CadStepFaceReplaceParameters&{bodyId?:string},before:unknown,after:unknown):boolean{
  const parsed=stepFaceReplaceMeasurement.safeParse(value);
  if(!parsed.success||!cadModelGeometry(before)||!cadModelGeometry(after)||before.solidCount!==1||after.solidCount!==1)return false;
  const {sourceFaceId,resultFaceId,beforeOutwardNormal,outwardNormal,centerMetres,angleDegrees,addedVolumeM3,removedVolumeM3,reference}=parsed.data;
  const {targetPlane}=requested;
  const angularTolerance=1e-7,positionToleranceMetres=1e-8;
  let normal:[number,number,number],pointMetres:[number,number,number],offsetMetres=0;
  if("reference" in targetPlane){
    const selected=targetPlane.reference;
    offsetMetres=selected.offsetMetres??0;
    if(!requested.bodyId||!CAD_IMPORTED_STEP_BODY_ID.test(requested.bodyId)||!reference
      ||reference.bodyId!==selected.bodyId||reference.faceId!==selected.faceId
      ||Math.abs(reference.offsetMetres-offsetMetres)>positionToleranceMetres
      ||requested.bodyId===reference.bodyId&&(requested.faceId===reference.faceId||resultFaceId===reference.resultFaceId)
      ||Math.abs(Math.hypot(...reference.outwardNormal)-1)>1e-8)return false;
    normal=reference.outwardNormal;pointMetres=reference.centerMetres;
  }else{
    if(reference)return false;
    ({normal,pointMetres}=targetPlane);
  }
  const dot=([ax,ay,az]:[number,number,number],[bx,by,bz]:[number,number,number])=>ax*bx+ay*by+az*bz;
  const crossLength=([ax,ay,az]:[number,number,number],[bx,by,bz]:[number,number,number])=>Math.hypot(ay*bz-az*by,az*bx-ax*bz,ax*by-ay*bx);
  const normalLength=Math.hypot(...normal),sourceAlignment=dot(beforeOutwardNormal,outwardNormal);
  const targetAlignment=dot(beforeOutwardNormal,normal)/normalLength;
  const changeDegrees=Math.atan2(crossLength(beforeOutwardNormal,outwardNormal),sourceAlignment)*180/Math.PI;
  const planeDistance=centerMetres.reduce((sum,value,axis)=>sum+(value-pointMetres[axis]!)*normal[axis]!,0)/normalLength;
  return sourceFaceId===requested.faceId&&Math.abs(Math.hypot(...beforeOutwardNormal)-1)<=1e-8
    &&Math.abs(Math.hypot(...outwardNormal)-1)<=1e-8&&sourceAlignment>=-angularTolerance
    &&Number.isFinite(normalLength)&&normalLength>=1e-9&&Math.abs(targetAlignment)>angularTolerance
    &&dot(normal,outwardNormal)*Math.sign(targetAlignment)>0&&crossLength(normal,outwardNormal)/normalLength<=angularTolerance
    &&Math.abs(planeDistance-offsetMetres)<=positionToleranceMetres
    &&(!reference||Math.abs(planeDistance-reference.offsetMetres)<=positionToleranceMetres)&&Math.abs(changeDegrees-angleDegrees)<=1e-5
    &&materialChangeMatches(before,after,addedVolumeM3,removedVolumeM3);
}

export const CAD_STEP_FACE_SPLIT_MIN_LENGTH_METRES=1e-6;
export const CAD_STEP_FACE_SPLIT_RESULT_LIMIT=64;
export const CAD_STEP_FACE_SPLIT_POLYGON_LIMIT=64;
const splitPointDistance=([ax,ay,az]:[number,number,number],[bx,by,bz]:[number,number,number])=>Math.hypot(ax-bx,ay-by,az-bz);
const stepFaceSplitLine=z.strictObject({startMetres:cadProfileVectorSchema,endMetres:cadProfileVectorSchema})
  .refine(({startMetres,endMetres})=>splitPointDistance(startMetres,endMetres)>=CAD_STEP_FACE_SPLIT_MIN_LENGTH_METRES,
    {path:["endMetres"],message:"Choose points at least 0.001 mm apart."});
const stepFaceSplitPolygon=z.strictObject({kind:z.literal("polygon"),
  pointsMetres:z.array(cadProfileVectorSchema).min(3).max(CAD_STEP_FACE_SPLIT_POLYGON_LIMIT),
}).refine(({pointsMetres})=>pointsMetres.every((point,index)=>splitPointDistance(point,pointsMetres[(index+1)%pointsMetres.length]!)>=CAD_STEP_FACE_SPLIT_MIN_LENGTH_METRES),
  {path:["pointsMetres"],message:"Consecutive vertices, including the closing edge, must be at least 0.001 mm apart."});
const stepFaceSplitProfile=z.discriminatedUnion("kind",[
  stepFaceSplitPolygon,z.strictObject({kind:z.literal("circle"),centerMetres:cadProfileVectorSchema,radiusMetres:coordinate.min(CAD_STEP_FACE_SPLIT_MIN_LENGTH_METRES)}),
]);
export function cadStepFaceSplitParametersWith<Fields extends z.ZodRawShape>(fields:Fields){
  return z.union([
    z.strictObject({...fields,faceId:stepFaceId,line:stepFaceSplitLine}),
    z.strictObject({...fields,faceId:stepFaceId,profile:stepFaceSplitProfile}),
    z.strictObject({...fields,faceId:stepFaceId,cylinder:z.strictObject({
      stationsMetres:z.array(cadProfileVectorSchema).min(1).max(CAD_IMPORTED_STEP_CYLINDER_SPLIT_STATION_LIMIT),
    })}),
  ]);
}
export const cadStepFaceSplitParametersSchema=cadStepFaceSplitParametersWith({});
export type CadStepFaceSplitParameters=z.infer<typeof cadStepFaceSplitParametersSchema>;

const stepFaceSplitMeasurement=z.strictObject({
  sourceFaceId:stepFaceId,areaBeforeM2:measuredLength,splitLengthMetres:measuredLength,regionFaceId:stepFaceId.optional(),
  faces:z.array(z.strictObject({resultFaceId:stepFaceId,centerMetres:measuredPoint,outwardNormal:measuredPoint,areaM2:measuredLength}))
    .min(2).max(CAD_STEP_FACE_SPLIT_RESULT_LIMIT),
});

function splitProfileMeasurements(profile:z.infer<typeof stepFaceSplitProfile>,[nx,ny,nz]:[number,number,number]){
  if(profile.kind==="circle")return {perimeter:2*Math.PI*profile.radiusMetres,area:Math.PI*profile.radiusMetres**2};
  const {pointsMetres}=profile;
  const [ox,oy,oz]=pointsMetres[0]!;
  let perimeter=0,doubleArea=0;
  for(const [index,[x,y,z]] of pointsMetres.entries()){
    const [u,v,w]=pointsMetres[(index+1)%pointsMetres.length]!;
    const dx=u-x,dy=v-y,dz=w-z;
    const axial=nx*dx+ny*dy+nz*dz;
    perimeter+=Math.hypot(dx-nx*axial,dy-ny*axial,dz-nz*axial);
    const ax=x-ox,ay=y-oy,az=z-oz,bx=u-ox,by=v-oy,bz=w-oz;
    doubleArea+=nx*(ay*bz-az*by)+ny*(az*bx-ax*bz)+nz*(ax*by-ay*bx);
  }
  return {perimeter,area:Math.abs(doubleArea)/2};
}

export function cadStepFaceSplitMeasurementMatches(value:unknown,requested:CadStepFaceSplitParameters,before:unknown,after:unknown):boolean{
  if("cylinder" in requested)return false;
  const parsed=stepFaceSplitMeasurement.safeParse(value);
  if(!parsed.success||!sameSolidAfterFaceEdit(before,after))return false;
  const {sourceFaceId,areaBeforeM2,splitLengthMetres,faces,regionFaceId}=parsed.data;
  const positionTolerance=stepFacePositionTolerance,sideTolerance=1e-9;
  if(sourceFaceId!==requested.faceId||new Set(faces.map(face=>face.resultFaceId)).size!==faces.length
    ||Math.abs(faces.reduce((sum,face)=>sum+face.areaM2,0)-areaBeforeM2)>stepFaceAreaTolerance(areaBeforeM2))return false;

  const normal=faces[0]!.outwardNormal,[nx,ny,nz]=normal;
  const anchors="line" in requested?[requested.line.startMetres,requested.line.endMetres]
    :requested.profile.kind==="circle"?[requested.profile.centerMetres]:requested.profile.pointsMetres;
  for(const {centerMetres,outwardNormal} of faces){
    if(Math.abs(Math.hypot(...outwardNormal)-1)>1e-8
      ||Math.hypot(outwardNormal[0]-nx,outwardNormal[1]-ny,outwardNormal[2]-nz)>1e-7)return false;
    if(anchors.some(point=>Math.abs(point.reduce((dot,value,axis)=>dot+(value-centerMetres[axis]!)*outwardNormal[axis]!,0))>positionTolerance))
      return false;
  }
  if("profile" in requested){
    const region=faces.find(face=>face.resultFaceId===regionFaceId);
    if(!region||faces.length!==2)return false;
    const {perimeter,area}=splitProfileMeasurements(requested.profile,normal);
    // A profile can enclose an existing hole, reducing the area of the inner patch.
    return area>0&&region.areaM2<=area+stepFaceAreaTolerance(area)
      &&Math.abs(splitLengthMetres-perimeter)<=Math.max(positionTolerance,perimeter*1e-7);
  }
  if(regionFaceId!==undefined)return false;
  const diagonal=Math.hypot(...before.boundsMetres.slice(0,3).map((bound,axis)=>before.boundsMetres[axis+3]!-bound));
  if(splitLengthMetres>diagonal+positionTolerance)return false;
  const {startMetres,endMetres}=requested.line;
  const [dx,dy,dz]=endMetres.map((value,index)=>value-startMetres[index]!) as [number,number,number];
  const sideAxis=[ny*dz-nz*dy,nz*dx-nx*dz,nx*dy-ny*dx],sideLength=Math.hypot(...sideAxis);
  if(sideLength<=sideTolerance)return false;
  const sides=faces.map(({centerMetres})=>centerMetres.reduce((dot,value,axis)=>dot+(value-startMetres[axis]!)*sideAxis[axis]!,0)/sideLength);
  return Math.min(...sides)<-sideTolerance&&Math.max(...sides)>sideTolerance;
}
