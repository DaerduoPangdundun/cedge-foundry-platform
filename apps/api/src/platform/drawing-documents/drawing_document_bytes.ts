import {createHash} from "node:crypto";
import {drawingError} from "./drawing_document_error.js";

/** Full EOF/SHA verification with bounded retained bytes. This is linear IO, not an unproven random-range hash. */
export async function readDrawingBytes(stream:AsyncIterable<Buffer>,expected:{sha256:string;sizeBytes:number},window:{offset:number;limit:number;maximum:number},signal?:AbortSignal) {
  if(!Number.isSafeInteger(expected.sizeBytes)||expected.sizeBytes<0||expected.sizeBytes>32*1024*1024||!Number.isSafeInteger(window.offset)||window.offset<0||window.offset>expected.sizeBytes
    ||!Number.isSafeInteger(window.limit)||window.limit<1||window.limit>window.maximum||window.maximum>32*1024*1024)return drawingError("Invalid bounded drawing byte window.",400);
  signal?.throwIfAborted();const iterator=stream[Symbol.asyncIterator](),digest=createHash("sha256"),parts:Buffer[]=[];let total=0,retained=0;
  try {while(true) {
    const value=await next(iterator,signal);if(value.done)break;const bytes=value.value;signal?.throwIfAborted();
    if(!Buffer.isBuffer(bytes)||total+bytes.length>expected.sizeBytes)return drawingError("Drawing stream exceeded its exact manifest byte count.",409);digest.update(bytes);
    const begin=Math.max(window.offset,total),end=Math.min(window.offset+window.limit,total+bytes.length);
    if(end>begin){const copy=Buffer.from(bytes.subarray(begin-total,end-total));parts.push(copy);retained+=copy.length;}total+=bytes.length;
  }}finally{const closing=iterator.return?.();if(signal?.aborted)void closing?.catch(()=>undefined);else await closing;}
  signal?.throwIfAborted();if(total!==expected.sizeBytes||digest.digest("hex")!==expected.sha256)return drawingError("Drawing stream failed full EOF/SHA verification.",409);
  return Buffer.concat(parts,retained);
}
async function next(iterator:AsyncIterator<Buffer>,signal?:AbortSignal):Promise<IteratorResult<Buffer>> {
  signal?.throwIfAborted();if(!signal)return iterator.next();let abort!:()=>void;
  const canceled=new Promise<never>((_resolve,reject)=>{abort=()=>reject(signal.reason??new Error("Drawing read aborted"));signal.addEventListener("abort",abort,{once:true});});
  try{return await Promise.race([iterator.next(),canceled]);}finally{signal.removeEventListener("abort",abort);}
}
