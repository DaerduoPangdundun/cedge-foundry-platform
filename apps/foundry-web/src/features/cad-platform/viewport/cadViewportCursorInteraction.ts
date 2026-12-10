import * as THREE from 'three';
import {cadValid3dCursorPosition,type Cad3dCursorPosition} from '../modeling/cad3dCursor';
import {cadResolveViewportCursorPlacement} from './cadViewportCursorPlacement';
import {createCadViewportPointerQuery} from './cadViewportPointerQuery';
import type {CadViewportCamera} from './cadViewportCamera';

interface Options {
 canvas:HTMLCanvasElement;
 camera:()=>CadViewportCamera;
 read:()=>{cursorPosition?:Cad3dCursorPosition;onChange?:(point:Cad3dCursorPosition)=>void|boolean;tool?:string};
 ready:()=>boolean;busy:()=>boolean;facts:()=>readonly unknown[];
 prepare:()=>void;clear:()=>void;
 query:(camera:CadViewportCamera,ray:THREE.Ray,range:readonly [number,number],signal:AbortSignal)=>Promise<{id:string;distance:number}|undefined>;
 error?:(cause:unknown)=>void;
}
/** One explicit viewer-only pointer transaction, never an object selection/model edit. */
export function createCadViewportCursorInteraction(port:Options){
 const {canvas}=port;
 type Press={pointer:number;button:number;x:number;y:number;moved:boolean;facts:readonly unknown[];context:readonly unknown[];rect:readonly number[]};
 let press:Press|null=null,disposed=false,serial=0;
 let menu:{x:number;y:number;until:number}|undefined;
 let styleOwner:{value:string;priority:string}|null=null,styleYielded=false;
 const restoreStyle=()=>{
  if(!styleOwner)return;
  if(canvas.style.getPropertyValue('cursor')==='crosshair'&&!canvas.style.getPropertyPriority('cursor')){
   if(styleOwner.value)canvas.style.setProperty('cursor',styleOwner.value,styleOwner.priority);else canvas.style.removeProperty('cursor');
  }
  styleOwner=null;
 };
 const refreshStyle=()=>{
  // Box and PointerQuery temporarily layer their own cursor over this baseline.
  // Never rewrite their live style or their saved baseline while they are active.
  if(port.busy()||pending.active())return;
  if(!disposed&&permitted()&&port.read().tool==='cursor'){
   if(styleOwner&&canvas.style.cursor!=='crosshair'){styleOwner=null;styleYielded=true;}
   if(!styleOwner&&!styleYielded){styleOwner={value:canvas.style.getPropertyValue('cursor'),priority:canvas.style.getPropertyPriority('cursor')};canvas.style.cursor='crosshair';}
  }else{restoreStyle();styleYielded=false;}
 };
 const rectangle=()=>{const r=canvas.getBoundingClientRect();return [r.left,r.top,r.width,r.height];};
 const same=(a:readonly unknown[],b:readonly unknown[])=>a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
 const facts=()=>{const p=port.read(),v=p.cursorPosition;return [...port.facts(),p.onChange,p.tool,v?.[0],v?.[1],v?.[2],port.ready(),port.busy()];};
 const context=()=>{const camera=port.camera();camera.updateMatrixWorld(true);return [...facts(),camera,camera.matrixWorld.elements.join(','),camera.projectionMatrix.elements.join(',')];};
 const pending=createCadViewportPointerQuery<Cad3dCursorPosition|null>({canvas,context,error:port.error,diagnostic:event=>{
  if(event.kind==='start')canvas.setAttribute('data-cursor-placement','placing');
  else if(!press)canvas.removeAttribute('data-cursor-placement');
 }});
 const active=()=>press!==null||pending.active();
 const cancel=(reason='external-clear')=>{press=null;++serial;pending.cancel(reason);if(!active())canvas.removeAttribute('data-cursor-placement');refreshStyle();};
 const permitted=()=>{const p=port.read();return !disposed&&port.ready()&&!port.busy()&&typeof p.onChange==='function'&&cadValid3dCursorPosition(p.cursorPosition);};
 const consume=(event:Event)=>{event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();};
 const down=(event:PointerEvent)=>{
  // Registered before ordinary selection's window cancellation. Observe its old
  // pending state before that same event could make the viewport appear idle.
  const blocked=press!==null||port.busy();cancel('new-pointer');menu=undefined;
  if(event.target!==canvas||event.defaultPrevented||blocked||!permitted()||event.ctrlKey||event.altKey||event.metaKey)return;
  const right=event.button===2&&event.shiftKey,left=event.button===0&&port.read().tool==='cursor';
  if(!right&&!left||event.buttons!==(right?2:1))return;
  const initial=facts();canvas.focus({preventScroll:true});port.clear();
  if(!permitted()||!same(initial,facts()))return;
  const rect=rectangle();if(!rect.every(Number.isFinite)||rect[2]<=0||rect[3]<=0)return;
  press={pointer:event.pointerId,button:event.button,x:event.clientX,y:event.clientY,moved:false,facts:initial,context:context(),rect};
  if(right)menu={x:event.clientX,y:event.clientY,until:performance.now()+1200};
 };
 const canvasDown=(event:PointerEvent)=>{if(press?.pointer===event.pointerId&&press.button===event.button)consume(event);};
 const move=(event:PointerEvent)=>{if(press?.pointer===event.pointerId&&(Math.hypot(event.clientX-press.x,event.clientY-press.y)>4||event.buttons!==(press.button===2?2:1)))press.moved=true;};
 const up=(event:PointerEvent)=>{
  const current=press;if(!current||event.pointerId!==current.pointer)return;
  press=null;
  if(event.target!==canvas||event.button!==current.button||event.buttons!==0||current.moved||Math.hypot(event.clientX-current.x,event.clientY-current.y)>4||!permitted()||!same(current.context,context())||!same(current.rect,rectangle()))return;
  if(current.button===2&&menu)menu={x:event.clientX,y:event.clientY,until:performance.now()+1200};
  consume(event);port.prepare();
  if(!permitted()||!same(current.facts,facts())||!same(current.rect,rectangle()))return;
  const camera=port.camera();camera.updateMatrixWorld(true);
  const r=current.rect,raycaster=new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2((event.clientX-r[0])/r[2]*2-1,-(event.clientY-r[1])/r[3]*2+1),camera);
  const ray=raycaster.ray.clone();ray.direction.normalize();
  const view=camera.matrixWorldInverse.elements,origin=ray.origin,direction=ray.direction;
  const depth=-(view[2]*origin.x+view[6]*origin.y+view[10]*origin.z+view[14]);
  const rate=-(view[2]*direction.x+view[6]*direction.y+view[10]*direction.z);
  const near=Math.max(0,(camera.near-depth)/rate),far=(camera.far-depth)/rate;
  if(![depth,rate,near,far].every(Number.isFinite)||rate<=0||near>far||near<0)return;
  const p=port.read(),previous:[number,number,number]=[p.cursorPosition![0],p.cursorPosition![1],p.cursorPosition![2]],publish=p.onChange!,ownedContext=context(),ticket=++serial;
  const normal=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,2);
  pending.start(async signal=>{
   const hit=await port.query(camera,ray,[near,far],signal);
   return cadResolveViewportCursorPlacement(ray,previous,normal,hit?.distance);
  },point=>{
   // PointerQuery releases diagnostic/style state before delivery. Re-seal after
   // that callback boundary rather than minting authority from a new owner.
   if(point&&ticket===serial&&permitted()&&same(ownedContext,context())&&port.read().onChange===publish)publish([point[0],point[1],point[2]]);
  });
 };
 const key=(event:KeyboardEvent)=>{if(!active())return;const escape=event.code==='Escape'||event.key==='Escape';cancel('key');if(escape&&event.target===canvas)consume(event);};
 const wheel=()=>cancel('wheel'),blur=()=>cancel('blur'),pointerCancel=()=>cancel('pointer-cancel');
 const contextMenu=(event:MouseEvent)=>{
  if(menu&&event.target===canvas&&event.button===2&&performance.now()<=menu.until&&Math.hypot(event.clientX-menu.x,event.clientY-menu.y)<=4){menu=undefined;consume(event);}
 };
 window.addEventListener('pointerdown',down,true);window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',up,true);window.addEventListener('pointercancel',pointerCancel,true);window.addEventListener('keydown',key,true);window.addEventListener('blur',blur);
 canvas.addEventListener('pointerdown',canvasDown,true);canvas.addEventListener('wheel',wheel,true);canvas.addEventListener('blur',blur);canvas.addEventListener('contextmenu',contextMenu,true);
 refreshStyle();
 return {active,cancel,validate(){refreshStyle();if(press&&(!permitted()||!same(press.context,context())||!same(press.rect,rectangle())))cancel('press-context');pending.validate();},dispose(){if(disposed)return;disposed=true;cancel('dispose');pending.dispose();restoreStyle();menu=undefined;window.removeEventListener('pointerdown',down,true);window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',up,true);window.removeEventListener('pointercancel',pointerCancel,true);window.removeEventListener('keydown',key,true);window.removeEventListener('blur',blur);canvas.removeEventListener('pointerdown',canvasDown,true);canvas.removeEventListener('wheel',wheel,true);canvas.removeEventListener('blur',blur);canvas.removeEventListener('contextmenu',contextMenu,true);}};
}
