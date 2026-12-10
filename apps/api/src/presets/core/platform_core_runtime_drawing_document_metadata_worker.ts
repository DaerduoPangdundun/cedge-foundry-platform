import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {drawingDocumentMemoryBudget, DrawingDocumentCapacityError, enforceDrawingDocumentPeakRss} from "./platform_core_runtime_drawing_document_worker.js";
import {DRAWING_DOCUMENT_METADATA_LIMITS as LIMITS, DrawingDocumentMetadataContractError,
  parseDrawingDocumentMetadataRequest, drawingDocumentMetadataErrorSchema, validateDrawingDocumentMetadata,
  type DrawingDocumentMetadata, type DrawingDocumentMetadataRequest} from "./platform_core_runtime_drawing_document_metadata_contract.js";

const MIB=1024*1024,sha=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
// This independent sidecar never changes native geometry, identifiers or profiles.
export const DRAWING_DOCUMENT_METADATA_WORKER_SHA256="eca829b257788227af930a1d97df1a095854a2467ebb8a6bfdc2f26d0b75606e";
// Both exact sidecar versions retain the independently qualified metadata facts.
// Historical retrieval still validates each version's own profile and current source.
export const DRAWING_DOCUMENT_METADATA_RETRIEVAL_WORKER_SHA256S=Object.freeze([
  DRAWING_DOCUMENT_METADATA_WORKER_SHA256,
  "ae1f8c8c7f0c4c8ac9c36db526014b65a2ca55fb0b62d0c67b667033684a38a8"
] as const);
export type DrawingDocumentMetadataWorkerOptions={timeoutMs?:number;onChildStarted?:(pid:number)=>void};
export type DrawingDocumentMetadataWorkerResult={metadata:DrawingDocumentMetadata;supervisor:{platform:string;workerSha256:string;
  memoryLimitMiB:number;rssLimitBytes:number;rssProtection:"linux-polled-and-reported-peak"|"native-platform-reported-only"}};

async function memoryBudget(inputBytes:number){
 if(process.platform==="linux")for(const [limitPath,currentPath] of [
  ["/sys/fs/cgroup/memory.max","/sys/fs/cgroup/memory.current"],
  ["/sys/fs/cgroup/memory/memory.limit_in_bytes","/sys/fs/cgroup/memory/memory.usage_in_bytes"]]){
  try{const [limit,current]=await Promise.all([readFile(limitPath!,"utf8"),readFile(currentPath!,"utf8")]),maximum=Number(limit.trim()),usage=Number(current.trim());
   if(Number.isFinite(maximum)&&maximum>0&&maximum<Number.MAX_SAFE_INTEGER&&Number.isFinite(usage)&&usage>=0)
    return drawingDocumentMemoryBudget(inputBytes,{maximum,current:usage});
  }catch(error){if(error instanceof DrawingDocumentCapacityError)throw error;}
 }
 return drawingDocumentMemoryBudget(inputBytes);
}

/** Caller retains the shared PDF/OCR lease until real child close, including cancellation. */
export async function runDrawingDocumentMetadataWorkerFromSource(loadContent:()=>Promise<Buffer>,expectedBytes:number,
 requested:Omit<DrawingDocumentMetadataRequest,"runtimeMemoryLimitMiB">,signal?:AbortSignal,
 options:DrawingDocumentMetadataWorkerOptions={}):Promise<DrawingDocumentMetadataWorkerResult>{
 signal?.throwIfAborted();
 if(!Number.isSafeInteger(expectedBytes)||expectedBytes<1||expectedBytes>LIMITS.sourceBytes)
  throw new DrawingDocumentMetadataContractError("source_limit","The PDF metadata source must contain between one byte and 32 MiB.");
 const request=parseDrawingDocumentMetadataRequest(requested),timeoutMs=options.timeoutMs??LIMITS.supervisorTimeoutMs;
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>LIMITS.supervisorTimeoutMs)
  throw new DrawingDocumentMetadataContractError("runtime_policy","PDF metadata must fit its fixed twenty-second supervisor policy.");
 const worker=fileURLToPath(new URL("./drawing_document_metadata_worker.py",import.meta.url));
 if(sha(await readFile(worker))!==DRAWING_DOCUMENT_METADATA_WORKER_SHA256)
  throw new DrawingDocumentMetadataContractError("runtime_seal","The qualified metadata runtime changed; independent qualification is required.");
 const budget=await memoryBudget(expectedBytes),runtimeMemoryLimitMiB=Math.min(192,budget.memoryLimitMiB),rssLimitBytes=Math.min(128*MIB,budget.rssLimitBytes);
 signal?.throwIfAborted();const content=await loadContent();signal?.throwIfAborted();
 if(!Buffer.isBuffer(content)||content.length!==expectedBytes||sha(content)!==request.sourceSha256)
  throw new DrawingDocumentMetadataContractError("source_changed","The authorized original PDF bytes differ from their current source seal.");
 const python=process.env.FOUNDRY_DRAWING_DOCUMENT_PYTHON?.trim()||(process.platform==="win32"?"python":"python3");
 const metadata=await new Promise<DrawingDocumentMetadata>((resolve,reject)=>{
  const child=spawn(python,["-I",worker],{windowsHide:true,shell:false,stdio:["pipe","pipe","pipe"]});
  let closed=false,exited=false,outputBytes=0,failure:Error|undefined;
  const chunks:Buffer[]=[];let terminationTimer:ReturnType<typeof setTimeout>|undefined;
  const cleanup=()=>{clearTimeout(timer);clearTimeout(terminationTimer);clearInterval(monitor);signal?.removeEventListener("abort",abort);};
  const stop=(error:Error)=>{
   if(closed||failure)return;failure=error;chunks.length=0;clearTimeout(timer);clearInterval(monitor);signal?.removeEventListener("abort",abort);
   child.stdin.destroy();if(!exited){try{child.kill();}catch{/* Retain admission until close. */}
    terminationTimer=setTimeout(()=>{if(!closed&&!exited)try{child.kill("SIGKILL");}catch{/* Still wait for close. */}},1000);}
  };
  const abort=()=>stop(new DrawingDocumentMetadataContractError("canceled","PDF metadata inspection was canceled."));
  const timer=setTimeout(()=>stop(new DrawingDocumentMetadataContractError("timeout","PDF metadata inspection exceeded its bounded native deadline.")),timeoutMs);
  const monitor=setInterval(()=>{
   if(process.platform!=="linux"||!child.pid||closed||failure)return;
   void readFile(`/proc/${child.pid}/status`,"utf8").then(status=>{const value=/VmRSS:\s+(\d+)\s+kB/u.exec(status);
    if(value&&Number(value[1])*1024>rssLimitBytes)stop(new DrawingDocumentCapacityError("The PDF metadata child exceeded its bounded RSS policy."));
   }).catch(()=>undefined);
  },40);
  signal?.addEventListener("abort",abort,{once:true});
  child.on("error",()=>stop(new DrawingDocumentMetadataContractError("runtime_unavailable","The qualified native metadata runtime is unavailable.")));
  child.on("exit",()=>{exited=true;clearTimeout(terminationTimer);});
  child.stdin.on("error",()=>{/* Consume the bounded native error only after close. */});
  child.stderr.on("data",()=>{/* Host diagnostics and paths never enter public results. */});
  child.stdout.on("error",()=>stop(new DrawingDocumentMetadataContractError("worker_protocol","The native metadata output stream failed.")));
  child.stdout.on("data",(chunk:Buffer)=>{if(closed||failure)return;outputBytes+=chunk.length;
   if(outputBytes>LIMITS.outputBytes)stop(new DrawingDocumentMetadataContractError("output_limit","Native metadata exceeded its fixed output byte policy."));
   else chunks.push(chunk);
  });
  child.on("close",code=>{
   if(closed)return;closed=true;exited=true;cleanup();if(failure){reject(failure);return;}
   try{const bytes=Buffer.concat(chunks),newline=bytes.indexOf(10);
    if(newline<1||newline!==bytes.length-1)throw new DrawingDocumentMetadataContractError("worker_protocol","Native metadata must return exactly one bounded JSON line.");
    let value:unknown;try{value=JSON.parse(bytes.subarray(0,newline).toString("utf8"));}catch{throw new DrawingDocumentMetadataContractError("worker_protocol","Native metadata returned invalid JSON.");}
    if(code!==0){const error=drawingDocumentMetadataErrorSchema.safeParse(value);
     if(error.success)throw new DrawingDocumentMetadataContractError(error.data.code,"The original PDF did not qualify for metadata inspection.");
     throw new DrawingDocumentMetadataContractError("native_metadata_failed","The original PDF metadata inspection failed.");}
    const parsed=validateDrawingDocumentMetadata(value,{sourceSha256:request.sourceSha256,sizeBytes:expectedBytes,workerSha256:DRAWING_DOCUMENT_METADATA_WORKER_SHA256,request});
    enforceDrawingDocumentPeakRss(parsed.resourceUsage,rssLimitBytes);resolve(parsed);
   }catch(error){reject(error instanceof Error?error:new DrawingDocumentMetadataContractError("worker_protocol","Native metadata failed validation."));}
  });
  if(child.pid&&options.onChildStarted)try{options.onChildStarted(child.pid);}catch(error){stop(error instanceof Error?error:new DrawingDocumentMetadataContractError("runtime_observer","The private metadata lifecycle observer failed."));}
  if(signal?.aborted)abort();
  if(!failure)try{child.stdin.write(Buffer.from(JSON.stringify({...request,runtimeMemoryLimitMiB})+"\n"));child.stdin.end(content);}
  catch{stop(new DrawingDocumentMetadataContractError("worker_input","The authorized metadata input stream failed."));}
 });
 return {metadata,supervisor:{platform:process.platform,workerSha256:DRAWING_DOCUMENT_METADATA_WORKER_SHA256,memoryLimitMiB:runtimeMemoryLimitMiB,rssLimitBytes,
  rssProtection:process.platform==="linux"?"linux-polled-and-reported-peak":"native-platform-reported-only"}};
}
