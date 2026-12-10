import * as THREE from 'three';
import type {CadViewportCamera} from './cadViewportCamera';

export type CadViewportPlaneInput={enabled:boolean;gridStep?:(zoom:number)=>number;onZoom?:(zoom:number)=>void;onPoint:(point:[number,number],phase:'move'|'accept',controlHeld:boolean,zoom:number)=>void};

export function cadViewportPlanePoint(camera:CadViewportCamera,rect:{left:number;top:number;width:number;height:number},x:number,y:number):[number,number]|null{
 if(![rect.left,rect.top,rect.width,rect.height,x,y].every(Number.isFinite)||rect.width<=0||rect.height<=0)return null;
 camera.updateMatrixWorld(true);
 const ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((x-rect.left)/rect.width*2-1,1-(y-rect.top)/rect.height*2),camera);
 if(Math.abs(ray.ray.direction.z)<1e-10)return null;
 const distance=-ray.ray.origin.z/ray.ray.direction.z;
 if(distance<0||!Number.isFinite(distance))return null;
 const point=ray.ray.at(distance,new THREE.Vector3());
 return [point.x,point.y].every(Number.isFinite)?[point.x,point.y]:null;
}

export function createCadViewportPlaneInput(canvas:HTMLCanvasElement,readCamera:()=>CadViewportCamera,readInput:()=>CadViewportPlaneInput|undefined,ready:()=>boolean){
 type Pointer=Pick<PointerEvent,'clientX'|'clientY'|'ctrlKey'|'buttons'>;
 let lastZoom:number|null=null;
 let last:Pointer|null=null,previous:{point:[number,number];zoom:number;controlHeld:boolean}|null=null;
 const readZoom=()=>{
  const rect=canvas.getBoundingClientRect(),camera=readCamera(),x=rect.left+rect.width/2,y=rect.top+rect.height/2;
  const center=cadViewportPlanePoint(camera,rect,x,y),adjacent=cadViewportPlanePoint(camera,rect,x+1,y);
  const scale=center&&adjacent?Math.hypot(adjacent[0]-center[0],adjacent[1]-center[1]):0;
  return scale>0?Math.max(.001,Math.min(100000,1/scale)):60;
 };
 const publish=(event:Pointer,phase:'move'|'accept',press?:PointerEvent)=>{
  const input=readInput();if(!input||!ready()||phase==='accept'&&!input.enabled)return;
  const rect=canvas.getBoundingClientRect(),camera=readCamera(),point=cadViewportPlanePoint(camera,rect,event.clientX,event.clientY);
  if(!point)return;
  const zoom=readZoom();
  const close=(a:number,b:number)=>Math.abs(a-b)<=Number.EPSILON*128*Math.max(1,Math.abs(a),Math.abs(b));
  if(phase==='move'&&previous&&previous.controlHeld===event.ctrlKey&&close(previous.zoom,zoom)&&point.every((value,index)=>close(value,previous!.point[index]!)))return;
  previous={point,zoom,controlHeld:event.ctrlKey};
  if(phase==='accept'){canvas.focus();press?.preventDefault();press?.stopImmediatePropagation();}
  input.onPoint(point,phase,event.ctrlKey,zoom);
 };
 const move=(event:PointerEvent)=>{last=event;if(event.buttons===0||event.buttons===1&&readInput()?.enabled)publish(event,'move');};
 const down=(event:PointerEvent)=>{last=event;if(event.button===0)publish(event,'accept',event);};
 const up=(event:PointerEvent)=>{last=event;publish(event,'move');};
 const control=(event:KeyboardEvent)=>{if(last&&event.key==='Control')last={...last,clientX:last.clientX,clientY:last.clientY,buttons:last.buttons,ctrlKey:event.type==='keydown'};};
 canvas.addEventListener('pointermove',move,true);canvas.addEventListener('pointerdown',down,true);canvas.addEventListener('pointerup',up,true);
 canvas.addEventListener('keydown',control,true);canvas.addEventListener('keyup',control,true);
 return {
  zoom:readZoom,
  refresh(){const zoom=readZoom();if(zoom!==lastZoom){lastZoom=zoom;readInput()?.onZoom?.(zoom);}if(last&&(last.buttons===0||last.buttons===1&&readInput()?.enabled))publish(last,'move');},
  dispose(){canvas.removeEventListener('pointermove',move,true);canvas.removeEventListener('pointerdown',down,true);canvas.removeEventListener('pointerup',up,true);canvas.removeEventListener('keydown',control,true);canvas.removeEventListener('keyup',control,true);}
 };
}
