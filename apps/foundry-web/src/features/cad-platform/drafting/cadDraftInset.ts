import type {CadModelComponent,CadProfile} from '../modeling/cadModelingContracts';
import {cadSketchValidation,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftCircle} from '../modeling/cadDraftCircle';
import {cadDraftEditableProfile} from './cadDraftEditableProfile';
import {cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
import {cadDraftProfileOffset} from './cadDraftProfileOffset';
export function cadDraftInsetProfile(source:CadModelComponent):CadProfile|undefined{
 const profile=source.kind==='profile_extrusion'?structuredClone(source):cadDraftEditableProfile(source);
 return profile&&!cadDraftValidate(profile)?profile:undefined;
}
function insetCircle(source:CadModelComponent){
 const circle=cadDraftCircle(source),path=circle&&cadDraftPath(source);
 return circle&&!cadDraftValidate(source)&&path&&!cadSketchValidation(path.footprint)?circle:undefined;
}
export function cadDraftCanInset(source:CadModelComponent){return !!cadDraftInsetProfile(source)||!!insetCircle(source);}
/** Inward unit normal of the closest finite boundary edge in world coordinates. */
export function cadDraftInsetNormal(source:CadModelComponent,start:CadSketchPoint):CadSketchPoint{
 const circle=insetCircle(source);
 if(circle){if(!start.every(Number.isFinite))throw Error('Invalid inset origin.');const dx=circle.center[0]-start[0],dy=circle.center[1]-start[1],length=Math.hypot(dx,dy);return length?[dx/length,dy/length]:[-1,0];}
 const profile=cadDraftInsetProfile(source),points=profile&&cadDraftPath(profile)?.outline;if(!points?.length||!start.every(Number.isFinite))throw Error('Unsupported inset source.');
 const origin=points[0]!,area=points.reduce((sum,p,i)=>{const q=points[(i+1)%points.length]!;return sum+(p[0]-origin[0])*(q[1]-origin[1])-(p[1]-origin[1])*(q[0]-origin[0]);},0);
 let nearest=Infinity,normal:CadSketchPoint=[0,0];
 points.forEach((a,i)=>{const b=points[(i+1)%points.length]!,dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);if(!length)return;const t=Math.max(0,Math.min(1,((start[0]-a[0])*dx+(start[1]-a[1])*dy)/(length*length))),distance=Math.hypot(start[0]-a[0]-t*dx,start[1]-a[1]-t*dy);if(distance<nearest){nearest=distance;normal=[-Math.sign(area)*dy/length,Math.sign(area)*dx/length];}});
 if(!Number.isFinite(nearest)||!Math.hypot(...normal))throw Error('Invalid inset boundary.');return normal.map(v=>Object.is(v,-0)?0:v) as CadSketchPoint;
}
export function cadDraftInset(source:CadModelComponent,distance:number):CadModelComponent{
 const circle=insetCircle(source);
 if(source.kind==='primitive'&&circle){
  if(!Number.isFinite(distance)||distance===0)throw Error('Invalid circle offset.');
  const next={...structuredClone(source),radius:source.radius!-distance/circle.radialScale};
  if(next.radius===source.radius||!insetCircle(next))throw Error('Circle offset collapses or exceeds supported bounds.');return next;
 }
 const profile=cadDraftInsetProfile(source);if(!profile)throw Error('Unsupported inset source.');const offset=cadDraftProfileOffset(profile,distance);
 if(source.kind!=='slab')return offset;
 // A rectangle remains a rectangle. Preserve its native kind so the existing
 // guarded component-update transaction can accept the entire edit atomically.
 const xs=offset.points.map(p=>p[0]),ys=offset.points.map(p=>p[1]),x=Math.min(...xs),y=Math.min(...ys);
 const result={...structuredClone(source),x,y,width:Math.max(...xs)-x,depth:Math.max(...ys)-y};
 if(cadDraftValidate(result))throw Error('Invalid inset slab.');return result;
}
export function cadDraftInsetCopy(locale:string){return locale.startsWith('zh')?{title:'内缩轮廓',hint:'I 开始。向边界内侧移动鼠标内缩，向外侧移动外扩；Shift 微调，Ctrl 按网格步长取整。输入距离后 Enter 确认，Esc 取消。',distance:'内缩距离',apply:'应用内缩轮廓',cancel:'取消内缩',invalid:'距离无效，或偏移使轮廓塌陷、自交、分裂或超出范围。',native:'原生建模未确认修改；当前模型保持原样。',note:'只调整一条封闭边界，保留标高、厚度及对象身份；不会生成边框面或洞口。'}:{title:'Inset outline',hint:'I starts. Move toward the boundary interior to inset, outward to outset. Shift fine-tunes; Ctrl rounds to the grid step. Type a distance, Enter confirms, Esc cancels.',distance:'Inset distance',apply:'Apply inset outline',cancel:'Cancel inset',invalid:'Invalid distance, or the offset collapses, crosses, splits or exceeds the supported outline.',native:'Native modeling did not confirm the edit. The accepted model is unchanged.',note:'Edits one closed boundary, retaining elevation, thickness and object identity. Creates no border faces or holes.'};}
