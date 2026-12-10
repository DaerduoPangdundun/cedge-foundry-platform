import type {CadBridgeRequest} from "./bridge_contract.js";
import {cadExecutionRemainingMs,waitForCadExecution} from "./bridge_execution.js";

/** One row, one acknowledgement. The producer never owns an unbounded queue;
 * return/throw/abort closes the producer and awaits its FD cleanup before the
 * iterator can finish. No producer is started until the first next(). */
export async function* acknowledgedCompleteRows(
  produce:(emit:(bytes:Uint8Array)=>Promise<void>,signal:AbortSignal)=>Promise<boolean>,
  execution:CadBridgeRequest):AsyncGenerator<Uint8Array,boolean,unknown> {
  const controller=new AbortController(),signal=execution.signal?AbortSignal.any([execution.signal,controller.signal]):controller.signal;
  const scoped={...execution,signal};
  interface Slot {bytes:Uint8Array;resolve:()=>void;reject:(reason:unknown)=>void}
  const state:{slot?:Slot;done:boolean;result:boolean;failed:boolean;error?:unknown}={done:false,result:false,failed:false};
  let wake:(()=>void)|undefined,held:Slot|undefined,closed=false;
  const notify=()=>{const callback=wake;wake=undefined;callback?.();};
  const task=Promise.resolve().then(()=>produce(bytes=>{
    cadExecutionRemainingMs(scoped);
    if(closed||state.slot)throw new Error("CAD complete stream acknowledgement is unavailable");
    return new Promise<void>((resolve,reject)=>{state.slot={bytes,resolve,reject};notify();});
  },signal)).then(result=>{state.result=result;state.done=true;notify();},error=>{state.error=error;state.failed=true;state.done=true;notify();});
  try {
    while(true){
      cadExecutionRemainingMs(scoped);
      if(state.slot){
        held=state.slot;state.slot=undefined;
        yield held.bytes;
        held.resolve();held=undefined;
      }else if(state.done){if(state.failed)throw state.error;return state.result;}
      else await waitForCadExecution(new Promise<void>(resolve=>{wake=resolve;if(state.slot||state.done)notify();}),scoped);
    }
  }finally{
    closed=true;controller.abort();
    const error=new Error("CAD complete stream consumer closed before acknowledgement");
    held?.reject(error);state.slot?.reject(error);notify();
    await task;
  }
}

