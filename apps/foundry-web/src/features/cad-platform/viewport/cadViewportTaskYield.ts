/** Per-query scheduling budget: cooperate with input and offer rendering a frame
 * after an elapsed work window. Hidden/throttled frames have a bounded fallback. */
let completedFrameEpoch=0,completedFrameAt=-Infinity;
/** Called only after the renderer's actual animation callback has drawn. A
 * natural frame during a task yield already provided the opportunity we need. */
export function cadNoteViewportFrame(frameTime?:number){
 if(typeof frameTime!=='number'||!Number.isFinite(frameTime))return;
 completedFrameAt=performance.now();completedFrameEpoch++;
}
export function cadCreateViewportTaskYield(){
 let opportunity=performance.now(),observedFrameEpoch=completedFrameEpoch;
 const task=()=>{
  const scheduler=(globalThis as typeof globalThis&{scheduler?:{yield?:()=>Promise<void>}}).scheduler;
  if(scheduler?.yield)return scheduler.yield();
  if(typeof MessageChannel!=='undefined')return new Promise<void>(resolve=>{const channel=new MessageChannel();channel.port1.onmessage=()=>{channel.port1.close();channel.port2.close();resolve();};channel.port2.postMessage(null);});
  return new Promise<void>(resolve=>setTimeout(resolve,0));
 };
 return async()=>{
  const now=performance.now();
  if(observedFrameEpoch!==completedFrameEpoch){observedFrameEpoch=completedFrameEpoch;opportunity=Math.max(opportunity,Math.min(now,completedFrameAt));}
  if(typeof document==='undefined'||document.visibilityState==='hidden'||typeof requestAnimationFrame!=='function'||now-opportunity<8){await task();return;}
  // One rendering opportunity per elapsed work window, not one frame per tiny
  // BVH yield. Timer fallback also settles if visibility changes while waiting.
  await new Promise<void>(resolve=>{
   let done=false,frame:number|undefined,timer:ReturnType<typeof setTimeout>|undefined;
   const finish=()=>{if(done)return;done=true;if(frame!==undefined)cancelAnimationFrame(frame);if(timer!==undefined)clearTimeout(timer);opportunity=performance.now();resolve();};
   timer=setTimeout(finish,40);frame=requestAnimationFrame(finish);
  });
 };
}
