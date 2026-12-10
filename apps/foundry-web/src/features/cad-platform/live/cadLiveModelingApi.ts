import {apiGet,apiFetch,ApiError} from "../../../shared/api";
import {consumePlatformSse} from "../../../shared/sse";
import type {CadLiveSnapshot} from "./cadLiveModelingContracts";

export function cadLiveEndpoint(projectId:string,id:string,afterSequence?:number,events=false){
  const query=new URLSearchParams({projectId,...(afterSequence!==undefined?{afterSequence:String(afterSequence)}:{})});
  return `/api/cad/modeling/live/${encodeURIComponent(id)}${events?"/events":""}?${query}`;
}
export const loadCadLiveSnapshot=(projectId:string,id:string,afterSequence:number|undefined,signal:AbortSignal)=>
  apiGet<CadLiveSnapshot>(cadLiveEndpoint(projectId,id,afterSequence),{signal,retry:false,dedupe:false,suppressAuthRequired:true});

/** Streaming only observes accepted domain events; it never starts or retries native computation. */
export async function streamCadLiveSnapshot(projectId:string,id:string,afterSequence:number|undefined,signal:AbortSignal,onUpdate:(value:CadLiveSnapshot)=>Promise<void>,onConnected?:()=>void){
  const stream=new AbortController(),cancel=()=>stream.abort();
  signal.throwIfAborted();signal.addEventListener("abort",cancel,{once:true});
  try{
    const response=await apiFetch(cadLiveEndpoint(projectId,id,afterSequence,true),{headers:{Accept:"text/event-stream"},signal:stream.signal});
    if(!response.ok)throw new ApiError("Live CAD view is unavailable.",response.status,undefined);
    onConnected?.();
    await consumePlatformSse(response,async event=>{
      if(event.event==="unavailable"){
        const status=(event.data as {status?:number})?.status;
        throw new ApiError("Live CAD authority is unavailable.",typeof status==="number"?status:503,undefined);
      }
      if(event.event==="update")await onUpdate(event.data as CadLiveSnapshot);
    });
  }finally{stream.abort();signal.removeEventListener("abort",cancel);}
}

// Compatibility exports retain the established live API entrypoint.
export type {CadLivePhase,CadLiveModel,CadLiveEvent,CadLiveSnapshot} from "./cadLiveModelingContracts";
export {assertCadLiveSnapshot} from "./cadLiveSnapshotValidation";
