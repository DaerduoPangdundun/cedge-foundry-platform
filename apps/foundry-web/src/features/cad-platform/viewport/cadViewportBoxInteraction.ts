import type {CadViewportBoxRect} from './cadViewportBoxGeometry';
import {cadViewportBoxSelection,type CadViewportBoxMode} from './cadViewportSelection';
import type {CadModelViewportProps} from './cadViewportContracts';

type Owner=Pick<CadModelViewportProps,'selectedId'|'selectedIds'|'onSelectionChange'|'tool'>;
interface BoxCopy {hint:string;toolbarHint:string;add:string;subtract:string;replace:string;pending?:string}
interface Port {
 canvas:HTMLCanvasElement;
 readProps:()=>Owner;
 enabled:()=>boolean;
 context:()=>readonly unknown[];
 query:(rect:CadViewportBoxRect,signal:AbortSignal)=>readonly string[]|Promise<readonly string[]>;
 available:()=>readonly string[];
 knownIds?:()=>readonly string[];
 navigation:(enabled:boolean)=>void;
 clearClick?:()=>void;
 click?:(clientX:number,clientY:number,extend:boolean)=>void;
 copy:()=>BoxCopy;
 error?:(cause:unknown)=>void;
}
const same=(a:readonly unknown[],b:readonly unknown[])=>a.length===b.length&&a.every((value,index)=>Object.is(value,b[index]));
const consume=(event:Event)=>{event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();};
/** One region query on confirmation. Moving the pointer only changes the overlay. */
export function createCadViewportBoxInteraction(port:Port){
 const {canvas}=port;
 let armed=false,spaceHeld=false,drag:{pointer:number;x:number;y:number;endX:number;endY:number;pointerX:number;pointerY:number;modal:boolean;spaceMoved:boolean;mode:CadViewportBoxMode;base:readonly string[];active:string}|null=null;
 let pending:{controller:AbortController}|null=null;
 let context:readonly unknown[]=[],rect:DOMRect|null=null,overlay:HTMLDivElement|null=null,hint:HTMLDivElement|null=null,suppressMenuUntil=0;
 let previousCursor='',cursorPriority='',ownedCursor='crosshair';
 const rectangle=()=>canvas.getBoundingClientRect();
 const valid=()=>same(context,port.context())&&rect!==null&&['left','top','width','height'].every(key=>rect![key as keyof DOMRect]===rectangle()[key as keyof DOMRect]);
 const local=(event:PointerEvent)=>({x:Math.max(0,Math.min(rect!.width,event.clientX-rect!.left)),y:Math.max(0,Math.min(rect!.height,event.clientY-rect!.top))});
 const cleanup=(abortWork=true)=>{
  const pointer=drag?.pointer,work=pending;pending=null;if(abortWork)work?.controller.abort();armed=false;spaceHeld=false;drag=null;rect=null;context=[];overlay?.remove();hint?.remove();overlay=null;hint=null;if(canvas.style.cursor===ownedCursor&&canvas.style.getPropertyPriority('cursor')===''){if(previousCursor)canvas.style.setProperty('cursor',previousCursor,cursorPriority);else canvas.style.removeProperty('cursor');}canvas.removeAttribute('data-box-selection');canvas.removeAttribute('aria-busy');
  if(pointer!==undefined&&canvas.hasPointerCapture?.(pointer))canvas.releasePointerCapture(pointer);
  port.navigation(true);
 };
 const cancel=()=>{if(armed||drag||pending)cleanup();};
 const begin=(modal:boolean)=>{
  if(!port.enabled()||!port.readProps().onSelectionChange)return false;
  canvas.focus({preventScroll:true});
  port.clearClick?.();
  port.navigation(false);rect=rectangle();context=[...port.context()];armed=modal;
  if(!rect.width||!rect.height){cleanup();return false;}
  previousCursor=canvas.style.getPropertyValue('cursor');cursorPriority=canvas.style.getPropertyPriority('cursor');ownedCursor='crosshair';canvas.style.cursor=ownedCursor;canvas.setAttribute('data-box-selection',modal?'armed':'dragging');
  hint=document.createElement('div');hint.className='cad-box-selection-hint';hint.setAttribute('role','status');hint.textContent=modal?port.copy().hint:port.copy().toolbarHint;
  Object.assign(hint.style,{position:'absolute',left:'12px',bottom:'34px',maxWidth:'calc(100% - 24px)',padding:'5px 8px',background:'#202b33e8',color:'#f5f8fa',fontSize:'12px',lineHeight:'1.4',pointerEvents:'none',zIndex:'10'});canvas.parentElement?.append(hint);
  return true;
 };
 const draw=(x:number,y:number)=>{
  if(!drag||!rect)return;
  if(!overlay){overlay=document.createElement('div');overlay.className='cad-box-selection-overlay';overlay.setAttribute('data-testid','cad-box-selection-overlay');Object.assign(overlay.style,{position:'absolute',border:'1px dashed #ffad45',background:'#ffad451a',pointerEvents:'none',zIndex:'9',boxSizing:'border-box'});canvas.parentElement?.append(overlay);}
  const parent=canvas.parentElement!.getBoundingClientRect();Object.assign(overlay.style,{left:`${rect.left-parent.left+Math.min(x,drag.x)}px`,top:`${rect.top-parent.top+Math.min(y,drag.y)}px`,width:`${Math.abs(x-drag.x)}px`,height:`${Math.abs(y-drag.y)}px`});
 };
 const down=(event:PointerEvent)=>{
  if((armed||drag||pending)&&event.target!==canvas){cancel();return;}
  if(event.target!==canvas)return;
  if((armed||drag||pending)&&event.button===2){suppressMenuUntil=performance.now()+1000;consume(event);cancel();return;}
  if(drag||pending){consume(event);return;}
  const modal=armed;
  if(!modal&&(port.readProps().tool!=='box-select'||event.button!==0))return;
  if(modal&&event.button!==0&&event.button!==1)return;
  if(!modal&&!begin(false))return;
  if(!valid()){cancel();return;}
  consume(event);canvas.focus({preventScroll:true});
  const point=local(event),owner=port.readProps(),mode:CadViewportBoxMode=modal?(event.shiftKey||event.button===1?'subtract':'add'):event.ctrlKey||event.metaKey?'subtract':event.shiftKey?'add':'replace';
  drag={pointer:event.pointerId,x:point.x,y:point.y,endX:point.x,endY:point.y,pointerX:point.x,pointerY:point.y,modal,spaceMoved:false,mode,base:[...(owner.selectedIds??(owner.selectedId?[owner.selectedId]:[]))],active:owner.selectedId};
  canvas.setAttribute('data-box-selection','dragging');if(hint)hint.textContent=`${port.copy()[mode]} · ${modal?port.copy().hint:port.copy().toolbarHint}`;
  try{canvas.setPointerCapture(event.pointerId);}catch{/* Environments without native capture still use window listeners. */}
  draw(point.x,point.y);
 };
 const updatePoint=(point:{x:number;y:number})=>{
  if(!drag||!rect)return;
  if(spaceHeld){const dx=Math.max(-Math.min(drag.x,drag.endX),Math.min(rect.width-Math.max(drag.x,drag.endX),point.x-drag.pointerX)),dy=Math.max(-Math.min(drag.y,drag.endY),Math.min(rect.height-Math.max(drag.y,drag.endY),point.y-drag.pointerY));drag.spaceMoved=drag.spaceMoved||dx!==0||dy!==0;drag.x+=dx;drag.endX+=dx;drag.y+=dy;drag.endY+=dy;}
  else{drag.endX=point.x;drag.endY=point.y;}
  drag.pointerX=point.x;drag.pointerY=point.y;draw(drag.endX,drag.endY);
 };
 const move=(event:PointerEvent)=>{if(!drag||event.pointerId!==drag.pointer)return;consume(event);if(event.buttons&2){suppressMenuUntil=performance.now()+1000;cancel();return;}if(!valid()){cancel();return;}updatePoint(local(event));};
 const up=(event:PointerEvent)=>{
  if(!drag||event.pointerId!==drag.pointer)return;consume(event);
  if(!valid()){cancel();return;}
  updatePoint(local(event));const start=drag,box:CadViewportBoxRect={left:Math.min(start.endX,start.x),top:Math.min(start.endY,start.y),right:Math.max(start.endX,start.x),bottom:Math.max(start.endY,start.y),width:rect!.width,height:rect!.height};
  try{
   if(!start.modal&&!start.spaceMoved&&Math.hypot(box.right-box.left,box.bottom-box.top)<=4&&port.click){cleanup();port.click(event.clientX,event.clientY,event.shiftKey);return;}
   const work={controller:new AbortController()};pending=work;drag=null;armed=false;
   // Release our completed drag before waiting; its native lost-capture event must not cancel the query.
   if(canvas.hasPointerCapture?.(start.pointer))canvas.releasePointerCapture(start.pointer);
   canvas.setAttribute('data-box-selection','selecting');canvas.setAttribute('aria-busy','true');ownedCursor='progress';canvas.style.cursor=ownedCursor;if(hint)hint.textContent=port.copy().pending??'Selecting objects…';
   const complete=(hits:readonly string[])=>{
    if(pending!==work||work.controller.signal.aborted)return;if(!valid()){cancel();return;}
    const result=cadViewportBoxSelection(start.base,hits,start.mode,port.available(),start.active,port.knownIds?.()),publish=port.readProps().onSelectionChange;
    cleanup(false);try{publish?.(result.ids,result.activeId);}catch(cause){port.error?.(cause);}
   };
   const failed=(cause:unknown)=>{if(pending!==work||work.controller.signal.aborted)return;cancel();if(cause instanceof Error&&['AbortError','CadViewportTriangleIndexInvalidatedError','CadViewportMeshBoxQueryInvalidatedError','CadViewportLineIndexInvalidatedError','CadViewportPointIndexInvalidatedError','CadViewportCollectionBoxQueryInvalidatedError'].includes(cause.name))return;port.error?.(cause);};
   const result=port.query(box,work.controller.signal);
   if(result&&typeof (result as Promise<readonly string[]>).then==='function')Promise.resolve(result).then(complete,failed).catch(failed);else complete(result as readonly string[]);
  }catch(cause){cancel();port.error?.(cause);}
 };
 const key=(event:KeyboardEvent)=>{
  if(event.defaultPrevented)return;
  if(armed||drag||pending){consume(event);if(event.key==='Escape')cancel();else if(event.code==='Space'&&drag)spaceHeld=true;return;}
  if(event.code==='KeyB'&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&!event.repeat&&begin(true))consume(event);
 };
 const keyUp=(event:KeyboardEvent)=>{if(armed||drag||pending){consume(event);if(event.code==='Space')spaceHeld=false;}};
 const canceled=(event:PointerEvent)=>{if(drag?.pointer===event.pointerId)cancel();};
 const menu=(event:Event)=>{if(performance.now()<suppressMenuUntil){consume(event);suppressMenuUntil=0;}};
 const wheel=(event:WheelEvent)=>{if((armed||drag||pending)&&event.target===canvas)consume(event);};
 const blur=()=>cancel();
 window.addEventListener('pointerdown',down,true);window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',up,true);window.addEventListener('pointercancel',canceled,true);window.addEventListener('blur',blur);
 canvas.addEventListener('keydown',key,true);canvas.addEventListener('keyup',keyUp,true);canvas.addEventListener('blur',blur);canvas.addEventListener('lostpointercapture',canceled);canvas.addEventListener('contextmenu',menu,true);canvas.addEventListener('wheel',wheel,{capture:true,passive:false});
 return {active:()=>armed||drag!==null||pending!==null,start:()=>!armed&&!drag&&!pending&&begin(true),cancel,validate(){if((armed||drag||pending)&&!valid())cancel();},dispose(){cancel();window.removeEventListener('pointerdown',down,true);window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',up,true);window.removeEventListener('pointercancel',canceled,true);window.removeEventListener('blur',blur);canvas.removeEventListener('keydown',key,true);canvas.removeEventListener('keyup',keyUp,true);canvas.removeEventListener('blur',blur);canvas.removeEventListener('lostpointercapture',canceled);canvas.removeEventListener('contextmenu',menu,true);canvas.removeEventListener('wheel',wheel,true);}};
}
