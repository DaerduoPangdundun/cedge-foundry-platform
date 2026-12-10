import {reviewSourceCircleArea,type BuildingQuantityCircleAreaReview} from "./building_quantity_circle_area.js";
import {cadSiteBoundaryLayerTerms,foldCadSourceIdentifier,indexCadSourceTerms,readCadSourceIdentifierConcept} from "../cad_source_terms.js";
type SiteBoundaryRole=keyof typeof cadSiteBoundaryLayerTerms;
const siteBoundaryLayers=indexCadSourceTerms(cadSiteBoundaryLayerTerms,foldCadSourceIdentifier);
export type BuildingQuantityAreaSourceUnits={sourceSha256:string;snapshotId:string;unitSource:string;scaleToMeters:string|null;unitConflictDetected:boolean};
export type BuildingQuantityFullConicAreaReview={schemaVersion:"cad-full-conic-area-review.v1";coordinatePlane:"containing_entity_horizontal_XY";
  areaCalculation:"analytic_source_conic_integral_binary64";containmentMethod:"sampled_XY_path_nesting";instanceTransformApplied:false;outputAreaRaw:number;
  paths:Array<{sourcePathIndex:number;role:"outer"|"hole";edgeType:2|3;centerRaw:[number,number];majorAxisRaw:[number,number];ratio:number;
    rawStart:number;rawEnd:number;rawAngleUnits:"dxf_polar_degrees"|"dwg_parameter_radians";counterClockwise:boolean;planeNormal:[0,0,1|-1];
    elevationRaw:number;outputXYAbsDet:1;areaRaw:number;sourceFullSpanConfirmed:true}>;quantityEligible:false};
/** Compact source evidence for one native boundary, never a room or a drawing total. */
export type BuildingQuantityAreaReview={
  schemaVersion:"cad-building-area-review.v1";
  status:"source_boundary"|"line_face_review"|"inferred_closure_review";
  boundaryStatus:"source_closed_polygon"|"sampled_source_closed_curve"|"source_hatch_path_nesting"|"observed_snapped_LINE_face"|"inferred_gap_closure";
  areaMethod:"analytic_polyline_bulges"|"sampled_XY_boundary_minus_holes"|"bounded_planar_LINE_face"|"analytic_full_conic_area_sampled_containment_v1"|"analytic_source_circle_v1";
  circleAreaReview?:BuildingQuantityCircleAreaReview;
  fullConicAreaReview:BuildingQuantityFullConicAreaReview|null;
  unitVerification:{metadataSnapshotId:string;unitSource:string;scaleToMeters:string|null;unitConflictDetected:boolean;
    normalizationStatus:"available"|"units_unresolved"|"not_representable";nativeNormalizationVerified:true}|null;
  sourceRowId:string;sourceSnapshotId:string;sourceHandle:string|null;sourceOrdinal:number|null;
  nativeAreaRaw:string;normalizedM2:string|null;unitSource:string;
  outerPointCount:number;holeCount:number;syntheticClosureCount:number;
  sourceHolesAlreadyDeducted:boolean;secondDeductionAllowed:false;
  containedCandidateCount:number;containingCandidateCount:number;
  nativeScope:{containerType:string|null;containerName:string|null;quantityScope:string|null};
  coordinatePlane:"horizontal_XY_candidate";planeElevationRaw:number;
  sourceGraphComplete:boolean|null;faceTraversalComplete:boolean|null;
  requiresBoundaryReview:boolean;
  areaCandidateReview:{scope:"source_geometry_candidate";areaMagnitudeFilterApplied:false;unitSource:string;normalizedAreaAvailable:boolean;
    normalizationStatus:"available"|"units_unresolved"|"not_representable";roomIdentityEstablished:false;quantityEligible:false;openingDeductionAuthorized:false}|null;
  labelRole:"nearby_text_only";roomIdentityConfirmed:false;openingOwnershipEstablished:false;
  interiorTextEvidence?:{sourceCount:number;previewCount:number;previewComplete:boolean;sourceOrdinalSample:number[];sourceOrdinalSampleComplete:boolean;primaryDisplayText?:string;primarySource?:{ordinal:number;handle:string|null}};
  frameScopeEstablished:false;scopeAdditive:false;quantityEligible:false;
  siteBoundaryReview?:{role:SiteBoundaryRole;equivalentBoundaryHandles:string[]};
};

const invalid=():never=>{throw Error("Invalid native building area evidence");};
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=="object"||Array.isArray(value))return invalid();return value as Record<string,unknown>;}
function text(value:unknown):value is string{return typeof value==="string"&&value.length>0;}
function positiveDecimal(value:unknown):value is string{return text(value)&&/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(value)&&Number.isFinite(Number(value))&&Number(value)>0;}
function ring(value:unknown):number{if(!Array.isArray(value)||value.length<3||value.some(point=>!Array.isArray(point)||point.length!==2||point.some(coordinate=>typeof coordinate!=="number"||!Number.isFinite(coordinate))))return invalid();return value.length;}
function candidateIds(value:unknown):number{if(!Array.isArray(value)||value.some(id=>!text(id))||new Set(value).size!==value.length)return invalid();return value.length;}
function optionalBoolean(value:unknown):boolean|null{if(value===undefined||value===null)return null;if(typeof value!=="boolean")return invalid();return value;}

function reviewSiteBoundary(row:Readonly<Record<string,string>>,evidence:Record<string,unknown>,sha:string,sourceHandle:string){
  if(row.containerType!=="layout"||row.containerName!=="Model"||!row.layer||row.layer.includes("|")||
    evidence.sourceHandleAmbiguous===true||!["LWPOLYLINE","POLYLINE","HATCH"].includes(row.entityType??""))return;
  const role=readCadSourceIdentifierConcept(siteBoundaryLayers,foldCadSourceIdentifier(row.layer));
  if(!role)return;
  const aliases=Array.isArray(evidence.equivalentBoundarySources)?evidence.equivalentBoundarySources:[];
  const equivalentBoundaryHandles=aliases.flatMap(value=>{
    if(!value||typeof value!=="object"||Array.isArray(value))return [];
    const source=value as Record<string,unknown>;
    if(!source.sourceScope||typeof source.sourceScope!=="object"||Array.isArray(source.sourceScope))return [];
    const scope=source.sourceScope as Record<string,unknown>;
    const handle=source.sourceHandle;
    return source.sourceSha256===sha&&source.sourceHandleAmbiguous===false&&typeof handle==="string"&&handle!==sourceHandle&&
      /^[a-f0-9]{1,32}$/iu.test(handle)&&scope.containerName===row.containerName&&scope.containerType===row.containerType&&scope.layer===row.layer&&
      ["LWPOLYLINE","POLYLINE","HATCH"].includes(String(source.entityType))?[handle]:[];
  });
  return {role,equivalentBoundaryHandles:[...new Set(equivalentBoundaryHandles)]};
}
function exactKeys(value:Record<string,unknown>,keys:string[]){if(Object.keys(value).length!==keys.length||keys.some(key=>!Object.hasOwn(value,key)))return invalid();}
function finite(value:unknown):value is number{return typeof value==="number"&&Number.isFinite(value);}
function readInteriorTextEvidence(boundary:Record<string,unknown>,row:Readonly<Record<string,string>>):BuildingQuantityAreaReview['interiorTextEvidence']{
  const {labelSourceCount,labelPreviewCount,labelPreviewComplete,labelSourceOrdinals}=boundary;
  if(!Array.isArray(labelSourceOrdinals)||labelSourceOrdinals.some(value=>!Number.isSafeInteger(value)||value<0)||
    new Set(labelSourceOrdinals).size!==labelSourceOrdinals.length||labelSourceCount!==labelSourceOrdinals.length||
    !Number.isSafeInteger(labelPreviewCount)||Number(labelPreviewCount)<0||Number(labelPreviewCount)>Math.min(8,labelSourceOrdinals.length)||
    typeof labelPreviewComplete!=='boolean'||labelPreviewComplete!==(labelPreviewCount===labelSourceCount)||
    !/^\d+(?:\.0+)?$/u.test(row.labelCount??'')||Number(row.labelCount)!==labelSourceCount)return;
  // These ordinals are in source order. The native text preview is sorted independently.
  const display=boundary.primaryLabelDisplay;
  const primaryDisplayText=labelSourceOrdinals.length&&row.primaryLabel&&typeof display==='string'&&display.length<=4096&&display.trim()?display:undefined;
  const ordinal=boundary.primaryLabelSourceOrdinal,handle=boundary.primaryLabelSourceHandle;
  const primarySource=row.primaryLabel&&typeof ordinal==='number'&&labelSourceOrdinals.includes(ordinal)?
    {ordinal,handle:typeof handle==='string'&&/^[a-f0-9]{1,16}$/iu.test(handle)?handle:null}:undefined;
  return {sourceCount:labelSourceOrdinals.length,previewCount:Number(labelPreviewCount),previewComplete:labelPreviewComplete,
    sourceOrdinalSample:labelSourceOrdinals.slice(0,8),sourceOrdinalSampleComplete:labelSourceOrdinals.length<=8,
    ...(primaryDisplayText?{primaryDisplayText}:{}),...(primarySource?{primarySource}:{})};
}
// Binary64 validation budget from the number and magnitude of arithmetic
// operations. This is not a drawing-unit or engineering tolerance.
function arithmeticEqual(actual:number,expected:number,magnitude:number,operations:number){
  const gamma=operations*Number.EPSILON/(1-operations*Number.EPSILON),budget=gamma*magnitude+operations*Number.MIN_VALUE;
  if(![actual,expected,magnitude,budget].every(Number.isFinite)||Math.abs(actual-expected)>budget)return invalid();
}
function verifyLineHoles(evidence:Record<string,unknown>,boundary:Record<string,unknown>,row:Readonly<Record<string,string>>){
  const holes=boundary.holePoints as number[][][],outer=boundary.outerPoints as number[][];
  const cycle=(value:unknown,length:number)=>Array.isArray(value)&&value.length===length&&length<=96&&value.every(v=>Number.isSafeInteger(v)&&v>=0)&&new Set(value).size===length;
  if(evidence.identityVersion!=="assembled-layout-vertex-cycles-v4"||evidence.sourceGraph!=="governed_layout_LINE_registry"||evidence.containerName!==row.containerName
    ||!cycle(evidence.canonicalVertexCycle,outer.length)||!Array.isArray(evidence.canonicalHoleVertexCycles)||evidence.canonicalHoleVertexCycles.length!==holes.length||!Array.isArray(evidence.boundarySourceEntities)||evidence.boundarySourceEntities.length===0)return invalid();
  const lengths=holes.map(h=>h.length).sort((a,b)=>a-b),cycles=evidence.canonicalHoleVertexCycles as unknown[];
  const cycleLengths=cycles.map(value=>Array.isArray(value)?value.length:-1).sort((a,b)=>a-b);
  if(cycles.some(value=>!Array.isArray(value)||!cycle(value,value.length))||lengths.some((length,i)=>length!==cycleLengths[i]))return invalid();
  let magnitude=0,operations=0;
  const area=(points:number[][])=>{
    const [ox,oy]=points[0]!;let sum=0;
    for(let i=0;i<points.length;i++){const a=points[i]!,b=points[(i+1)%points.length]!;
      const left=(a[0]!-ox!)*(b[1]!-oy!),right=(a[1]!-oy!)*(b[0]!-ox!);
      sum+=(left-right)/2;magnitude+=(Math.abs(left)+Math.abs(right))/2;operations+=16;
    }return Math.abs(sum);
  };
  let expected=area(outer);for(const hole of holes)expected-=area(hole);
  if(!(expected>0))return invalid();
  arithmeticEqual(Number(row.areaRaw),expected,magnitude+Math.abs(expected),operations+holes.length+8);
}
function conicReview(value:unknown,row:Readonly<Record<string,string>>,evidence:Record<string,unknown>,plane:number,holeCount:number,sha:string):BuildingQuantityFullConicAreaReview{
  const proof=object(value);exactKeys(proof,["schemaVersion","coordinatePlane","areaCalculation","containmentMethod","instanceTransformApplied","outputAreaRaw","paths","quantityEligible"]);
  if(proof.schemaVersion!=="cad-full-conic-area-review.v1"||proof.coordinatePlane!=="containing_entity_horizontal_XY"||proof.areaCalculation!=="analytic_source_conic_integral_binary64"
    ||proof.containmentMethod!=="sampled_XY_path_nesting"||proof.instanceTransformApplied!==false||proof.quantityEligible!==false||!finite(proof.outputAreaRaw)||proof.outputAreaRaw<=0
    ||proof.outputAreaRaw!==Number(row.areaRaw)||row.entityType!=="HATCH"||row.containerType!=="layout"||!text(row.containerName)
    ||evidence.sourceSha256!==sha||typeof evidence.sourceHandle!=="string"||evidence.sourceHandle!==""&&!/^[a-f0-9]+$/iu.test(evidence.sourceHandle)||!Number.isSafeInteger(evidence.sourceOrdinal)||Number(evidence.sourceOrdinal)<0
    ||!Number.isSafeInteger(evidence.sourceBoundaryPathIndex)||Number(evidence.sourceBoundaryPathIndex)<0||!Array.isArray(proof.paths)||proof.paths.length!==holeCount+1)return invalid();
  const ids=new Set<number>();let outer=0,outerArea=0,holesArea=0,magnitude=0;
  for(const value of proof.paths){const path=object(value);exactKeys(path,["sourcePathIndex","role","edgeType","centerRaw","majorAxisRaw","ratio","rawStart","rawEnd","rawAngleUnits","counterClockwise","planeNormal","elevationRaw","outputXYAbsDet","areaRaw","sourceFullSpanConfirmed"]);
    const vector=(v:unknown):v is number[]=>Array.isArray(v)&&v.length===2&&v.every(finite);
    if(!Number.isSafeInteger(path.sourcePathIndex)||Number(path.sourcePathIndex)<0||ids.has(Number(path.sourcePathIndex))||!["outer","hole"].includes(String(path.role))||path.edgeType!==2&&path.edgeType!==3
      ||!vector(path.centerRaw)||!vector(path.majorAxisRaw)||!finite(path.ratio)||path.ratio<=0||!finite(path.rawStart)||!finite(path.rawEnd)||!["dxf_polar_degrees","dwg_parameter_radians"].includes(String(path.rawAngleUnits))
      ||typeof path.counterClockwise!=="boolean"||!Array.isArray(path.planeNormal)||path.planeNormal.length!==3||path.planeNormal[0]!==0||path.planeNormal[1]!==0||![1,-1].includes(path.planeNormal[2])
      ||!finite(path.elevationRaw)||path.outputXYAbsDet!==1||!finite(path.areaRaw)||path.areaRaw<=0||path.sourceFullSpanConfirmed!==true)return invalid();
    ids.add(Number(path.sourcePathIndex));if(path.edgeType===2&&(path.majorAxisRaw[0]!<=0||path.majorAxisRaw[1]!==0||path.ratio!==1))return invalid();
    const period=path.rawAngleUnits==="dxf_polar_degrees"?360:2*Math.PI,span=Math.abs(path.rawEnd-path.rawStart),resolution=16*Number.EPSILON*(period+Math.abs(path.rawStart)+Math.abs(path.rawEnd));
    if(!(span>0)||resolution>period*1e-8||Math.abs(span-period)>resolution)return invalid();
    const outputPlane=path.elevationRaw*Number(path.planeNormal[2]);arithmeticEqual(outputPlane,plane,Math.abs(outputPlane)+Math.abs(plane),8);
    const major=Math.hypot(...path.majorAxisRaw),minor=major*path.ratio,analytic=(major*minor)*Math.PI;
    if(!(major>0)||!(minor>0)||!Number.isFinite(analytic)||analytic<=0)return invalid();arithmeticEqual(path.areaRaw,analytic,Math.abs(analytic)+Math.abs(path.areaRaw),32);
    magnitude+=path.areaRaw;if(path.role==="outer"){outer++;outerArea=path.areaRaw;if(path.sourcePathIndex!==evidence.sourceBoundaryPathIndex)return invalid();}else holesArea+=path.areaRaw;
  }
  if(outer!==1||!(outerArea-holesArea>0))return invalid();arithmeticEqual(proof.outputAreaRaw,outerArea-holesArea,magnitude+Math.abs(proof.outputAreaRaw),8+4*proof.paths.length);
  return structuredClone(proof) as BuildingQuantityFullConicAreaReview;
}
function verifyUnits(units:BuildingQuantityAreaSourceUnits|undefined,sha:string,unitSource:string,raw:string,normalized:string|null):NonNullable<BuildingQuantityAreaReview["unitVerification"]>{
  if(!units||units.sourceSha256!==sha||!text(units.snapshotId)||units.unitSource!==unitSource||typeof units.unitConflictDetected!=="boolean")return invalid();
  let normalizationStatus:"available"|"units_unresolved"|"not_representable";
  if(unitSource==="unknown"){if(units.scaleToMeters!==null||normalized!==null)return invalid();normalizationStatus="units_unresolved";}
  else{if(!["insunits","project_source_override","project_default"].includes(unitSource)||!positiveDecimal(units.scaleToMeters))return invalid();
    const scale=Number(units.scaleToMeters),expected=(Number(raw)*scale)*scale;
    if(Number.isFinite(expected)&&expected>0){if(normalized===null)return invalid();arithmeticEqual(Number(normalized),expected,Math.abs(Number(normalized))+Math.abs(expected),12);normalizationStatus="available";}
    else{if(normalized!==null)return invalid();normalizationStatus="not_representable";}
  }
  return{metadataSnapshotId:units.snapshotId,unitSource,scaleToMeters:units.scaleToMeters,unitConflictDetected:units.unitConflictDetected,normalizationStatus,nativeNormalizationVerified:true};
}

/**
 * Only native boundary evidence determines whether source holes were already
 * subtracted. Other contained candidates and INSERT extents are not deductions.
 * The caller owns the current source/page grant; this function validates its
 * identity and preserves original decimal strings without recalculating curves.
 */
export function reviewBuildingQuantityArea(input:{row:Readonly<Record<string,string>>;sourceSha256:string;snapshotId:string;sourceUnits?:BuildingQuantityAreaSourceUnits}):BuildingQuantityAreaReview{
  const {row,sourceSha256,snapshotId}=input;
  if(!/^[a-f0-9]{64}$/u.test(sourceSha256)||!text(snapshotId)||!text(row.spaceId)||row.drawingId!=="cad-drawing:"+sourceSha256.slice(0,32)||!positiveDecimal(row.areaRaw)||typeof row.areaNormalizedM2!=="string"||!text(row.unitSource)||!text(row.identityEvidenceJson))return invalid();
  const evidence=object(JSON.parse(row.identityEvidenceJson));if(evidence.sourceSha256!==sourceSha256)return invalid();
  const boundary=object(evidence.boundaryEvidence),outerPointCount=ring(boundary.outerPoints);
  if(!Array.isArray(boundary.holePoints))return invalid();for(const hole of boundary.holePoints)ring(hole);const holeCount=boundary.holePoints.length;
  if(boundary.coordinatePlane!=="horizontal_XY_candidate"||typeof boundary.planeElevationRaw!=="number"||!Number.isFinite(boundary.planeElevationRaw)||boundary.quantityEligible!==false||boundary.professionalRoomAcceptance!==false)return invalid();
  const normalizedM2=row.areaNormalizedM2===""?null:row.areaNormalizedM2;
  if(normalizedM2!==null&&(!positiveDecimal(normalizedM2)||row.unitSource==="unknown"))return invalid();
  let areaCandidateReview:BuildingQuantityAreaReview["areaCandidateReview"]=null;
  if(boundary.areaCandidateReview!==undefined){const candidate=object(boundary.areaCandidateReview);
    if(candidate.scope!=="source_geometry_candidate"||candidate.areaMagnitudeFilterApplied!==false||candidate.unitSource!==row.unitSource||candidate.normalizedAreaAvailable!==(normalizedM2!==null)
      ||candidate.normalizationStatus!==(normalizedM2!==null?"available":row.unitSource==="unknown"?"units_unresolved":"not_representable")
      ||candidate.roomIdentityEstablished!==false||candidate.quantityEligible!==false||candidate.openingDeductionAuthorized!==false)return invalid();
    areaCandidateReview={scope:"source_geometry_candidate",areaMagnitudeFilterApplied:false,unitSource:row.unitSource,normalizedAreaAvailable:normalizedM2!==null,
      normalizationStatus:candidate.normalizationStatus as NonNullable<BuildingQuantityAreaReview["areaCandidateReview"]>["normalizationStatus"],roomIdentityEstablished:false,quantityEligible:false,openingDeductionAuthorized:false};
  }
  const boundaryStatus=boundary.boundaryStatus,areaMethod=boundary.areaMethod;
  if(!["source_closed_polygon","sampled_source_closed_curve","source_hatch_path_nesting","observed_snapped_LINE_face","inferred_gap_closure"].includes(String(boundaryStatus))||!["analytic_polyline_bulges","sampled_XY_boundary_minus_holes","bounded_planar_LINE_face","analytic_full_conic_area_sampled_containment_v1","analytic_source_circle_v1"].includes(String(areaMethod)))return invalid();
  const hatch=boundaryStatus==="source_hatch_path_nesting",line=boundaryStatus==="observed_snapped_LINE_face"||boundaryStatus==="inferred_gap_closure";
  const conic=areaMethod==="analytic_full_conic_area_sampled_containment_v1";
  const circle=areaMethod==="analytic_source_circle_v1";
  if(circle?boundaryStatus!=="sampled_source_closed_curve":hatch?!["sampled_XY_boundary_minus_holes","analytic_full_conic_area_sampled_containment_v1"].includes(String(areaMethod)):line?areaMethod!=="bounded_planar_LINE_face":areaMethod!=="analytic_polyline_bulges")return invalid();
  if(!circle&&boundary.circleAreaReview!==undefined&&boundary.circleAreaReview!==null)return invalid();
  const circleAreaReview=circle?reviewSourceCircleArea(boundary.circleAreaReview,row,evidence,boundary):undefined;
  if(!conic&&boundary.fullConicAreaReview!==undefined&&boundary.fullConicAreaReview!==null)return invalid();
  const fullConicAreaReview=conic?conicReview(boundary.fullConicAreaReview,row,evidence,boundary.planeElevationRaw,holeCount,sourceSha256):null;
  const unitVerification=conic||circle||input.sourceUnits!==undefined?verifyUnits(input.sourceUnits,sourceSha256,row.unitSource,row.areaRaw,normalizedM2):null;
   if(!hatch&&holeCount!==0){if(!line)return invalid();verifyLineHoles(evidence,boundary,row);}
  if(!Array.isArray(boundary.syntheticClosureEdges)||boundary.syntheticClosureEdges.some(edge=>!Array.isArray(edge)||edge.length!==4||edge.some(coordinate=>typeof coordinate!=="number"||!Number.isFinite(coordinate))))return invalid();
  const syntheticClosureCount=boundary.syntheticClosureEdges.length;
  if((boundaryStatus==="inferred_gap_closure")!==(syntheticClosureCount>0))return invalid();
  const containedCandidateCount=candidateIds(boundary.containedCandidateIds),containingCandidateCount=candidateIds(boundary.containingCandidateIds);
  if(boundary.containmentSemanticExclusionApplied!==false)return invalid();
  const sourceHandle=evidence.sourceHandle===undefined||evidence.sourceHandle===""?null:evidence.sourceHandle;
  if(sourceHandle!==null&&(!text(sourceHandle)||!/^[a-f0-9]+$/iu.test(sourceHandle)))return invalid();
  const sourceOrdinal=evidence.sourceOrdinal===undefined?null:evidence.sourceOrdinal;
  if(sourceOrdinal!==null&&(!Number.isSafeInteger(sourceOrdinal)||Number(sourceOrdinal)<0))return invalid();
  const sourceGraphComplete=optionalBoolean(boundary.sourceGraphComplete),assembly=boundary.assemblyCoverage===undefined?null:object(boundary.assemblyCoverage),faceTraversalComplete=optionalBoolean(assembly?.faceTraversalComplete);
  const status=syntheticClosureCount?"inferred_closure_review":line?"line_face_review":"source_boundary";
  const interiorTextEvidence=readInteriorTextEvidence(boundary,row);
  const siteBoundaryReview=(boundaryStatus==="source_closed_polygon"||hatch)&&typeof sourceHandle==="string"?
    reviewSiteBoundary(row,evidence,sourceSha256,sourceHandle):undefined;
  return{schemaVersion:"cad-building-area-review.v1",status,boundaryStatus:boundaryStatus as BuildingQuantityAreaReview["boundaryStatus"],areaMethod:areaMethod as BuildingQuantityAreaReview["areaMethod"],fullConicAreaReview,unitVerification,
    ...(circleAreaReview?{circleAreaReview}:{}),sourceRowId:row.spaceId,sourceSnapshotId:snapshotId,sourceHandle:sourceHandle as string|null,sourceOrdinal:sourceOrdinal as number|null,
    nativeAreaRaw:row.areaRaw,normalizedM2,unitSource:row.unitSource,outerPointCount,holeCount,syntheticClosureCount,
    sourceHolesAlreadyDeducted:holeCount>0,secondDeductionAllowed:false,containedCandidateCount,containingCandidateCount,
    nativeScope:{containerType:row.containerType||null,containerName:row.containerName||null,quantityScope:row.quantityScope||null},
    coordinatePlane:"horizontal_XY_candidate",planeElevationRaw:boundary.planeElevationRaw,sourceGraphComplete,faceTraversalComplete,
    requiresBoundaryReview:line||sourceGraphComplete===false||faceTraversalComplete===false||areaCandidateReview?.normalizationStatus==="not_representable"||unitVerification?.unitConflictDetected===true||unitVerification?.normalizationStatus==="not_representable",areaCandidateReview,
    labelRole:"nearby_text_only",...(interiorTextEvidence?{interiorTextEvidence}:{}),roomIdentityConfirmed:false,openingOwnershipEstablished:false,
    frameScopeEstablished:false,scopeAdditive:false,quantityEligible:false,...(siteBoundaryReview?{siteBoundaryReview}:{})};
}
