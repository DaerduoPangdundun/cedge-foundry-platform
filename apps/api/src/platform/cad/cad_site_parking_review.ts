import {readSourceParkingAnnotations} from "./cad_source_area_annotations.js";
import {cadSiteParkingMarkingTerms,foldCadSourceIdentifier,indexCadSourceTerms,readCadSourceIdentifierConcept} from "./cad_source_terms.js";

import {readCadModelStraightStroke,type CadModelPoint as Point,type CadModelStraightStroke as Stroke,type CadModelGeometryRow as Row,type CadModelGeometrySource} from "./cad_source_model_geometry.js";

const markingTerms=indexCadSourceTerms(cadSiteParkingMarkingTerms,foldCadSourceIdentifier);

function parkingRow(base:Stroke,strokes:Stroke[]){
  const [a,b]=base.points;
  const ux=(b[0]-a[0])/base.length,uy=(b[1]-a[1])/base.length;
  const tolerance=base.length*1e-7;
  const offset=(p:Point)=>(p[1]-a[1])*ux-(p[0]-a[0])*uy;
  const station=(p:Point)=>(p[0]-a[0])*ux+(p[1]-a[1])*uy;
  const sides=strokes.flatMap(stroke=>{
    if(stroke===base||stroke.row.layer!==base.row.layer||stroke.row.ownerHandle!==base.row.ownerHandle||
      stroke.points[0][2]!==a[2]||stroke.length>=base.length)return [];
    const [p,q]=stroke.points,anchored=stroke.points.find(point=>Math.abs(offset(point))<=tolerance);
    const at=anchored&&station(anchored);
    if(at===undefined||at< -tolerance||at>base.length+tolerance||Math.abs(station(q)-station(p))>tolerance)return [];
    const side=offset(p)+offset(q);
    return Math.abs(side)>tolerance?[{stroke,station:at,side:Math.sign(side)}]:[];
  });
  return [-1,1].flatMap(side=>{
    const ordered=sides.filter(item=>item.side===side).sort((x,y)=>x.station-y.station);
    if(ordered.length<3)return [];
    const width=ordered[1]!.station-ordered[0]!.station,depth=ordered[0]!.stroke.length;
    if(width<=tolerance||depth<1.2*width||depth>5*width||ordered.some((entry,index)=>
      Math.abs(entry.stroke.length-depth)>tolerance||index>0&&Math.abs(entry.station-ordered[index-1]!.station-width)>tolerance))return [];
    const evidence=(stroke:Stroke)=>({entityId:stroke.row.entityId,handle:stroke.row.handle,endpointsRaw:stroke.points});
    return [{layer:base.row.layer,planeElevationRaw:a[2],supportLine:evidence(base),separatorLines:ordered.map(item=>evidence(item.stroke)),
      markedBayCount:ordered.length-1,spacingRaw:width,depthRaw:depth}];
  });
}

export async function reviewCadSiteParking(records:Row[],sha:string,textSnapshotId:string,source:CadModelGeometrySource){
  const annotations=readSourceParkingAnnotations(records,sha,textSnapshotId).filter(note=>note.containerName==="Model");
  if(!annotations.length)return;
  const declared=new Set(annotations.map(note=>note.declaredCount));
  const base={schemaVersion:"cad-site-parking-review.v1" as const,sourceSha256:sha,textSnapshotId,annotations,
    declarationScope:"selected_model_text_page" as const,sourceAssociationConfirmed:false as const,
    parkingInventoryComplete:false as const,quantityEligible:false as const,installationQuantity:null};
  const geometry=await source.readVisibleLengths(name=>Boolean(
    readCadSourceIdentifierConcept(markingTerms,foldCadSourceIdentifier(name))),["LINE","LWPOLYLINE"]);
  const strokes=geometry?.entries.flatMap(({row,length,primitiveCount})=>{
    const stroke=primitiveCount==="1"?readCadModelStraightStroke(row,length):undefined;
    return stroke?[stroke]:[];
  })??[];
  const rows=strokes.flatMap(stroke=>parkingRow(stroke,strokes));
  const status=declared.size>1?"conflicting_declarations":rows.length===1
    ?declared.has(rows[0]!.markedBayCount)?"drawing_counts_agree":"drawing_counts_differ"
    :rows.length?"multiple_marking_rows":"declared_only";
  return {...base,status,geometrySnapshotId:geometry?.geometrySnapshotId,visibilitySnapshotId:geometry?.visibilitySnapshotId,rows};
}
