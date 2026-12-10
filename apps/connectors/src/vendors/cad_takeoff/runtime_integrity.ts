import {createReadStream} from "node:fs";
import {createHash} from "node:crypto";
import {open,stat} from "node:fs/promises";
import type {BigIntStats} from "node:fs";
import {createNativeWorkScheduler} from "./native_work_scheduler.js";

export const NATIVE_INTEGRITY_LIMITS=Object.freeze({activeJobs:2,queuedJobs:32,filesPerJob:4,chunkBytes:64*1024,releaseManifestBytes:8*1024*1024});
export class NativeIntegrityCapacityError extends Error {
 readonly code="cad_integrity_busy";
 constructor(){super("Native identity verification capacity is full.");}
}
/** Admission only: no byte, identity or successful-result cache. Queued work has not started IO. */
export function createNativeIntegrityScheduler(options:{activeJobs?:number;queuedJobs?:number}={}){
 const limit=(value:number|undefined,fallback:number,min:number,max:number)=>Number.isSafeInteger(value)&&value!>=min?Math.min(max,value!):fallback;
 return createNativeWorkScheduler({activeLimit:limit(options.activeJobs,2,1,2),queueLimit:limit(options.queuedJobs,32,0,32),
  capacityError:()=>new NativeIntegrityCapacityError()});
}
const scheduler=createNativeIntegrityScheduler();
export const withNativeIntegrityJob=scheduler.run;

/** Fail/cancel this job only; drain all started readers before releasing its admission slot. */
export async function mapNativeIntegrityFiles<T,R>(items:readonly T[],read:(item:T,index:number,signal:AbortSignal)=>Promise<R>,signal:AbortSignal):Promise<R[]>{
 signal.throwIfAborted();const controller=new AbortController(),abort=()=>controller.abort(signal.reason);
 signal.addEventListener("abort",abort,{once:true});let next=0,failed=false,firstFailure:unknown;const results:R[]=new Array(items.length);
 async function reader(){try{while(next<items.length){controller.signal.throwIfAborted();const index=next++;results[index]=await read(items[index]!,index,controller.signal);}}
   catch(error){if(!failed){failed=true;firstFailure=error;}controller.abort(error);throw error;}}
 try{await Promise.allSettled(Array.from({length:Math.min(NATIVE_INTEGRITY_LIMITS.filesPerJob,items.length)},reader));
  signal.throwIfAborted();if(failed)throw firstFailure;return results;
 }finally{signal.removeEventListener("abort",abort);}
}

async function streamBytes(path:string,maxBytes:number,signal:AbortSignal,collect:boolean){
 signal.throwIfAborted();const stream=createReadStream(path,{highWaterMark:NATIVE_INTEGRITY_LIMITS.chunkBytes,signal});
 const closed=new Promise<void>(resolve=>stream.once("close",resolve)),hash=createHash("sha256"),chunks:Buffer[]=[];let bytes=0;
 try{for await(const chunk of stream){signal.throwIfAborted();const value=chunk as Buffer;bytes+=value.length;if(bytes>maxBytes)throw new Error("Native identity byte budget exceeded");hash.update(value);if(collect)chunks.push(value);}
  signal.throwIfAborted();return {sha256:hash.digest("hex"),bytes,content:collect?Buffer.concat(chunks,bytes):undefined};
 }catch(error){signal.throwIfAborted();throw error;}
 finally{stream.destroy();await closed;}
}
export async function hashNativeIntegrityFile(path:string,maxBytes:number,signal:AbortSignal):Promise<{sha256:string;bytes:number}>{
 const {sha256,bytes}=await streamBytes(path,maxBytes,signal,false);return {sha256,bytes};
}
export async function readNativeIntegrityBytes(path:string,maxBytes:number,signal:AbortSignal):Promise<Buffer>{
 return (await streamBytes(path,maxBytes,signal,true)).content!;
}

/** Join only overlapping provider probes, never a completed identity. Each
 * caller owns its cancellation; the final departing waiter cancels shared IO. */
export function createNativeIntegrityProbeSharing<T>(){
 let pending:{key:string;promise:Promise<T>;controller:AbortController;waiters:number;settled:boolean}|undefined;
 return async(key:string,read:(signal:AbortSignal)=>Promise<T>,signal?:AbortSignal):Promise<T>=>{
  signal?.throwIfAborted();
  if(!pending||pending.key!==key||pending.controller.signal.aborted){
   const controller=new AbortController();
   const current={key,controller,waiters:0,settled:false,promise:Promise.resolve().then(()=>read(controller.signal))};pending=current;
   const finished=()=>{current.settled=true;if(pending===current)pending=undefined;};void current.promise.then(finished,finished);
  }
  const current=pending;current.waiters++;let abort:(()=>void)|undefined;
  try{
   const cancellation=signal?new Promise<never>((_,reject)=>{abort=()=>reject(signal.reason);signal.addEventListener("abort",abort,{once:true});if(signal.aborted)abort();}):undefined;
   const value=await(cancellation?Promise.race([current.promise,cancellation]):current.promise);signal?.throwIfAborted();return structuredClone(value);
  }finally{
   if(abort)signal!.removeEventListener("abort",abort);
   if(--current.waiters===0&&!current.settled)current.controller.abort(signal?.reason??new Error("Native integrity probe has no remaining callers"));
  }
 };
}

/** Reuse only a file digest whose current path still has its verified
 * nanosecond change identity. Full reads bind the descriptor and current path.
 * No authority or readiness result is cached.
 * Periodic full reads also bound reuse on filesystems with weaker change stamps. */
export function createNativeIntegrityFileVerifier(maxEntries=4096,clock=()=>process.hrtime.bigint()){
 if(!Number.isSafeInteger(maxEntries)||maxEntries<1||maxEntries>4096)throw Error("Invalid native file digest capacity");
 const cache=new Map<string,{stamp:string;sha256:string;bytes:number;at:bigint}>();
 let bytesHashed=0,reusedFiles=0,activeFiles=0;
 const stamp=(info:BigIntStats)=>[info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs,info.birthtimeNs,info.mode,info.nlink].join(":");
 const reusable=(info:BigIntStats)=>info.ino!==0n&&info.ctimeNs>0n&&info.mtimeNs>0n;
 return {
  stats:()=>({entries:cache.size,bytesHashed,reusedFiles,activeFiles}),
  async hash(path:string,maxBytes:number,signal:AbortSignal):Promise<{sha256:string;bytes:number}>{
   signal.throwIfAborted();const previous=cache.get(path),now=clock();
   if(previous&&now-previous.at<30_000_000_000n){
    try{
     const current=await stat(path,{bigint:true});signal.throwIfAborted();
     if(current.isFile()&&reusable(current)&&stamp(current)===previous.stamp&&current.size<=BigInt(maxBytes)){
      cache.delete(path);cache.set(path,previous);reusedFiles=Math.min(Number.MAX_SAFE_INTEGER,reusedFiles+1);
      return {sha256:previous.sha256,bytes:previous.bytes};
     }
    }catch(error){cache.delete(path);signal.throwIfAborted();throw error;}
   }
   signal.throwIfAborted();const handle=await open(path,"r");activeFiles++;
   try{
    signal.throwIfAborted();const before=await handle.stat({bigint:true}),identity=stamp(before);
    if(!before.isFile()||before.size>BigInt(maxBytes))throw Error("Native identity file or byte budget is invalid");
    let result:{sha256:string;bytes:number};
    {
     const buffer=Buffer.allocUnsafe(NATIVE_INTEGRITY_LIMITS.chunkBytes),hash=createHash("sha256");let bytes=0;
     for(;;){signal.throwIfAborted();const read=await handle.read(buffer,0,buffer.length,null);if(!read.bytesRead)break;
      bytes+=read.bytesRead;if(bytes>maxBytes)throw Error("Native identity byte budget exceeded");hash.update(buffer.subarray(0,read.bytesRead));
     }
     result={sha256:hash.digest("hex"),bytes};bytesHashed=Math.min(Number.MAX_SAFE_INTEGER,bytesHashed+bytes);
    }
    const [after,current]=await Promise.all([handle.stat({bigint:true}),stat(path,{bigint:true})]);
    signal.throwIfAborted();
    if(stamp(after)!==identity||stamp(current)!==identity||BigInt(result.bytes)!==before.size)throw Error("Native identity member changed during verification");
    cache.delete(path);
    if(reusable(before)){
     cache.set(path,{stamp:identity,...result,at:now});
     if(cache.size>maxEntries)cache.delete(cache.keys().next().value!);
    }
    return result;
   }catch(error){cache.delete(path);signal.throwIfAborted();throw error;}
   finally{try{await handle.close();}finally{activeFiles--;}}
  }
 };
}
