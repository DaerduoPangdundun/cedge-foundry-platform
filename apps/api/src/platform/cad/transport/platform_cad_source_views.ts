import {createHash} from 'node:crypto';
import {normalizeCadProjectUnitPolicy} from '#shared/projects';
import {createBoundedHttpResponseReader} from '#shared/http-response';
import {withRegisteredCadProjectSource,CadSourceSnapshotChangedError} from './platform_cad_transport.js';
import {projectCadSourceViewResult,validateCadSourceViewIdentity,sameCadSourceViewIdentity,type CadSourceViewsEnginePort} from '../cad_source_views_contract.js';
const reader=createBoundedHttpResponseReader();
class CadSourceViewProviderError extends Error {
 constructor(readonly status:number){super('CAD source view provider operation unavailable.');}
}
export function createCadSourceViewsTransport():CadSourceViewsEnginePort {
 return {read:async(input,signal)=>{
  for(const name of ['frameLayer','titleLayer','layoutName'] as const){const v=input[name];if(!v||v!==v.trim()||v.length>256||/[\u0000-\u001f]/u.test(v))throw Error('Invalid CAD source view selection.');}
  const selection={frameLayer:input.frameLayer,titleLayer:input.titleLayer,layoutName:input.layoutName,...(input.includeLineFrames===true?{includeLineFrames:true}:{})};
  const expectedSource=createHash('sha256').update(input.content).digest('hex'),policy=input.projectUnitPolicy?normalizeCadProjectUnitPolicy(input.projectUnitPolicy):null;
  const expectedPolicy=createHash('sha256').update(JSON.stringify(policy)).digest('hex'),deadline=AbortSignal.any([signal,AbortSignal.timeout(180000)]);
  return withRegisteredCadProjectSource(input,deadline,input.authorize,async(source,connection,verify,refreshExpiredSource)=>{
   const post=async(path:string,body:unknown,maxBytes:number)=>{await verify();const response=await fetch(new URL(path,connection.endpoint),{method:'POST',headers:{...connection.headers,'content-type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:deadline});
    const value=await reader.json(response,maxBytes,'CAD source views',{signal:deadline}) as {ok?:boolean;identity?:unknown;result?:unknown};if(!response.ok||value.ok!==true)throw new CadSourceViewProviderError(response.status);await verify();return value;};
   let identityBody={...source,projectUnitPolicy:policy},initial;
   try{initial=await post('cad/transient-view-identity',identityBody,65536);}
   catch(error){
    // Only an expired token before any candidate dispatch can be renewed.
    // Final identity and candidate failures below never enter this retry scope.
    if(!(error instanceof CadSourceViewProviderError)||error.status!==410)throw error;
    identityBody={...await refreshExpiredSource(),projectUnitPolicy:policy};
    initial=await post('cad/transient-view-identity',identityBody,65536);
   }
   const identity=validateCadSourceViewIdentity(initial.identity);
   if(identity.sourceSha256!==expectedSource||identity.unitPolicySha256!==expectedPolicy)throw new CadSourceSnapshotChangedError();
   const response=await post('cad/transient-view-candidates',{...identityBody,identity,...selection},32*1024*1024),result=projectCadSourceViewResult(response.result,identity,selection);
   const final=validateCadSourceViewIdentity((await post('cad/transient-view-identity',identityBody,65536)).identity);if(!sameCadSourceViewIdentity(identity,final))throw new CadSourceSnapshotChangedError();
   // post already closed the final identity IO; the registered-source wrapper
   // owns the final delivery fence. Keep every pre-dispatch fence intact.
   return result;
  });
 }};
}
