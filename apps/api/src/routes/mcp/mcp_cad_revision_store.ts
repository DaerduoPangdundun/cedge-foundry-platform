import {createHash} from "node:crypto";
import {gzipSync,gunzipSync} from "node:zlib";
import {cadDeliveryUnavailable} from "../../platform/mcp/platform_mcp_cad_delivery.js";

const CHUNK_BYTES=16*1024;
const MIN_CONTENT_CHUNK_BYTES=8*1024;
const MAX_CONTENT_CHUNK_BYTES=64*1024;
const gear=new Uint32Array(256);
let state=0x6d2b79f5;
for(let index=0;index<gear.length;index++){
  state^=state<<13;state^=state>>>17;state^=state<<5;
  gear[index]=state;
}
type Chunk={digest:string;bytes:Buffer;references:number;rawBytes:number;compressed:boolean};

export interface CadFileRevision {
  read():Buffer;
  release():void;
}

function contentChunkEnd(bytes:Buffer,offset:number) {
  const end=Math.min(offset+MAX_CONTENT_CHUNK_BYTES,bytes.length);
  let hash=0;
  // STEP edits and DWG 2007 page rewrites move unchanged bytes to new offsets.
  for(let i=offset+MIN_CONTENT_CHUNK_BYTES;i<end;i++){
    hash=(hash<<1)+gear[bytes[i]!]!;
    if((hash&(CHUNK_BYTES-1))===0)return i+1;
  }
  return end;
}

function plain(chunk:Chunk) {
  return chunk.compressed?gunzipSync(chunk.bytes,{maxOutputLength:chunk.rawBytes}):chunk.bytes;
}

export function createCadRevisionStore(format:"dwg"|"step"){
  const families=new Map<string,Map<string,Chunk>>();
  let retainedBytes=0;

  return {
    get retainedBytes(){return retainedBytes;},
    store(family:string,bytes:Buffer,availableBytes:number):CadFileRevision|undefined {
      if(!bytes.length||availableBytes<0)return undefined;
      const existing=families.get(family)??new Map<string,Chunk>();
      const added=new Map<string,Chunk>();
      const manifest:Chunk[]=[];
      const variableBoundaries=format==="step"||bytes.toString("ascii",0,6)==="AC1021";
      let additionalBytes=0;
      for(let offset=0;offset<bytes.length;){
        const end=variableBoundaries?contentChunkEnd(bytes,offset):Math.min(offset+CHUNK_BYTES,bytes.length);
        const slice=bytes.subarray(offset,end);
        offset=end;
        const digest=createHash("sha256").update(slice).digest("hex");
        let chunk=existing.get(digest)??added.get(digest);
        if(chunk){
          if(chunk.rawBytes!==slice.length||!plain(chunk).equals(slice))throw cadDeliveryUnavailable();
        }else{
          const packed=format==="step"?gzipSync(slice,{level:1}):undefined;
          const compressed=packed!==undefined&&packed.length<slice.length;
          const stored=compressed?packed:slice;
          additionalBytes+=stored.length;
          if(additionalBytes>availableBytes)return undefined;
          chunk={digest,bytes:stored,references:0,rawBytes:slice.length,compressed};
          added.set(digest,chunk);
        }
        manifest.push(chunk);
      }

      // Copy only new chunks. Retaining a slice would keep the entire native output alive.
      for(const chunk of added.values()){
        const copy=Buffer.allocUnsafeSlow(chunk.bytes.length);
        chunk.bytes.copy(copy);
        chunk.bytes=copy;
      }
      for(const chunk of manifest)chunk.references++;
      for(const [digest,chunk] of added)existing.set(digest,chunk);
      families.set(family,existing);
      retainedBytes+=additionalBytes;
      const size=bytes.length;

      let chunks:Chunk[]|undefined=manifest;
      return {
        read(){
          if(!chunks)throw cadDeliveryUnavailable();
          const bytes=Buffer.allocUnsafeSlow(size);
          let offset=0;
          for(const chunk of chunks){
            const raw=plain(chunk);
            if(raw.length!==chunk.rawBytes)throw cadDeliveryUnavailable();
            offset+=raw.copy(bytes,offset);
          }
          if(offset!==size)throw cadDeliveryUnavailable();
          return bytes;
        },
        release(){
          const stored=chunks;
          if(!stored)return;
          chunks=undefined;
          for(const chunk of stored){
            if(--chunk.references>0)continue;
            existing.delete(chunk.digest);
            retainedBytes-=chunk.bytes.length;
          }
          if(existing.size===0)families.delete(family);
        }
      };
    }
  };
}
