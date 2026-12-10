const KEY=Symbol("platform.operationAgentArguments");
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
const FIELDS=["actor","organizationId","spaceId","projectId","resourceId","resourceType","agentId"] as const;
const packets=new WeakMap<object,{name:string;args:Record<string,unknown>;scope:Record<string,string>;consumed:boolean}>();
/** Separate untrusted model business arguments from host execution metadata. JSON cannot mint this binding. */
export function bindAgentOperationArguments<T extends object>(target:T,name:string,args:Record<string,unknown>):T {
  const value=target as Record<string,unknown>,scope=Object.fromEntries(FIELDS.map(key=>[key,value[key]]));
  if(FIELDS.some(key=>typeof scope[key]!=="string"||!scope[key]))throw Object.assign(new Error("Agent operation requires its complete host execution scope"),{status:400});
  const token={};packets.set(token,{name,args:structuredClone(args),scope:scope as Record<string,string>,consumed:false});
  Object.defineProperty(target,KEY,{enumerable:true,value:token,writable:false,configurable:false});return target;
}
export function agentOperationArguments(input:unknown,name:string,access:PlatformObjectSetAccessRequest):Record<string,unknown>|undefined {
  if(!input||typeof input!=="object")return;
  const packet=packets.get((input as {[KEY]?:object})[KEY]??{});if(!packet)return;
  if(packet.name!==name)throw Object.assign(new Error("Operation differs from its sealed Agent business arguments"),{status:400});
  if(packet.consumed)throw Object.assign(new Error("Sealed Agent operation input cannot be replayed"),{status:409});
  const value=input as Record<string,unknown>;
  if(FIELDS.some(key=>value[key]!==packet.scope[key])||packet.scope.actor!==access.principal?.id||packet.scope.organizationId!==access.organizationId
    ||packet.scope.spaceId!==access.spaceId||packet.scope.projectId!==access.projectId||packet.scope.resourceId!==access.resourceId||packet.scope.resourceType!==access.resourceType)
    throw Object.assign(new Error("Sealed Agent arguments differ from the authenticated execution scope"),{status:403});
  packet.consumed=true;
  return structuredClone(packet.args);
}
