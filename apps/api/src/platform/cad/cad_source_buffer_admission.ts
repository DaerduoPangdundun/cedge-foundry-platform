/** Waiting entries hold metadata only. Source bytes are allocated after admission. */
export function createCadSourceBufferAdmission(options:{maxActive:number;maxBytes:number;maxQueued:number;waitMs:number;capacityError:()=>Error}){
  let active=0,bytes=0;
  type Waiter={size:number;enter():void;cancel(error:unknown):void};
  const queue:Waiter[]=[];
  const pump=()=>{
    while(queue.length&&active<options.maxActive&&bytes+queue[0]!.size<=options.maxBytes)queue.shift()!.enter();
  };
  return async(size:number,signal?:AbortSignal):Promise<()=>void>=>{
    signal?.throwIfAborted();
    if(!Number.isSafeInteger(size)||size<1||size>options.maxBytes)throw options.capacityError();
    if((queue.length>0||active>=options.maxActive||bytes+size>options.maxBytes)&&queue.length>=options.maxQueued)throw options.capacityError();
    return new Promise((resolve,reject)=>{
      let state:'waiting'|'active'|'released'='waiting';
      const clear=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);};
      const waiter:Waiter={size,enter(){
        if(state!=='waiting')return;
        if(signal?.aborted){waiter.cancel(signal.reason);return;}
        state='active';clear();active++;bytes+=size;
        resolve(()=>{if(state!=='active')return;state='released';active--;bytes-=size;pump();});
      },cancel(error){
        if(state!=='waiting')return;state='released';clear();
        const index=queue.indexOf(waiter);if(index>=0)queue.splice(index,1);
        reject(error);pump();
      }};
      const abort=()=>waiter.cancel(signal?.reason??new Error('CAD source admission cancelled'));
      const timer=setTimeout(()=>waiter.cancel(options.capacityError()),options.waitMs);
      queue.push(waiter);
      signal?.addEventListener('abort',abort,{once:true});
      if(signal?.aborted){abort();signal.removeEventListener('abort',abort);}else pump();
    });
  };
}
