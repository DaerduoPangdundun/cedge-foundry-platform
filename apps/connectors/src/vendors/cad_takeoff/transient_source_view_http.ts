import type {IncomingMessage,ServerResponse} from 'node:http';
import type {CadSourcePortAccess,CadTransientSourceHandler} from './transient_upload.js';
import {BuildingModelError} from './modeling/contract.js';
import {CAD_SOURCE_VIEW_IDENTITY_PATH,CAD_SOURCE_VIEW_CANDIDATES_PATH} from './transient_source_views.js';
import {parseQuantitySourceInput} from './transient_quantity_export.js';

/** Private connector protocol. The service bearer is checked before this handler;
 * the platform retains its original account/project authorization and final gate. */
export async function handleTransientSourceViewHttp(request:IncomingMessage,response:ServerResponse,
 ports:Pick<CadTransientSourceHandler,'readSourceLayoutViewIdentity'|'readSourceLayoutViewCandidates'>,
 readBody:(request:IncomingMessage,maxBytes:number)=>Promise<Buffer>,access?:CadSourcePortAccess):Promise<boolean>{
 const path=request.url?.split('?')[0];if(path!==CAD_SOURCE_VIEW_IDENTITY_PATH&&path!==CAD_SOURCE_VIEW_CANDIDATES_PATH)return false;
 const controller=new AbortController(),disconnect=()=>{if(!response.writableFinished)controller.abort();};request.once('aborted',disconnect);response.once('close',disconnect);
 response.setHeader('cache-control','no-store');
 const send=(status:number,value:unknown)=>{const bytes=Buffer.from(JSON.stringify(value));if(bytes.length>32*1024*1024)throw new BuildingModelError('cad_source_view_budget','CAD view result exceeds its delivery budget.',413);
  controller.signal.throwIfAborted();response.statusCode=status;response.setHeader('content-type','application/json; charset=utf-8');response.end(bytes);};
 try{
  if(request.method!=='POST'){send(405,{ok:false,error:'method_not_allowed'});return true;}
  const raw:unknown=JSON.parse((await readBody(request,65536)).toString('utf8'));controller.signal.throwIfAborted();
  if(path===CAD_SOURCE_VIEW_IDENTITY_PATH){const identity=await ports.readSourceLayoutViewIdentity(parseQuantitySourceInput(raw,false),controller.signal,access);send(200,{ok:true,identity});}
  else {const result=await ports.readSourceLayoutViewCandidates(raw as Parameters<CadTransientSourceHandler['readSourceLayoutViewCandidates']>[0],async()=>{controller.signal.throwIfAborted();},controller.signal,access);send(200,{ok:true,result});}
 }catch(error){
  if(response.headersSent||controller.signal.aborted)response.destroy();
  else if(error instanceof BuildingModelError)send(error.status,{ok:false,error:error.code,message:error.message});
  else send(error instanceof SyntaxError?400:error instanceof Error&&error.message==='request_too_large'?413:422,{ok:false,error:'cad_source_view_failed',message:'CAD source view operation failed.'});
 }finally{request.off('aborted',disconnect);response.off('close',disconnect);}
 return true;
}
