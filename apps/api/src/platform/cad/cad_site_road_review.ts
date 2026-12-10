import {cadSiteRoadEdgeLayerTerms,foldCadSourceIdentifier,indexCadSourceTerms,readCadSourceIdentifierConcept} from "./cad_source_terms.js";
import {cadModelLayersOnPage,readCadModelStraightStroke,type CadModelPoint,type CadModelGeometryRow,type CadModelGeometrySource,type CadModelStraightStroke} from "./cad_source_model_geometry.js";

const roadEdgeLayers=indexCadSourceTerms(cadSiteRoadEdgeLayerTerms,foldCadSourceIdentifier);
const supported=["LINE","LWPOLYLINE"];
const isRoadEdgeLayer=(name:string)=>Boolean(readCadSourceIdentifierConcept(roadEdgeLayers,foldCadSourceIdentifier(name)));
export function cadSiteRoadLayersOnPage(records:CadModelGeometryRow[],filters:Record<string,string|string[]>|undefined){
  return cadModelLayersOnPage(records,filters,supported,isRoadEdgeLayer);
}

function pairedEdges(primary:CadModelStraightStroke,secondary:CadModelStraightStroke){
  if(primary.row.layer!==secondary.row.layer||primary.row.ownerHandle!==secondary.row.ownerHandle||
    primary.points[0][2]!==secondary.points[0][2])return;
  const [[x,y,z],[endX,endY]]=primary.points,[a,b]=secondary.points;
  const ux=(endX-x)/primary.length,uy=(endY-y)/primary.length;
  const tolerance=Math.max(primary.length,secondary.length)*1e-8;
  const station=(p:CadModelPoint)=>(p[0]-x)*ux+(p[1]-y)*uy;
  const lateral=(p:CadModelPoint)=>(p[1]-y)*ux-(p[0]-x)*uy;
  const offsetA=lateral(a),offsetB=lateral(b);
  if(Math.abs(offsetA-offsetB)>tolerance||Math.sign(offsetA)!==Math.sign(offsetB))return;
  const signedWidth=(offsetA+offsetB)/2,widthRaw=Math.abs(signedWidth);
  if(widthRaw<=tolerance)return;
  const aStation=station(a),bStation=station(b);
  const start=Math.max(0,Math.min(aStation,bStation));
  const end=Math.min(primary.length,Math.max(aStation,bStation));
  const lengthRaw=end-start;
  if(!Number.isFinite(lengthRaw)||lengthRaw<=widthRaw)return;
  const mid=(at:number):CadModelPoint=>[x+ux*at-uy*signedWidth/2,y+uy*at+ux*signedWidth/2,z];
  const edge=(stroke:CadModelStraightStroke)=>({handle:stroke.row.handle,entityId:stroke.row.entityId,endpointsRaw:stroke.points});
  return {layer:primary.row.layer,edgeSources:[edge(primary),edge(secondary)],planeElevationRaw:z,widthRaw,lengthRaw,
    centerlineRaw:[mid(start),mid(end)],primaryOverlapStationsRaw:[start,end]};
}

export async function reviewCadSiteRoads(layers:string[],sha:string,source:CadModelGeometrySource){
  if(!layers.length)return;
  const native=await source.readVisibleLengths(name=>layers.includes(name)&&isRoadEdgeLayer(name),supported);
  if(!native)return;
  const strokes=native.entries.flatMap(({row,length,primitiveCount})=>{
    const stroke=primitiveCount==="1"?readCadModelStraightStroke(row,length):undefined;
    return stroke?[stroke]:[];
  });
  const matches:Array<NonNullable<ReturnType<typeof pairedEdges>>>=[];
  const uses=new Map<string,number>();
  for(const [index,primary] of strokes.entries()){
    for(let other=index+1;other<strokes.length;other++){
      const match=pairedEdges(primary,strokes[other]!);
      if(!match)continue;
      matches.push(match);
      for(const {handle} of match.edgeSources)uses.set(handle!,(uses.get(handle!)??0)+1);
    }
  }
  const accepted=matches.filter(match=>match.edgeSources.every(edge=>uses.get(edge.handle!)===1));
  const acceptedHandles=new Set(accepted.flatMap(match=>match.edgeSources.map(edge=>edge.handle)));
  const units=accepted.length?await source.readDrawingUnits():undefined;
  const scale=units&&units.unitSource!=="unknown"&&!units.unitConflictDetected?Number(units.scaleToMeters):null;
  const meters=(value:number)=>scale!==null&&Number.isFinite(value*scale)&&value*scale>0?value*scale:null;
  return {schemaVersion:"cad-site-road-edge-review.v1" as const,sourceSha256:sha,selectedLayers:layers,
    geometrySnapshotId:native.geometrySnapshotId,visibilitySnapshotId:native.visibilitySnapshotId,unitWitness:units??null,
    scope:"model_source_edges_on_selected_road_layers" as const,
    measurementBasis:"straight_coplanar_parallel_edges_with_shared_station_overlap" as const,
    items:accepted.map(match=>({...match,widthM:meters(match.widthRaw),lengthM:meters(match.lengthRaw)})),
    unresolvedHandles:strokes.filter(stroke=>!acceptedHandles.has(stroke.row.handle)).map(stroke=>stroke.row.handle),
    roadInventoryComplete:false as const,quantityEligible:false as const,installationQuantity:null};
}
