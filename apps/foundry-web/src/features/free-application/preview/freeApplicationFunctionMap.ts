import type {PlatformApplicationLaunchResponse} from '#shared/applications';
import {apiGet} from '../../../shared/api';
import {freeApplicationReadonlyLogicCall} from '../runtime/freeApplicationReadonlyLogic';

export type FunctionMapText={'zh-CN':string;'en-US':string};
export type FunctionMapField={label:FunctionMapText;value:string|FunctionMapText};
export type FunctionMapFeature={id:string;label:FunctionMapText;details:FunctionMapField[];geometry:{type:'Point';coordinates:[number,number]}|{type:'LineString';coordinates:[number,number][]}};
export type FunctionMapPresentation={schema:'function-map-presentation/v1';coordinateSystem:'wgs84-longitude-latitude';dataClass:'synthetic';geometryRole:'schematic';title:FunctionMapText;boundary:FunctionMapText;summary:FunctionMapField[];features:FunctionMapFeature[]};
export type FreeApplicationFunctionMapPreview={kind:'function_map_presentation';projectId:string;title:string;resultId:string;resultSha256:string;inputVersion:string;locale:'zh-CN'|'en-US';presentation:FunctionMapPresentation;bounds:{west:number;south:number;east:number;north:number};footprintJson:string;selectedFeatureId?:string;revalidate(signal?:AbortSignal):Promise<void>;dispose():void};
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=(v:unknown,max=200):v is string=>typeof v==='string'&&v.length>0&&v.length<=max;
const seal=(v:unknown):v is string=>typeof v==='string'&&/^sha256:[a-f0-9]{64}$/.test(v);
const fail=():never=>{throw Error('The authorized Function map result is unavailable or changed.');};
const bilingual=(v:unknown)=>{const r=object(v);return exact(r,['zh-CN','en-US'])&&text(r['zh-CN'],2000)&&text(r['en-US'],2000);};
const field=(v:unknown)=>{const r=object(v);return exact(r,['label','value'])&&bilingual(r.label)&&(typeof r.value==='string'&&r.value.length<=2000||bilingual(r.value));};
export function parseFunctionMapPresentation(value:unknown):FunctionMapPresentation{
 const r=object(value);
 if(!exact(r,['schema','coordinateSystem','dataClass','geometryRole','title','boundary','summary','features'])||r.schema!=='function-map-presentation/v1'||r.coordinateSystem!=='wgs84-longitude-latitude'||r.dataClass!=='synthetic'||r.geometryRole!=='schematic'||!bilingual(r.title)||!bilingual(r.boundary)||!Array.isArray(r.summary)||r.summary.length>12||!r.summary.every(field)||!Array.isArray(r.features)||!r.features.length||r.features.length>200||new TextEncoder().encode(JSON.stringify(r)).length>256*1024)return fail();
 const ids=new Set<string>();let coordinates=0;
 const point=(v:unknown)=>Array.isArray(v)&&v.length===2&&v.every(n=>typeof n==='number'&&Number.isFinite(n))&&Math.abs(v[0])<=180&&Math.abs(v[1])<=85;
 for(const entry of r.features){const f=object(entry),g=object(f.geometry);
  if(!exact(f,['id','label','details','geometry'])||!text(f.id)||ids.has(f.id)||!bilingual(f.label)||!Array.isArray(f.details)||f.details.length>12||!f.details.every(field)||!exact(g,['type','coordinates']))return fail();ids.add(f.id);
  if(g.type==='Point'){if(!point(g.coordinates))return fail();coordinates++;}
  else if(g.type==='LineString'){if(!Array.isArray(g.coordinates)||g.coordinates.length<2||g.coordinates.length>64||!g.coordinates.every(point))return fail();coordinates+=g.coordinates.length;}
  else return fail();
 }
 if(coordinates>2000)return fail();return r as unknown as FunctionMapPresentation;
}
const canonical=(value:unknown):string=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a<b?-1:a>b?1:0)):item);
async function digest(value:unknown){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(value)));return 'sha256:'+Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');}

type FunctionMapReference={key:string;runId:string;expectedInputVersion:string;expectedResultVersion:string;locale:'zh-CN'|'en-US';selectedFeatureId?:string;viewport?:unknown};
export function functionMapPreviewReference(launch:PlatformApplicationLaunchResponse,value:unknown){
 const r=object(value);
 if(Object.keys(r).some(k=>!['key','runId','expectedInputVersion','expectedResultVersion','selectedFeatureId','locale','viewport'].includes(k))||!text(r.key)||typeof r.runId!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(r.runId)||!seal(r.expectedInputVersion)||!seal(r.expectedResultVersion)||!['zh-CN','en-US'].includes(String(r.locale))||r.selectedFeatureId!==undefined&&!text(r.selectedFeatureId))return fail();
 const configs=launch.bridge.publicConfiguration?.functionMaps;
 if(!Array.isArray(configs)||configs.length>8)return fail();
 const ids=new Set<string>();for(const raw of configs){const c=object(raw);if(!exact(c,['key','functionKey','outputKey'])||!text(c.key)||ids.has(c.key)||!text(c.functionKey)||!text(c.outputKey))return fail();ids.add(c.key);}
 const config=object(configs.find(c=>object(c).key===r.key));if(!config.key)return fail();
 const binding=freeApplicationReadonlyLogicCall(launch,{key:config.functionKey,input:{}}),params=new URLSearchParams({projectId:launch.binding.projectId,resourceId:binding.binding.resourceId,resourceType:"runtime-logic"});
 return {r:r as unknown as FunctionMapReference,config,binding,params};
}
export async function loadFunctionMapPreview(launch:PlatformApplicationLaunchResponse,value:unknown,signal?:AbortSignal,readRun?:(runId:string,signal?:AbortSignal)=>Promise<{run:Record<string,unknown>}>):Promise<FreeApplicationFunctionMapPreview>{
 const {r,config,binding,params}=functionMapPreviewReference(launch,value);
 if(!readRun)throw new Error("Recompute this calculation to restore its application provenance.");
 const verify=async(checkSignal?:AbortSignal)=>{
  const [current,identity,reply]=await Promise.all([apiGet<PlatformApplicationLaunchResponse>(`/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/launch?${new URLSearchParams({projectId:launch.binding.projectId})}`,{retry:false,dedupe:false,signal:checkSignal}),apiGet<{user:{userId:string}}>('/api/auth/session',{retry:false,dedupe:false,signal:checkSignal}),readRun(r.runId,checkSignal)]);
  if(current.binding.projectId!==launch.binding.projectId||current.binding.resourceId!==launch.binding.resourceId||current.binding.applicationVersion!==launch.binding.applicationVersion||current.artifact.sha256!==launch.artifact.sha256)return fail();
  const run=reply.run,envelope=object(object(run.outputs)[String(config.outputKey)]);
  if(run.runId!==r.runId||run.actor!==identity.user.userId||run.projectId!==launch.binding.projectId||run.resourceId!==params.get('resourceId')||run.functionId!==binding.binding.functionId||run.functionVersion!==binding.binding.version||run.mode!=='read_only'||run.status!=='completed'||envelope.dataClass!=='synthetic'||envelope.canExecute!==false||envelope.inputVersion!==r.expectedInputVersion||envelope.resultVersion!==r.expectedResultVersion)return fail();
  const presentation=parseFunctionMapPresentation(envelope.mapPresentation);
  if(await digest({result:envelope.result,mapPresentation:presentation})!==envelope.resultVersion)return fail();
  return presentation;
 };
 const presentation=await verify(signal),locale=r.locale as 'zh-CN'|'en-US';
 if(r.selectedFeatureId!==undefined&&!presentation.features.some(f=>f.id===r.selectedFeatureId))return fail();
 const points=presentation.features.flatMap(f=>f.geometry.type==='Point'?[f.geometry.coordinates]:f.geometry.coordinates),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
 const west=Math.min(...xs),east=Math.max(...xs),south=Math.min(...ys),north=Math.max(...ys);if(east-west>=180)return fail();
 const bounds={west:Math.max(-180,west-.2),east:Math.min(180,east+.2),south:Math.max(-85,south-.2),north:Math.min(85,north+.2)};
 let disposed=false;
 return {kind:'function_map_presentation',projectId:launch.binding.projectId,title:presentation.title[locale],resultId:r.runId,resultSha256:r.expectedResultVersion.slice(7),inputVersion:r.expectedInputVersion,locale,presentation,bounds,footprintJson:JSON.stringify({type:'FeatureCollection',features:presentation.features.map(f=>({type:'Feature',id:f.id,geometry:f.geometry,properties:{}}))}),...(typeof r.selectedFeatureId==='string'?{selectedFeatureId:r.selectedFeatureId}:{}),revalidate:async checkSignal=>{if(disposed)return fail();await verify(checkSignal);},dispose:()=>{disposed=true;}};
}
