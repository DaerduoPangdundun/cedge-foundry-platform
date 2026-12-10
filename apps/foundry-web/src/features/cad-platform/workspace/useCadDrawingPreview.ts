import {cadPreviewTaskFailureText} from './cadPreviewTaskFailureText';
import {cadProviderUnavailableText} from './cadQuantityFailureText';
import {useAuthOperationLifetime,type AuthOperationLifetime,type AuthOperationLease} from '../../../shared/authOperationLifetime';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPlatformMcpClient } from "../../../shared/platform-mcp";
import type { CadProjectDrawing } from "../modeling/cadModelingContracts";
import type {CadSourceDisplayAvailability} from '../source/cadSourceDisplayContracts';
import { loadCadMcpDrawingPreview,type CadPreviewTask,type CadPreviewScenePolicy,type CadVerifiedDrawingPreview } from "../services/cadMcpDrawingPreview";
import {createCadDrawingSceneCache,type CadDrawingSceneCache} from '../services/cadDrawingSceneCache';

type DrawingFrame=CadVerifiedDrawingPreview&{projectId:string;file:CadProjectDrawing};
type DrawingPreviewState=
  |{kind:'checking-units';frame:DrawingFrame}
  |{kind:'confirmed';frame:DrawingFrame&{sourceDisplay:CadSourceDisplayAvailability}};
function taskIdentity(value:unknown):string{const sorted=(v:unknown):unknown=>Array.isArray(v)?v.map(sorted):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,sorted(x)])):v;return JSON.stringify(sorted(value));}

// A committed auth lease can outlive a view remount. The cached scene still
// requires the server's current result proof. Task receipts stay local to the view.
type PreviewScope = { intents: Map<string, string>; sceneCache: CadDrawingSceneCache };
const previewScopes = new WeakMap<AuthOperationLifetime, WeakMap<AbortSignal, PreviewScope>>();
function previewScope(lifetime: AuthOperationLifetime, signal: AbortSignal): PreviewScope {
  let scopes = previewScopes.get(lifetime);
  if (!scopes) {
    scopes = new WeakMap();
    previewScopes.set(lifetime, scopes);
  }
  const existing = scopes.get(signal);
  if (existing) return existing;
  const intents = new Map<string, string>();
  const scope = { intents, sceneCache: createCadDrawingSceneCache(signal) };
  scopes.set(signal, scope);
  signal.addEventListener('abort', () => intents.clear(), { once: true });
  return scope;
}

export function useCadDrawingPreview(projectId: string | null, locale='en-US', autoOpenAvailable=false) {
  const lifetime=useAuthOperationLifetime();
  // Render candidates must not change the authority of the still-committed view.
  const renderOwner=useMemo(()=>({projectId,lifetime}),[projectId,lifetime]);
  const committedOwner=useRef<typeof renderOwner|null>(null);
  const isCurrentOwner=()=>committedOwner.current===renderOwner;
  useLayoutEffect(()=>{
    committedOwner.current=renderOwner;
    return ()=>{if(committedOwner.current===renderOwner)committedOwner.current=null;};
  },[renderOwner]);
  const taskAuthSignal=useRef<AbortSignal>(),taskLifetime=useRef<AuthOperationLifetime>(),displayedAuth=useRef<{lifetime:AuthOperationLifetime;lease:AuthOperationLease}>();
  const [drawing, setDrawing] = useState<DrawingPreviewState|null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [fitRequest, setFitRequest] = useState(0);
  const pending = useRef<AbortController | null>(null), generation = useRef(0);
  const admissionGeneration=useRef(0),externalLifetime=useRef<(()=>void)>();
  const [requested,setRequested]=useState<{file:CadProjectDrawing;scopeSignal?:AbortSignal;scenePolicy:CadPreviewScenePolicy}|null>(null);
  const committedRequest=useRef<typeof requested>(null);
  useLayoutEffect(()=>{committedRequest.current=requested;return()=>{if(committedRequest.current===requested)committedRequest.current=null;};},[requested]);
  const policyAdmissions=useRef(new Map<string,{scenePolicy:CadPreviewScenePolicy;safeToSwitch:boolean}>());
  const tasks=useRef(new Map<string,CadPreviewTask>());
  const sceneCache=useRef<CadDrawingSceneCache>();
  const intents=useRef(new Map<string,string>());
  useEffect(() => { admissionGeneration.current++;tasks.current.clear();policyAdmissions.current.clear();setRequested(null);externalLifetime.current?.();externalLifetime.current=undefined;generation.current += 1; pending.current?.abort(); setDrawing(null); setError(""); setBusy(false);
    return () => { generation.current += 1; pending.current?.abort(); };
  }, [projectId]);
  async function open(file: CadProjectDrawing,scopeSignal?:AbortSignal,scenePolicy:CadPreviewScenePolicy='complete') {
    if(!isCurrentOwner())return false;
    const lease=lifetime?.capture();if(!lifetime||!lease?.isCurrent())return false;
    if (taskLifetime.current !== lifetime || taskAuthSignal.current !== lease.signal) {
      admissionGeneration.current++;
      tasks.current.clear();
      policyAdmissions.current.clear();
      sceneCache.current?.clear();
      const scope = previewScope(lifetime, lease.signal);
      sceneCache.current = scope.sceneCache;
      intents.current = scope.intents;
      taskAuthSignal.current = lease.signal;
      taskLifetime.current = lifetime;
    }
    const project = projectId; if (scopeSignal?.aborted||!project || !/\.(?:dwg|dxf)$/iu.test(file.name)) return false;
    const sourceKey=JSON.stringify([project,file.resourceId,file.fileId,file.sha256]),previousAdmission=policyAdmissions.current.get(sourceKey);
    if(previousAdmission&&previousAdmission.scenePolicy!==scenePolicy&&!previousAdmission.safeToSwitch){setError(locale.startsWith('zh')?'\u539f\u56fe\u4efb\u52a1\u7684\u505c\u6b62\u72b6\u6001\u5c1a\u672a\u786e\u8ba4\uff0c\u4e0d\u80fd\u542f\u52a8\u53e6\u4e00\u79cd\u663e\u793a\u4efb\u52a1\u3002':'The original drawing task has no confirmed stop. A different display task cannot be started.');return false;}
    const admissionRecord={scenePolicy,safeToSwitch:false};policyAdmissions.current.set(sourceKey,admissionRecord);
    setRequested({file,scopeSignal,scenePolicy});
    externalLifetime.current?.();externalLifetime.current=undefined;
    pending.current?.abort(); const controller = new AbortController(); pending.current = controller;
    const admissionTicket=admissionGeneration.current;
    const ticket = ++generation.current; setBusy(true); setError(""); setDrawing(null); setFitRequest(0);
    const signal=AbortSignal.any([controller.signal,lease.signal,...(scopeSignal?[scopeSignal]:[])]);
    const revoke=()=>{if(ticket===generation.current)invalidateAdmission();};lease.signal.addEventListener('abort',revoke,{once:true});scopeSignal?.addEventListener('abort',revoke,{once:true});externalLifetime.current=()=>{lease.signal.removeEventListener('abort',revoke);scopeSignal?.removeEventListener('abort',revoke);};
    const client=createPlatformMcpClient(project,{resourceId:file.resourceId,resourceType:"upload-files"});
    const taskKey=JSON.stringify([project,file.resourceId,file.fileId,file.sha256,scenePolicy]);
    const isCurrentRequest=()=>ticket===generation.current&&!signal.aborted&&isCurrentOwner()&&lease.isCurrent();
    try {
      const resume=tasks.current.get(taskKey);
      // A lost submit response is still the same user intent. Persist its
      // nonce before IO, and retain it across ordinary close/reopen attempts.
      let intentId=resume ? resume.intentId : intents.current.get(taskKey);
      if(!resume && intentId===undefined){intentId=crypto.randomUUID();intents.current.set(taskKey,intentId);}
      if(resume?.intentId!==undefined)intents.current.set(taskKey,resume.intentId);
      const result=await loadCadMcpDrawingPreview(client,project,file,signal,{scenePolicy,resume,sceneCache:sceneCache.current,...(intentId===undefined?{}:{intentId}),
        onVerified2D:verified=>{
          if(!isCurrentRequest())return;
          displayedAuth.current={lifetime,lease};
          setDrawing({kind:'checking-units',frame:{projectId:project,file,...verified}});
        },onTask:task=>{
        if(admissionGeneration.current!==admissionTicket||scopeSignal?.aborted||!isCurrentOwner()||!lease.isCurrent())return;
        if(task.intentId!==undefined&&task.intentId!==intentId)throw Error('The original CAD task intent changed.');
        const previous=tasks.current.get(taskKey);
        if(previous){
          if(task.jobId!==previous.jobId||task.attempt!==previous.attempt)throw Error('The original CAD task identity or attempt changed.');
          if(task.revision<previous.revision)return;
          if(task.revision===previous.revision&&taskIdentity(task)!==taskIdentity(previous))throw Error('The CAD task changed without a new revision.');
        }
        if(!previous||task.revision>previous.revision)tasks.current.set(taskKey,structuredClone(task));
        if(policyAdmissions.current.get(sourceKey)===admissionRecord)admissionRecord.safeToSwitch=task.engineStopConfirmed===true&&['completed','failed','canceled','interrupted'].includes(task.status);
      }});
      if(!isCurrentRequest())return false;
      admissionRecord.safeToSwitch=true;
      displayedAuth.current={lifetime,lease};
      setDrawing({kind:'confirmed',frame:{projectId:project,file,...result}});
      return true;
    } catch (cause) {
      if(!isCurrentRequest())return false;
      setDrawing(null);
      const task=tasks.current.get(taskKey);
      if(autoOpenAvailable&&scenePolicy==='complete'&&admissionRecord.safeToSwitch&&task?.action==='scene'&&
        task.status==='failed'&&task.engineStopConfirmed&&task.failure?.code==='cad_scene_incomplete')
        return await open(file,scopeSignal,'partial-display');
      setError(cadProviderUnavailableText(cause,locale)??cadPreviewTaskFailureText(cause,locale)??(cause instanceof Error ? cause.message : String(cause)));
      return false;
    }
    finally { if (ticket === generation.current && isCurrentOwner()) setBusy(false); await client.dispose().catch(()=>undefined); }
  }
  function clearCurrent() { setRequested(null);displayedAuth.current=undefined;externalLifetime.current?.();externalLifetime.current=undefined;generation.current += 1; pending.current?.abort(); setDrawing(null); setError(""); setBusy(false); }
  function invalidateAdmission(){admissionGeneration.current++;tasks.current.clear();sceneCache.current?.clear();clearCurrent();}
  function clear(){if(isCurrentOwner())clearCurrent();}
  function invalidateUnitPolicy(){if(isCurrentOwner())invalidateAdmission();}
  function invalidateSource(){if(isCurrentOwner())invalidateAdmission();}
  useLayoutEffect(()=>{if(taskLifetime.current&&taskLifetime.current!==lifetime)invalidateAdmission();},[lifetime]);
  useEffect(()=>()=>{externalLifetime.current?.();externalLifetime.current=undefined;},[]);
  const partialKey=requested?JSON.stringify([projectId,requested.file.resourceId,requested.file.fileId,requested.file.sha256]):'',partialAdmission=policyAdmissions.current.get(partialKey);
  const partialGeneration=generation.current;
  const partialDisplay=requested&&requested.scenePolicy==='complete'&&error?{canOpen:!busy&&partialAdmission?.safeToSwitch===true,open:()=>generation.current===partialGeneration&&committedRequest.current===requested?open(requested.file,requested.scopeSignal,'partial-display'):Promise.resolve(false)}:undefined;
  const visible=drawing?.frame.projectId===projectId&&displayedAuth.current?.lifetime===lifetime&&displayedAuth.current.lease.isCurrent()?drawing:null;
  return { ...({partialDisplay} as {partialDisplay?:{canOpen:boolean;open:()=>Promise<boolean>}}),invalidateUnitPolicy,invalidateSource,
    drawing:visible?.kind==='confirmed'?visible.frame:null,verified2D:visible?.kind==='checking-units'?visible.frame:null,
    busy,error,open,clear,fitRequest,fit:()=>{if(isCurrentOwner())setFitRequest(value=>value+1);} };
}
export type CadDrawingPreviewController = ReturnType<typeof useCadDrawingPreview>;
