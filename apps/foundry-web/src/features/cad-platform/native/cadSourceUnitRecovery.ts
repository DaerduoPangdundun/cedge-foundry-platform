import {apiGet} from '../../../shared/api';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
export type SourceUnitRequest={expectedCatalogSha256:string;expectedUnitPolicySha256:string;expectedEngineRevision:string;fileId:string;sourceSha256:string;expectedUpdatedAt:string;unitsCode:number;reason:string;idempotencyKey:string};
export type UnitRecoveryRecord={version:1;subjectSha256:string;projectId:string;resourceId:string;fileId:string;sourceSha256:string;request:SourceUnitRequest};
const prefix='cedge.cad.source-units.pending.v1:';
const record=(x:unknown):Record<string,unknown>=>{if(!x||typeof x!=='object'||Array.isArray(x))throw Error('Invalid unit recovery record');return x as Record<string,unknown>;};
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(key=>Object.hasOwn(x,key));
const nonempty=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=512;
const sha=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const digest=async(value:unknown)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))),byte=>byte.toString(16).padStart(2,'0')).join('');
/** This hash scopes local recovery data; it grants no authority. Server credentials/CAS still decide every status read. */
export async function currentUnitRecoverySubject(signal?:AbortSignal){
 signal?.throwIfAborted();const auth=record(await apiGet('/api/auth/session',{signal}));signal?.throwIfAborted();
 const session=record(auth.session),user=record(auth.user);
 if(auth.ok!==true||auth.authenticated!==true||!nonempty(session.sessionId)||!nonempty(session.userId)||session.userId!==user.userId||!nonempty(session.issuedAt)||!nonempty(session.credentialSource)||typeof session.expiresAt!=='string'||!Number.isFinite(Date.parse(session.expiresAt))||Date.parse(session.expiresAt)<=Date.now()||session.revokedAt!==undefined)throw Error('Original authenticated session is unavailable for unit recovery');
 const subject=await digest([session.sessionId,session.userId,session.issuedAt,session.credentialSource,session.organizationId??'',session.spaceId??'']);signal?.throwIfAborted();return subject;
}
/** Per-tab, write-ahead request journal. No token, session id, credential reference or server admission is stored. */
export function createSourceUnitRecovery(projectId:string,file:CadProjectDrawing,providedStorage?:Storage){
 const selected=structuredClone(file);
 const storage=()=>{try{const value=providedStorage??globalThis.sessionStorage;if(!value)throw Error();return value;}catch{throw Error('Browser unit recovery storage is unavailable');}};
 const useStorage=<T>(action:(value:Storage)=>T)=>{try{return action(storage());}catch{throw Error('Browser unit recovery storage is unavailable');}};
 async function key(subject:string){if(!sha(subject))throw Error('Invalid unit recovery subject');return prefix+await digest([subject,projectId,selected.resourceId,selected.fileId,selected.sha256]);}
 function validate(raw:unknown,subject:string):UnitRecoveryRecord{
  const value=record(raw),request=record(value.request);
  const requestKeys=['expectedCatalogSha256','expectedUnitPolicySha256','expectedEngineRevision','fileId','sourceSha256','expectedUpdatedAt','unitsCode','reason','idempotencyKey'];
  if(!exact(value,['version','subjectSha256','projectId','resourceId','fileId','sourceSha256','request'])||value.version!==1||value.subjectSha256!==subject||value.projectId!==projectId||value.resourceId!==selected.resourceId||value.fileId!==selected.fileId||value.sourceSha256!==selected.sha256||!exact(request,requestKeys)||request.fileId!==selected.fileId||request.sourceSha256!==selected.sha256||!['expectedCatalogSha256','expectedUnitPolicySha256','expectedEngineRevision'].every(name=>sha(request[name]))||typeof request.expectedUpdatedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(request.expectedUpdatedAt)||new Date(request.expectedUpdatedAt).toISOString()!==request.expectedUpdatedAt||typeof request.unitsCode!=='number'||!Number.isInteger(request.unitsCode)||request.unitsCode<1||request.unitsCode>24||typeof request.reason!=='string'||!request.reason.trim()||request.reason!==request.reason.trim()||request.reason.length>2000||typeof request.idempotencyKey!=='string'||!/^cad-units-[a-zA-Z0-9-]{1,100}$/.test(request.idempotencyKey))throw Error('Unit recovery request scope or contract changed');
  return structuredClone(value) as UnitRecoveryRecord;
 }
 function readAt(name:string,subject:string){const raw=useStorage(value=>value.getItem(name));if(raw===null)return undefined;if(new TextEncoder().encode(raw).byteLength>16384)throw Error('Unit recovery record exceeds its budget');return validate(JSON.parse(raw),subject);}
 return {
  async load(subject:string){return readAt(await key(subject),subject);},
  async reserve(subject:string,request:SourceUnitRequest){
   const name=await key(subject),existing=readAt(name,subject);if(existing)return {record:existing,created:false};
   const value=validate({version:1,subjectSha256:subject,projectId,resourceId:selected.resourceId,fileId:selected.fileId,sourceSha256:selected.sha256,request:structuredClone(request)},subject),serialized=JSON.stringify(value);
   if(new TextEncoder().encode(serialized).byteLength>16384)throw Error('Unit recovery record exceeds its budget');
   useStorage(value=>{if(value.length>4096)throw Error();let count=0;for(let i=0;i<value.length;i++)if(value.key(i)?.startsWith(prefix))count++;if(count>=64)throw Error();value.setItem(name,serialized);if(value.getItem(name)!==serialized)throw Error();});return {record:value,created:true};
  },
  async clear(expected:UnitRecoveryRecord){const name=await key(expected.subjectSha256),current=readAt(name,expected.subjectSha256);if(!current)return;if(JSON.stringify(current)!==JSON.stringify(expected))throw Error('A different unit recovery request must not be removed');useStorage(value=>value.removeItem(name));}
 };
}
