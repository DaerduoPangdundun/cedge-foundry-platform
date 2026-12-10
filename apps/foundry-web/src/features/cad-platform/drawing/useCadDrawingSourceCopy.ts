import type {CadDrawingSourceCopyProgress} from './cadDrawingSourceCopyProgress';
import {useCallback,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useAuthOperationLifetime,type AuthOperationLease,type AuthOperationLifetime} from '../../../shared/authOperationLifetime';
import type {CadDrawingPreviewController} from '../workspace/useCadDrawingPreview';
import type {CadModelingController,CadModelHistoryContext} from '../modeling/useCadModeling';
import {loadCadDrawingSourceCopy} from './cadDrawingSourceCopyLoader';
import type {CadDrawingSourceCopyOptions,CadPreparedDrawingSourceCopy} from './cadDrawingSourceCopy';

import {cadSourceDrawingMatches} from '../source/cadSourceDrawingIdentity';

type Source=CadDrawingPreviewController['drawing'];
type State={isOpen:boolean;busy:boolean;error:string;prepared:CadPreparedDrawingSourceCopy|null;progress:CadDrawingSourceCopyProgress|null};
const empty:State={isOpen:false,busy:false,error:'',prepared:null,progress:null};
function sourcePin(source:Source):string{if(!source)return 'none';const {data:_,...metadata}=source.preview;return JSON.stringify([source.projectId,source.resultId,source.file,metadata,source.sourceDisplay]);}

function sourceCopyUnavailableReason(projectId:string,source:Source,model:CadModelingController,canEdit:boolean,locale:string,lifetime:AuthOperationLifetime|null):string{
 const t=(cn:string,en:string)=>locale.startsWith('zh')?cn:en;
 if(!source||source.projectId!==projectId||!canEdit||!model.createDrawingSourceCopy||!model.historyContext||model.busy)return t('\u5f53\u524d\u5de5\u4f5c\u533a\u4e0d\u80fd\u521b\u5efa\u4e8c\u7ef4\u526f\u672c\u3002',"The current workspace cannot create a 2D copy.");
 // A display binding establishes identity and units, never source completeness.
 if(source.preview.kind!=='cad_scene'||source.preview.complete!==true)return t('\u90e8\u5206\u573a\u666f\u4ec5\u4f9b\u53ea\u8bfb\u67e5\u770b\uff0c\u4e0d\u80fd\u521b\u5efa\u5b8c\u6574\u4e8c\u7ef4\u526f\u672c\uff0c\u4e5f\u4e0d\u80fd\u4f5c\u4e3a\u7b97\u91cf\u8d44\u683c\u3002',"This partial or incomplete scene is display-only. It cannot create a complete editable 2D copy or establish quantity eligibility.");
 if(source.sourceDisplay.kind!=='ready')return t('\u8bf7\u5148\u786e\u8ba4\u539f\u56fe\u5355\u4f4d\u3002',"Confirm the drawing units in source measurements, then reopen the source.");
 const binding=source.sourceDisplay.binding;
 if(!Number.isInteger(binding.unitsCode)||binding.unitsCode<1||binding.unitsCode>24||!['insunits','project_default','project_source_override'].includes(binding.unitSource))return t('\u8bf7\u5148\u786e\u8ba4\u539f\u56fe\u5355\u4f4d\u3002',"Confirm the drawing units in source measurements, then reopen the source.");
 if(!cadSourceDrawingMatches({...source,binding}))return t('\u539f\u56fe\u6216\u5355\u4f4d\u7ed1\u5b9a\u5df2\u53d8\u5316\uff0c\u8bf7\u91cd\u65b0\u6253\u5f00\u539f\u56fe\u3002',"The source identity or unit binding changed. Reopen the drawing source.");
 if(source.preview.modelEntityCount===0)return t('\u539f\u56fe\u573a\u666f\u4e3a\u7a7a\uff0c\u6ca1\u6709\u53ef\u590d\u5236\u7684\u6a21\u578b\u51e0\u4f55\u3002',"This source scene is empty; there is no model geometry to copy.");
 try{if(!lifetime?.capture().isCurrent())return t('\u8bf7\u91cd\u65b0\u767b\u5f55\u540e\u521b\u5efa\u526f\u672c\u3002',"The sign-in session changed. Sign in again before creating a copy.");}catch{return t('\u8bf7\u91cd\u65b0\u767b\u5f55\u540e\u521b\u5efa\u526f\u672c\u3002',"The sign-in session changed. Sign in again before creating a copy.");}
 return '';
}

/** A source copy is a separate authored document. Preparation may start a tracked
 * native quantity export to retrieve source-bound geometry evidence. */
export function useCadDrawingSourceCopy({projectId,source,model,canEdit,locale='en-US',onApplied,canReplace}:{projectId:string;source:Source;model:CadModelingController;canEdit:boolean;locale?:string;onApplied:()=>void;canReplace?:()=>boolean}){
 const lifetime=useAuthOperationLifetime(),pin=sourcePin(source),data=source?.preview.data,owner=useMemo(()=>({projectId,source,lifetime,pin,data}),[projectId,source,lifetime,pin,data]);
 const current=useRef<{owner:typeof owner;model:CadModelingController;canEdit:boolean;locale:string;onApplied:()=>void;canReplace?:()=>boolean}|null>(null);
 const [state,setState]=useState<State>(empty),sequence=useRef(0);
 const flight=useRef<{controller:AbortController;cleanup:()=>void}|null>(null);
 const plan=useRef<{owner:typeof owner;lease:AuthOperationLease;baseline:CadModelHistoryContext;prepared:CadPreparedDrawingSourceCopy;pin:string;data:string|undefined}|null>(null);
 const cancel=useCallback(()=>{sequence.current++;flight.current?.controller.abort();flight.current?.cleanup();flight.current=null;plan.current=null;},[]);
 useLayoutEffect(()=>{const snapshot={owner,model,canEdit,locale,onApplied,canReplace};current.current=snapshot;return()=>{if(current.current===snapshot)current.current=null;};},[owner,model,canEdit,locale,onApplied,canReplace]);
 useLayoutEffect(()=>{cancel();setState(empty);return cancel;},[owner,canEdit,cancel]);
 const replacementAllowed=()=>{try{return current.current?.canReplace?.()!==false;}catch{return false;}};
 const pendingMessage=(locale:string)=>locale.startsWith('zh')?'请先完成或取消当前绘制操作，再准备副本。':'Finish or cancel the current drawing operation, then prepare the copy again.';
 const close=useCallback(()=>{cancel();setState(empty);},[cancel]);
 const prepare=useCallback(async(options:CadDrawingSourceCopyOptions={})=>{
  cancel();const authority=current.current;if(!authority)return;
  const {owner,model}=authority,source=owner.source,zh=authority.locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
  const fail=(error:string)=>setState({isOpen:true,busy:false,error,prepared:null,progress:null});
  if(!replacementAllowed()){fail(pendingMessage(authority.locale));return;}
  const unavailable=sourceCopyUnavailableReason(owner.projectId,source,model,authority.canEdit,authority.locale,owner.lifetime);if(unavailable){fail(unavailable);return;}
  const historyContext=model.historyContext;
  if(!source||source.sourceDisplay.kind!=='ready'||!historyContext)return;
  const lease=owner.lifetime?.capture();if(!lease?.isCurrent()){fail(t('登录会话已变化，请重新打开原图。','The sign-in session changed. Reopen the source.'));return;}
  const controller=new AbortController(),ticket=sequence.current,baseline={...historyContext},pin=sourcePin(source),data=source.preview.data,valid=()=>current.current?.owner===owner&&!sourceCopyUnavailableReason(owner.projectId,owner.source,current.current.model,current.current.canEdit,current.current.locale,owner.lifetime)&&lease.isCurrent()&&sequence.current===ticket&&!controller.signal.aborted&&sourcePin(owner.source)===pin&&owner.source?.preview.data===data;
  const abort=()=>{controller.abort(lease.signal.reason);if(current.current?.owner===owner&&sequence.current===ticket){plan.current=null;fail(t('会话已变化，本次准备已取消。','The session changed; preparation was cancelled.'));}};
  lease.signal.addEventListener('abort',abort,{once:true});flight.current={controller,cleanup:()=>lease.signal.removeEventListener('abort',abort)};
  setState({isOpen:true,busy:true,error:'',prepared:null,progress:null});
  try{
   const prepared=await loadCadDrawingSourceCopy({projectId:owner.projectId,file:source.file,resultId:source.resultId,preview:source.preview,binding:source.sourceDisplay.binding,signal:controller.signal,options:structuredClone(options),onProgress:progress=>{const snapshot={...progress};if(valid())setState(previous=>valid()&&previous.busy?{...previous,progress:snapshot}:previous);}});
   if(!valid())return;
   if(!replacementAllowed()){fail(pendingMessage(authority.locale));return;}
   plan.current={owner,lease,baseline,prepared,pin,data};setState({isOpen:true,busy:false,error:'',prepared,progress:null});
  }catch(error){if(valid())fail(`${t('无法准备可编辑副本','Unable to prepare an editable copy')}: ${error instanceof Error?error.message:String(error)}`);}
 },[cancel]);
 const open=useCallback(()=>{void prepare();},[prepare]);
 const apply=useCallback(()=>{
  const authority=current.current,accepted=plan.current;if(!authority||!accepted)return false;
  if(!replacementAllowed()){plan.current=null;setState(previous=>({...previous,busy:false,prepared:null,error:pendingMessage(authority.locale)}));return false;}
  const valid=()=>replacementAllowed()&&current.current?.owner===accepted.owner&&!sourceCopyUnavailableReason(accepted.owner.projectId,accepted.owner.source,current.current.model,current.current.canEdit,current.current.locale,accepted.owner.lifetime)&&accepted.lease.isCurrent()&&!current.current.model.busy&&sourcePin(accepted.owner.source)===accepted.pin&&accepted.owner.source?.preview.data===accepted.data;
  const ok=valid()&&authority.model.createDrawingSourceCopy?.({drawing:accepted.prepared.document,scopeId:accepted.baseline.scopeId,entryId:accepted.baseline.entryId,navigationVersion:accepted.baseline.navigationVersion,publishGuard:valid});
  if(!ok){plan.current=null;setState(previous=>({...previous,busy:false,prepared:null,error:authority.locale.startsWith('zh')?'工作区、源图或会话已变化，请重新准备副本。':'The workspace, source or session changed. Prepare the copy again.'}));return false;}
  close();authority.onApplied();return true;
 },[close]);
 const reason=sourceCopyUnavailableReason(projectId,source,model,canEdit,locale,lifetime);
 return {...state,canCreate:reason==='',reason,open,close,prepare,apply};
}
