import {freeApplicationComparisonRegionRequest,readFreeApplicationComparisonRegion,type FreeApplicationComparisonRegionBinding,type FreeApplicationComparisonRegionRequest} from './freeApplicationComparisonRegion';

type Tile=Pick<FreeApplicationComparisonRegionRequest,'bounds'|'pixelsPerPagePoint'>;
export type FreeApplicationComparisonBatchRequest=Pick<FreeApplicationComparisonRegionRequest,'sha256'|'comparisonSha256'|'pageFingerprint'>&{tiles:Tile[]};
export type FreeApplicationComparisonBatchTile=Awaited<ReturnType<typeof readFreeApplicationComparisonRegion>>;
const MAX_BYTES=6*1024*1024,MAX_HEADER=8192;
function fail():never{throw new Error('The bounded comparison batch no longer matches its current source, policy or tile directory.');}
function object(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))fail();return v as Record<string,unknown>;}
function keys(v:unknown,names:string[]){const o=object(v),actual=Object.keys(o);if(actual.length!==names.length||names.some(n=>!Object.hasOwn(o,n)))fail();return o;}
function sha(v:unknown):string{if(typeof v!=='string'||!/^[a-f0-9]{64}$/u.test(v))fail();return v;}
function integer(v:unknown,min:number,max:number):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)fail();return v;}
function items(v:unknown):unknown[]{if(!Array.isArray(v)||v.length<1||v.length>2||Array.from({length:v.length},(_,i)=>i).some(i=>!Object.hasOwn(v,i)))fail();return v;}
const digest=async(value:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(value)))).map(n=>n.toString(16).padStart(2,'0')).join('');

export function freeApplicationComparisonBatchRequest(value:unknown):FreeApplicationComparisonBatchRequest{
 const v=keys(value,['sha256','comparisonSha256','pageFingerprint','tiles']),tiles=items(v.tiles).map(raw=>{
  const t=keys(raw,['bounds','pixelsPerPagePoint']);return freeApplicationComparisonRegionRequest({sha256:v.sha256,comparisonSha256:v.comparisonSha256,pageFingerprint:v.pageFingerprint,...t});
 });
 if(tiles.some(t=>t.pixelsPerPagePoint!==tiles[0]!.pixelsPerPagePoint)||new Set(tiles.map(t=>JSON.stringify(t.bounds))).size!==tiles.length)fail();
 const first=tiles[0]!;return{sha256:first.sha256,comparisonSha256:first.comparisonSha256,pageFingerprint:first.pageFingerprint,tiles:tiles.map(({bounds,pixelsPerPagePoint})=>({bounds:[...bounds],pixelsPerPagePoint}))};
}

async function boundedBytes(response:Response,size:number,signal?:AbortSignal):Promise<Uint8Array<ArrayBuffer>>{
 if(!response.body)fail();const reader=response.body.getReader(),chunks:Uint8Array[]=[];let count=0,cancellation:Promise<void>|undefined;
 const cancel=()=>cancellation??=reader.cancel().catch(()=>{});
 signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
 try{for(;;){signal?.throwIfAborted();const next=await reader.read();signal?.throwIfAborted();if(next.done)break;count+=next.value.byteLength;if(count>size||count>MAX_BYTES)fail();chunks.push(next.value);}if(count!==size)fail();}
 catch(error){await cancel();throw error;}finally{signal?.removeEventListener('abort',cancel);if(cancellation)await cancellation;reader.releaseLock();}
 const bytes=new Uint8Array(size);let cursor=0;for(const chunk of chunks){bytes.set(chunk,cursor);cursor+=chunk.length;}return bytes;
}

/** One bounded response, then the existing complete single-tile validator for every member. No images or partial values escape on failure. */
export async function readFreeApplicationComparisonBatch(response:Response,expected:{request:FreeApplicationComparisonBatchRequest;binding:FreeApplicationComparisonRegionBinding},signal?:AbortSignal):Promise<readonly FreeApplicationComparisonBatchTile[]>{
 try{
  signal?.throwIfAborted();const captured=structuredClone(expected),request=freeApplicationComparisonBatchRequest(captured.request),binding=captured.binding;
  if(!response.ok||response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()!=='application/octet-stream'||response.headers.has('content-disposition'))fail();
  const cache=(response.headers.get('cache-control')??'').toLowerCase().split(',').map(v=>v.trim());if(!cache.includes('private')||!cache.includes('no-store'))fail();
  const length=response.headers.get('content-length');if(!length||!/^\d+$/u.test(length))fail();const size=integer(Number(length),99*request.tiles.length,MAX_BYTES),contentSha=sha(response.headers.get('x-content-sha256'));
  const raw=response.headers.get('x-comparison-region-batch-metadata');if(!raw||raw.length>MAX_HEADER||/[^\x20-\x7e]/u.test(raw))fail();let parsed:unknown;try{parsed=JSON.parse(raw);}catch{fail();}
  const m=keys(parsed,['schemaVersion','kind','resultId','resultSha256','comparisonSha256','tiles','sizeBytes','contentSha256','displayOnly','quantityEligible','parentStatisticsUnchanged']);
  if(m.schemaVersion!==1||m.kind!=='drawing_document_comparison_batch_preview'||m.resultId!==binding.resultId||m.resultSha256!==binding.resultSha256||m.comparisonSha256!==binding.comparisonSha256||m.sizeBytes!==size||m.contentSha256!==contentSha||m.displayOnly!==true||m.quantityEligible!==false||m.parentStatisticsUnchanged!==true)fail();
  const directory=items(m.tiles);if(directory.length!==request.tiles.length)fail();let end=0;
  const tiles=directory.map((raw,i)=>{const t=keys(raw,['tileIndex','offset','sizeBytes','metadata']);if(t.tileIndex!==i||t.offset!==end)fail();const tileSize=integer(t.sizeBytes,99,size),metadata=object(t.metadata);end+=tileSize;if(end>size||metadata.sizeBytes!==tileSize)fail();sha(metadata.contentSha256);return{offset:Number(t.offset),size:tileSize,metadata};});if(end!==size)fail();
  const bytes=await boundedBytes(response,size,signal);if(await digest(bytes)!==contentSha)fail();signal?.throwIfAborted();
  const controller=new AbortController(),cancel=()=>controller.abort(signal?.reason);signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
  try{
   const settled=await Promise.allSettled(tiles.map(async(t,i)=>{try{
    const tileRequest=freeApplicationComparisonRegionRequest({sha256:request.sha256,comparisonSha256:request.comparisonSha256,pageFingerprint:request.pageFingerprint,...request.tiles[i]!});
    const tileResponse=new Response(bytes.slice(t.offset,t.offset+t.size),{status:200,headers:{'Content-Type':'application/octet-stream','Content-Length':String(t.size),'Cache-Control':'private, no-store','X-Content-Sha256':String(t.metadata.contentSha256),'X-Comparison-Region-Metadata':JSON.stringify(t.metadata)}});
    return await readFreeApplicationComparisonRegion(tileResponse,{request:tileRequest,binding},controller.signal);
   }catch(error){controller.abort(error);throw error;}}));
   signal?.throwIfAborted();const values:FreeApplicationComparisonBatchTile[]=[];for(const result of settled){if(result.status==='rejected')throw result.reason;values.push(result.value);}return Object.freeze(values);
  }finally{signal?.removeEventListener('abort',cancel);}
 }catch(error){try{await response.body?.cancel();}catch{}throw error;}
}
