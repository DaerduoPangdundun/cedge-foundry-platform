import {sha256CadArtifact} from "../../../shared/cad-preview/cadArtifactDigest";

const SCHEMA="cad-modeling-export-bundle.v1",MAGIC=new TextEncoder().encode("CEDGE-CAD-BUNDLE-V1\n");
const MAX_EXPORT_BYTES=8*1024*1024,MAX_HEADER_BYTES=8192;
const ORDER=["step","brep","obj","parameters","mesh","provenance"];
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const integer=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;
function invalid(reason:string):never{throw Error(`Invalid MCP modeling bundle ${reason}.`);}
const exactKeys=(value:Record<string,unknown>,keys:string[])=>Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

/** Bounded streaming decompression, followed by all six original artifact hashes. */
export async function decodeCadModelingBundle(bytes:Uint8Array,descriptor:Record<string,unknown>,exports:Record<string,unknown>[],signal?:AbortSignal):Promise<Record<string,string>>{
 signal?.throwIfAborted();
 const size=descriptor.uncompressedBytes;
 if(descriptor.schema!==SCHEMA||descriptor.format!=="bundle"||descriptor.encoding!=="gzip"||descriptor.mediaType!=="application/gzip"||!integer(size)||size<MAGIC.length+4||size>MAX_EXPORT_BYTES+MAX_HEADER_BYTES+MAGIC.length+4||!integer(descriptor.sizeBytes)||descriptor.sizeBytes<1||bytes.length!==descriptor.sizeBytes||bytes.length>MAX_EXPORT_BYTES||await sha256CadArtifact(bytes)!==descriptor.sha256)invalid("descriptor or compressed hash");
 const original=new Map(exports.map(item=>[item.format,item]));
 if(exports.length!==6||original.size!==6||ORDER.some(format=>!original.has(format)))invalid("original export identities");
 const reader=new Blob([new Uint8Array(bytes).buffer]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
 const output=new Uint8Array(size);let offset=0;
 const abort=()=>{void reader.cancel(signal?.reason).catch(()=>{});};signal?.addEventListener("abort",abort,{once:true});
 try{
  for(;;){signal?.throwIfAborted();const next=await reader.read();signal?.throwIfAborted();if(next.done)break;
   if(offset+next.value.length>output.length)invalid("decompressed byte budget");output.set(next.value,offset);offset+=next.value.length;
  }
 }finally{signal?.removeEventListener("abort",abort);void reader.cancel().catch(()=>{});reader.releaseLock();}
 if(offset!==size||await sha256CadArtifact(output)!==descriptor.uncompressedSha256)invalid("uncompressed size or hash");
 if(!MAGIC.every((byte,index)=>output[index]===byte))invalid("magic");
 const headerBytes=new DataView(output.buffer).getUint32(MAGIC.length,false),start=MAGIC.length+4+headerBytes;
 if(headerBytes<1||headerBytes>MAX_HEADER_BYTES||start>output.length)invalid("header length");
 const text=new TextDecoder("utf-8",{fatal:true});let header:unknown;
 try{header=JSON.parse(text.decode(output.subarray(MAGIC.length+4,start)));}catch{invalid("header JSON");}
 if(!record(header)||!exactKeys(header,["schema","entries"])||header.schema!==SCHEMA||!Array.isArray(header.entries)||header.entries.length!==6)invalid("manifest");
 const result:Record<string,string>={};let payloadOffset=0;
 for(let index=0;index<ORDER.length;index++){
  const entry=header.entries[index],format=ORDER[index]!,expected=original.get(format)!;
  if(!record(entry)||!exactKeys(entry,["format","mediaType","sha256","sizeBytes","offset"])||entry.format!==format||entry.mediaType!==expected.mediaType||entry.sha256!==expected.sha256||entry.sizeBytes!==expected.sizeBytes||!integer(entry.sizeBytes)||entry.sizeBytes<1||entry.offset!==payloadOffset||payloadOffset+entry.sizeBytes>MAX_EXPORT_BYTES||start+payloadOffset+entry.sizeBytes>output.length)invalid("member identity or bounds");
  const content=output.subarray(start+payloadOffset,start+payloadOffset+entry.sizeBytes);
  if(await sha256CadArtifact(content)!==expected.sha256)invalid("original member hash");
  result[format]=text.decode(content);payloadOffset+=entry.sizeBytes;
 }
 if(start+payloadOffset!==output.length)invalid("trailing bytes");
 signal?.throwIfAborted();return result;
}
