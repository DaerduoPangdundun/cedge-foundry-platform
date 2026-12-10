import {CAD_SCENE_BINARY_DELIVERY,CAD_SCENE_BINARY_MAX_BYTES} from '#shared/agents';
import {apiFetch} from '../../../shared/api';

type SceneDelivery = {
  projectId:string;resourceId:string;fileId:string;sourceSha256:string;jobId:string;revision:number;attempt:number;
  expectedCatalogSha256:string;expectedUnitPolicySha256:string;expectedEngineRevision:string;
  artifact:{sizeBytes:number;sha256:string;mediaType:string;scene:Readonly<Record<string,unknown>>};
};

const isRecord=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const sameFields=(value:unknown,pin:Readonly<Record<string,unknown>>)=>isRecord(value)&&
  Object.keys(value).length===Object.keys(pin).length&&Object.entries(pin).every(([key,field])=>Object.hasOwn(value,key)&&value[key]===field);

/** A transport read only. The caller still admits the SHA, gzip, source and coverage in the scene worker. */
export async function readCadMcpSceneDelivery(pin:SceneDelivery,outer?:AbortSignal):Promise<Uint8Array<ArrayBuffer>>{
  const deadline=AbortSignal.timeout(120_000),signal=outer?AbortSignal.any([outer,deadline]):deadline;
  signal.throwIfAborted();
  const size=pin.artifact.sizeBytes;
  if(pin.artifact.mediaType!=='application/gzip'||!Number.isSafeInteger(size)||size<=0||size>CAD_SCENE_BINARY_MAX_BYTES)
    throw Error('Invalid CAD scene delivery bounds.');
  const {projectId,resourceId,fileId,sourceSha256,jobId,revision,attempt,expectedCatalogSha256,expectedUnitPolicySha256,expectedEngineRevision}=pin;
  const resourceType='upload-files';
  const query=new URLSearchParams({representation:CAD_SCENE_BINARY_DELIVERY,projectId,resourceId,resourceType,fileId,sourceSha256,
    jobId,revision:String(revision),expectedCatalogSha256,expectedUnitPolicySha256,expectedEngineRevision});
  const response=await apiFetch('/api/mcp/cad/result?'+query,{signal,redirect:'error',cache:'no-store',headers:{Accept:'application/gzip'}});
  let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
  const cancel=()=>{try{void (reader?reader.cancel(signal.reason):response.body?.cancel(signal.reason))?.catch(()=>undefined);}catch{/* Keep the delivery outcome. */}};
  signal.addEventListener('abort',cancel,{once:true});
  try{
    signal.throwIfAborted();
    if(response.status!==200||response.redirected||!response.body||response.headers.get('content-type')?.split(';')[0]?.trim()!=='application/gzip')
      throw Error(`CAD scene delivery was refused (${response.status}).`);
    const encoded=response.headers.get('x-cad-result-metadata');
    if(!encoded||encoded.length>8192||!/^[A-Za-z0-9_-]+$/u.test(encoded))throw Error('Invalid CAD scene delivery metadata.');
    const decoded=Uint8Array.from(atob(encoded.replace(/-/g,'+').replace(/_/g,'/')),value=>value.charCodeAt(0));
    const metadata:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decoded));
    if(!isRecord(metadata)||metadata.kind!==CAD_SCENE_BINARY_DELIVERY||metadata.action!=='scene'||metadata.jobId!==jobId||
      metadata.revision!==revision||metadata.attempt!==attempt||!isRecord(metadata.artifact)||metadata.artifact.sha256!==pin.artifact.sha256||
      metadata.artifact.sizeBytes!==size||metadata.artifact.mediaType!=='application/gzip'||!sameFields(metadata.artifact.scene,pin.artifact.scene)||
      !sameFields(metadata.source,{projectId,resourceId,resourceType,fileId,sourceSha256,catalogSha256:expectedCatalogSha256,
        unitPolicySha256:expectedUnitPolicySha256,engineRevision:expectedEngineRevision}))throw Error('CAD scene delivery does not match the completed job.');
    const bytes=new Uint8Array(size);reader=response.body.getReader();let offset=0;
    // A complete byte count is provisional: the server closes normally only
    // after the delivery fence. Wait for clean EOF before returning any bytes.
    for(;;){
      const next=await reader.read();signal.throwIfAborted();if(next.done)break;
      if(next.value.byteLength>size-offset)throw Error('CAD scene delivery exceeds its declared size.');
      bytes.set(next.value,offset);offset+=next.value.byteLength;
    }
    if(offset!==size)throw Error('CAD scene delivery ended before its declared size.');
    return bytes;
  }finally{
    signal.removeEventListener('abort',cancel);cancel();reader?.releaseLock();
  }
}
