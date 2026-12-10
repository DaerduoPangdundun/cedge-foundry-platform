import {randomUUID} from "node:crypto";
import type {CadCameraPath} from "#shared/cad-camera-path";
import {cadFaceLayout,cadModelComponentLimit,type CadFaceLayout} from "#shared/cad-model-preview";
import {envValue,PLATFORM_PUBLIC_ORIGIN_ENV_FLAG} from "../../../core/runtime/runtime_env.js";
import {PlatformOperationError} from "../../operations/platform_operation_registry.js";
import {cadDigest} from "../cad_source.js";
import {cadModelingPreviewSchema,type CadModelingPreviewRequest} from "./cad_modeling_contract.js";

export const CAD_MODELING_LIVE_LIMITS={sessions:8,ttlMs:10*60*1000,snapshotBytes:32*1024*1024,events:100} as const;
export type CadModelingLiveStatus="waiting"|"validating"|"building"|"ready"|"failed";
export interface CadModelingLiveScope {actor:string;organizationId:string;spaceId:string;projectId:string;resourceId?:string;resourceType?:string}
export interface CadModelingLivePublisher extends CadModelingLiveScope {credential:string}
export interface CadModelingLiveLink {liveSessionId:string;viewerPath:string;viewerUrl?:string}
interface LiveMesh {id:string;vertices:number[][];triangles:number[][];faceLayout?:CadFaceLayout}
export interface CadModelingLiveProjection {parameters:CadModelingPreviewRequest;geometry:{valid:true;solidCount:number;volumeM3:number;boundsMetres:number[]};parts:LiveMesh[];
  componentMeshes:LiveMesh[];backend:{name:"occt";version:"8.0.1";geometryUnits:"mm"};version:"2";modelDigest:string;engineeringValidated:false}
interface LiveEvent {sequence:number;status:CadModelingLiveStatus;at:string;message?:string}
interface LiveSnapshot {model:CadModelingLiveProjection;sha256:string;bytes:number;modelId:string;sequence:number;expires:number;assertOriginal():Promise<void>}
interface LiveEntry {scope:CadModelingLiveScope;credential:string;link:CadModelingLiveLink;title:string;expires:number;sequence:number;status:CadModelingLiveStatus;
  events:LiveEvent[];assertOriginal():Promise<void>;snapshot?:LiveSnapshot;publisher?:symbol;abortPublisher?:()=>void;cameraPath?:CadCameraPath}
const stores=new WeakMap<object,ReturnType<typeof createCadModelingLiveStore>>();
const denied=(status=404,message="The CAD live session is unavailable."):never=>{throw new PlatformOperationError("cad_modeling_live_unavailable",message,status);};
const sameScope=(left:CadModelingLiveScope,right:CadModelingLiveScope)=>["actor","organizationId","spaceId","projectId","resourceId","resourceType"]
  .every(key=>left[key as keyof CadModelingLiveScope]===right[key as keyof CadModelingLiveScope]);
const scopeCopy=(scope:CadModelingLiveScope):CadModelingLiveScope=>({actor:scope.actor,organizationId:scope.organizationId,spaceId:scope.spaceId,projectId:scope.projectId,
  ...(scope.resourceId?{resourceId:scope.resourceId}:{}),...(scope.resourceType?{resourceType:scope.resourceType}:{})});
function viewerLink(id:string,projectId:string):CadModelingLiveLink{
  const query=new URLSearchParams({section:"cad",projectId,modelingSessionId:id}),viewerPath=`/foundry/?${query.toString()}`;
  const configured=envValue(PLATFORM_PUBLIC_ORIGIN_ENV_FLAG);let viewerUrl:string|undefined;
  if(configured)try{const url=new URL(configured);if(!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname==="/"
    &&(url.protocol==="https:"||url.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(url.hostname)))viewerUrl=new URL(viewerPath,url.origin).href;}catch{}
  return {liveSessionId:id,viewerPath,...(viewerUrl?{viewerUrl}:{})};
}
const record=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==="object"&&!Array.isArray(value));
const finite=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value);
/** Whitelist public display fields; exchange files, source registrations and executable paths never enter the viewer. */
export function cadModelingLiveProjection(model:Readonly<Record<string,unknown>>):CadModelingLiveProjection{
  const parsed=cadModelingPreviewSchema.safeParse(model.parameters),geometry=model.geometry;
  if(!parsed.success||!record(geometry)||geometry.valid!==true||!Number.isSafeInteger(geometry.solidCount)||Number(geometry.solidCount)<1
    ||!finite(geometry.volumeM3)||geometry.volumeM3<=0||!Array.isArray(geometry.boundsMetres)||geometry.boundsMetres.length!==6||!geometry.boundsMetres.every(finite)
    ||!record(model.backend)||model.backend.name!=="occt"||model.backend.version!=="8.0.1"||model.version!=="2"||model.engineeringValidated!==false)
    return denied(502,"The verified CAD model has no valid public display projection.");
  const meshes=(value:unknown):LiveMesh[]=>{
    if(!Array.isArray(value)||!value.length||value.length>cadModelComponentLimit(parsed.data.composition))return denied(502,"The CAD display mesh is invalid.");
    return value.map(mesh=>{
      if(!record(mesh)||typeof mesh.id!=="string"||!/^[A-Za-z0-9_-]{1,128}$/u.test(mesh.id)||!Array.isArray(mesh.vertices)||mesh.vertices.length<3||!Array.isArray(mesh.triangles)||!mesh.triangles.length)
        return denied(502,"The CAD display mesh is invalid.");
      const vertices=mesh.vertices,triangles=mesh.triangles;
      if(!vertices.every(point=>Array.isArray(point)&&point.length===3&&point.every(finite))
        ||!triangles.every(triangle=>Array.isArray(triangle)&&triangle.length===3&&triangle.every(index=>Number.isSafeInteger(index)&&index>=0&&index<vertices.length)))
        return denied(502,"The CAD display mesh is invalid.");
      const {faceLayout}=mesh;
      if(faceLayout!==undefined&&!cadFaceLayout(faceLayout,triangles.length))return denied(502,"The CAD face layout is invalid.");
      return {id:mesh.id,vertices:structuredClone(vertices) as number[][],triangles:structuredClone(triangles) as number[][],
        ...(faceLayout?{faceLayout:structuredClone(faceLayout)}:{})};
    });
  };
  const projection={parameters:parsed.data,geometry:{valid:true as const,solidCount:Number(geometry.solidCount),volumeM3:geometry.volumeM3,boundsMetres:[...geometry.boundsMetres] as number[]},
    parts:meshes(model.parts),componentMeshes:meshes(model.componentMeshes),backend:{name:"occt" as const,version:"8.0.1" as const,geometryUnits:"mm" as const},version:"2" as const,engineeringValidated:false as const};
  return {...projection,modelDigest:cadDigest(projection)};
}

export function cadModelingLiveStore(ownerKey:object){let store=stores.get(ownerKey);if(!store){store=createCadModelingLiveStore();stores.set(ownerKey,store);}return store;}
/** Domain events alongside synchronous CAD calls. This owns neither background work nor a task queue. */
export function createCadModelingLiveStore(options:{now?:()=>number;limits?:Partial<Record<keyof typeof CAD_MODELING_LIVE_LIMITS,number>>}={}){
  const now=options.now??Date.now,limits={...CAD_MODELING_LIVE_LIMITS,...options.limits},sessions=new Map<string,LiveEntry>();
  const opening=new Map<string,{entry:LiveEntry;scope:object}>(),expired=new Map<string,CadModelingLiveScope>();let bytes=0,stagedBytes=0;
  const at=()=>new Date(now()).toISOString();
  function expire(){for(const [id,entry]of sessions)if(entry.expires<=now()){
    entry.abortPublisher?.();sessions.delete(id);bytes-=entry.snapshot?.bytes??0;expired.set(id,entry.scope);
  }for(const [id,value]of opening)if(value.entry.expires<=now()){opening.delete(id);expired.set(id,value.entry.scope);}
    while(expired.size>32)expired.delete(expired.keys().next().value!);
  }
  function find(id:string,viewer:CadModelingLiveScope){
    expire();const entry=sessions.get(id),scope=entry?.scope??expired.get(id);
    if(!scope||!sameScope(scope,viewer))return denied();if(!entry)return denied(410,"The CAD live session expired.");return entry;
  }
  async function authorize(entry:LiveEntry,includeModel=true){const snapshot=includeModel?entry.snapshot:undefined;await entry.assertOriginal();await snapshot?.assertOriginal();
    if(sessions.get(entry.link.liveSessionId)!==entry||entry.expires<=now()||snapshot&&snapshot.expires<=now())return denied(410,"The CAD live session or its current model expired.");}
  function event(entry:LiveEntry,status:CadModelingLiveStatus,message:string){entry.status=status;entry.sequence++;entry.events.push({sequence:entry.sequence,status,at:at(),message});
    while(entry.events.length>limits.events)entry.events.shift();}
  function session(entry:LiveEntry){return {...entry.link,projectId:entry.scope.projectId,...(entry.scope.resourceId?{resourceId:entry.scope.resourceId,resourceType:entry.scope.resourceType}:{}),
    title:entry.title,status:entry.status,sequence:entry.sequence,expiresAt:new Date(Math.min(entry.expires,entry.snapshot?.expires??Infinity)).toISOString(),oldestSequence:entry.events[0]?.sequence??entry.sequence,
    ...(entry.cameraPath?{cameraPath:structuredClone(entry.cameraPath)}:{}),
    ...(entry.snapshot?{modelId:entry.snapshot.modelId,modelDigest:entry.snapshot.model.modelDigest,modelSequence:entry.snapshot.sequence}:{})};}
  return {
    stageOpen(input:{scope:CadModelingLiveScope;credential:string;credentialExpiresAt?:string;title?:string;cameraPath?:CadCameraPath;assertOriginal():Promise<void>},opaqueScope:object){
      expire();if(sessions.size+opening.size>=limits.sessions)return denied(429,"All bounded CAD live sessions are in use; wait for one to expire.");
      const expiry=Math.min(now()+limits.ttlMs,input.credentialExpiresAt?Date.parse(input.credentialExpiresAt):Infinity);
      if(!Number.isFinite(expiry)||expiry<=now())return denied(403,"The original CAD live credential expired.");
      const id=randomUUID(),entry:LiveEntry={scope:scopeCopy(input.scope),credential:input.credential,link:viewerLink(id,input.scope.projectId),title:input.title??"CAD modeling live view",
        expires:expiry,sequence:1,status:"waiting",events:[{sequence:1,status:"waiting",at:at(),message:"Waiting for an explicit modeling request."}],assertOriginal:input.assertOriginal,
        ...(input.cameraPath?{cameraPath:structuredClone(input.cameraPath)}:{})};
      opening.set(id,{entry,scope:opaqueScope});let committed=false;
      const receipt={kind:"cad_modeling_live_receipt",...session(entry)};
      return {receipt,abort:()=>{if(!committed)opening.delete(id);},commit:()=>{
        if(committed)return;if(opening.get(id)?.entry!==entry||entry.expires<=now())return denied(410,"The prepared CAD live session expired.");
        sessions.set(id,entry);opening.delete(id);committed=true;
      }};
    },
    async authorizeOpen(value:Readonly<Record<string,unknown>>,publisher:CadModelingLivePublisher,opaqueScope?:object){
      const id=String(value.liveSessionId),pending=opening.get(id),entry=pending?.entry??sessions.get(id);
      if(!entry||pending&&pending.scope!==opaqueScope||!sameScope(entry.scope,publisher)||entry.credential!==publisher.credential)return denied();
      await entry.assertOriginal();if(entry.expires<=now())return denied(410,"The CAD live session expired.");
      if(pending?opening.get(id)!==pending:sessions.get(id)!==entry)return denied();
      if(cadDigest({kind:"cad_modeling_live_receipt",...session(entry)})!==cadDigest(value))return denied(409,"The CAD live receipt changed.");
    },
    getScope(id:string):CadModelingLiveScope{expire();const entry=sessions.get(id),scope=entry?.scope??expired.get(id);if(!scope)return denied();return scopeCopy(scope);},
    async read(id:string,viewer:CadModelingLiveScope,afterSequence=0,includeModel=true){
      const entry=find(id,viewer);if(!Number.isSafeInteger(afterSequence)||afterSequence<0||afterSequence>entry.sequence)return denied(400,"Invalid live event sequence.");
      await authorize(entry);
      const current=session(entry),events=entry.events.filter(item=>item.sequence>afterSequence).map(item=>({...item})),snapshot=entry.snapshot;
      await authorize(entry);
      return {session:current,events,...(snapshot?{modelSha256:snapshot.sha256,...(includeModel&&snapshot.sequence>afterSequence?{model:structuredClone(snapshot.model)}:{})}:{})};
    },
    async begin(id:string,publisher:CadModelingLivePublisher){
      const entry=find(id,publisher);if(entry.credential!==publisher.credential)return denied();await authorize(entry);
      if(entry.publisher)return denied(409,"A modeling request is already using this live session.");
      const token=Symbol("live-model-publisher");entry.publisher=token;let phase:"validating"|"building"|"staged"|"done"="validating",reservation=0;
      event(entry,"validating","Validating the explicit model request and original source authority.");
      // The computation owns its current source/parent lease, and stage owns
      // the new model lease. Re-reading the preceding display model here
      // duplicates those checks at every worker boundary. Browser reads still
      // validate the exact displayed model before and after delivery.
      const assertCurrent=async()=>{if(entry.publisher!==token||phase==="done")return denied(409,"The live publisher is no longer current.");await authorize(entry,false);};
      const abort=()=>{if(phase!=="done"){stagedBytes-=reservation;reservation=0;phase="done";if(entry.publisher===token){entry.publisher=undefined;
        entry.abortPublisher=undefined;if(sessions.get(id)===entry)event(entry,"failed","The modeling attempt did not complete. The previous verified snapshot is retained.");}}};
      entry.abortPublisher=abort;
      return {link:{...entry.link},expiresAt:new Date(entry.expires).toISOString(),assertCurrent,abort,
        async building(){await assertCurrent();if(phase!=="validating")return denied(409,"The live modeling boundary was already entered.");phase="building";
          event(entry,"building","Dispatching the request to the independent CAD modeling worker.");},
        async stage(model:Readonly<Record<string,unknown>>,modelId:string,authorization?:{assertOriginal():Promise<void>;expiresAt?:string}){
          await assertCurrent();if(phase!=="building")return denied(409,"The live snapshot has no current worker result.");
          await authorization?.assertOriginal();
          const projection=cadModelingLiveProjection(model),size=Buffer.byteLength(JSON.stringify(projection));
          if(size>limits.snapshotBytes)return denied(413,"The live CAD snapshot exceeds its byte budget.");
          if(bytes+stagedBytes+size>limits.snapshotBytes)return denied(429,"The bounded live CAD snapshot store is full.");
          const expires=Math.min(entry.expires,authorization?.expiresAt?Date.parse(authorization.expiresAt):Infinity);
          if(!Number.isFinite(expires)||expires<=now())return denied(410,"The verified live model expired before publication.");
          reservation=size;stagedBytes+=size;phase="staged";const snapshot={model:projection,sha256:cadDigest(projection),bytes:size,modelId,expires,assertOriginal:authorization?.assertOriginal??entry.assertOriginal};let committed=false;
          const prepareCommit=()=>{
            if(committed)return ()=>{};
            if(phase!=="staged"||entry.publisher!==token||sessions.get(id)!==entry||entry.expires<=now()||expires<=now())return denied(410,"The live modeling session expired before final publication.");
            return ()=>{if(committed)return;bytes-=entry.snapshot?.bytes??0;stagedBytes-=reservation;reservation=0;
              entry.expires=Math.min(entry.expires,expires);event(entry,"ready","The new CAD model and STEP read-back passed final authorization.");entry.snapshot={...snapshot,sequence:entry.sequence};bytes+=size;
              entry.publisher=undefined;entry.abortPublisher=undefined;phase="done";committed=true;};
          };
          const assertPrepared=async()=>{await assertCurrent();await snapshot.assertOriginal();if(expires<=now())return denied(410,"The verified live model expired before publication.");};
          return {assertCurrent:assertPrepared,abort,prepareCommit,commit:()=>prepareCommit()()};
        }
      };
    }
  };
}
