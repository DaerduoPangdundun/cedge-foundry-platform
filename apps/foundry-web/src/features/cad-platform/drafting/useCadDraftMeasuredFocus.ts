import {useEffect,useRef,useState,type RefObject} from 'react';
import type {CadModelComponent} from '../modeling/cadModelingContracts';

export type CadDraftMeasuredFocusRequest={index:number;sequence:number};
type Session={request:CadDraftMeasuredFocusRequest;token:string;source:string;input:HTMLInputElement;control:Element|null;submitting:boolean;diverted:boolean};
type ReturnIntent={session:Session;expected:string;control:Element|null;diverted:boolean;target:'canvas'|'input'};
const consumed=new WeakSet<object>();

/** Own keyboard focus only for an explicit dimension-label edit request. */
export function useCadDraftMeasuredFocus({section,component,index,count,locked,request}:{section:RefObject<HTMLElement|null>;component:CadModelComponent;index:number;count:number;locked:boolean;request?:CadDraftMeasuredFocusRequest}){
 const focused=useRef<string|undefined>(undefined),session=useRef<Session|null>(null),latest=useRef({component,index,locked,request});latest.current={component,index,locked,request};
 const [returnIntent,setReturnIntent]=useState<ReturnIntent|null>(null);
 useEffect(()=>{
  if(!request){session.current=null;return;}if(consumed.has(request))return;
  if(!Number.isFinite(request.sequence)||!Number.isInteger(request.index)||request.index<0||request.index>=count){session.current=null;consumed.add(request);return;}
  const token=JSON.stringify([request.sequence,request.index]);if(focused.current===token){consumed.add(request);return;}
  session.current=null;if(locked){focused.current=token;consumed.add(request);return;}if(index!==request.index)return;
  focused.current=token;consumed.add(request);const input=section.current?.querySelector<HTMLInputElement>('.cad-draft-measured-length-input input');
  if(input&&!input.disabled){session.current={request,token,source:JSON.stringify(component),input,control:input,submitting:false,diverted:false};input.scrollIntoView?.({block:'nearest'});input.focus({preventScroll:true});input.select();}
 },[request,index,locked,count]);
 const sourceKey=JSON.stringify(component);
 useEffect(()=>{const active=session.current;if(active&&(active.request.index!==index||!active.submitting&&(locked||request!==active.request||sourceKey!==active.source)))session.current=null;},[index,locked,request,sourceKey]);
 useEffect(()=>{
  const moved=(event:FocusEvent)=>{const active=session.current;if(active?.submitting&&event.target!==document.body&&event.target!==active.input&&event.target!==active.control)active.diverted=true;};
  document.addEventListener('focusin',moved);return()=>document.removeEventListener('focusin',moved);
 },[]);
 useEffect(()=>{
  if(!returnIntent)return;setReturnIntent(null);const live=latest.current,owner=section.current,active=document.activeElement;
  if(!owner||live.locked||returnIntent.diverted||live.request!==returnIntent.session.request||focused.current!==returnIntent.session.token||JSON.stringify(live.component)!==returnIntent.expected){if(session.current===returnIntent.session)session.current=null;return;}
  if(active!==document.body&&active!==returnIntent.session.input&&active!==returnIntent.control)return;
  if(returnIntent.target==='input'){
   if(session.current!==returnIntent.session)return;const input=owner.querySelector<HTMLInputElement>('.cad-draft-measured-length-input input');if(input&&!input.disabled)input.focus({preventScroll:true});
  }else owner.closest('[data-testid="cad-workspace"]')?.querySelector<SVGSVGElement>('svg.cad-draft-canvas')?.focus();
 },[returnIntent,section]);
 function complete(active:Session,candidate?:CadModelComponent){
  if(session.current!==active||!section.current)return;
  session.current=null;setReturnIntent({session:active,expected:candidate?JSON.stringify(candidate):active.source,control:active.control,diverted:active.diverted,target:'canvas'});
 }
 function begin(){
  const active=session.current,live=latest.current;if(!active||live.locked||live.request!==active.request||live.index!==active.request.index||JSON.stringify(live.component)!==active.source)return;
  active.control=document.activeElement;active.submitting=true;active.diverted=false;
  return (candidate:CadModelComponent|null)=>{active.submitting=false;if(candidate)complete(active,candidate);else if(session.current===active&&section.current)setReturnIntent({session:active,expected:active.source,control:active.control,diverted:active.diverted,target:'input'});};
 }
 function cancel(){
  const active=session.current,live=latest.current;if(!active||live.locked||active.submitting||live.request!==active.request||live.index!==active.request.index||JSON.stringify(live.component)!==active.source)return;
  complete(active);
 }
 return {begin,cancel};
}
