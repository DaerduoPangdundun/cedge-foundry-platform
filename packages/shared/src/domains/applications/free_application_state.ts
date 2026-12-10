/** Small application-authored preferences and sealed receipt references; never an asset store. */
export type FreeApplicationJsonValue = null | boolean | number | string | FreeApplicationJsonValue[] | {[key: string]: FreeApplicationJsonValue};
export interface FreeApplicationStateScope {organizationId:string;spaceId:string;projectId:string;applicationResourceId:string;actor:string}
export interface FreeApplicationStateEntry {key:string;revision:number;updatedAt:string|null;value:FreeApplicationJsonValue}
export interface FreeApplicationSaveStateRequest {key:string;expectedRevision:number;value:FreeApplicationJsonValue}
export const FREE_APPLICATION_STATE_LIMITS={keys:24,valueBytes:48*1024,scopeBytes:80*1024,depth:16,nodes:8192} as const;
export function assertFreeApplicationStateKey(value:unknown):asserts value is string {
  if(typeof value!=="string"||! /^[a-zA-Z][a-zA-Z0-9._-]{0,79}$/u.test(value)||["__proto__","constructor","prototype"].includes(value))throw new Error("Invalid application state key.");
}
/** JSON is deliberately strict so transport/canonicalization cannot change a saved value. */
export function assertFreeApplicationStateValue(value:unknown):asserts value is FreeApplicationJsonValue {
  let nodes=0;const seen=new Set<object>();
  const fail=():never=>{throw new Error("Invalid or oversized application state value.");};
  function visit(item:unknown,depth:number):void {
    if(++nodes>FREE_APPLICATION_STATE_LIMITS.nodes||depth>FREE_APPLICATION_STATE_LIMITS.depth)fail();
    if(item===null||typeof item==="boolean"||typeof item==="string")return;
    if(typeof item==="number"){if(!Number.isFinite(item))fail();return;}
    if(!item||typeof item!=="object")return fail();
    if(seen.has(item))return fail();
    if(!Array.isArray(item)&&Object.getPrototypeOf(item)!==Object.prototype&&Object.getPrototypeOf(item)!==null)fail();
    seen.add(item);
    if(Array.isArray(item)){for(let i=0;i<item.length;i++){if(!Object.hasOwn(item,i))fail();visit(item[i],depth+1);}}
    else for(const key of Object.keys(item)){
      if(["__proto__","constructor","prototype"].includes(key)||key.length>200||/[\u0000-\u001f]/u.test(key))fail();
      const descriptor=Object.getOwnPropertyDescriptor(item,key);if(!descriptor||!Object.hasOwn(descriptor,"value"))return fail();visit(descriptor.value,depth+1);
    }
    seen.delete(item);
  }
  visit(value,0);if(new TextEncoder().encode(JSON.stringify(value)).byteLength>FREE_APPLICATION_STATE_LIMITS.valueBytes)fail();
}
