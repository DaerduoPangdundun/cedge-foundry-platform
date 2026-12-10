import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {CAD_MODELING_EXPORT_FORMATS,CAD_MODELING_CHUNK_BYTES,CAD_MODELING_BUNDLE_SCHEMA,CAD_MODELING_BUNDLE_MAGIC,
  CAD_MODELING_BUNDLE_PREFIX_BYTES,CAD_MODELING_BUNDLE_HEADER_BYTES,CAD_MODELING_CACHED_MODEL_BYTES,type CadModelingExportFormat} from './cad_modeling_operation_contract.js';

const sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
interface Export {bytes:Buffer;sha256:string;mediaType:string}
export interface CadModelingExportBundle extends Export {uncompressedSha256:string;uncompressedBytes:number}

/** Optional derived cache, never additional native output or a seventh original export. */
export function createCadModelingExportBundle(exports:ReadonlyMap<CadModelingExportFormat,Export>,byteBudget=CAD_MODELING_CACHED_MODEL_BYTES):CadModelingExportBundle|undefined{
  if(exports.size!==CAD_MODELING_EXPORT_FORMATS.length)throw Error('Model export bundle requires exactly six original exports.');
  let size=0,originalReads=0;
  const entries=CAD_MODELING_EXPORT_FORMATS.map(format=>{
    const item=exports.get(format);if(!item||!item.bytes.length||sha(item.bytes)!==item.sha256)throw Error('Model export bundle member integrity is invalid.');
    const entry={format,mediaType:item.mediaType,sha256:item.sha256,sizeBytes:item.bytes.length,offset:size};
    size+=item.bytes.length;originalReads+=Math.ceil(item.bytes.length/CAD_MODELING_CHUNK_BYTES);return entry;
  });
  const remaining=Math.min(byteBudget,CAD_MODELING_CACHED_MODEL_BYTES)-size;
  if(remaining<32)return undefined;
  const header=Buffer.from(JSON.stringify({schema:CAD_MODELING_BUNDLE_SCHEMA,entries}),'utf8');
  if(header.length>CAD_MODELING_BUNDLE_HEADER_BYTES)return undefined;
  const prefix=Buffer.alloc(CAD_MODELING_BUNDLE_PREFIX_BYTES);
  prefix.write(CAD_MODELING_BUNDLE_MAGIC,0,'ascii');
  prefix.writeUInt32BE(header.length,CAD_MODELING_BUNDLE_MAGIC.length);
  const frame=Buffer.concat([prefix,header,...CAD_MODELING_EXPORT_FORMATS.map(format=>exports.get(format)!.bytes)]);
  let compressed:Buffer;
  try{compressed=gzipSync(frame,{level:1,maxOutputLength:remaining});}
  catch(error){if((error as NodeJS.ErrnoException).code==='ERR_BUFFER_TOO_LARGE')return undefined;throw error;}
  if(compressed.length>remaining||Math.ceil(compressed.length/CAD_MODELING_CHUNK_BYTES)>=originalReads)return undefined;
  return {bytes:compressed,sha256:sha(compressed),mediaType:'application/gzip',uncompressedSha256:sha(frame),uncompressedBytes:frame.length};
}
