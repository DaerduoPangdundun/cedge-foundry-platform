/** Share only concurrent trusted provider identity IO. Completed responses and
 * project, source and credential authorization are never cached here. */
export function createCadRuntimeProbe<T>(){
  let pending:{key:string;promise:Promise<T>}|undefined;
  return async(key:string,read:(signal:AbortSignal)=>Promise<T>,signal?:AbortSignal):Promise<T>=>{
    signal?.throwIfAborted();
    if(pending?.key!==key){
      const current={key,promise:read(AbortSignal.timeout(20_000))};pending=current;
      const clear=()=>{if(pending===current)pending=undefined;};
      void current.promise.then(clear,clear);
    }
    const promise=pending.promise;
    if(!signal)return structuredClone(await promise);
    let abort!:()=>void;
    const cancelled=new Promise<never>((_,reject)=>{abort=()=>reject(signal.reason);signal.addEventListener("abort",abort,{once:true});if(signal.aborted)abort();});
    try{const value=await Promise.race([promise,cancelled]);signal.throwIfAborted();return structuredClone(value);}
    finally{signal.removeEventListener("abort",abort);}
  };
}
