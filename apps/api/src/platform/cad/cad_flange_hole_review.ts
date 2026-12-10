import {readSourceFlangeHoleAnnotations} from "./cad_source_area_annotations.js";
import {cadFlangeDetailLayerTerms,foldCadSourceIdentifier,indexCadSourceTerms,readCadSourceIdentifierConcept} from "./cad_source_terms.js";
import {readCadModelCircle,readCadModelStraightStroke,type CadModelCircle,type CadModelGeometryRow,type CadModelGeometrySource,type CadModelPoint,type CadModelStraightStroke} from "./cad_source_model_geometry.js";

const layers=indexCadSourceTerms(cadFlangeDetailLayerTerms,foldCadSourceIdentifier);
const layerRole=(name:string)=>readCadSourceIdentifierConcept(layers,foldCadSourceIdentifier(name));
const distance=(a:CadModelPoint,b:CadModelPoint)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const tau=2*Math.PI;
type Dimension={value:string;unit:"mm"|"in"|null};

function compareDimension(declaration:Dimension,raw:number,scale:number|null){
  if(declaration.unit&&scale===null)return null;
  const source=Number(declaration.value)*(declaration.unit==="mm"?.001:declaration.unit==="in"?.0254:1);
  const measured=raw*(declaration.unit?scale!:1);
  return Math.abs(source-measured)<=Math.max(source,measured)*1e-6;
}

function readHolePattern(pitch:CadModelCircle,holes:CadModelCircle[]){
  const tolerance=pitch.radiusRaw*1e-6;
  const slots=holes.flatMap(hole=>{
    if(hole.row.ownerHandle!==pitch.row.ownerHandle||hole.centerRaw[2]!==pitch.centerRaw[2]||
      hole.radiusRaw>=pitch.radiusRaw||Math.abs(distance(hole.centerRaw,pitch.centerRaw)-pitch.radiusRaw)>tolerance)return [];
    const angleRadians=Math.atan2(hole.centerRaw[1]-pitch.centerRaw[1],hole.centerRaw[0]-pitch.centerRaw[0]);
    return [{handle:hole.row.handle,entityId:hole.row.entityId,centerRaw:hole.centerRaw,diameterRaw:hole.radiusRaw*2,angleRadians}];
  }).sort((a,b)=>a.angleRadians-b.angleRadians);
  const expected=tau/slots.length;
  const equallySpaced=slots.length>=3&&slots.every((slot,index)=>{
    const next=slots[(index+1)%slots.length]!;
    return Math.abs(next.angleRadians-slot.angleRadians+(index===slots.length-1?tau:0)-expected)<=1e-6;
  });
  return {slots,equallySpaced,spacingDegrees:equallySpaced?360/slots.length:null};
}

export async function reviewCadFlangeHoles(records:CadModelGeometryRow[],sha:string,textSnapshotId:string,source:CadModelGeometrySource){
  const notes=readSourceFlangeHoleAnnotations(records,sha,textSnapshotId);
  if(!notes.length)return;
  const sourceLayers=await source.readLayers();
  const visibleNotes=notes.filter(note=>!note.layer?.includes("|")&&sourceLayers?.rows.some(layer=>
    layer.name===note.layer&&layer.isOff==="false"&&layer.isFrozen==="false"));
  if(!visibleNotes.length)return;
  const annotationLayers=new Set(visibleNotes.map(note=>note.layer));
  const geometry=await source.readVisibleLengths(name=>Boolean(layerRole(name))||annotationLayers.has(name),["LINE","LWPOLYLINE","CIRCLE"]);
  const circles:{part:CadModelCircle[];pitch_circle:CadModelCircle[]}={part:[],pitch_circle:[]};
  const leaders:CadModelStraightStroke[]=[];
  for(const {row,length,primitiveCount} of geometry?.entries??[]){
    if(primitiveCount!=="1")continue;
    const role=layerRole(row.layer!);
    if(role==="part"||role==="pitch_circle"){
      const circle=readCadModelCircle(row,length);
      if(circle)circles[role].push(circle);
    }else if(role==="leader"||annotationLayers.has(row.layer!)){
      const leader=readCadModelStraightStroke(row,length);
      if(leader)leaders.push(leader);
    }
  }
  const units=circles.pitch_circle.length?await source.readDrawingUnits():undefined;
  const scale=units&&units.unitSource!=="unknown"&&!units.unitConflictDetected?Number(units.scaleToMeters):null;
  const normalized=(value:number)=>{
    const mm=scale===null?NaN:value*(scale*1000);
    return Number.isFinite(mm)&&mm>0?mm:null;
  };
  const rows=visibleNotes.map(annotation=>{
    const {anchorRaw,labelHeightRaw}=annotation;
    const linked=anchorRaw&&labelHeightRaw?leaders.flatMap(leader=>{
      if(leader.row.layer!==annotation.layer&&layerRole(leader.row.layer!)!=="leader")return [];
      const [a,b]=leader.points,nearA=distance(a,anchorRaw)<=labelHeightRaw,nearB=distance(b,anchorRaw)<=labelHeightRaw;
      if(nearA===nearB)return [];
      const tip=nearA?b:a;
      return circles.pitch_circle.filter(pitch=>pitch.row.ownerHandle===leader.row.ownerHandle&&tip[2]===pitch.centerRaw[2]&&
        Math.abs(distance(tip,pitch.centerRaw)-pitch.radiusRaw)<=labelHeightRaw).map(pitch=>({leader,pitch}));
    }):[];
    if(linked.length!==1)return {annotation,status:linked.length?"ambiguous_leader_or_pitch_circle":"no_supported_leader_or_pitch_circle",
      leaderCandidateCount:linked.length};
    const {leader,pitch}=linked[0]!,pattern=readHolePattern(pitch,circles.part),diameter=pitch.radiusRaw*2;
    const countMatches=annotation.declaredHoleCount===pattern.slots.length;
    const pitchMatches=compareDimension(annotation.pitchDiameter,diameter,scale);
    const holeMatches=pattern.slots.map(slot=>compareDimension(annotation.holeDiameter,slot.diameterRaw,scale));
    const mismatch=!countMatches||!pattern.equallySpaced||pitchMatches===false||holeMatches.includes(false);
    return {annotation,status:mismatch?"callout_differs_from_geometry":
      pitchMatches===null||holeMatches.includes(null)?"unit_comparison_unresolved":"callout_matches_geometry",
      leader:{handle:leader.row.handle,entityId:leader.row.entityId,endpointsRaw:leader.points},
      pitchCircle:{handle:pitch.row.handle,entityId:pitch.row.entityId,centerRaw:pitch.centerRaw,diameterRaw:diameter,diameterMm:normalized(diameter)},
      holes:pattern.slots.map(slot=>({...slot,diameterMm:normalized(slot.diameterRaw)})),equalSpacing:pattern.equallySpaced,
      spacingDegrees:pattern.spacingDegrees,checks:{countMatches,pitchMatches,holeDiameterMatches:holeMatches}};
  });
  return {schemaVersion:"cad-flange-hole-pattern-review.v1" as const,sourceSha256:sha,textSnapshotId,
    geometrySnapshotId:geometry?.geometrySnapshotId,visibilitySnapshotId:geometry?.visibilitySnapshotId,
    unitWitness:units??null,rows,quantityEligible:false as const,installationQuantity:null};
}
