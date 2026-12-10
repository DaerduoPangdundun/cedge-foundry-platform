import {cadCreateViewportTaskYield} from './cadViewportTaskYield';

export type CadViewportQueryDomain='mesh'|'line'|'point'|'scene';
export interface CadViewportQueryProgress {
 phase:'build'|'query';
 stage?:'init'|'collect'|'bounds'|'partition'|'traverse'|'output';
 processed:number;
 /** Zero means unknown work, not a percentage denominator. */
 total:number;
 domain?:CadViewportQueryDomain;
}
export interface CadViewportQueryOptions {
 signal?:AbortSignal;
 onProgress?:(progress:CadViewportQueryProgress)=>void;
 /** Pass one scheduler through the entire aggregate query, including output. */
 yield?:()=>Promise<void>;
 /** The aggregate owner can invalidate nested work at its next boundary. */
 assertCurrent?:()=>void;
}

/** Race a real scheduling opportunity with request and owner lifetimes. The
 * scheduling promise still owns and releases its bounded timer/frame resources. */
function waitForYield(run:()=>Promise<void>,signals:readonly (AbortSignal|undefined)[]):Promise<void>{
 return new Promise((resolve,reject)=>{
  let settled=false;
  const callbacks:Array<[AbortSignal,()=>void]>=[];
  const finish=(failed=false,error?:unknown)=>{if(settled)return;settled=true;for(const [signal,callback] of callbacks)signal.removeEventListener('abort',callback);if(failed)reject(error);else resolve();};
  const firstAborted=()=>signals.find(signal=>signal?.aborted);
  for(const signal of new Set(signals))if(signal){
   if(signal.aborted){finish(true,firstAborted()!.reason);return;}
   const aborted=()=>finish(true,firstAborted()?.reason);callbacks.push([signal,aborted]);signal.addEventListener('abort',aborted,{once:true});
  }
  try{Promise.resolve(run()).then(()=>finish(),error=>finish(true,error));}catch(error){finish(true,error);}
 });
}

/** Shared operation/time budget, not a hard realtime bound. Geometry algorithms
 * remain domain-owned. due() is cheap; pause() validates around progress/yield. */
export function cadCreateViewportQueryWork(options:CadViewportQueryOptions={},assertCurrent:()=>void=()=>{},invalidationSignals:readonly AbortSignal[]=[],domain?:CadViewportQueryDomain){
 const signals=[options.signal,...invalidationSignals],yieldControl=options.yield??cadCreateViewportTaskYield();
 const check=()=>{for(const signal of signals)if(signal?.aborted)throw signal.reason;options.assertCurrent?.();assertCurrent();};
 let operations=0,samples=0,slice=performance.now();
 const due=(cost=1)=>{operations+=cost;samples+=cost;if(operations>=2048)return true;if(samples<32)return false;samples=0;return performance.now()-slice>=4;};
 const pause=async(progress:CadViewportQueryProgress)=>{
  check();options.onProgress?.(domain?{...progress,domain}:progress);check();
  try{await waitForYield(yieldControl,signals);}catch(cause){check();throw cause;}
  check();operations=0;samples=0;slice=performance.now();
 };
 return {check,due,pause};
}
