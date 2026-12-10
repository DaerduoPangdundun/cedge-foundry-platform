import {PlatformMcpError,type PlatformMcpClient,type PlatformMcpToolResult} from '../../../shared/platform-mcp';
import {decodeCadSceneBase64} from '../../../shared/cad-preview/cadSceneBase64';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';

const cadUri=/^foundry:\/\/cad-downloads\/v1\/[A-Za-z0-9_-]+\/[^?#/]+\.(?:step|stp)$/iu;
const scopedTools=new Set([
  'cedge_edit_step','cedge_open_saved_cad','cedge_save_cad_export',
  'cedge_find_step_faces','cedge_find_step_edges','cedge_measure_step_face_distance','cedge_align_step_body_to_face',
  'cedge_drill_step','cedge_heal_step_hole','cedge_draft_step_faces','cedge_offset_step_face','cedge_replace_step_face',
  'cedge_split_step_face','cedge_split_step_body','cedge_extrude_step_directional','cedge_merge_step_faces',
  'cedge_remove_step_edge_finish','cedge_resize_step_edge_finish',
]);
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
type StepLink={uri:string;name:string;size:number};

function stepLink(value:unknown):StepLink|undefined{
  const {uri,name,size,mimeType}=record(value);
  if(typeof uri!=='string'||uri.length>8192||!cadUri.test(uri)||typeof name!=='string'
    ||!/^[^/\\\u0000-\u001f\u007f]+\.(?:step|stp)$/iu.test(name)||mimeType!=='model/step'
    ||typeof size!=='number'||!Number.isSafeInteger(size)||size<1)return;
  return {uri,name,size};
}

export async function openCadStepInWorkbench(client:PlatformMcpClient,file:CadProjectDrawing,signal:AbortSignal){
  const options={resourceId:file.resourceId,resourceType:'upload-files' as const,signal};
  const pins=await client.call<{selection:{branchName:string;transactionId:string;catalogSha256:string}}>('platform.files.catalog.v1',{limit:1},options);
  const {branchName,transactionId,catalogSha256}=pins.selection??{};
  if(typeof branchName!=='string'||!branchName||typeof transactionId!=='string'||!transactionId
    ||typeof catalogSha256!=='string'||!/^[a-f0-9]{64}$/u.test(catalogSha256))throw Error('The STEP file catalog is unavailable.');
  const checked=await client.callToolResult('platform.files.inspect.v1',{fileId:file.fileId,branchName,transactionId,catalogSha256},options);
  const details=record(record(record(record(checked.structuredContent).result).data).value);
  const link=[record(checked._meta)['cedge/cadFile'],...(checked.content??[]).filter(item=>item.type==='resource_link')]
    .map(value=>stepLink({...record(value),size:details.sizeBytes})).find(value=>value?.name===file.name);
  if(!link||details.fileId!==file.fileId||details.fileName!==file.name||details.sha256!==file.sha256
    ||file.sizeBytes!==undefined&&link.size!==file.sizeBytes)throw Error('The selected STEP version changed. Refresh the project files.');
  const result=await client.callToolResult('cedge_edit_step',{uri:link.uri,presentation:'app-viewport',
    viewportEncoding:'gzip-index-delta+base64'},{signal});
  const preview=record(result.structuredContent);
  if(preview.kind!=='foundry_cad_step_preview'||preview.uri!==link.uri||preview.stepSha256!==file.sha256)
    throw Error('The STEP preview could not be verified.');
  return {link,result};
}

function downloadStep(name:string,bytes:Uint8Array<ArrayBuffer>){
  const url=URL.createObjectURL(new Blob([bytes],{type:'model/step'}));
  const link=document.createElement('a');
  link.href=url;link.download=name;
  try{link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
}

export function connectCadStepWorkbench(frame:HTMLIFrameElement,client:PlatformMcpClient,
  opened:Awaited<ReturnType<typeof openCadStepInWorkbench>>,signal:AbortSignal,onSaved:()=>void,onReady:()=>void){
  const links=new Map<string,StepLink>([[opened.link.uri,opened.link]]);
  const authorizedUris=new Set<string>([opened.link.uri]);
  const pending=new Set<string>();
  let initialized=false,ready=false;
  function post(payload:Record<string,unknown>){
    if(!signal.aborted)frame.contentWindow?.postMessage({jsonrpc:'2.0',...payload},'*');
  }
  function recordResult(result:PlatformMcpToolResult){
    const content=record(result.structuredContent);
    const uri=content.uri;
    if(typeof uri==='string'&&uri.length<=8192&&cadUri.test(uri))authorizedUris.add(uri);
    for(const candidate of [content.file,content.download,record(result._meta)['cedge/cadFile']]){
      const link=stepLink(candidate);
      if(link){authorizedUris.add(link.uri);links.set(link.uri,link);}
    }
    if(content.kind==='foundry_cad_export_saved')onSaved();
  }
  function authorizedCall(params:Record<string,unknown>){
    const name=params.name;
    const args=record(params.arguments);
    const tool=name==='cedge_execute'?args.name:name;
    const input=name==='cedge_execute'?record(args.arguments):args;
    if(typeof name!=='string'||typeof tool!=='string'||!scopedTools.has(tool)
      ||typeof input.uri!=='string'||!authorizedUris.has(input.uri)||'scope'in args||'scope'in input)
      throw Error('This request is outside the selected STEP workspace.');
    return client.callToolResult(name,args,{signal});
  }
  async function execute(id:string,method:unknown,params:Record<string,unknown>){
    if(pending.has(id))return;
    pending.add(id);
    try{
      if(method==='tools/call'){
        const result=await authorizedCall(params);
        signal.throwIfAborted();
        recordResult(result);
        post({id,result});
      }else if(method==='ui/download-file'){
        const entries=params.contents;
        const uri=Array.isArray(entries)&&entries.length===1?record(entries[0]).uri:undefined;
        const link=typeof uri==='string'?links.get(uri):undefined;
        if(!link)throw Error('This STEP download is outside the current workspace.');
        const resource=record((await client.readResource(link.uri,{signal})).contents[0]);
        if(resource.uri!==link.uri||resource.mimeType!=='model/step'||typeof resource.blob!=='string')
          throw Error('The STEP download could not be verified.');
        const bytes=decodeCadSceneBase64(resource.blob);
        if(bytes.length!==link.size)throw Error('The STEP download size changed.');
        signal.throwIfAborted();
        downloadStep(link.name,bytes);
        post({id,result:{}});
      }else post({id,error:{code:-32601,message:'Unsupported STEP workspace request.'}});
    }catch(error){
      if(error instanceof PlatformMcpError&&error.kind==='tool'&&Object.keys(record(error.details)).length)
        post({id,result:error.details});
      else post({id,error:{code:-32000,message:error instanceof Error?error.message:'The STEP request failed.'}});
    }finally{pending.delete(id);}
  }
  function receive(event:MessageEvent){
    if(signal.aborted||event.source!==frame.contentWindow||event.origin!=='null')return;
    const {jsonrpc,id,method,params}=record(event.data);
    if(jsonrpc!=='2.0')return;
    if(method==='ui/notifications/initialized'&&initialized&&!ready){
      ready=true;
      post({method:'ui/notifications/tool-result',params:opened.result});
      onReady();
      return;
    }
    if(typeof id!=='string'||!/^cedge-ui-\d{1,12}$/u.test(id))return;
    if(method==='ui/initialize'&&!initialized){
      if(record(params).protocolVersion!=='2026-01-26')return;
      initialized=true;
      post({id,result:{protocolVersion:'2026-01-26',hostInfo:{name:'Cedge Web',version:'1.0.0'},
        hostCapabilities:{serverTools:{},downloadFile:{}},hostContext:{displayMode:'fullscreen'}}});
    }else if(ready)void execute(id,method,record(params));
  }
  window.addEventListener('message',receive);
  return ()=>window.removeEventListener('message',receive);
}
