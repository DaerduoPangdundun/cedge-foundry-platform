import type {PlatformAgentToolBinding} from "#shared/agents";

type ToolEvidence={name?:string;ok?:boolean;resultPreview?:unknown};
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const scalar=(value:unknown)=>value===null||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value);

/** Read exact scalar evidence from raw or production-broker Logic previews. */
export function logicScalarEvidence(value:unknown):Record<string,unknown>{
 const result=record(value),preview=record(result.preview),run=record(preview.run),direct=record(run.outputs);
 if(Object.keys(direct).length)return Object.fromEntries(Object.entries(direct).filter(([,value])=>scalar(value)));
 const visible=record(preview.outputValues);
 if(Object.keys(visible).length)return Object.fromEntries(Object.entries(visible).filter(([,value])=>scalar(value)));
 const values:Record<string,unknown>={};
 for(const [key,value]of Object.entries(record(preview.outputs))){
  const wrapped=record(value);
  if(wrapped.truncated===true)continue;
  if(scalar(wrapped.preview)&&(wrapped.kind==='null'&&wrapped.preview===null||typeof wrapped.preview===wrapped.kind))values[key]=wrapped.preview;
 }
 return values;
}

/** Trusted bindings, rather than model-generated numbers, define structured facts. */
export function validateBoundLogicScalars(output:Record<string,unknown>,calls:ToolEvidence[],bindings:PlatformAgentToolBinding[]):string[]{
 const errors:string[]=[];
 for(const binding of bindings){
  if(binding.toolName!=='agent.call_function')continue;
  const config=record(binding.config),mapping=record(config.scalarOutputBindings);
  if(!Object.keys(mapping).length||typeof config.functionId!=='string')continue;
  const call=[...calls].reverse().find(call=>call.name==='agent.call_function'&&call.ok!==false&&record(call.resultPreview).functionId===config.functionId);
  const values=call?logicScalarEvidence(call.resultPreview):{};
  for(const [field,entry]of Object.entries(mapping)){
   const conditional=record(entry),key=typeof entry==='string'?entry:conditional.outputKey;
   const whenNoTool=conditional.whenNoTool;
   if(typeof key!=='string'||!key.trim()||typeof entry!=='string'&&(
    Object.keys(conditional).some(key=>key!=='outputKey'&&key!=='whenNoTool')||
    !Array.isArray(whenNoTool)||!whenNoTool.length||!whenNoTool.every(scalar)
   )){
    errors.push(`Field '${field}' has an invalid bound Logic scalar mapping.`);
    continue;
   }
   if(!call&&typeof entry!=='string'){
    if(!(whenNoTool as unknown[]).some(value=>value===output[field]))errors.push(`Field '${field}' must use an allowed value when no bound Logic result is available.`);
    continue;
   }
   if(call&&!Object.hasOwn(values,key))errors.push(`Field '${field}' has no complete bound Logic scalar evidence.`);
   else if(output[field]!== (call?values[key]:null))errors.push(`Field '${field}' must match the bound Logic scalar '${key}' exactly, including null for unavailable evidence.`);
  }
 }
 return errors;
}
