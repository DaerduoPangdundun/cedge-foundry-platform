import {createBoundedHttpResponseReader} from '#shared/http-response';
import type {CadCompleteProjectionEnginePort,CadQuantityExportEnginePort,CadQuantityExportIdentity,CadQuantityExportReceipt} from '../cad_quantity_export_contract.js';
import {withRegisteredCadProjectSource} from './platform_cad_transport.js';
import {CadError} from '../cad_source.js';
const reader=createBoundedHttpResponseReader();
const hash=(value:unknown)=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
function identity(value:unknown):CadQuantityExportIdentity {
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid CAD export preflight');
  const v=value as Record<string,unknown>;
  if(![v.sourceSha256,v.runtimeSha256,v.kernelSha256,v.unitPolicySha256].every(hash)||
    !['cad-scene.v1','cad-scene.v2'].includes(String(v.sceneVersion)))throw Error('Invalid CAD export preflight');
  return {sourceSha256:v.sourceSha256 as string,runtimeSha256:v.runtimeSha256 as string,kernelSha256:v.kernelSha256 as string,
    unitPolicySha256:v.unitPolicySha256 as string,sceneVersion:v.sceneVersion as string};
}
const equal=(a:CadQuantityExportIdentity,b:CadQuantityExportIdentity)=>
  a.sourceSha256===b.sourceSha256&&a.runtimeSha256===b.runtimeSha256&&a.kernelSha256===b.kernelSha256&&a.unitPolicySha256===b.unitPolicySha256&&a.sceneVersion===b.sceneVersion;

export function createCadCompleteQuantityTransport():CadQuantityExportEnginePort {
  const nativeRows=process.env.PLATFORM_CAD_PARQUET_NATIVE_STREAM_ENABLED?.trim()==='true';
  return {...createCadCompleteProjectionTransport<CadQuantityExportReceipt>('quantity',nativeRows),deliveryFormat:'parquet'};
}
/** Shared registered-source lease, successful-EOF and final identity protocol. */
export function createCadCompleteProjectionTransport<Receipt>(kind:'quantity'|'area',nativeRows=false):CadCompleteProjectionEnginePort<Receipt> {
  const readIdentity=async(source:{sourceToken:string;sourceSha256:string},connection:{endpoint:string;headers:Record<string,string>},
    projectUnitPolicy:Parameters<CadQuantityExportEnginePort['preflight']>[0]['projectUnitPolicy'],signal:AbortSignal)=>{
    const response=await fetch(new URL(`cad/transient-${kind}-identity`,connection.endpoint),{method:'POST',headers:{...connection.headers,'content-type':'application/json'},
      body:JSON.stringify({...source,projectUnitPolicy}),redirect:'error',signal});
    const result=await reader.json(response,1024*1024,'CAD export preflight',{signal}) as {ok?:boolean;identity?:unknown};
    if(!response.ok||result.ok!==true)throw new CadError('cad_export_unavailable','CAD complete quantity preflight unavailable',503);
    const value=identity(result.identity);if(value.sourceSha256!==source.sourceSha256)throw Error('CAD export preflight source changed');
    return value;
  };
  const preflight:CadQuantityExportEnginePort['preflight']=(input,signal)=>
    withRegisteredCadProjectSource(input,signal,input.authorize,async(source,connection,verify)=>{
      const resultIdentity=await readIdentity(source,connection,input.projectUnitPolicy,signal);
      await verify();return resultIdentity;
    });
  return {preflight,consume:async(input,consumer,signal)=>{
    const deadline=AbortSignal.any([signal,AbortSignal.timeout(180_000)]);
    return withRegisteredCadProjectSource(input,deadline,input.authorize,async(source,connection,verify)=>{
      const response=await fetch(new URL(`cad/transient-${kind}-export`,connection.endpoint),{method:'POST',headers:{...connection.headers,'content-type':'application/json'},
        body:JSON.stringify({...source,projectUnitPolicy:input.projectUnitPolicy,identity:input.identity,...(kind==='quantity'&&nativeRows?{nativeRows:true}:{})}),redirect:'error',signal:deadline});
      try {
        if(kind==='quantity'&&response.status===413){
          const failure=await reader.json(response,4096,'CAD quantity export refusal',{signal:deadline}) as {ok?:boolean;error?:string};
          if(failure.ok===false&&failure.error==='cad_quantity_export_limit'){
            await verify();
            throw new CadError('cad_quantity_export_limit','Complete CAD quantity evidence exceeds the export row or byte limit.',413);
          }
        }
        const header=response.headers.get(`x-cad-${kind}-metadata`);
        if(!response.ok||!response.body||response.headers.has('content-length')||
          response.headers.get('content-type')?.split(';')[0]?.trim()!=='application/x-ndjson'||
          !header||header.length>16384||!/^[A-Za-z0-9_-]+$/.test(header))throw Error('Invalid CAD complete quantity streaming response');
        const raw=Buffer.from(header,'base64url');
        if(raw.toString('base64url')!==header)throw Error('Noncanonical CAD export metadata encoding');
        const metadata=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)) as Receipt;
        let active=true,ended=false,started=false,validated=false;
        let opened:ReadableStreamDefaultReader<Uint8Array>|undefined;
        const body=response.body;
        const chunks:AsyncIterable<Uint8Array>={async *[Symbol.asyncIterator](){
          if(!active||started)throw Error('CAD export transport scope closed or already consumed');
          started=true;const stream=body.getReader();opened=stream;
          try {while(true){deadline.throwIfAborted();if(!active)throw Error('CAD export transport scope closed');
            const item=await stream.read();if(item.done){ended=true;break;}yield item.value;
          }}finally{await stream.cancel().catch(()=>undefined);stream.releaseLock();}
        }};
        try {
          const result=await consumer({metadata,chunks,validateBeforePublish:async()=>{
            if(!active||!ended)throw Error('CAD export has not reached authenticated successful EOF');
            await verify();
            // Reuse this lease; acquiring a second admission while streaming can deadlock at capacity.
            const current=await readIdentity(source,connection,input.projectUnitPolicy,deadline);
            if(!equal(current,input.identity))throw Error('CAD export final source/runtime identity changed');
            await verify();validated=true;
          }});
          if(!ended||!validated)throw Error('CAD export consumer did not complete validated EOF');
          return result;
        }finally{active=false;if(opened){await opened.cancel().catch(()=>undefined);opened.releaseLock();}}
      }finally{await response.body?.cancel().catch(()=>undefined);}
    });
  }};
}
