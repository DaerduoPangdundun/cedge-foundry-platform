import {createHash} from 'node:crypto';
import {validateCadAreaExportReceipt} from './cad_area_export_contract.js';
import type {CadQuantityExportIdentity} from './cad_quantity_export_contract.js';
import {cadStreamNext} from './cad_source.js';
export interface CadAreaNativeWindow {offset:number;totalRows:number;rows:string[][]}
const MAX_ROW=12*1024*1024,MAX_PAGE=4*1024*1024;
/** Only the final page proves SHA/count/successful EOF. Consumers must retain
 * their authority and publication fences; earlier pages are staging data. */
export function readCadAreaNativePages(input:{receipt:unknown;expected:CadQuantityExportIdentity;
 content:AsyncIterable<Uint8Array>;signal:AbortSignal}):AsyncGenerator<CadAreaNativeWindow> {
 const receipt=validateCadAreaExportReceipt(input.receipt,{...input.expected}),signal=input.signal,content=input.content;
 async function* pages():AsyncGenerator<CadAreaNativeWindow>{
  const digest=createHash('sha256'),ids=new Set<string>(),decoder=new TextDecoder('utf-8',{fatal:true});
  let bytes=0,count=0,offset=0,pageBytes=0,lineBytes=0;
  let page:string[][]=[],fragments:Buffer[]=[];
  const append=(part:Buffer)=>{lineBytes+=part.length;if(lineBytes>MAX_ROW)throw Error('CAD area native row exceeds its bounded capacity');if(part.length)fragments.push(Buffer.from(part));};
  const iterator=content[Symbol.asyncIterator]();
  try {
   while(true){
    const next=await cadStreamNext(iterator,signal);signal.throwIfAborted();if(next.done)break;
    const chunk=next.value;if(!(chunk instanceof Uint8Array)||!chunk.byteLength)throw Error('Invalid CAD area native byte chunk');
    bytes+=chunk.byteLength;if(bytes>receipt.sizeBytes)throw Error('CAD area native stream exceeds its declared bytes');
    // Bounded private blocks keep later row decoding independent of mutation
    // through an already delivered page or an input chunk's backing buffer.
    for(let base=0;base<chunk.byteLength;base+=65536){
     signal.throwIfAborted();const block=Buffer.from(chunk.subarray(base,Math.min(chunk.byteLength,base+65536)));digest.update(block);let start=0;
     for(let end=0;end<block.length;end++)if(block[end]===10){
      append(block.subarray(start,end));if(!lineBytes)throw Error('Empty CAD area native JSONL row');
      const length=lineBytes,raw=fragments.length===1?fragments[0]!:Buffer.concat(fragments,lineBytes);
      const row:unknown=JSON.parse(decoder.decode(raw));fragments=[];lineBytes=0;start=end+1;
      if(!Array.isArray(row)||row.length!==23||row.some(cell=>typeof cell!=='string')||!row[0]||ids.has(row[0])
       ||row[1]!==`cad-drawing:${receipt.sourceSha256.slice(0,32)}`)throw Error('CAD area native row schema/source/identity changed');
      const evidence:unknown=JSON.parse(row[19]);
      if(!evidence||typeof evidence!=='object'||Array.isArray(evidence)||!('sourceSha256'in evidence)||evidence.sourceSha256!==receipt.sourceSha256)
       throw Error('CAD area native source evidence changed');
      ids.add(row[0]);if(++count>receipt.rowCount)throw Error('CAD area native row count exceeded');
      if(page.length&&(page.length===200||pageBytes+length+1>MAX_PAGE)){
       const current=page;page=[];pageBytes=0;yield {offset,totalRows:receipt.rowCount,rows:current};offset+=current.length;signal.throwIfAborted();
      }
      page.push(row as string[]);pageBytes+=length+1;
     }
     append(block.subarray(start));
    }
   }
   signal.throwIfAborted();
   if(lineBytes||count!==receipt.rowCount||bytes!==receipt.sizeBytes||digest.digest('hex')!==receipt.sha256)
    throw Error('CAD area native SHA/EOF/count mismatch');
   // Hold the last page until the source reports a normal, authenticated EOF.
   yield {offset,totalRows:receipt.rowCount,rows:page};
  }finally{
   if(signal.aborted){try{void iterator.return?.().catch(()=>undefined);}catch{/* Preserve cancellation. */}}
   else await iterator.return?.();
  }
 }
 return pages();
}
