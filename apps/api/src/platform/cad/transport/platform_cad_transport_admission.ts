const MAX_SOURCE_BYTES=200*1024*1024, MAX_RESERVED_BYTES=512*1024*1024;
let active=0,reserved=0;
const pending: Array<{slots:number;enter():void}>=[];
function drain(){while(pending.length&&active+pending[0]!.slots<=2)pending.shift()!.enter();}
/** Shared by legacy and native callers; canceled waiters release their source reservation. */
// "available" atomically chooses two idle slots or the one remaining slot.
// Its caller must never dispatch more simultaneous reads than lease.slots.
export async function admitCadTransport(bytes: number,signal?:AbortSignal,slots:1|2|"available"=1): Promise<(()=>void)&{readonly slots:1|2}> {
  signal?.throwIfAborted();
  if (!Number.isSafeInteger(bytes) || bytes<1 || bytes>MAX_SOURCE_BYTES) throw Error("CAD source exceeds the 200 MiB transport budget");
  if(slots!==1&&slots!==2&&slots!=="available")throw Error("Invalid CAD transport slot reservation");
  const minimumSlots=slots==="available"?1:slots;
  if (pending.length>=64 || reserved+bytes>MAX_RESERVED_BYTES) throw Error("CAD transport capacity is busy; retry shortly");
  reserved+=bytes;
  return await new Promise((resolve,reject)=>{
    let state:"waiting"|"active"|"released"="waiting";
    let grantedSlots:1|2=1;
    const waiter={slots:minimumSlots,enter(){
      if(state!=="waiting")return;
      grantedSlots=slots==="available"&&active===0?2:minimumSlots;
      state="active";active+=grantedSlots;signal?.removeEventListener("abort",abort);
      resolve(Object.assign(()=>{if(state!=="active")return;state="released";active-=grantedSlots;reserved-=bytes;drain();},{slots:grantedSlots}));
    }};
    const abort=()=>{if(state!=="waiting")return;state="released";reserved-=bytes;
      const index=pending.indexOf(waiter);if(index>=0)pending.splice(index,1);
      signal?.removeEventListener("abort",abort);reject(signal?.reason??Error("CAD admission canceled"));drain();};
    signal?.addEventListener("abort",abort,{once:true});
    if(signal?.aborted)abort();else if(!pending.length&&active+minimumSlots<=2)waiter.enter();else pending.push(waiter);
  });
}
