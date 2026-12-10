import {setTimeout as delay} from 'node:timers/promises';
import type {CadJobCheckpoint} from './cad_job_model.js';

const WAIT_MS=2_700,REMOTE_CHECK_MS=500,MAX_WAITERS=48;
export const cadSceneJobActive=(job:CadJobCheckpoint)=>['queued','running','cancel_requested'].includes(job.status);
const keyFor=(job:CadJobCheckpoint)=>JSON.stringify([job.organizationId,job.spaceId,job.jobId]);

/** Wake from a durable local write, with a bounded metadata check for workers in another process. */
export function createCadSceneJobWaiter(){
  const waiting=new Map<string,Set<AbortController>>();let active=0;
  return {
    terminal(job:CadJobCheckpoint){
      if(job.action!=='scene'||cadSceneJobActive(job))return;
      for(const observer of waiting.get(keyFor(job))??[])observer.abort();
    },
    async wait(job:CadJobCheckpoint,checkTerminal:()=>Promise<boolean>,caller?:AbortSignal){
      caller?.throwIfAborted();
      if(active>=MAX_WAITERS){await delay(700,undefined,{signal:caller});return;}
      const key=keyFor(job),observers=waiting.get(key)??new Set<AbortController>();
      const wake=new AbortController(),signal=caller?AbortSignal.any([caller,wake.signal]):wake.signal;
      waiting.set(key,observers);observers.add(wake);active++;
      const deadline=performance.now()+WAIT_MS;
      try{
        while(!wake.signal.aborted&&performance.now()<deadline){
          caller?.throwIfAborted();
          // Subscribe first so a completion between authorization and the first read cannot be missed.
          if(await checkTerminal()||wake.signal.aborted)break;
          const remaining=deadline-performance.now();if(remaining<=0)break;
          await delay(Math.min(remaining,REMOTE_CHECK_MS),undefined,{signal}).catch(error=>{
            caller?.throwIfAborted();if(!wake.signal.aborted)throw error;
          });
        }
        caller?.throwIfAborted();
      }finally{observers.delete(wake);if(!observers.size)waiting.delete(key);active--;}
    }
  };
}
