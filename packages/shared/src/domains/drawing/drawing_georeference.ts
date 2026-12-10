import {parseCadReviewDocument, type CadReviewCoordinateFrame} from "./cad_review.js";

export type DrawingGeoreferencePoint = [number, number];
/** CAD placement comes from a sealed complete scene, never from caller-provided drawing units. */
export type DrawingGeoreferenceCadFrame = {coordinateSystem:"cad-world-xy";sceneSha256:string;bounds:[number,number,number,number]};
export type DrawingGeoreferenceFrame = CadReviewCoordinateFrame | DrawingGeoreferenceCadFrame;
export type DrawingGeoreferenceSource = {sourceSha256:string;coordinateFrame:DrawingGeoreferenceFrame};
export type DrawingGeoreferenceAnchor = {drawing:DrawingGeoreferencePoint;target:DrawingGeoreferencePoint};
export type DrawingGeoreferenceRegistration = {
  schemaVersion:1;source:DrawingGeoreferenceSource;
  /** id is the user's label; the explicit definition and axis order govern the transformation. */
  crs:{id:string;axisOrder:"easting_northing"|"longitude_latitude";proj4Definition:string};
  anchors:DrawingGeoreferenceAnchor[];
};
export type DrawingGeoreferenceAffine = {
  /** X=a*x+b*y+c, Y=d*x+e*y+f in the explicitly chosen target CRS. */
  coefficients:[number,number,number,number,number,number];
  anchorResiduals:Array<{index:number;predicted:DrawingGeoreferencePoint;delta:DrawingGeoreferencePoint;distance:number}>;
  rmsResidual:number;maxResidual:number;residualUnit:"crs-coordinate-units";
  independentAccuracyVerified:false;quantityEligible:false;
};
export const DRAWING_GEOREFERENCE_LIMITS={bytes:12288,anchors:12,minAnchors:3,definition:2048,coordinateMagnitude:1e9} as const;
export const DRAWING_GEOREFERENCE_TOOL_NAME="agent.georeference_drawing";

export type DrawingGeoreferenceMapProjection={
  coordinateSystem:"wgs84-longitude-latitude";cornerOrder:"top-left,top-right,bottom-right,bottom-left";
  cornersWgs84:[DrawingGeoreferencePoint,DrawingGeoreferencePoint,DrawingGeoreferencePoint,DrawingGeoreferencePoint];
  bounds:{west:number;south:number;east:number;north:number};
  footprint:{type:"FeatureCollection";features:Array<{type:"Feature";geometry:{type:"Polygon";coordinates:DrawingGeoreferencePoint[][]};properties:{kind:"manually_registered_drawing";quantityEligible:false}}>};
  anchorCoordinates:Array<{index:number;observedWgs84:DrawingGeoreferencePoint;predictedWgs84:DrawingGeoreferencePoint}>;
  imageWarping:"four_corner_map_display";independentAccuracyVerified:false;
  projectionSampling:{method:"5x5-bilinear-mercator-corners";maxApproximationDeviationMetres:number};
};
export type DrawingGeoreferenceResult={
  ok:true;kind:"drawing_georeference";schemaVersion:1;status:"manual_registration";projectId:string;
  application:{resourceId:string;version:number;artifactSha256:string;agentId:string;agentResourceId:string;agentVersion:number};
  origin:{resultId:string;sha256:string;toolName:string};sources:Array<{resourceId:string;fileId:string;sha256:string;sizeBytes?:number}>;
  source:DrawingGeoreferenceSource&{sourceScope:"project_file";projectId:string;resourceId:string;fileId:string;fileName:string};
  registration:DrawingGeoreferenceRegistration;affine:DrawingGeoreferenceAffine;residualUnit:string;map:DrawingGeoreferenceMapProjection;
  previewArtifact?:{resultId:string;resultSha256:string;artifactIndex:number;sha256:string;sizeBytes:number;mediaType:"image/png"};
  quantityEligible:false;independentAccuracyVerified:false;guidance:string;
};

const sha=(value:unknown):string=>{if(typeof value!=="string"||!/^[a-f0-9]{64}$/u.test(value))throw new Error("Invalid georeference source seal.");return value;};
const fail=():never=>{throw new Error("Invalid or oversized drawing georeference registration.");};
function object(value:unknown,fields:string[]):Record<string,unknown>{
  if(!value||typeof value!=="object"||Array.isArray(value))return fail();
  const record=value as Record<string,unknown>;
  if(Object.keys(record).some(key=>!fields.includes(key)))return fail();return record;
}
function boundedText(value:unknown,max:number):string{
  if(typeof value!=="string"||!value.trim()||value.length>max||/[\u0000-\u001f\u007f]/u.test(value))return fail();return value.trim();
}
function point(value:unknown):DrawingGeoreferencePoint{
  if(!Array.isArray(value)||value.length!==2||value.some(n=>typeof n!=="number"||!Number.isFinite(n)||Math.abs(n)>DRAWING_GEOREFERENCE_LIMITS.coordinateMagnitude))return fail();
  return [value[0] as number,value[1] as number];
}
export function parseDrawingGeoreferenceSource(value:unknown):DrawingGeoreferenceSource{
  const source=object(value,["sourceSha256","coordinateFrame"]),sourceSha256=sha(source.sourceSha256),frame=source.coordinateFrame;
  if(!frame||typeof frame!=="object"||Array.isArray(frame))return fail();
  if((frame as Record<string,unknown>).coordinateSystem==="page-points-y-up"){
    try{const coordinateFrame=parseCadReviewDocument({schemaVersion:1,sourceSha256,coordinateFrame:frame,current:{categories:[],marks:[]},versions:[]}).coordinateFrame;
      if(!coordinateFrame)return fail();return {sourceSha256,coordinateFrame};}
    catch{return fail();}
  }
  const cad=object(frame,["coordinateSystem","sceneSha256","bounds"]);
  if(cad.coordinateSystem!=="cad-world-xy"||!Array.isArray(cad.bounds)||cad.bounds.length!==4)return fail();
  const min=point(cad.bounds.slice(0,2)),max=point(cad.bounds.slice(2));
  if(max[0]<=min[0]||max[1]<=min[1])return fail();
  return {sourceSha256,coordinateFrame:{coordinateSystem:"cad-world-xy",sceneSha256:sha(cad.sceneSha256),bounds:[...min,...max]}};
}
export function drawingGeoreferenceBounds(source:DrawingGeoreferenceSource):[number,number,number,number]{
  const frame=parseDrawingGeoreferenceSource(source).coordinateFrame;
  return frame.coordinateSystem==="page-points-y-up" ? [0,0,frame.width,frame.height] : [...frame.bounds];
}
/** A stable tuple includes raw file SHA, page/crop/rotation or the complete CAD scene seal. */
export function drawingGeoreferenceSourceFingerprint(value:DrawingGeoreferenceSource):string{
  const {sourceSha256,coordinateFrame:f}=parseDrawingGeoreferenceSource(value);
  return JSON.stringify([sourceSha256,f.coordinateSystem,f.coordinateSystem==="page-points-y-up"
    ? [f.pageNumber,f.pageFingerprint,f.width,f.height,f.rotation,f.cropBox] : [f.sceneSha256,f.bounds]]);
}
export function parseDrawingGeoreferenceRegistration(value:unknown,expectedSource?:DrawingGeoreferenceSource):DrawingGeoreferenceRegistration{
  try{if(new TextEncoder().encode(JSON.stringify(value)).byteLength>DRAWING_GEOREFERENCE_LIMITS.bytes)return fail();}catch{return fail();}
  const record=object(value,["schemaVersion","source","crs","anchors"]);
  if(record.schemaVersion!==1)return fail();
  const source=parseDrawingGeoreferenceSource(record.source);
  if(expectedSource&&drawingGeoreferenceSourceFingerprint(source)!==drawingGeoreferenceSourceFingerprint(expectedSource))throw new Error("The drawing source or coordinate frame changed. Register this drawing again.");
  const crs=object(record.crs,["id","axisOrder","proj4Definition"]),id=boundedText(crs.id,120),proj4Definition=boundedText(crs.proj4Definition,DRAWING_GEOREFERENCE_LIMITS.definition);
  if(!["easting_northing","longitude_latitude"].includes(String(crs.axisOrder))||!proj4Definition.startsWith("+proj=")
    ||/\+(?:init|nadgrids|geoidgrids|vgridshift|file|url|include)=/iu.test(proj4Definition))return fail();
  const tokens=proj4Definition.split(/\s+/u);
  // Do not silently ignore duplicate projection/axis declarations or load grid/files from a definition.
  const keys=tokens.map(token=>token.match(/^\+([a-z][a-z0-9_]*)/iu)?.[1]?.toLowerCase());
  if(keys.some(key=>!key)||new Set(keys).size!==keys.length||tokens.some(token=>!/^\+[a-z][a-z0-9_]*(?:=[a-z0-9.,_+\-]+)?$/iu.test(token)))return fail();
  const projection=tokens.find(token=>token.startsWith("+proj="))!.slice(6),geographic=projection==="longlat"||projection==="latlong";
  if(geographic!==(crs.axisOrder==="longitude_latitude")||tokens.some(token=>token.startsWith("+axis=")&&token!=="+axis=enu"))return fail();
  if(!Array.isArray(record.anchors)||record.anchors.length<DRAWING_GEOREFERENCE_LIMITS.minAnchors||record.anchors.length>DRAWING_GEOREFERENCE_LIMITS.anchors)return fail();
  const bounds=drawingGeoreferenceBounds(source);
  const anchors=record.anchors.map(value=>{
    const a=object(value,["drawing","target"]),drawing=point(a.drawing),target=point(a.target);
    if(drawing[0]<bounds[0]||drawing[0]>bounds[2]||drawing[1]<bounds[1]||drawing[1]>bounds[3]
      ||geographic&&(Math.abs(target[0])>180||Math.abs(target[1])>90))return fail();return {drawing,target};
  });
  if(new Set(anchors.map(a=>JSON.stringify(a.drawing))).size!==anchors.length)return fail();
  return {schemaVersion:1,source,crs:{id,axisOrder:crs.axisOrder as DrawingGeoreferenceRegistration["crs"]["axisOrder"],proj4Definition},anchors};
}
export function applyDrawingGeoreferenceAffine(affine:Pick<DrawingGeoreferenceAffine,"coefficients">,value:DrawingGeoreferencePoint):DrawingGeoreferencePoint{
  const p=point(value),[a,b,c,d,e,f]=affine.coefficients;
  const result:DrawingGeoreferencePoint=[a*p[0]+b*p[1]+c,d*p[0]+e*p[1]+f];
  if(result.some(n=>!Number.isFinite(n)||Math.abs(n)>DRAWING_GEOREFERENCE_LIMITS.coordinateMagnitude))return fail();return result;
}
/** Centred, scaled least squares avoids squaring very large national-grid offsets. */
export function fitDrawingGeoreference(value:DrawingGeoreferenceRegistration):DrawingGeoreferenceAffine{
  const {anchors}=parseDrawingGeoreferenceRegistration(value),n=anchors.length;
  const mean=([key,axis]:["drawing"|"target",0|1])=>anchors.reduce((sum,a)=>sum+a[key][axis]/n,0);
  const mx=mean(["drawing",0]),my=mean(["drawing",1]),mu=mean(["target",0]),mv=mean(["target",1]);
  const scale=Math.max(...anchors.flatMap(a=>[Math.abs(a.drawing[0]-mx),Math.abs(a.drawing[1]-my)]));
  if(!Number.isFinite(scale)||scale<=1e-12)throw new Error("Georeference anchors do not span a drawing area.");
  let xx=0,yy=0,xy=0,xu=0,yu=0,xv=0,yv=0;
  for(const a of anchors){const x=(a.drawing[0]-mx)/scale,y=(a.drawing[1]-my)/scale,u=a.target[0]-mu,v=a.target[1]-mv;
    xx+=x*x;yy+=y*y;xy+=x*y;xu+=x*u;yu+=y*u;xv+=x*v;yv+=y*v;}
  const det=xx*yy-xy*xy,trace=xx+yy;
  if(!Number.isFinite(det)||det<=1e-8*trace*trace)throw new Error("Georeference anchors are collinear or too close to a line. Spread them across the drawing.");
  const a=(yy*xu-xy*yu)/det/scale,b=(xx*yu-xy*xu)/det/scale,d=(yy*xv-xy*yv)/det/scale,e=(xx*yv-xy*xv)/det/scale;
  const linearScale=Math.max(Math.abs(a),Math.abs(b),Math.abs(d),Math.abs(e));
  if(!Number.isFinite(linearScale)||linearScale===0||Math.abs(a*e-b*d)<=1e-12*linearScale*linearScale)throw new Error("Target anchors collapse the drawing to a line or point.");
  const coefficients:[number,number,number,number,number,number]=[a,b,mu-a*mx-b*my,d,e,mv-d*mx-e*my];
  const anchorResiduals=anchors.map((anchor,index)=>{const predicted=applyDrawingGeoreferenceAffine({coefficients},anchor.drawing),delta:DrawingGeoreferencePoint=[predicted[0]-anchor.target[0],predicted[1]-anchor.target[1]];
    return {index,predicted,delta,distance:Math.hypot(...delta)};});
  const rmsResidual=Math.sqrt(anchorResiduals.reduce((sum,r)=>sum+r.distance*r.distance/n,0)),maxResidual=Math.max(...anchorResiduals.map(r=>r.distance));
  return {coefficients,anchorResiduals,rmsResidual,maxResidual,residualUnit:"crs-coordinate-units",independentAccuracyVerified:false,quantityEligible:false};
}
