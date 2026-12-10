import {AsyncLocalStorage} from "node:async_hooks";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";

type AccessFactory=()=>Promise<PlatformObjectSetAccessRequest|undefined>;
const context=new AsyncLocalStorage<AccessFactory>();
const accessKey=Symbol("governed-action-evidence-transport"),bindings=new WeakMap<object,AccessFactory>();

/** Private capability survives scope spreads; JSON cannot manufacture it or serialize it. */
export function bindActionEvidenceAccess<T extends object>(scope:T,access:PlatformObjectSetAccessRequest|AccessFactory):T {
  const result={...scope},token={};bindings.set(token,typeof access==="function"?access:async()=>access);
  Object.defineProperty(result,accessKey,{value:token,enumerable:true});return result;
}
export function actionEvidenceAccessFactory(args:unknown[]):AccessFactory|undefined {
  for(const arg of args){if(!arg||typeof arg!=="object")continue;const token=(arg as Record<symbol,object>)[accessKey];if(token&&bindings.has(token)){
    const factory=bindings.get(token)!,actor=(arg as {actor?:unknown}).actor;
    return async()=>{const access=await factory();if(actor!==undefined&&access?.principal?.id!==actor)throw Object.assign(new Error("Current Action evidence reader differs from the verified actor"),{status:403});return access;};
  }}
  return;
}
export const currentActionEvidenceAccess=async()=>context.getStore()?.();
export function withActionEvidenceAccess<T>(factory:AccessFactory|undefined,fn:()=>Promise<T>):Promise<T>{
  if(!factory)return fn();
  // One call retains its initial reader floor; its live resolver still detects later revocation.
  let initial:ReturnType<AccessFactory>|undefined;return context.run(()=>initial??=factory(),fn);
}
