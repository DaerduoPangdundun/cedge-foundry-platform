import {promisify} from "node:util";
import {gzip,gunzip} from "node:zlib";

const pack=promisify(gzip),unpack=promisify(gunzip);
const ttlMs=10*60_000;

/** Keep only verified native readbacks. The caller binds each key to the source and verified runtime. */
export function createNativeReadbackCache(maxEntries:number,maxBytes:number,maxDecodedBytes:number) {
  const entries=new Map<string,{bytes?:Buffer;metadata?:Buffer;expiresAt:number}>();
  let retainedBytes=0;

  function evict(key:string) {
    const entry=entries.get(key);
    if(!entry)return;
    retainedBytes-=(entry.bytes?.length??0)+(entry.metadata?.length??0);
    entries.delete(key);
  }

  function recent(key:string) {
    const entry=entries.get(key);
    if(!entry)return undefined;
    if(entry.expiresAt<=Date.now()){evict(key);return undefined;}
    entries.delete(key);
    entries.set(key,entry);
    return entry;
  }

  return {
    async read(key:string,signal?:AbortSignal):Promise<Record<string,unknown>|undefined> {
      signal?.throwIfAborted();
      const entry=recent(key);
      if(!entry?.bytes)return undefined;
      const buffer=await unpack(entry.bytes,{maxOutputLength:maxDecodedBytes});
      signal?.throwIfAborted();
      return JSON.parse(buffer.toString("utf8")) as Record<string,unknown>;
    },
    readMetadata(key:string,signal?:AbortSignal):Buffer|undefined {
      signal?.throwIfAborted();
      return recent(key)?.metadata;
    },
    async remember(key:string,value:Record<string,unknown>|undefined,signal?:AbortSignal,metadata?:Buffer) {
      signal?.throwIfAborted();
      const available=maxBytes-(metadata?.length??0);
      if(available<=0)return;
      let bytes:Buffer|undefined;
      if(value){
        const raw=Buffer.from(JSON.stringify(value),"utf8");
        if(raw.length>maxDecodedBytes)return;
        // A large response can remain deliverable without fitting the cache.
        bytes=await pack(raw,{level:1,maxOutputLength:available}).catch(()=>undefined);
        signal?.throwIfAborted();
        if(!bytes)return;
      }else if(metadata){
        const previous=recent(key)?.bytes;
        if(previous&&previous.length<=available)bytes=previous;
      }else return;
      const now=Date.now();
      for(const [old,entry] of entries)if(entry.expiresAt<=now)evict(old);
      evict(key);
      const size=(bytes?.length??0)+(metadata?.length??0);
      while(entries.size>=maxEntries||retainedBytes+size>maxBytes)evict(entries.keys().next().value!);
      entries.set(key,{bytes,metadata,expiresAt:now+ttlMs});
      retainedBytes+=size;
    },
  };
}
