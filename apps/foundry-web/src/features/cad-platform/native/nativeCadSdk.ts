import type {PlatformApplicationLaunchResponse} from '#shared/applications';
import type {PlatformProjectResourceListResponse} from '../../../shared/types';
import {apiGet} from '../../../shared/api';
import {createFreeApplicationBridge} from '../../free-application/bridge/freeApplicationClient';
import {FreeApplicationOperationError, freeApplicationPhase, withFreeApplicationPhase} from '../../free-application/bridge/freeApplicationErrors';
import {projectFreeApplications} from '../../free-application/bridge/freeApplicationWorkspaceModel';
import {uploadCadMcpFile} from './cadMcpUpload';

export type CadNativeLaunch = PlatformApplicationLaunchResponse;
export type CadNativeReviewEvent = {taskId:string;resultId:string;document:Record<string,unknown>};
export type CadNativeUnitsEvent = {sourceSha256:string;revision:string};
export type CadNativeApplicationToolsEvent = {taskId:string;resultId:string;sourceSha256:string};
type BridgeOptions = Parameters<typeof createFreeApplicationBridge>[1];
type Payload = Record<string,unknown>;

/** Only metadata is read. The publication remains the persistence and Agent capability owner. */
export async function loadCadNativeLaunch(projectId:string,signal?:AbortSignal):Promise<CadNativeLaunch|null>{
  if(!projectId.trim())return null;
  const resources:PlatformProjectResourceListResponse['items']=[],cursors=new Set<string>();
  let cursor:string|undefined;
  for(let index=0;index<100;index++){
    signal?.throwIfAborted();
    const query=new URLSearchParams({resourceType:'runtime-free-application',limit:'100',...(cursor?{cursor}:{})});
    const page=await apiGet<PlatformProjectResourceListResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources?${query}`,{retry:false,dedupe:false,signal});
    resources.push(...page.items);
    cursor=page.page.nextCursor??undefined;
    if(!cursor)break;
    if(cursors.has(cursor)||index===99)throw new FreeApplicationOperationError('SERVICE_UNAVAILABLE','load_application',503);
    cursors.add(cursor);
  }
  const candidates=projectFreeApplications(resources,projectId).filter(item=>item.publication.slug==='cad-cost');
  if(!candidates.length)return null;
  if(candidates.length!==1)throw new FreeApplicationOperationError('BINDING_CHANGED','load_application',409);
  const candidate=candidates[0]!;
  const launch=await apiGet<CadNativeLaunch>(`/api/free-apps/${encodeURIComponent(candidate.resourceId)}/launch?${new URLSearchParams({projectId})}`,{retry:false,dedupe:false,signal});
  assertCadNativeLaunch(launch,projectId);
  if(launch.binding.resourceId!==candidate.resourceId||launch.binding.applicationVersion!==candidate.publication.version||launch.artifact.sha256!==candidate.publication.artifact.sha256)
    throw new FreeApplicationOperationError('PUBLICATION_CHANGED','load_application',409);
  return launch;
}

export function assertCadNativeLaunch(launch:CadNativeLaunch,projectId:string):void{
  if(!projectId||launch.binding.projectId!==projectId||launch.binding.resourceType!=='runtime-free-application'||!launch.binding.resourceId
    ||launch.application.slug!=='cad-cost'||launch.application.publicationStatus!=='published'||launch.application.availability!=='available'
    ||!Number.isSafeInteger(launch.binding.applicationVersion)||launch.binding.applicationVersion<1||!(/^[a-f0-9]{64}$/u.test(launch.artifact.sha256)))
    throw new FreeApplicationOperationError('BINDING_CHANGED','load_application',409);
}

/** Per-provider SDK. There is no browser-global transport, runtime HTML, or path authority. */
export function createCadNativeSession(launch:CadNativeLaunch,projectId:string,locale:string,callbacks:Omit<BridgeOptions,'locale'|'publicAccess'|'onReviewChange'|'onCadApplicationTools'>){
  assertCadNativeLaunch(launch,projectId);
  const reviews=new Set<(event:CadNativeReviewEvent)=>void>(),units=new Set<(event:CadNativeUnitsEvent)=>void>(),tools=new Set<(event:CadNativeApplicationToolsEvent)=>void>();
  let active=true,pending=0;const uploadLifetime=new AbortController();
  const execute=createFreeApplicationBridge(launch,{...callbacks,locale,onReviewChange:event=>{
    if(active)for(const listener of reviews)listener({...event,document:event.document as unknown as Record<string,unknown>});
  },onCadApplicationTools:event=>{if(active)for(const listener of tools)listener(event);}});
  async function call(operation:string,payload?:unknown):Promise<unknown>{
    if(!active)throw new FreeApplicationOperationError('FRAME_CLOSED','bridge');
    if(pending>=20)throw new FreeApplicationOperationError('REQUEST_BUSY','bridge');
    pending++;
    try{const result=await execute(operation,payload);if(!active)throw new FreeApplicationOperationError('FRAME_CLOSED','bridge');return result;}
    catch(error){
      const failure=withFreeApplicationPhase(error,freeApplicationPhase(operation));
      // Keep the exact public legacy-history sentinel used by the existing workflow.
      if(failure.status===404&&error instanceof Error&&error.message==='task history not found')failure.message=error.message;
      throw failure;
    }finally{pending--;}
  }
  const sdk={
    getContext:()=>call('getContext'),
    runTool:(name:string,input:Payload={})=>call('runTool',{name,input}),
    // PDF retains its existing dedicated document workflow; DWG/DXF use the project MCP uploader.
    uploadFile:async(file:File)=>{if(/\.pdf$/iu.test(file.name))return call('uploadFile',{file});if(!active)throw new FreeApplicationOperationError('FRAME_CLOSED','bridge');if(pending>=20)throw new FreeApplicationOperationError('REQUEST_BUSY','bridge');pending++;try{const result=await uploadCadMcpFile(projectId,file,{signal:uploadLifetime.signal});if(!active)throw new FreeApplicationOperationError('FRAME_CLOSED','bridge');return result;}finally{pending--;}},
    listFiles:(options:Payload={})=>call('listFiles',options),
    listDrawingDocumentIndices:(options:Payload)=>call('listDrawingDocumentIndices',options),
    loadApplicationState:(options:Payload)=>call('loadApplicationState',options),
    saveApplicationState:(options:Payload)=>call('saveApplicationState',options),
    openApplicationResult:(options:Payload)=>call('openApplicationResult',options),
    createResultShare:(options:Payload)=>call('createResultShare',options),
    listResultShares:()=>call('listResultShares'),
    revokeResultShare:(shareId:string)=>call('revokeResultShare',{shareId}),
    deriveCadReviewMeasurements:(options:Payload)=>call('deriveCadReviewMeasurements',options),
    previewDocument:(options:Payload)=>call('previewDocument',options),
    renderDocumentRegion:(options:Payload)=>call('renderDocumentRegion',options),
    previewMap:(options:Payload)=>call('previewMap',options),
    previewFunctionMap:(options:Payload)=>call('previewFunctionMap',options),
    readBinary:(options:Payload)=>call('readBinary',options),
    previewCad:(options:Payload)=>call('previewCad',options),
    updatePreviewViewport:(options:Payload)=>call('updatePreviewViewport',options),
    clearPreviewViewport:(options:Payload)=>call('clearPreviewViewport',options),
    downloadText:(options:Payload)=>call('downloadText',options),
    downloadTable:(options:Payload)=>call('downloadTable',options),
    listCadTasks:(options:Payload={})=>call('listTasks',options),
    listTaskHistoryPage:(options:Payload={})=>call('listTasks',{query:'',...options,savedOnly:true}),
    saveCadTask:(options:Payload)=>call('saveTask',options),
    openCadTask:(taskId:string)=>call('openTask',{taskId}),
    enqueueTask:(options:Payload)=>call('enqueueTask',options),
    listTaskJobs:()=>call('listTaskJobs'),
    retryTaskJob:(jobId:string)=>call('retryTaskJob',{jobId}),
    cancelTaskJob:(jobId:string)=>call('cancelTaskJob',{jobId}),
    openTaskJob:(jobId:string)=>call('openTaskJob',{jobId}),
    openCadDrawingUnits:(options:Payload)=>call('openCadDrawingUnits',options),
    onCadReviewChange:(listener:(event:CadNativeReviewEvent)=>void)=>{reviews.add(listener);return()=>{reviews.delete(listener);};},
    onCadApplicationTools:(listener:(event:CadNativeApplicationToolsEvent)=>void)=>{tools.add(listener);return()=>{tools.delete(listener);};},
    onCadUnitsChange:(listener:(event:CadNativeUnitsEvent)=>void)=>{units.add(listener);return()=>{units.delete(listener);};}
  };
  return {sdk,emitUnitsChange(event:CadNativeUnitsEvent){if(active)for(const listener of units)listener(event);},
    dispose(){if(!active)return;active=false;uploadLifetime.abort();reviews.clear();units.clear();tools.clear();execute.dispose();}};
}

export type NativeCadSdk=ReturnType<typeof createCadNativeSession>['sdk'];
