import {useLayoutEffect,useEffect,useRef,useState,type PointerEvent,type KeyboardEvent} from 'react';
import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftMeasure,cadDraftMeasureHit,type CadDraftRuler,type CadDraftMeasurePoints} from './cadDraftMeasure';

type Pointer=PointerEvent<SVGSVGElement>;
type Options={active:boolean;disabled:boolean;scopeKey:string;tolerance:number;locate:(event:Pointer,snap:boolean)=>CadSketchPoint};
type State={scope:string;rulers:CadDraftRuler[];selectedId:number|null};
type Drag={pointerId:number;id:number;index:number;scope:string;before:CadDraftRuler[];node:SVGSVGElement;x:number;y:number;moved:boolean};
const equal=(a:readonly CadDraftRuler[],b:readonly CadDraftRuler[])=>JSON.stringify(a)===JSON.stringify(b);

/** Viewport annotations have their own undo history. No modeling callback or
 * native parameter is reachable from this controller. */
export function useCadDraftMeasure(options:Options){
 const latest=useRef(options);latest.current=options;
 const [state,setState]=useState<State>({scope:options.scopeKey,rulers:[],selectedId:null}),current=useRef(state);
 const [dragging,setDragging]=useState(false),drag=useRef<Drag|null>(null),nextId=useRef(1);
 const history=useRef<CadDraftRuler[][]>([[]]),position=useRef(0);
 function write(value:State){current.current=value;setState(value);}
 function record(rulers:CadDraftRuler[]){if(equal(history.current[position.current]!,rulers))return;history.current=history.current.slice(0,position.current+1);history.current.push(rulers);if(history.current.length>65)history.current.shift();position.current=history.current.length-1;}
 function release(active:Drag){if(active.node.hasPointerCapture?.(active.pointerId))active.node.releasePointerCapture(active.pointerId);}
 function cancel(){const active=drag.current;if(!active)return false;drag.current=null;setDragging(false);if(current.current.scope===active.scope)write({...current.current,rulers:active.before,selectedId:active.before.some(x=>x.id===active.id)?active.id:null});release(active);return true;}
 useLayoutEffect(()=>{
  if(current.current.scope!==options.scopeKey){const active=drag.current;drag.current=null;if(active)release(active);history.current=[[]];position.current=0;write({scope:options.scopeKey,rulers:[],selectedId:null});setDragging(false);}
  else if(!options.active||options.disabled)cancel();
 },[options.scopeKey,options.active,options.disabled]);
 useEffect(()=>()=>{const active=drag.current;drag.current=null;if(active)release(active);},[]);
 function setPoint(active:Drag,point:CadSketchPoint){
  if(current.current.scope!==active.scope||!point.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000))return;
  write({...current.current,rulers:current.current.rulers.map(ruler=>ruler.id!==active.id?ruler:{...ruler,points:ruler.points.map((old,index)=>index===active.index?[...point]:old) as CadDraftMeasurePoints})});
 }
 function pointerDown(event:Pointer){
  if(!latest.current.active||event.button!==0)return false;
  if(latest.current.disabled||drag.current)return true;
  const raw=latest.current.locate(event,false),point=latest.current.locate(event,event.ctrlKey),before=current.current.rulers,hit=cadDraftMeasureHit(before,raw,latest.current.tolerance);
  let id:number,index:number,rulers:CadDraftRuler[];
  if(hit){
   id=hit.rulerId;index=hit.kind==='midpoint'?1:hit.index;
   if(hit.kind==='segment'){write({...current.current,selectedId:id});return true;}
   rulers=before.map(ruler=>ruler.id===id&&hit.kind==='midpoint'&&ruler.points.length===2?{...ruler,points:[ruler.points[0],[(ruler.points[0][0]+ruler.points[1][0])/2,(ruler.points[0][1]+ruler.points[1][1])/2],ruler.points[1]] as CadDraftMeasurePoints}:ruler);
  }else{
   if(before.length>=64)return true;id=nextId.current++;index=1;rulers=[...before,{id,points:[[...point],[...point]]}];
  }
  write({...current.current,rulers,selectedId:id});drag.current={pointerId:event.pointerId,id,index,scope:current.current.scope,before,node:event.currentTarget,x:event.clientX,y:event.clientY,moved:false};setDragging(true);event.currentTarget.setPointerCapture?.(event.pointerId);return true;
 }
 function pointerMove(event:Pointer){
  if(!latest.current.active)return false;
  const point=latest.current.locate(event,event.ctrlKey),active=drag.current;
  if(active&&active.pointerId===event.pointerId&&!latest.current.disabled){active.moved=true;setPoint(active,point);}return true;
 }
 function pointerUp(event:Pointer,commit=true){
  const active=drag.current;if(!active||active.pointerId!==event.pointerId)return false;
  if(!commit||latest.current.disabled||active.scope!==latest.current.scopeKey){cancel();return true;}
  if(active.moved||active.x!==event.clientX||active.y!==event.clientY)setPoint(active,latest.current.locate(event,event.ctrlKey));
  drag.current=null;setDragging(false);const ruler=current.current.rulers.find(item=>item.id===active.id),measure=ruler&&cadDraftMeasure(ruler.points);
  if(!measure||measure.totalLengthM<=1e-9)write({...current.current,rulers:active.before,selectedId:active.before.some(item=>item.id===active.id)?active.id:null});
  else record(current.current.rulers);
  release(active);return true;
 }
 function removeSelected(){if(drag.current)cancel();const selected=current.current.selectedId;if(selected===null)return;const rulers=current.current.rulers.filter(item=>item.id!==selected);write({...current.current,rulers,selectedId:null});record(rulers);}
 function clear(){cancel();write({...current.current,rulers:[],selectedId:null});record([]);}
 function navigate(delta:number){if(cancel())return;const index=position.current+delta;if(index<0||index>=history.current.length)return;position.current=index;const rulers=history.current[index]!;write({...current.current,rulers,selectedId:rulers.some(item=>item.id===current.current.selectedId)?current.current.selectedId:null});}
 function keyDown(event:KeyboardEvent<SVGSVGElement>){
  if(!latest.current.active)return false;
  if(event.key==='Escape'){if(!cancel())write({...current.current,selectedId:null});}
  else if((event.ctrlKey||event.metaKey)&&!event.altKey&&(event.key.toLowerCase()==='z'||event.key.toLowerCase()==='y'))navigate(event.key.toLowerCase()==='y'||event.shiftKey?1:-1);
  else if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&['Delete','Backspace','x','X'].includes(event.key))removeSelected();
  else return false;
  event.preventDefault();event.stopPropagation();return true;
 }
 return {rulers:state.scope===options.scopeKey?state.rulers:[],selectedId:state.selectedId,dragging,pointerDown,pointerMove,pointerUp,keyDown,cancel,clear,removeSelected};
}
