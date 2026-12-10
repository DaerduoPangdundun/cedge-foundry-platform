import type {PlatformBlobStore} from '../../core/persistence/platform_blob_store.js';
import type {CadQuantityExportReceipt} from './cad_quantity_export_contract.js';
import {CAD_QUANTITY_PARQUET_MEDIA_TYPE} from './cad_quantity_export_contract.js';
import {cadStreamNext} from './cad_source.js';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdtemp,open,rm,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Writable} from 'node:stream';
import {ParquetSchema,ParquetWriter} from '@shanghaikid/parquetjs';
export type {CadQuantityExportReceipt} from './cad_quantity_export_contract.js';

export const CAD_COMPLETE_QUANTITY_FIELDS=['quantityId','drawingId','entityId','sourceInstanceEntityId','handle','containerType','containerName','layer','entityType','definitionName','quantityScope','quantityKind','sourceValue','sourceUnitCode','normalizedValue','normalizedUnit','calculation','geometrySource','methodVersion','evidenceJson'] as const;

/** Complete native 20-column JSONL; publication remains conditional on final authority. */
export async function storeCadQuantityExport(input:{
  store:PlatformBlobStore; content:AsyncIterable<Uint8Array>; receipt:CadQuantityExportReceipt;
  format?:'parquet';
  /** Pins obtained before export; never populate these from the export receipt itself. */
  expected:{sourceSha256:string;runtimeSha256:string;unitPolicySha256:string;sceneVersion:string};
  validateSourceBeforePublish:()=>Promise<void>;
  authorize:()=>Promise<void>; signal:AbortSignal;
  observeRow?:(row:readonly string[])=>void;
}) {
  const receipt=structuredClone(input.receipt),signal=input.signal;
  const expected={...input.expected};
  // The native transport and the delivered file have independent byte budgets.
  const nativeByteLimit=(input.format==='parquet'?512:128)*1024*1024;
  if(!input.store.writeStream)throw Error('CAD complete export requires streaming blob storage');
  if(receipt.kind!=='cad.complete-quantity-export.v1'||receipt.format!=='cad.quantity-string-cells.jsonl.v1'||
      !Array.isArray(receipt.schema)||receipt.schema.length!==20||new Set(receipt.schema.map(f=>f.name)).size!==20||
      receipt.schema.some((f,i)=>f.name!==CAD_COMPLETE_QUANTITY_FIELDS[i]||f.type!==([12,13,14].includes(i)?'DOUBLE':'CHAR'))||
      !['cad-scene.v1','cad-scene.v2'].includes(receipt.sceneVersion)||
      ![receipt.sourceSha256,receipt.runtimeSha256,receipt.sha256,receipt.unitPolicySha256].every(v=>/^[a-f0-9]{64}$/.test(v)) ||
      !Number.isSafeInteger(receipt.sizeBytes)||receipt.sizeBytes<0||receipt.sizeBytes>nativeByteLimit ||
      !Number.isSafeInteger(receipt.rowCount)||receipt.rowCount<0||receipt.rowCount>1_000_000)
    throw Error('Invalid CAD complete export receipt');
  if(receipt.sourceSha256!==expected.sourceSha256 || receipt.runtimeSha256!==expected.runtimeSha256 ||
      receipt.unitPolicySha256!==expected.unitPolicySha256||receipt.sceneVersion!==expected.sceneVersion)
    throw Error('CAD export receipt differs from the selected source, runtime or unit policy');
  await input.authorize();signal.throwIfAborted();
  let complete=false,rows=0,bytes=0;
  async function* checked(onRow?:(row:string[],lineBytes:number)=>Promise<void>) {
    let pending=Buffer.alloc(0),pendingBytes=0;
    const append=(fragment:Uint8Array)=>{
      const needed=pendingBytes+fragment.byteLength;
      if(needed>32*1024*1024)throw Error('CAD export row exceeds its evidence budget');
      if(needed>pending.length){
        const next=Buffer.allocUnsafe(Math.min(32*1024*1024,Math.max(needed,pending.length*2,65536)));
        pending.copy(next,0,0,pendingBytes);pending=next;
      }
      pending.set(fragment,pendingBytes);pendingBytes=needed;
    };
    const validate=(line:Buffer)=>{
      if(line.length>32*1024*1024)throw Error('CAD export row exceeds its evidence budget');
      const text=new TextDecoder('utf-8',{fatal:true}).decode(line);
      const row:unknown=JSON.parse(text);
      if(!Array.isArray(row)||row.length!==20||row.some(v=>typeof v!=='string'))
        throw Error('CAD complete export requires exact 20-column string rows');
      if(++rows>receipt.rowCount)throw Error('CAD export exceeds its declared row count');
      input.observeRow?.(row as string[]);
      return row as string[];
    };
    const iterator=input.content[Symbol.asyncIterator]();
    try {while(true) {
      const next=await cadStreamNext(iterator,signal);
      if(next.done)break;
      const chunk=next.value;
      signal.throwIfAborted();
      bytes+=chunk.byteLength;
      if(bytes>receipt.sizeBytes)throw Error('CAD export exceeds its declared byte count');
      // Parse bounded rows, but hand the original bytes to storage unchanged.
      let start=0;
      for(let end=0;end<chunk.byteLength;end++)if(chunk[end]===10){
        if(pendingBytes+end-start>32*1024*1024)throw Error('CAD export row exceeds its evidence budget');
        if(pendingBytes)append(chunk.subarray(start,end));
        const line=pendingBytes?pending.subarray(0,pendingBytes):Buffer.from(chunk.buffer,chunk.byteOffset+start,end-start);
        const row=validate(line);
        if(onRow)await onRow(row,line.length);
        pendingBytes=0;start=end+1;
      }
      append(chunk.subarray(start));
      yield chunk;
    }} finally {
      if(signal.aborted){try{void iterator.return?.().catch(()=>undefined);}catch{/* Preserve cancellation. */}}
      else await iterator.return?.();
    }
    signal.throwIfAborted();
    if(pendingBytes||rows!==receipt.rowCount||bytes!==receipt.sizeBytes)
      throw Error('CAD export ended before its declared complete JSONL boundary');
    complete=true;
  }
  if(input.format==='parquet'){
    const directory=await mkdtemp(join(tmpdir(),'cad-quantity-parquet-'));
    const path=join(directory,'quantity.parquet');
    try{
      const file=await open(path,'wx',0o600);
      const encodedHash=createHash('sha256'),nativeHash=createHash('sha256');
      let encodedBytes=0,groupBytes=0,groupRows=0;
      const quantityIds=new Set<string>();
      const output=new Writable({write(chunk:Buffer,_encoding,callback){
        encodedBytes+=chunk.length;
        if(signal.aborted||encodedBytes>128*1024*1024){callback(Error('CAD quantity Parquet write aborted or exceeds its byte budget'));return;}
        encodedHash.update(chunk);
        void file.writeFile(chunk).then(()=>callback(),callback);
      }});
      output.on('error',()=>undefined); // Parquet's write callbacks propagate the failure to the owner.
      try{
        const writer=await ParquetWriter.openStream(new ParquetSchema({sourceRow:{type:'INT32'},
          ...Object.fromEntries(CAD_COMPLETE_QUANTITY_FIELDS.map(name=>[name,{type:'UTF8',compression:'GZIP',
            ...(name==='evidenceJson'?{statistics:false}:{})}]))}),
          output as unknown as Parameters<typeof ParquetWriter.openStream>[1],{rowGroupSize:256,pageSize:32});
        for(const [key,value] of Object.entries({sourceSha256:receipt.sourceSha256,runtimeSha256:receipt.runtimeSha256,
          unitPolicySha256:receipt.unitPolicySha256,nativeJsonlSha256:receipt.sha256,nativeRowCount:String(receipt.rowCount),candidateOnly:'true',quantityEligible:'false'}))
          writer.setMetadata(key,value);
        for await(const chunk of checked(async(row,lineBytes)=>{
          signal.throwIfAborted();
          const id=row[0];
          if(!id||quantityIds.has(id))throw Error('CAD export contains missing or duplicate quantity IDs');
          quantityIds.add(id);
          groupRows++;groupBytes+=lineBytes;
          if(groupBytes>=8*1024*1024||groupRows===256)writer.setRowGroupSize(groupRows);
          await writer.appendRow({sourceRow:rows-1,...Object.fromEntries(CAD_COMPLETE_QUANTITY_FIELDS.map((name,index)=>[name,row[index]]))});
          if(groupBytes>=8*1024*1024||groupRows===256){groupBytes=0;groupRows=0;writer.setRowGroupSize(256);}
        }))nativeHash.update(chunk);
        if(!complete||nativeHash.digest('hex')!==receipt.sha256)throw Error('CAD export native SHA differs from its receipt');
        signal.throwIfAborted();
        await writer.close();
      }finally{output.destroy();await file.close();}
      const sha256=encodedHash.digest('hex');
      return await input.store.writeStream({collection:'cad-quantity-exports',content:createReadStream(path,{signal}),fileName:'quantity.parquet',
        mediaType:CAD_QUANTITY_PARQUET_MEDIA_TYPE,metadata:{...receipt,storedFormat:'parquet',candidateOnly:true,quantityEligible:false},
        validateBeforePublish:async evidence=>{
          signal.throwIfAborted();
          if(evidence.sha256!==sha256||evidence.sizeBytes!==encodedBytes)throw Error('CAD quantity Parquet changed before publication');
          await input.validateSourceBeforePublish();
          await input.authorize();signal.throwIfAborted();
        }});
    }finally{await rm(path,{force:true});await rmdir(directory);}
  }
  return input.store.writeStream({collection:'cad-quantity-exports',content:checked(),fileName:'quantity-primitives.jsonl',
    mediaType:'application/x-ndjson',metadata:{...receipt,candidateOnly:true,quantityEligible:false},
    validateBeforePublish:async evidence=>{
      signal.throwIfAborted();
      if(!complete||evidence.sha256!==receipt.sha256||evidence.sizeBytes!==receipt.sizeBytes)
        throw Error('CAD export publication hash or EOF differs from its receipt');
      await input.validateSourceBeforePublish();
      await input.authorize();signal.throwIfAborted();
    }});
}
