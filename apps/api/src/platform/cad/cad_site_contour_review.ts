import {readSourceContourAnnotations} from "./cad_source_area_annotations.js";
import {cadSiteContourLayerTerms,foldCadSourceIdentifier,indexCadSourceTerms,readCadSourceIdentifierConcept} from "./cad_source_terms.js";
import {finiteModelPoint,type CadModelPoint,type CadModelGeometrySource} from "./cad_source_model_geometry.js";

const contourLayers=indexCadSourceTerms(cadSiteContourLayerTerms,foldCadSourceIdentifier);
type Point=CadModelPoint;
type Segment=[Point,Point];

function readContour(geometryJson:string|undefined,measuredLength:number){
  const geometry=JSON.parse(geometryJson||"null");
  if(geometry?.type!=="LWPOLYLINE"||geometry.extrusion!==undefined||typeof geometry.closed!=="boolean"||
    !Number.isFinite(geometry.elevation)||!Array.isArray(geometry.points)||geometry.points.length<2||
    !geometry.points.every((p:Record<string,unknown>)=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.bulge===0&&!p.startWidth&&!p.endWidth))return;
  const points:Point[]=geometry.points.map(({x,y}:{x:number;y:number})=>[x,y,geometry.elevation]).filter(finiteModelPoint);
  if(geometry.closed)points.push(points[0]!);
  const segments:Segment[]=points.slice(1).map((end,index)=>[points[index]!,end]);
  const length=segments.reduce((total,[[x,y],[u,v]])=>total+Math.hypot(u-x,v-y),0);
  if(!Number.isFinite(length)||length<=0||Math.abs(length-measuredLength)>length*1e-6)return;
  return {segments,modelElevationRaw:geometry.elevation as number};
}

function nearestSegment(anchor:Point,segments:Segment[]){
  let best:{segmentIndex:number;closestPointRaw:Point;distanceRaw:number;segmentEndpointsRaw:Segment}|undefined;
  for(const [segmentIndex,segmentEndpointsRaw] of segments.entries()){
    const [[x,y,z],[u,v]]=segmentEndpointsRaw;
    if(z!==anchor[2])continue;
    const dx=u-x,dy=v-y,length=Math.hypot(dx,dy);
    if(length<=0)continue;
    const ux=dx/length,uy=dy/length;
    const along=Math.max(0,Math.min(length,(anchor[0]-x)*ux+(anchor[1]-y)*uy));
    const closestPointRaw:Point=[x+along*ux,y+along*uy,z];
    const distanceRaw=Math.hypot(anchor[0]-closestPointRaw[0],anchor[1]-closestPointRaw[1]);
    if(Number.isFinite(distanceRaw)&&(!best||distanceRaw<best.distanceRaw))
      best={segmentIndex,closestPointRaw,distanceRaw,segmentEndpointsRaw};
  }
  return best;
}

export async function reviewCadSiteContours(records:Record<string,string>[],sha:string,textSnapshotId:string,source:CadModelGeometrySource){
  const notes=readSourceContourAnnotations(records,sha,textSnapshotId);
  if(!notes.length)return;
  const layers=await source.readLayers();
  const visibleLabels=notes.filter(note=>layers?.rows.filter(layer=>layer.name===note.layer).length===1&&
    layers.rows.some(layer=>layer.name===note.layer&&layer.isOff==="false"&&layer.isFrozen==="false"));
  if(!visibleLabels.length)return;
  const eligible=(name:string)=>Boolean(readCadSourceIdentifierConcept(contourLayers,foldCadSourceIdentifier(name)));
  const geometry=await source.readVisibleLengths(eligible,["LWPOLYLINE"]);
  const contours=geometry?.entries.flatMap(({row,length})=>{
    const contour=readContour(row.geometryJson,length);
    return contour?[{entityId:row.entityId,handle:row.handle,layer:row.layer,...contour}]:[];
  })??[];
  const rows=visibleLabels.map(annotation=>{
    const {anchorRaw,labelHeightRaw}=annotation;
    const candidates=anchorRaw&&labelHeightRaw?contours.flatMap(({segments,...contour})=>{
      const member=nearestSegment(anchorRaw,segments);
      return member&&member.distanceRaw<=labelHeightRaw?[{...contour,...member}]:[];
    }):[];
    return {annotation,nearbyContourCount:candidates.length,contour:candidates.length===1?candidates[0]!:null};
  });
  const declarations=new Map<string,Set<string>>();
  for(const {annotation,contour} of rows){
    if(!contour?.entityId)continue;
    const terms=declarations.get(contour.entityId)??new Set<string>();
    terms.add(JSON.stringify([Number(annotation.declaredElevation),annotation.declaredUnit]));
    declarations.set(contour.entityId,terms);
  }
  return {schemaVersion:"cad-site-contour-review.v1" as const,sourceSha256:sha,textSnapshotId,
    geometrySnapshotId:geometry?.geometrySnapshotId,visibilitySnapshotId:geometry?.visibilitySnapshotId,
    comparisonBasis:"label_anchor_to_finite_contour_within_text_height" as const,datumConfirmed:false as const,
    geometryZReassigned:false as const,contourInventoryComplete:false as const,quantityEligible:false as const,
    rows:rows.map(({annotation,nearbyContourCount,contour})=>({
      annotation,nearbyContourCount,contour,
      status:contour?(declarations.get(contour.entityId!)!.size===1?"nearby_contour_candidate":"conflicting_labels"):
        nearbyContourCount>1?"multiple_contour_candidates":"no_supported_contour_candidate",
    }))};
}
