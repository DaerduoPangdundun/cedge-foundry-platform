import {timingSafeEqual} from "node:crypto";
import type {PlatformFreeApplicationReadSelection} from "#shared/applications";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {FreeApplicationNativeScope} from "../native-consumer/free_application_native_consumer.js";
import {createFreeApplicationReadAuthority,applicationReadAction,applicationReadError,type FreeApplicationReadOptions} from "./free_application_read_authority.js";
import {readApplicationCanonical,applicationSourceAccess,hashApplicationRead as hash} from "./free_application_read_canonical.js";
export type FreeApplicationReadScope=FreeApplicationNativeScope;
type StableOperation=PlatformFreeApplicationReadSelection["operation"];
export interface FreeApplicationReadResult {kind:"application_read_result";applicationResourceId:string;applicationVersion:number;artifactSha256:string;alias:string;operation:StableOperation;sourceRevision:string;value:unknown;expiresAt:string;receipt:string}
const actionNames=["platform.sql.table.inspect.v1","platform.sql.table.preview.v1","platform.sql.query.v1"];
const object=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==="object"&&!Array.isArray(v));
export function createFreeApplicationReadConsumer(options:FreeApplicationReadOptions){
 const authority=createFreeApplicationReadAuthority(options);
 function businessSchema(binding:PlatformFreeApplicationReadSelection){
  const action=applicationReadAction(binding);
  return {type:"object",additionalProperties:false,properties:action==="query"?{sql:{type:"string",minLength:1,maxLength:100000},rowLimit:{type:"integer",minimum:1,maximum:binding.rowLimit??1000},timeoutMs:{type:"integer",minimum:100,maximum:binding.timeoutMs??30000}}:action==="preview"?{limit:{type:"integer",minimum:1,maximum:binding.rowLimit??25}}:{},required:action==="query"?["sql"]:[]};
 }
 function input(binding:PlatformFreeApplicationReadSelection,request:unknown,source:Awaited<ReturnType<typeof authority.source>>){
  if(!object(request))return applicationReadError("Read input must be an object.",422);
  const action=applicationReadAction(binding),allowed=action==="query"?["sql","rowLimit","timeoutMs"]:action==="preview"?["limit"]:[];
  if(Object.keys(request).some(key=>!allowed.includes(key)))return applicationReadError("Read input cannot replace published source pins.",422);
  const pins={datasetResourceId:binding.target.resourceId,revision:hash(source.snapshot.tables.map(item=>item.revision))};
  if(action==="query"){
   const rowLimit=request.rowLimit??binding.rowLimit??1000,timeoutMs=request.timeoutMs??binding.timeoutMs??30000;
   if(typeof request.sql!=="string"||!request.sql.trim()||request.sql.length>100000||!Number.isSafeInteger(rowLimit)||Number(rowLimit)<1||Number(rowLimit)>Math.min(binding.rowLimit??1000,1000)||!Number.isSafeInteger(timeoutMs)||Number(timeoutMs)<100||Number(timeoutMs)>Math.min(binding.timeoutMs??30000,30000))return applicationReadError("Invalid bounded SQL query.",422);
   return {...pins,sql:request.sql,rowLimit:Number(rowLimit),timeoutMs:Number(timeoutMs),allowAdditionalDatasets:false};
  }
  if(action==="preview"){const limit=request.limit??binding.rowLimit??25;if(!Number.isSafeInteger(limit)||Number(limit)<1||Number(limit)>Math.min(binding.rowLimit??25,25))return applicationReadError("Invalid bounded table preview.",422);return {...pins,tableId:binding.tableId!,limit:Number(limit)};}
  return {...pins,tableId:binding.tableId!};
 }
 function receiptData(selected:Awaited<ReturnType<typeof authority.selected>>,canonical:Awaited<ReturnType<typeof readApplicationCanonical>>,nativeInput:unknown,output:Omit<FreeApplicationReadResult,"receipt">){return {identity:selected.identity,bindingSha256:selected.binding.bindingSha256,canonicalReference:canonical.reference,principalFloor:canonical.floor,inputSha256:hash(nativeInput),output};}
 async function call(scope:FreeApplicationReadScope,request:{alias:string;input:Record<string,unknown>}):Promise<FreeApplicationReadResult>{
  scope.signal?.throwIfAborted();const canonical=await readApplicationCanonical(scope.access),selected=await authority.selected(canonical.access,scope,request.alias),args=input(selected.binding,request.input,selected.source),registry=options.operations();
  if(!registry)return applicationReadError("Operation registry is unavailable.",503);
  const identity=registry.resolveResultOriginIdentity(selected.binding.operation,selected.source.access,"application");
  const result=await registry.invoke(identity.apiName,args,selected.source.access,{surface:"application",expected:{version:identity.version,generation:identity.generation},signal:scope.signal});
  if(!result.ok)return applicationReadError("The native SQL read was refused.",409);
  const data=result.data as {sourceRevision?:unknown;value?:unknown};
  if(data.sourceRevision!==selected.source.snapshot.revision||!Object.hasOwn(data,"value"))return applicationReadError("The native SQL result is not the selected snapshot.",409);
  const after=await authority.selected(canonical.access,scope,request.alias);
  if(hash(after.binding)!==hash(selected.binding)||after.source.snapshot.revision!==selected.source.snapshot.revision)return applicationReadError("Application or SQL data changed during execution.",409);
  await canonical.revalidate();scope.signal?.throwIfAborted();
  const expiry=Math.min(Date.now()+10*60*1000,canonical.expiresAt?Date.parse(canonical.expiresAt):Infinity);
  if(!Number.isFinite(expiry)||expiry<=Date.now())return applicationReadError();
  const output:Omit<FreeApplicationReadResult,"receipt">={kind:"application_read_result",applicationResourceId:scope.applicationResourceId,applicationVersion:scope.version,artifactSha256:scope.artifactSha256,alias:request.alias,operation:selected.binding.operation,sourceRevision:String(data.sourceRevision),value:data.value,expiresAt:new Date(expiry).toISOString()};
  if(Buffer.byteLength(JSON.stringify({...output,receipt:"0".repeat(64)}))>384*1024)return applicationReadError("Application read exceeds its inline byte limit.",413);
  return {...output,receipt:authority.resultSeal(receiptData(selected,canonical,args,output))};
 }
 async function authorizeOutput(scope:FreeApplicationReadScope,request:{alias:string;input:Record<string,unknown>},value:unknown){
  if(!object(value)||typeof value.receipt!=="string"||!/^[a-f0-9]{64}$/u.test(value.receipt))return applicationReadError();
  const canonical=await readApplicationCanonical(scope.access),selected=await authority.selected(canonical.access,scope,request.alias),args=input(selected.binding,request.input,selected.source);
  const {receipt,...body}=value;
  if(body.kind!=="application_read_result"||body.applicationResourceId!==scope.applicationResourceId||body.applicationVersion!==scope.version||body.artifactSha256!==scope.artifactSha256||body.alias!==request.alias||hash(body.operation)!==hash(selected.binding.operation)||body.sourceRevision!==selected.source.snapshot.revision||typeof body.expiresAt!=="string"||!Number.isFinite(Date.parse(body.expiresAt))||Date.parse(body.expiresAt)<=Date.now())return applicationReadError("Stored application read is no longer current.",409);
  const expected=authority.resultSeal(receiptData(selected,canonical,args,body as Omit<FreeApplicationReadResult,"receipt">));
  if(!timingSafeEqual(Buffer.from(receipt),Buffer.from(expected)))return applicationReadError("Application read receipt differs from its actual producer.",409);
  await canonical.revalidate();scope.signal?.throwIfAborted();
 }
 async function catalog(access:PlatformObjectSetAccessRequest,query:{sourceResourceId:string}){
  const canonical=await readApplicationCanonical(access),projects=options.projects(),registry=options.operations();if(!projects||!registry)return applicationReadError("Read authoring services are unavailable.",503);
  await authority.prepareSelections(access,[]);
  const sourceAccess=applicationSourceAccess(canonical.access,{resourceId:query.sourceResourceId,resourceType:"dataset"});
  const entries=registry.list(sourceAccess,"application").filter(entry=>actionNames.includes(entry.identity.apiName)),items=[];
  for(const entry of entries){const {generation,...operation}=entry.identity;const base:PlatformFreeApplicationReadSelection={kind:"sql_read",alias:"discovery",operation,target:{kind:"project_resource",resourceId:query.sourceResourceId,resourceType:"dataset"}};
   const selected=await authority.source(canonical.access,base,true);
   items.push({kind:"sql_read",title:entry.definition.title,operation,target:base.target,tables:selected.snapshot.tables.map(t=>({tableId:t.table.id,name:t.table.name,columns:t.table.columns.map(({id,label,type})=>({id,label,type}))}))});
  }
  await authority.prepareSelections(access,[]);await canonical.revalidate();return {items};
 }
 async function publishedCatalog(scope:FreeApplicationReadScope){const current=await authority.publication(scope.access,scope),aliases=[];for(const item of current.publication.bridge.readOperationBindings??[]){await authority.selected(scope.access,scope,item.alias);const {seal,authoritySnapshot,bindingSha256,requestPins,...binding}=item;aliases.push({...binding,businessInputSchema:businessSchema(binding)});}return {applicationResourceId:scope.applicationResourceId,applicationVersion:scope.version,artifactSha256:scope.artifactSha256,aliases};}
 return {...authority,catalog,publishedCatalog,call,authorizeOutput,businessSchema,isReady:()=>Boolean(options.auth()&&options.projects()&&options.operations()&&options.sqlStudio()?.readSnapshot&&options.sqlStudio()?.queryReadOnly&&options.dataConnection())};
}
export type PlatformFreeApplicationReadConsumer=ReturnType<typeof createFreeApplicationReadConsumer>;
