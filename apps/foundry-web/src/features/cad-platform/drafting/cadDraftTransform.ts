import * as THREE from "three";
import type { CadModelComponent } from "../modeling/cadModelingApi";
import { cadCopyTransform, cadTransformMatrix } from "../modeling/cadObjectTransform";
import { cadSketchOutline, cadSketchTranslate, type CadSketchPoint } from "../modeling/cadSketchGeometry";
import {cadDraftLocalPoint,cadDraftPath,type CadDraftPath} from "./cadDraftGeometry";
import { cadDraftCircle } from "../modeling/cadDraftCircle";
export type CadDraftTransformMode = "translate" | "rotate" | "scale";
export type CadDraftTransformAxis = "x" | "y" | null;
export type CadDraftTransformMotion = {
  start: CadSketchPoint; current: CadSketchPoint; pivot: CadSketchPoint; zoom: number;
  axis: CadDraftTransformAxis; numeric?: number; fine?: boolean; snap?: boolean; gridStep: number;
  mouseValue?: number;
};
/** Integrates only new pointer movement. Modifier key transitions contribute zero movement. */
export function cadDraftTransformStep(mode:CadDraftTransformMode,motion:{start:CadSketchPoint;previous:CadSketchPoint;current:CadSketchPoint;pivot:CadSketchPoint;zoom:number;fine:boolean;offset:CadSketchPoint;value:number}):{offset:CadSketchPoint;value:number}{
  const {start,previous,current,pivot,zoom}=motion,factor=motion.fine?.1:1;
  if(mode==="translate")return {offset:[motion.offset[0]+(current[0]-previous[0])*factor,motion.offset[1]+(current[1]-previous[1])*factor],value:motion.value};
  const distance=Math.hypot(start[0]-pivot[0],start[1]-pivot[1]);
  if(mode==="rotate"){
    const angle=distance*zoom>10?Math.atan2(current[1]-pivot[1],current[0]-pivot[0])-Math.atan2(previous[1]-pivot[1],previous[0]-pivot[0]):(current[0]-previous[0])*zoom*Math.PI/360;
    return {offset:motion.offset,value:motion.value+Math.atan2(Math.sin(angle),Math.cos(angle))*180/Math.PI*factor};
  }
  const value=(point:CadSketchPoint)=>distance*zoom>10?Math.hypot(point[0]-pivot[0],point[1]-pivot[1])/distance:1+((point[0]-start[0])+(point[1]-start[1]))*zoom*.01;
  return {offset:motion.offset,value:motion.value+(value(current)-value(previous))*factor};
}
export function cadDraftTransformPivot(path: CadDraftPath): CadSketchPoint {
  if (path.circle) return [...path.circle.center];
  const points = path.footprint.length ? path.footprint : path.outline;
  return [(Math.min(...points.map(point=>point[0]))+Math.max(...points.map(point=>point[0])))/2,
    (Math.min(...points.map(point=>point[1]))+Math.max(...points.map(point=>point[1])))/2];
}
/** World-space XY operation around a fixed pivot. Z is untouched. */
export function cadDraftTransformMatrix(mode: CadDraftTransformMode, motion: CadDraftTransformMotion, allowSignedScale=false, influence=1): THREE.Matrix4 {
  if(!Number.isFinite(influence)||influence<0||influence>1)throw Error('Invalid transform influence');
  const {start,current,pivot,axis,numeric}=motion, fine=motion.fine?.1:1;
  const round=(value:number,step:number)=>motion.snap&&numeric===undefined ? Math.round(value/step)*step : value;
  let operation: THREE.Matrix4;
  if (mode === "translate") {
    let dx=(current[0]-start[0])*fine,dy=(current[1]-start[1])*fine;
    if(axis==="x")dy=0;else if(axis==="y")dx=0;
    if(numeric!==undefined){if(axis==="y"){dx=0;dy=numeric;}else if(axis==="x"){dx=numeric;dy=0;}else{const length=Math.hypot(dx,dy);dx=length?dx/length*numeric:numeric;dy=length?dy/length*numeric:0;}}
    const step=Number.isFinite(motion.gridStep)&&motion.gridStep>0?motion.gridStep:.1;
    operation=new THREE.Matrix4().makeTranslation(round(dx,step)*influence,round(dy,step)*influence,0);
  } else {
    const startDistance=Math.hypot(start[0]-pivot[0],start[1]-pivot[1]),distance=Math.hypot(current[0]-pivot[0],current[1]-pivot[1]);
    let linear:THREE.Matrix4;
    if(mode==="rotate"){
      const radians=startDistance*motion.zoom>10 ? Math.atan2(Math.sin(Math.atan2(current[1]-pivot[1],current[0]-pivot[0])-Math.atan2(start[1]-pivot[1],start[0]-pivot[0])),Math.cos(Math.atan2(current[1]-pivot[1],current[0]-pivot[0])-Math.atan2(start[1]-pivot[1],start[0]-pivot[0]))) : (current[0]-start[0])*motion.zoom*Math.PI/360;
      const degrees=round(numeric??motion.mouseValue??radians*180/Math.PI*fine,15);linear=new THREE.Matrix4().makeRotationZ(degrees*Math.PI/180*influence);
    }else{
      const raw=startDistance*motion.zoom>10?distance/startDistance:1+((current[0]-start[0])+(current[1]-start[1]))*motion.zoom*.01;
      const factor=round(numeric??motion.mouseValue??1+(raw-1)*fine,.1);if(!Number.isFinite(factor)||factor<=0&&!allowSignedScale)throw Error("Scale must be positive");const weighted=influence===1?factor:1+(factor-1)*influence;linear=new THREE.Matrix4().makeScale(axis==='y'?1:weighted,axis==='x'?1:weighted,1);
    }
    operation=new THREE.Matrix4().makeTranslation(pivot[0],pivot[1],0).multiply(linear).multiply(new THREE.Matrix4().makeTranslation(-pivot[0],-pivot[1],0));
  }
  return operation;
}
/** Whole-object transforms retain the native TRS contract. A profile can encode
 * world-axis scaling in its own points; rectangle/wall shear cannot be faked. */
export function cadDraftTransformComponent(component: CadModelComponent, mode: CadDraftTransformMode, motion: CadDraftTransformMotion): CadModelComponent {
  if(mode==='scale'&&motion.axis&&cadDraftCircle(component))throw Error('unsupported');
  const operation=cadDraftTransformMatrix(mode,motion);
  if(mode==='scale'&&motion.axis&&component.kind==='profile_extrusion'){
    const path=cadDraftPath(component);if(!path)throw Error('unsupported');
    return {...structuredClone(component),points:path.outline.map(point=>{const world=new THREE.Vector3(point[0],point[1],0).applyMatrix4(operation);const local=cadDraftLocalPoint(component,[world.x,world.y]);if(!local)throw Error('unsupported');return local;})};
  }
  let source=component,next=operation.clone().multiply(cadTransformMatrix(component.transform));
  // Manual drawing coordinates can be far from their virtual origin. Only rebase when that
  // origin would overflow the native location limit while the actual object remains in range.
  if(component.kind!=="primitive"&&next.elements.slice(12,15).some(value=>Math.abs(value)>100000)){
    const points=cadSketchOutline(component),cx=(Math.min(...points.map(point=>point[0]))+Math.max(...points.map(point=>point[0])))/2,cy=(Math.min(...points.map(point=>point[1]))+Math.max(...points.map(point=>point[1])))/2;
    const location=new THREE.Vector3(cx,cy,0).applyMatrix4(cadTransformMatrix(component.transform));
    const transform=cadCopyTransform(component.transform);transform.location=location.toArray();source={...cadSketchTranslate(component,[-cx,-cy]),transform};
    next=operation.clone().multiply(cadTransformMatrix(source.transform));
  }
  const e=next.elements;if(Math.abs(e[0]!*e[4]!+e[1]!*e[5]!+e[2]!*e[6]!)>1e-9*Math.hypot(e[0]!,e[1]!,e[2]!)*Math.hypot(e[4]!,e[5]!,e[6]!))throw Error('unsupported');
  const position=new THREE.Vector3(),rotation=new THREE.Quaternion(),scale=new THREE.Vector3();next.decompose(position,rotation,scale);
  if(cadDraftCircle(component)){const radial=(scale.x+scale.y)/2;scale.x=radial;scale.y=radial;scale.z=component.transform?.scale[2]??1;}
  const euler=new THREE.Euler().setFromQuaternion(rotation,"ZYX");
  const clean=(value:number)=>Math.abs(value)<1e-12?0:value;
  return {...source,transform:{location:position.toArray().map(clean) as [number,number,number],rotation:[euler.x,euler.y,euler.z].map(value=>clean(value*180/Math.PI)) as [number,number,number],scale:scale.toArray().map(clean) as [number,number,number]}};
}
