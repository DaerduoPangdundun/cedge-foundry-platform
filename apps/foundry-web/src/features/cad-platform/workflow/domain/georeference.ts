import {record,records,text} from "./value";
import type {CadAnalysisRun} from "./types";

export type GeoFrame={coordinateSystem:"page-points-y-up";pageNumber:number;pageFingerprint:string;width:number;height:number;rotation:0|90|180|270;cropBox:[number,number,number,number]};
export type GeoSource={sourceSha256:string;coordinateFrame:GeoFrame};
export type GeoOrigin={resultId:string;sha256:string;fileId:string;resourceId:string;source:GeoSource};
export type GeoAnchorDraft={id:string;drawingX:string;drawingY:string;targetX:string;targetY:string};
export type GeoDraft={crsId:string;definition:string;axisOrder:"easting_northing"|"longitude_latitude";anchors:GeoAnchorDraft[]};
export type GeoRegistration={schemaVersion:1;source:GeoSource;crs:{id:string;axisOrder:GeoDraft["axisOrder"];proj4Definition:string};anchors:Array<{drawing:[number,number];target:[number,number]}>};
export type GeoReceipt={origin:GeoOrigin;registration:GeoRegistration;resultId:string;resultSha256:string;savedAt:string};
export type GeoRunResult={resultId:string;resultSha256:string;registration:GeoRegistration;rms:number;maximum:number;unit:string;residuals:Array<{index:number;distance:number;delta:[number,number]}>;footprint:Record<string,unknown>};
export const GEO_STATE_KEY="cad-georeferences",GEO_STATE_BYTES=24*1024,GEO_STATE_ITEMS=8;
const validSha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/u.test(v);
const validId=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(v);
const validLocator=(v:unknown):v is string=>typeof v==="string"&&!!v&&v.trim()===v&&v.length<=200;
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=1e9;
const fail=():never=>{throw new Error("The drawing map inputs or sealed references are invalid or changed.");};
function exactKeys(value:Record<string,unknown>,keys:string[]){if(Object.keys(value).some(key=>!keys.includes(key)))fail();}
/** Canonical comparison only; fitting, projection and geographic eligibility stay in the published tool. */
function canonical(value:unknown):string{const normalized=(v:unknown):unknown=>Array.isArray(v)?v.map(normalized):v&&typeof v==="object"?Object.fromEntries(Object.entries(v as Record<string,unknown>).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,normalized(item)])):v;return JSON.stringify(normalized(value));}
function frame(value:unknown):GeoFrame{
  const f=record(value);exactKeys(f,["coordinateSystem","pageNumber","pageFingerprint","width","height","rotation","cropBox"]);
  if(f.coordinateSystem!=="page-points-y-up"||!Number.isSafeInteger(f.pageNumber)||Number(f.pageNumber)<1||Number(f.pageNumber)>500||!validSha(f.pageFingerprint)||!finite(f.width)||f.width<=0||!finite(f.height)||f.height<=0||![0,90,180,270].includes(Number(f.rotation))||typeof f.rotation!=="number"||!Array.isArray(f.cropBox)||f.cropBox.length!==4||!f.cropBox.every(finite))return fail();
  return {coordinateSystem:"page-points-y-up",pageNumber:Number(f.pageNumber),pageFingerprint:f.pageFingerprint,width:f.width,height:f.height,rotation:f.rotation as GeoFrame["rotation"],cropBox:[...f.cropBox] as GeoFrame["cropBox"]};
}
function source(value:unknown):GeoSource{const s=record(value);exactKeys(s,["sourceSha256","coordinateFrame"]);if(!validSha(s.sourceSha256))return fail();return {sourceSha256:s.sourceSha256,coordinateFrame:frame(s.coordinateFrame)};}
function parseOrigin(value:unknown):GeoOrigin{const o=record(value);exactKeys(o,["resultId","sha256","fileId","resourceId","source"]);if(!validId(o.resultId)||!validSha(o.sha256)||!validLocator(o.fileId)||!validLocator(o.resourceId))return fail();return {resultId:o.resultId,sha256:o.sha256,fileId:o.fileId,resourceId:o.resourceId,source:source(o.source)};}
export function geoSourceKey(origin:GeoOrigin):string{return canonical(parseOrigin(origin));}
/** PDF page only. No CAD frame or location is invented when its trusted server adapter is unavailable. */
export function cadGeoreferenceOrigin(item:CadAnalysisRun|undefined):GeoOrigin|null{
  if(!item||item.draft.scope!=="document_page")return null;
  try{const result=item.inspection.result,s=record(result.source),p=record(result.page),f=frame(p.coordinateFrame);
    if(result.ok!==true||result.kind!=="drawing_document"||result.operation!=="page"||s.sourceScope!=="project_file"||s.fileId!==item.drawing.fileId||s.resourceId!==item.drawing.sourceResourceId||s.sourceSha256!==item.drawing.sourceSha256||p.pageNumber!==f.pageNumber||p.pageFingerprint!==f.pageFingerprint||p.rotation!==f.rotation||p.width!==f.width||p.height!==f.height||canonical(p.cropBox)!==canonical(f.cropBox))return null;
    return parseOrigin({resultId:item.inspection.resultId,sha256:item.inspection.sha256,fileId:s.fileId,resourceId:s.resourceId,source:{sourceSha256:s.sourceSha256,coordinateFrame:f}});
  }catch{return null;}
}
export function cadPdfBackgroundAvailable(item:CadAnalysisRun|undefined):boolean{
  const origin=cadGeoreferenceOrigin(item);if(!origin||!item)return false;const f=origin.source.coordinateFrame;
  return records(item.inspection.result.artifacts).filter(a=>{const p=record(a.payload);return a.kind==="drawing_document_page"&&a.sourceSha256===origin.source.sourceSha256&&a.pageFingerprint===f.pageFingerprint&&a.pageNumber===f.pageNumber&&canonical(a.coordinateFrame)===canonical(f)
    &&a.width===f.width&&a.height===f.height&&p.kind==="tool_result_artifact"&&p.mediaType==="image/png"&&validSha(p.sha256)&&Number.isSafeInteger(p.sizeBytes)&&Number(p.sizeBytes)>=33&&Number(p.sizeBytes)<=6*1024*1024
    &&Number.isSafeInteger(a.pixelWidth)&&Number(a.pixelWidth)>0&&Number.isSafeInteger(a.pixelHeight)&&Number(a.pixelHeight)>0&&Number(a.pixelWidth)*Number(a.pixelHeight)<=4_010_000;}).length===1;
}
export function newGeoDraft():GeoDraft{return {crsId:"",definition:"",axisOrder:"easting_northing",anchors:Array.from({length:3},(_,index)=>({id:`anchor-${index+1}`,drawingX:"",drawingY:"",targetX:"",targetY:""}))};}
function coordinate(value:string):number{if(typeof value!=="string"||!value.trim()||value.length>64||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/iu.test(value.trim()))return fail();const number=Number(value);return finite(number)?number:fail();}
export function geoRequest(origin:GeoOrigin,draft:GeoDraft){
  const binding=parseOrigin(origin);if(!draft.crsId.trim()||draft.crsId.length>120||!draft.definition.trim()||draft.definition.length>2048||!["easting_northing","longitude_latitude"].includes(draft.axisOrder)||draft.anchors.length<3||draft.anchors.length>12)fail();
  const registration:GeoRegistration={schemaVersion:1,source:binding.source,crs:{id:draft.crsId.trim(),axisOrder:draft.axisOrder,proj4Definition:draft.definition.trim()},anchors:draft.anchors.map(a=>({drawing:[coordinate(a.drawingX),coordinate(a.drawingY)],target:[coordinate(a.targetX),coordinate(a.targetY)]}))};
  if(new TextEncoder().encode(JSON.stringify(registration)).byteLength>12*1024)fail();
  return {resultId:binding.resultId,expectedResultSha256:binding.sha256,expectedSourceSha256:binding.source.sourceSha256,registration};
}
export function geoContextKey(origin:GeoOrigin,draft:GeoDraft):string{return canonical(geoRequest(origin,draft));}
function parseRegistration(value:unknown,origin:GeoOrigin):GeoRegistration{
  const r=record(value),crs=record(r.crs);exactKeys(r,["schemaVersion","source","crs","anchors"]);exactKeys(crs,["id","axisOrder","proj4Definition"]);
  if(r.schemaVersion!==1||canonical(source(r.source))!==canonical(origin.source)||typeof crs.id!=="string"||typeof crs.proj4Definition!=="string"||!["easting_northing","longitude_latitude"].includes(text(crs.axisOrder))||!Array.isArray(r.anchors))return fail();
  const draft:GeoDraft={crsId:crs.id,definition:crs.proj4Definition,axisOrder:crs.axisOrder as GeoDraft["axisOrder"],anchors:r.anchors.map((value,index)=>{const a=record(value);exactKeys(a,["drawing","target"]);if(!Array.isArray(a.drawing)||a.drawing.length!==2||!a.drawing.every(finite)||!Array.isArray(a.target)||a.target.length!==2||!a.target.every(finite))return fail();return{id:`anchor-${index+1}`,drawingX:String(a.drawing[0]),drawingY:String(a.drawing[1]),targetX:String(a.target[0]),targetY:String(a.target[1])};})};
  return geoRequest(origin,draft).registration;
}
export function geoDraftFromRegistration(registration:GeoRegistration):GeoDraft{return {crsId:registration.crs.id,definition:registration.crs.proj4Definition,axisOrder:registration.crs.axisOrder,anchors:registration.anchors.map((a,index)=>({id:`anchor-${index+1}`,drawingX:String(a.drawing[0]),drawingY:String(a.drawing[1]),targetX:String(a.target[0]),targetY:String(a.target[1])}))};}
export function readGeoReceipts(value:unknown):GeoReceipt[]{
  if(value===null||value===undefined)return[];const state=record(value);exactKeys(state,["kind","items"]);
  if(state.kind!=="cad-georeferences.v1"||!Array.isArray(state.items)||state.items.length>GEO_STATE_ITEMS||new TextEncoder().encode(JSON.stringify(state)).byteLength>GEO_STATE_BYTES)return fail();
  const items=state.items.map(value=>{const item=record(value);exactKeys(item,["origin","registration","resultId","resultSha256","savedAt"]);const origin=parseOrigin(item.origin);
    if(!validId(item.resultId)||!validSha(item.resultSha256)||typeof item.savedAt!=="string"||!/^\d{4}-\d{2}-\d{2}T/u.test(item.savedAt)||!Number.isFinite(Date.parse(item.savedAt)))return fail();return {origin,registration:parseRegistration(item.registration,origin),resultId:item.resultId,resultSha256:item.resultSha256,savedAt:item.savedAt};});
  if(new Set(items.map(item=>geoSourceKey(item.origin))).size!==items.length)return fail();return items;
}
export function geoReceiptsValue(items:GeoReceipt[]){return {kind:"cad-georeferences.v1",items:readGeoReceipts({kind:"cad-georeferences.v1",items})};}
export function retainGeoReceipt(items:GeoReceipt[],receipt:GeoReceipt){return geoReceiptsValue([receipt,...items.filter(old=>geoSourceKey(old.origin)!==geoSourceKey(receipt.origin))].slice(0,GEO_STATE_ITEMS));}
export function matchingGeoReceipt(items:GeoReceipt[],origin:GeoOrigin):GeoReceipt|null{return items.find(item=>geoSourceKey(item.origin)===geoSourceKey(origin))??null;}
export function readGeoResult(value:unknown,origin:GeoOrigin,registration:GeoRegistration):GeoRunResult{
  const wrapper=record(value),result=record(wrapper.result),s=record(result.source),original=record(result.origin),affine=record(result.affine),map=record(result.map);
  if(!validId(wrapper.resultId)||!validSha(wrapper.sha256)||result.ok!==true||result.kind!=="drawing_georeference"||result.schemaVersion!==1||result.status!=="manual_registration"||result.quantityEligible!==false||result.independentAccuracyVerified!==false||original.resultId!==origin.resultId||original.sha256!==origin.sha256||original.toolName!=="agent.inspect_drawing_document"
    ||s.sourceScope!=="project_file"||s.fileId!==origin.fileId||s.resourceId!==origin.resourceId||canonical(source({sourceSha256:s.sourceSha256,coordinateFrame:s.coordinateFrame}))!==canonical(origin.source)||canonical(parseRegistration(result.registration,origin))!==canonical(registration)
    ||!finite(affine.rmsResidual)||affine.rmsResidual<0||!finite(affine.maxResidual)||affine.maxResidual<affine.rmsResidual||typeof result.residualUnit!=="string"||!result.residualUnit||result.residualUnit.length>120||!Array.isArray(affine.anchorResiduals)||affine.anchorResiduals.length!==registration.anchors.length)return fail();
  const residuals=affine.anchorResiduals.map((value,index)=>{const r=record(value);if(r.index!==index||!finite(r.distance)||r.distance<0||!Array.isArray(r.delta)||r.delta.length!==2||!r.delta.every(finite))return fail();return {index,distance:r.distance,delta:[...r.delta] as [number,number]};});
  const footprint=record(map.footprint),features=records(footprint.features),geometry=record(features[0]?.geometry),properties=record(features[0]?.properties);
  const corners=Array.isArray(map.cornersWgs84)?map.cornersWgs84:[],reverse=[...corners].reverse(),rings=[canonical([[...corners,corners[0]]]),canonical([[...reverse,reverse[0]]])];
  if(map.coordinateSystem!=="wgs84-longitude-latitude"||map.independentAccuracyVerified!==false||!Array.isArray(map.cornersWgs84)||map.cornersWgs84.length!==4||map.cornersWgs84.some(p=>!Array.isArray(p)||p.length!==2||!p.every(finite)||Math.abs(p[0])>180||Math.abs(p[1])>85.0511287798066)
    ||footprint.type!=="FeatureCollection"||features.length!==1||geometry.type!=="Polygon"||properties.quantityEligible!==false||properties.kind!=="manually_registered_drawing"||!rings.includes(canonical(geometry.coordinates)))return fail();
  return {resultId:wrapper.resultId,resultSha256:wrapper.sha256,registration,rms:affine.rmsResidual,maximum:affine.maxResidual,unit:result.residualUnit,residuals,footprint};
}
