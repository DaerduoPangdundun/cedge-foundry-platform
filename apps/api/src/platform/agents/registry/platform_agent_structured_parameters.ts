import {Ajv,type ValidateFunction} from "ajv";
import type {PlatformAgentDraftRecord} from "#shared/agents";
import {PlatformAgentError} from "../models/platform_agent_model.js";

const record=(value:unknown):Record<string,unknown>|undefined=>value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
const fail=(id:string,detail:string):never=>{throw new PlatformAgentError(`InvalidStructuredParameter: '${id}' ${detail}.`,400);};
const unsafeKeys=new Set(["__proto__","constructor","prototype"]);

/** Decode explicitly declared read-only JSON parameters before any provider call. */
export function normalizeStructuredAgentParameters(
 draft:Pick<PlatformAgentDraftRecord,"variables"|"toolBindings">,
 variables:Record<string,unknown>|undefined
):Record<string,unknown>|undefined{
 let result=variables;
 const configured=new Set<string>();
 for(const binding of draft.toolBindings??[]){
  const source=binding.config?.structuredParameters;
  if(source===undefined)continue;
  const schemas=record(source);
  if(binding.toolName!=="agent.call_function"||typeof binding.config?.functionId!=="string"||!binding.config.functionId.trim()||!schemas||!Object.keys(schemas).length)fail("configuration","requires a bound Logic function and explicit object schemas");
  for(const [id,schema]of Object.entries(schemas!)){
   if(unsafeKeys.has(id)||configured.has(id))fail(id,"has an unsafe or ambiguous binding");
   configured.add(id);
   const definition=draft.variables.find(variable=>variable.variableId===id);
   if(definition?.kind!=="string"||definition.accessMode!=="READ_ONLY")fail(id,"must be a declared read-only string parameter");
   if(!record(schema)||record(schema)?.type!=="object")fail(id,"requires an object JSON schema");
   let validate:ValidateFunction;
   try{validate=new Ajv({allErrors:false,strict:false,strictNumbers:true,ownProperties:true}).compile(schema as object);}
   catch{fail(id,"has an invalid JSON schema");}
   if((validate! as ValidateFunction&{$async?:boolean}).$async)fail(id,"cannot use asynchronous validation");
   if(!variables||!Object.hasOwn(variables,id))continue;
   const raw=variables[id];
   if(typeof raw!=="string"&&hasUnsafeKeys(raw))fail(id,"must contain plain finite JSON values");
   let serialized:string|undefined;
   try{serialized=typeof raw==="string"?raw:JSON.stringify(raw);}
   catch{fail(id,"must contain serializable JSON");}
   if(typeof serialized!=="string"||Buffer.byteLength(serialized,"utf8")>65_536)fail(id,"must contain at most 65536 bytes of JSON");
   let decoded:unknown;
   try{decoded=JSON.parse(serialized!);}
   catch{fail(id,"must contain valid JSON");}
   if(!record(decoded)||hasUnsafeKeys(decoded))fail(id,"must contain an object without unsafe property names");
   if(!validate!(decoded))fail(id,"does not match its configured Logic input schema");
   result??={};
   if(result===variables)result={...variables};
   result[id]=decoded;
  }
 }
 return result;
}

function hasUnsafeKeys(value:unknown):boolean{
 const pending=[{value,depth:0}];let nodes=0;
 while(pending.length){
  const next=pending.pop()!;
  if(++nodes>10_000||next.depth>64)return true;
  if(typeof next.value==="number"&&!Number.isFinite(next.value)||["undefined","function","symbol","bigint"].includes(typeof next.value))return true;
  if(next.value!==null&&typeof next.value==="object"){
   if(!Array.isArray(next.value)&&![Object.prototype,null].includes(Object.getPrototypeOf(next.value)))return true;
   for(const [key,child]of Object.entries(next.value)){
   if(unsafeKeys.has(key))return true;
   pending.push({value:child,depth:next.depth+1});
   }
  }
 }
 return false;
}
