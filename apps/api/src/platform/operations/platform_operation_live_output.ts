import {AsyncLocalStorage} from "node:async_hooks";
// A request-local lifetime, never a grant or a cache. Closed leases cannot be revived.
interface Invocation {active:boolean}
const current=new AsyncLocalStorage<Invocation>();
const proofs=new WeakMap<object,{proof:object;invocation:Invocation}>();
const object=(value:unknown):value is object=>value!==null&&typeof value==="object";
export async function withPlatformLiveOutputInvocation<T>(work:()=>Promise<T>):Promise<T>{
 const invocation:Invocation={active:true};try{return await current.run(invocation,work);}finally{invocation.active=false;}
}
export function hasCurrentPlatformLiveOutputInvocation():boolean{return current.getStore()?.active===true;}
export function bindPlatformLiveOutputProvenance(value:object,proof:object):void{const invocation=current.getStore();if(invocation?.active)proofs.set(value,{proof,invocation});}
export function readPlatformLiveOutputProvenance(value:unknown):object|undefined{return object(value)?proofs.get(value)?.proof:undefined;}
export function isCurrentPlatformLiveOutputInvocation(value:unknown):boolean{const entry=object(value)?proofs.get(value):undefined;return !!entry&&entry.invocation.active&&entry.invocation===current.getStore();}
/** Only registry's validated output clone sites call this; never input or arbitrary JSON cloning. */
export function copyPlatformLiveOutputProvenance<T>(source:unknown,target:T):T{const entry=object(source)?proofs.get(source):undefined;if(entry&&object(target))proofs.set(target,entry);return target;}
