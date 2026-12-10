import {Button,Callout} from '@blueprintjs/core';
import {useLayoutEffect,useRef,useState} from 'react';
import {useAuthOperationLifetime} from '../../../shared/authOperationLifetime';
import {useI18n} from '../../../i18n/context';
import type {readCadAreaOriginalEvidence} from '../native/cadMcpAreaEvidence';
import type {CadEvidenceProgress} from '../native/cadMcpSourceEvidence';
import {cadQuantityFailureText} from './cadQuantityFailureText';

type Evidence=Awaited<ReturnType<typeof readCadAreaOriginalEvidence>>;
type Props={selectionKey:string;fileName:string;spaceId:string;scopeSignal:AbortSignal;disabled?:boolean;read:(signal:AbortSignal,progress:(value:CadEvidenceProgress)=>void)=>Promise<Evidence>};
export function CadAreaOriginalEvidenceControl({selectionKey,fileName,spaceId,scopeSignal,disabled,read}:Props){
 const {locale}=useI18n(),zh=locale.startsWith('zh'),lifetime=useAuthOperationLifetime();
 const auth=lifetime?.capture(),authSignal=auth?.signal;
 const mounted=useRef(true),owner=useRef<string|null>(null),active=useRef<AbortController>();
 // A suspended selection does not own the visible boundary download.
 useLayoutEffect(()=>{owner.current=selectionKey;return()=>{if(owner.current===selectionKey)owner.current=null;};},[selectionKey]);
 const [state,setState]=useState<{key:string;busy:boolean;error?:string;bytes?:number;complete?:boolean}>();
 const visible=state?.key===selectionKey?state:undefined;
 useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;active.current?.abort();};},[]);
 useLayoutEffect(()=>{
  const clear=()=>{active.current?.abort();active.current=undefined;setState(undefined);};clear();
  authSignal?.addEventListener('abort',clear,{once:true});scopeSignal.addEventListener('abort',clear,{once:true});
  return()=>{active.current?.abort();authSignal?.removeEventListener('abort',clear);scopeSignal.removeEventListener('abort',clear);};
 },[selectionKey,authSignal,scopeSignal]);
 async function run(){
  if(disabled||active.current||!lifetime||scopeSignal.aborted)return;
  const lease=lifetime.capture();if(!lease.isCurrent())return;
  const controller=new AbortController(),signal=AbortSignal.any([controller.signal,lease.signal,scopeSignal]);active.current=controller;
  const current=()=>mounted.current&&owner.current===selectionKey&&active.current===controller&&lease.isCurrent()&&!signal.aborted;
  setState({key:selectionKey,busy:true});
  try{
   const evidence=await read(signal,value=>{if(current())setState({key:selectionKey,busy:true,bytes:value.bytes});});
   if(!current())return;
   if(evidence.table!=='spaces'||evidence.records.length!==1||evidence.records[0]?.spaceId!==spaceId||evidence.evidenceDelivery.complete!==true)throw Error('CAD boundary evidence selection changed.');
   const blob=new Blob([JSON.stringify(evidence)],{type:'application/json;charset=utf-8'});
   if(!current())return;
   const url=URL.createObjectURL(blob),anchor=document.createElement('a');
   try{anchor.href=url;anchor.download=`${fileName}.${spaceId.replace(':','-')}.boundary.json`;document.body.append(anchor);anchor.click();}
   finally{anchor.remove();URL.revokeObjectURL(url);}
   if(current())setState({key:selectionKey,busy:false,complete:true,bytes:evidence.evidenceDelivery.totalBytes});
  }catch(error){if(current())setState({key:selectionKey,busy:false,error:cadQuantityFailureText(error)});}
  finally{if(active.current===controller){active.current=undefined;if(mounted.current&&owner.current===selectionKey)setState(previous=>previous?.key===selectionKey&&previous.busy?{...previous,busy:false}:previous);}}
 }
 return <section data-cad-area-original-evidence>
  <Button small text={zh?'下载此区域完整边界':'Download complete boundary'} disabled={disabled||scopeSignal.aborted||auth?.isCurrent()!==true||visible?.busy} loading={visible?.busy} onClick={()=>void run()}/>
  {visible?.busy?<Button small text={zh?'取消':'Cancel'} onClick={()=>{active.current?.abort();active.current=undefined;setState(undefined);}}/>:null}
  {visible?.complete?<p role="status">{zh?'完整坐标与来源已校验，已发起下载。':'Complete coordinates and source verified; download started.'}</p>:null}
  {visible?.error?<Callout intent="warning">{visible.error}</Callout>:null}
 </section>;
}
