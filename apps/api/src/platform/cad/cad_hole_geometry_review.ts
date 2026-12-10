import {finiteModelPoint,readCadModelCircle,type CadModelGeometryRow,
  type CadModelGeometrySource,type CadModelPoint} from './cad_source_model_geometry.js';
import type {CadModelLeaderEvidence,CadPlacedModelArrow} from './cad_model_leader_evidence.js';
import type {reviewCadThreadedHoleAnnotations} from './cad_threaded_hole_review.js';
import type {reviewCadRecessedHoleAnnotations} from './cad_recessed_hole_review.js';

type Annotation=NonNullable<ReturnType<typeof reviewCadThreadedHoleAnnotations>>['items'][number]|
  NonNullable<ReturnType<typeof reviewCadRecessedHoleAnnotations>>['items'][number];
function readJson(text:string|undefined){
  try {return JSON.parse(text||'null');}catch{return null;}
}

function touchesCircle(tip:CadModelPoint,center:CadModelPoint,radius:number){
  const tolerance=Math.max(radius*1e-7,1e-8);
  return Math.abs(center[2]-tip[2])<=tolerance&&Math.abs(Math.hypot(center[0]-tip[0],center[1]-tip[1])-radius)<=tolerance;
}

type PlacedArrow=CadPlacedModelArrow&{recessed:boolean};
function circleEnvelope(row:CadModelGeometryRow){
  const circle=readJson(row.geometryJson);
  const center=circle?.centerWcs??(circle?.extrusion===undefined?circle?.center:undefined);
  if(!finiteModelPoint(center)||!Number.isFinite(circle.radius)||circle.radius<=0)return;
  return {center,radius:Number(circle.radius),tilted:circle.extrusion!==undefined};
}

function mayTouchCircle(row:CadModelGeometryRow,circle:ReturnType<typeof circleEnvelope>,arrows:PlacedArrow[]){
  const possible=arrows.filter(arrow=>!row.ownerHandle||row.ownerHandle===arrow.ownerHandle);
  if(!possible.length)return false;
  if(!circle)return true;
  const {center,radius}=circle;
  // A tilted circle projects differently in XY. Keep it as a possible
  // conflicting candidate if its true 3D radius reaches the arrow.
  if(circle.tilted)return possible.some(({tip})=>Math.abs(Math.hypot(
    tip[0]-center[0],tip[1]-center[1],tip[2]-center[2])-radius)<=Math.max(radius*1e-7,1e-8));
  return possible.some(({tip})=>touchesCircle(tip,center,radius));
}

function sameCenter(a:{center:CadModelPoint;radius:number},b:{center:CadModelPoint;radius:number}){
  return Math.hypot(a.center[0]-b.center[0],a.center[1]-b.center[1],a.center[2]-b.center[2])<=
    Math.max(Math.min(a.radius,b.radius)*1e-7,1e-8);
}

function selectHoleCircles(rows:CadModelGeometryRow[],arrows:PlacedArrow[]){
  const envelopes=rows.map(row=>({row,envelope:circleEnvelope(row)}));
  const touching=envelopes.filter(({row,envelope})=>mayTouchCircle(row,envelope,arrows));
  const recessArrows=arrows.filter(arrow=>arrow.recessed);
  if(!recessArrows.length)return touching.map(({row})=>row);
  const anchors=touching.filter(({row,envelope})=>envelope&&mayTouchCircle(row,envelope,recessArrows));
  const selected=new Set(touching.map(({row})=>row));
  for(const {row,envelope} of envelopes){
    if(envelope&&anchors.some(anchor=>row.ownerHandle===anchor.row.ownerHandle&&sameCenter(envelope,anchor.envelope!)))selected.add(row);
  }
  return [...selected];
}

function lengthMatches(value:{value:string;unit:string|null}|undefined,diameterMm:number|null){
  if(!value?.unit||diameterMm===null)return null;
  const expectedMm=Number(value.value)*(value.unit==='in'?25.4:1);
  return Math.abs(expectedMm-diameterMm)<=diameterMm*1e-7;
}

export async function reviewCadHoleGeometry(annotations:Annotation[],evidence:CadModelLeaderEvidence,source:CadModelGeometrySource){
  const {placedByAnnotation,arrowsByAnnotation,leaderAssociationSnapshotId,leaderEntitySnapshotId}=evidence;
  const recessedIds=new Set(annotations.filter(annotation=>'recesses' in annotation).map(annotation=>annotation.entityId));
  const placedArrows=(id:string|null)=>(placedByAnnotation.get(id??'')??[]).map(arrow=>({...arrow,recessed:recessedIds.has(id??'')}));
  const placed=annotations.flatMap(annotation=>placedArrows(annotation.entityId));
  const geometry=placed.length?await source.readVisibleLengths(()=>true,['CIRCLE'],{selectGeometryRows:rows=>selectHoleCircles(rows,placed)}):undefined;
  const units=geometry?.entries.length?await source.readDrawingUnits():undefined;
  const scale=units&&!units.unitConflictDetected&&units.unitSource!=='unknown'?Number(units.scaleToMeters):null;
  const circles=geometry?.entries.map(entry=>({row:entry.row,envelope:circleEnvelope(entry.row),
    circle:entry.primitiveCount==='1'&&readJson(entry.row.geometryJson)?readCadModelCircle(entry.row,entry.length):undefined}))??[];
  function measuredCircle(circle:NonNullable<(typeof circles)[number]['circle']>){
    const diameterRaw=circle.radiusRaw*2;
    const converted=scale===null?NaN:diameterRaw*(scale*1000);
    const diameterMm=Number.isFinite(converted)&&converted>0?converted:null;
    return {handle:circle.row.handle,entityId:circle.row.entityId,diameterRaw,diameterMm,centerRaw:circle.centerRaw};
  }
  const items=annotations.filter(annotation=>evidence.modelAnnotations.some(model=>model.entityId===annotation.entityId)).map(annotation=>{
    const arrows=placedArrows(annotation.entityId);
    const linkedArrows=arrows.map(arrow=>{
      const relevant=circles.filter(({row,envelope})=>mayTouchCircle(row,envelope,[arrow]));
      const evidence={leaderHandle:arrow.leaderHandle,leaderEntityId:arrow.leaderEntityId,sourceLinkBasis:arrow.basis,arrowTipRaw:arrow.tip};
      if(!geometry||relevant.some(candidate=>!candidate.circle))return {...evidence,status:'circle_geometry_unresolved'};
      if(relevant.length!==1)return {...evidence,status:relevant.length?'ambiguous_visible_circles':'no_visible_circle_at_tip',candidateCount:relevant.length};
      const contact=relevant[0]!,circle=measuredCircle(contact.circle!);
      if('recesses' in annotation){
        const concentric=circles.filter(candidate=>candidate.row.ownerHandle===arrow.ownerHandle&&candidate.envelope&&
          sameCenter(contact.envelope!,candidate.envelope));
        if(concentric.some(candidate=>!candidate.circle))return {...evidence,status:'concentric_geometry_unresolved',contactCircle:circle};
        if(concentric.length!==2)return {...evidence,status:concentric.length>2?'ambiguous_concentric_circles':'no_concentric_circle_pair',
          contactCircle:circle,candidateCount:concentric.length};
        const [base,recess]=concentric.map(candidate=>measuredCircle(candidate.circle!)).sort((a,b)=>a.diameterRaw-b.diameterRaw);
        if(recess!.diameterRaw-base!.diameterRaw<=Math.max(base!.diameterRaw*1e-7,1e-8)){
          return {...evidence,status:'ambiguous_concentric_circles',contactCircle:circle,candidateCount:concentric.length};
        }
        const baseDeclared=annotation.baseHoles.length===1?annotation.baseHoles[0]?.diameter:undefined;
        const recessDeclared=annotation.recesses.length===1?annotation.recesses[0]?.diameter:undefined;
        return {...evidence,status:'concentric_circle_pair',contactCircle:circle,circlePair:{base:base!,recess:recess!},
          declaredBaseDiameterMatches:lengthMatches(baseDeclared,base!.diameterMm),
          declaredRecessDiameterMatches:lengthMatches(recessDeclared,recess!.diameterMm),depthAndAngleVerified:false};
      }
      const drill=annotation.measurements.filter(measure=>measure.role==='tap_drill_diameter');
      return {...evidence,status:'single_visible_circle',circle,declaredDrillDiameterMatches:lengthMatches(drill.length===1?drill[0]:undefined,circle.diameterMm)};
    });
    const linkedIds=linkedArrows.map(arrow=>'circlePair' in arrow&&arrow.circlePair
      ?JSON.stringify([arrow.circlePair.base.entityId,arrow.circlePair.recess.entityId]):'circle' in arrow?arrow.circle?.entityId:undefined);
    const linkedCircleCount=new Set(linkedIds.filter(id=>id!==undefined)).size;
    const explicitLeaderCount=arrowsByAnnotation.get(annotation.entityId!)?.size??0;
    const declaredCount=annotation.declaredHoleCount;
    const countCheck=declaredCount===null||!explicitLeaderCount?'unresolved':linkedCircleCount>declaredCount?'more_linked_circles_than_declared':
      linkedCircleCount===declaredCount&&explicitLeaderCount===arrows.length&&linkedIds.every(id=>id!==undefined)
        ?'declared_count_matches_linked_circles':'declared_count_not_fully_covered';
    return {annotationHandle:annotation.handle,annotationEntityId:annotation.entityId,explicitLeaderCount,linkedArrows,countCheck,
      ...('recesses' in annotation?{linkedHoleCount:linkedCircleCount}:{linkedCircleCount})};
  });
  return {leaderAssociationSnapshotId,leaderEntitySnapshotId,
    geometrySnapshotId:geometry?.geometrySnapshotId??null,visibilitySnapshotId:geometry?.visibilitySnapshotId??null,
    unitWitness:units??null,items,quantityEligible:false};
}
