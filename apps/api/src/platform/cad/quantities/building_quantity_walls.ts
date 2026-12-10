import {cadOverlappingStationUses,projectCadWallStationSpans,type CadWallStationUse} from '#shared/agents';
import {buildingQuantityField} from './building_quantity_catalog.js';
import {calculateBuildingQuantity,type QuantityFact} from './building_quantity_engine.js';
import {quantityDecimal,quantityFormat,quantityMultiply,quantitySubtract} from './quantity_decimal.js';
type Row=Readonly<Record<string,string>>;
export type BuildingWallUnits={sourceSha256:string;snapshotId:string;unitSource:string;scaleToMeters:string|null;unitConflictDetected:boolean;unitConflictReason:string};
const invalid=():never=>{throw Error('Invalid native wall-line candidate evidence');};
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))return invalid();return value as Record<string,unknown>;}
function positive(value:unknown):value is string{return typeof value==='string'&&/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(value)&&Number.isFinite(Number(value))&&Number(value)>0;}
export function readBuildingWallUnits(row:Row,sha:string,snapshotId:string):BuildingWallUnits{
  if(!/^[a-f0-9]{64}$/u.test(sha)||row.sha256!==sha||row.drawingId!==`cad-drawing:${sha.slice(0,32)}`||!snapshotId
    ||!['insunits','project_source_override','project_default','unknown'].includes(row.unitSource)||!['true','false'].includes(row.unitConflictDetected))return invalid();
  const scale=row.unitSource==='unknown'?null:row.inferredScaleToMeters;
  if(scale!==null){if(!positive(scale))return invalid();quantityDecimal(scale);}
  return{sourceSha256:sha,snapshotId,unitSource:row.unitSource,scaleToMeters:scale,unitConflictDetected:row.unitConflictDetected==='true',unitConflictReason:row.unitConflictReason||''};
}
function converted(raw:string,scale:string):string|null{
  try{const exact=quantityMultiply(quantityDecimal(raw),quantityDecimal(scale)),value=quantityFormat(exact,48),back=quantityDecimal(value);return exact.n*back.d===back.n*exact.d?value:null;}catch{return null;}
}
/** Native overlap and line spacing, not physical wall identity or installed quantity. */
export function projectBuildingWall(row:Row,sha:string,snapshotId:string,units:BuildingWallUnits){
  if(row.drawingId!==`cad-drawing:${sha.slice(0,32)}`||units.sourceSha256!==sha||!snapshotId||!/^cad-wall:[a-f0-9]{32}$/u.test(row.wallId||'')
    ||!/^cad-entity:[a-f0-9]{32}$/u.test(row.primaryEntityId||'')||!/^cad-entity:[a-f0-9]{32}$/u.test(row.secondaryEntityId||'')
    ||![row.primaryHandle,row.secondaryHandle].every(value=>/^[a-f0-9]{1,32}$/iu.test(value||''))||!row.layer||!positive(row.lengthRaw)||!positive(row.thicknessRaw))return invalid();
  const evidence=object(JSON.parse(row.evidenceJson||'')),nativeScope=object(evidence.sourceScope);
  if(!['parallel-pair-role-layers-layout-horizontal-plane-v2','parallel-pair-role-layers-layout-horizontal-plane-v3'].includes(row.methodVersion)
    ||evidence.methodVersion!==row.methodVersion||evidence.sourceDrawingSha256!==sha||evidence.primaryEntityId!==row.primaryEntityId||evidence.secondaryEntityId!==row.secondaryEntityId
    ||nativeScope.containerType!=='layout'||typeof nativeScope.containerName!=='string'||!nativeScope.containerName||nativeScope.horizontalEstablished!==true||nativeScope.instanceExpansionApplied!==false
    ||['primaryPlaneZ','secondaryPlaneZ','planeToleranceRaw'].some(key=>typeof nativeScope[key]!=='number'||!Number.isFinite(nativeScope[key]))||Number(nativeScope.planeToleranceRaw)<=0
    ||Math.abs(Number(nativeScope.primaryPlaneZ)-Number(nativeScope.secondaryPlaneZ))>Number(nativeScope.planeToleranceRaw)
    ||Number(evidence.overlapRaw)!==Number(row.lengthRaw)||Number(evidence.distanceRaw)!==Number(row.thicknessRaw))return invalid();
  for(const key of ['segmentI','segmentJ'])if(!Array.isArray(evidence[key])||evidence[key].length!==2||(evidence[key] as unknown[]).some(point=>!Array.isArray(point)||point.length!==2||point.some(value=>typeof value!=='number'||!Number.isFinite(value))))return invalid();
  const sameSegment=JSON.stringify(evidence.segmentI)===JSON.stringify(evidence.segmentJ)||JSON.stringify(evidence.segmentI)===JSON.stringify([...(evidence.segmentJ as unknown[])].reverse());
  if(sameSegment)return invalid();
  if(row.methodVersion.endsWith('-v3')&&(['primarySegmentIndex','secondarySegmentIndex'].some(key=>!Number.isSafeInteger(evidence[key])||Number(evidence[key])<0)
    ||row.primaryEntityId===row.secondaryEntityId&&evidence.primarySegmentIndex===evidence.secondarySegmentIndex))return invalid();
  const finitePoint=(value:unknown)=>Array.isArray(value)&&value.length===2&&value.every(item=>typeof item==='number'&&Number.isFinite(item));
  if(row.methodVersion.endsWith('-v3')&&(evidence.centerConstruction!=='source_points_at_shared_overlap_station'||!finitePoint(evidence.primaryCenterPoint)||!finitePoint(evidence.secondaryCenterPoint)
    ||evidence.thicknessSemantics!=='secondary_start_perpendicular_distance_to_primary_line'||evidence.confidenceSemantics!=='overlap_ratio_score_not_physical_wall_probability'
    ||evidence.classificationStatus!=='parallel_geometry_candidate'||evidence.quantityEligible!==false||evidence.professionalObjectIdentityConfirmed!==false
    ||evidence.primaryLayer!==row.layer||typeof evidence.secondaryLayer!=='string'||!evidence.secondaryLayer))return invalid();
  if(evidence.quantityEligible!==undefined&&evidence.quantityEligible!==false||evidence.physicalWallIdentityConfirmed!==undefined&&evidence.physicalWallIdentityConfirmed!==false
    ||evidence.professionalObjectIdentityConfirmed!==undefined&&evidence.professionalObjectIdentityConfirmed!==false)return invalid();
  let lengthM:string|null=null,spacingM:string|null=null;
  if(units.scaleToMeters===null){if(row.lengthNormalizedM||row.thicknessNormalizedM)return invalid();}
  else{
    if(!positive(row.lengthNormalizedM)||!positive(row.thicknessNormalizedM)
      ||Number(row.lengthNormalizedM)!==Number(row.lengthRaw)*Number(units.scaleToMeters)||Number(row.thicknessNormalizedM)!==Number(row.thicknessRaw)*Number(units.scaleToMeters))return invalid();
    lengthM=converted(row.lengthRaw,units.scaleToMeters);spacingM=converted(row.thicknessRaw,units.scaleToMeters);
  }
  const scope={containerType:'layout',containerName:nativeScope.containerName,quantityScope:'parallel_line_overlap_candidate'},fields:Record<string,QuantityFact>={};
  if(lengthM!==null){const fact={value:lengthM,unit:'m',basis:buildingQuantityField('pathLength').basis,witness:{sourceSha256:sha,snapshotId,table:'walls',rowId:row.wallId!,field:'lengthRaw',kind:'native_geometry' as const},
    unitConversion:{method:'exact_raw_times_source_scale',rawValue:row.lengthRaw,scaleToMeters:units.scaleToMeters,metadataTable:'drawings',metadataField:'inferredScaleToMeters',metadataSnapshotId:units.snapshotId,unitSource:units.unitSource}};fields.pathLength=fact;}
  const calculations=[calculateBuildingQuantity({objectId:row.wallId!,objectType:'geometry_path',sourceSha256:sha,scope,fields},'geometry.path_length')];
  const difference=(native:string,exact:string|null)=>{if(exact===null||!native)return null;try{return quantityFormat(quantitySubtract(quantityDecimal(native),quantityDecimal(exact)),48);}catch{return null;}};
  const lengthNativeMinusExactM=difference(row.lengthNormalizedM||'',lengthM),spacingNativeMinusExactM=difference(row.thicknessNormalizedM||'',spacingM);
  const stations=projectCadWallStationSpans(evidence.segmentI,evidence.segmentJ);
  const sourceStations=stations?.map(span=>span?{startRaw:span.interval[0],endRaw:span.interval[1],segmentLengthRaw:span.length}:null);
  const review={schemaVersion:'cad-building-wall-line-review.v1',sourceSha256:sha,sourceRowId:row.wallId!,sourceSnapshotId:snapshotId,
    methodVersion:row.methodVersion,primaryEntityId:row.primaryEntityId!,secondaryEntityId:row.secondaryEntityId!,primaryHandle:row.primaryHandle!,secondaryHandle:row.secondaryHandle!,
    primarySegmentIndex:row.methodVersion.endsWith('-v3')?evidence.primarySegmentIndex:null,secondarySegmentIndex:row.methodVersion.endsWith('-v3')?evidence.secondarySegmentIndex:null,
    segmentI:evidence.segmentI,segmentJ:evidence.segmentJ,
    sourceStations:row.methodVersion.endsWith('-v3')&&sourceStations?.every(Boolean)?sourceStations:null,
    centerConstruction:evidence.centerConstruction??null,primaryCenterPoint:evidence.primaryCenterPoint??null,secondaryCenterPoint:evidence.secondaryCenterPoint??null,
    thicknessSemantics:evidence.thicknessSemantics??null,confidenceSemantics:evidence.confidenceSemantics??null,professionalObjectIdentityConfirmed:false,
    primaryLayer:typeof evidence.primaryLayer==='string'?evidence.primaryLayer:row.layer,secondaryLayer:typeof evidence.secondaryLayer==='string'?evidence.secondaryLayer:null,
    sourceScope:nativeScope,unitSource:units.unitSource,scaleToMeters:units.scaleToMeters,unitSnapshotId:units.snapshotId,unitConflictDetected:units.unitConflictDetected,
    quantityMeaning:'native_parallel_line_overlap_and_spacing',physicalWallIdentityConfirmed:false,quantityEligible:false,scopeAdditive:false,
    nativeLengthNormalizedM:row.lengthNormalizedM||null,nativeSpacingNormalizedM:row.thicknessNormalizedM||null,rawToMetersExact:lengthM!==null&&spacingM!==null,
    nativeDecimalDifference:lengthNativeMinusExactM!==null&&lengthNativeMinusExactM!=='0'||spacingNativeMinusExactM!==null&&spacingNativeMinusExactM!=='0',lengthNativeMinusExactM,spacingNativeMinusExactM,
    normalizationStatus:units.scaleToMeters===null?'units_unresolved':lengthM===null||spacingM===null?'not_representable':'available'};
  return{objectId:row.wallId!,objectType:'geometry_path',sourceSha256:sha,sourceTable:'walls',sourceRowId:row.wallId!,sourceSnapshotId:snapshotId,sourceLayer:row.layer,
    sourceHandles:[...new Set([row.primaryHandle!,row.secondaryHandle!])],scope,label:`Wall-line pair · ${row.layer} · ${nativeScope.containerName}`,
    rawMeasurement:{pathLength:row.lengthRaw,thickness:row.thicknessRaw,lengthM,spacingM,unitSource:units.unitSource,wallReview:review},specification:null,
    classificationStatus:'native_geometry_candidate',calculationStatus:units.scaleToMeters===null?'needs_input':'needs_review',
    unresolvedReason:units.scaleToMeters===null?'drawing_units_unconfirmed':lengthM===null||spacingM===null?'native_wall_value_not_representable':'physical_wall_identity_not_confirmed',calculations,
    approvedQuantity:null,installationQuantity:null,quantityEligible:false,scopeAdditive:false,professionalObjectIdentityConfirmed:false};
}

type WallStationRow=Pick<ReturnType<typeof projectBuildingWall>,"objectId"|"rawMeasurement">;

function reviewWallStations(rows:readonly WallStationRow[],scope:"selected_native_page"|"complete_candidate_selection"){
  const uses:Array<CadWallStationUse&{handle:string;segmentIndex:number;modelSpace:boolean;points:unknown}>=[];
  const candidatesBySegment=new Map<string,Set<string>>();
  for(const row of rows){
    const review=row.rawMeasurement.wallReview;
    const modelSpace=review.sourceScope.containerType==='layout'&&typeof review.sourceScope.containerName==='string'&&review.sourceScope.containerName.toLowerCase()==='model';
    const edges=[
      [review.primaryEntityId,review.primarySegmentIndex,review.primaryHandle,review.segmentI],
      [review.secondaryEntityId,review.secondarySegmentIndex,review.secondaryHandle,review.segmentJ],
    ] as const;
    for(const [position,[entityId,segmentIndex,handle,points]] of edges.entries()){
      if(typeof segmentIndex!=='number')continue;
      const segmentKey=JSON.stringify([review.sourceScope.containerName,entityId,segmentIndex]);
      const candidates=candidatesBySegment.get(segmentKey)??new Set<string>();
      candidates.add(row.objectId);
      candidatesBySegment.set(segmentKey,candidates);
      const span=review.sourceStations?.[position];
      if(span)uses.push({segmentKey,candidateKey:row.objectId,start:span.startRaw,end:span.endRaw,length:span.segmentLengthRaw,handle,segmentIndex,modelSpace,points});
    }
  }
  const overlapUses=cadOverlappingStationUses(uses),overlapping=new Set<string>(),overlapSegments=new Set<string>();
  for(const use of overlapUses){overlapping.add(use.candidateKey);overlapSegments.add(use.segmentKey);}
  const sharedOnly=new Set<string>();
  for(const candidates of candidatesBySegment.values()){
    if(candidates.size<2)continue;
    for(const candidate of candidates)if(!overlapping.has(candidate))sharedOnly.add(candidate);
  }
  const review={method:'shared_source_segment_station_intervals.v1',scope,
    reviewedCandidateCount:rows.length,stationCandidateCount:rows.filter(row=>row.rawMeasurement.wallReview.sourceStations!==null).length,
    overlappingCandidateIds:rows.filter(row=>overlapping.has(row.objectId)).map(row=>row.objectId),
    sharedOnlyCandidateIds:rows.filter(row=>sharedOnly.has(row.objectId)).map(row=>row.objectId),
    quantityEligible:false};
  return {review,overlapSegmentCount:overlapSegments.size,overlapUses};
}
export function reviewWallStationPage(rows:readonly WallStationRow[],scope:"selected_native_page"|"complete_candidate_selection"="selected_native_page"){
  return reviewWallStations(rows,scope).review;
}

/** These cells are the worker's own accepted business projection, bound to one source scan. */
export function readCapturedWallStationEvidence(records:readonly Record<string,string>[],sourceSha256:string){
  const ids=new Set<string>();
  let nativeSnapshotId:string|undefined;
  const rows=records.map(row=>{
    const objectId=row.objectId??"",measurement=JSON.parse(row.rawMeasurementJson??"null"),review=measurement?.wallReview;
    if(row.sourceSha256!==sourceSha256||row.sourceTable!=="walls"||row.quantityEligible!=="false"||
      row.sourceRowId!==objectId||!/^cad-wall:[a-f0-9]{32}$/u.test(objectId)||ids.has(objectId)||
      !review||review.sourceSha256!==sourceSha256||review.sourceRowId!==objectId||review.sourceSnapshotId!==row.sourceSnapshotId||
      !row.sourceSnapshotId||nativeSnapshotId!==undefined&&row.sourceSnapshotId!==nativeSnapshotId)
      return invalid();
    nativeSnapshotId??=row.sourceSnapshotId;
    ids.add(objectId);
    return {objectId,rawMeasurement:measurement} satisfies WallStationRow;
  });
  const {review,overlapSegmentCount,overlapUses}=reviewWallStations(rows,"complete_candidate_selection");
  return {rows,overlapSegmentCount,overlapUses,review:{...review,nativeSnapshotId:nativeSnapshotId??null,physicalWallInventoryComplete:false}};
}

export function reviewCapturedWallStations(records:readonly Record<string,string>[],sourceSha256:string){
  return readCapturedWallStationEvidence(records,sourceSha256).review;
}
