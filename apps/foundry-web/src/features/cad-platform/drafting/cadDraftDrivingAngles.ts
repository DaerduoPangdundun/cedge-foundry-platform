import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadSketchValidation} from '../modeling/cadSketchGeometry';
import {cadDraftPath,cadDraftLocalPoint,cadDraftValidate} from './cadDraftGeometry';

export type CadDraftAngleAnchor='previous'|'next';
export type CadDraftCornerAngle={index:number;degrees:number;previousLength:number;nextLength:number;orientation:1|-1};
/** Interior angles in accepted world XY, including reflex corners. */
export function cadDraftDrivingAngles(component:CadModelComponent):CadDraftCornerAngle[]{
 if(component.kind!=='profile_extrusion'||cadDraftValidate(component))return [];
 const points=cadDraftPath(component)?.outline;if(!points||cadSketchValidation(points,true))return [];
 const origin=points[0]!,area=points.reduce((sum,p,index)=>{const q=points[(index+1)%points.length]!;return sum+(p[0]-origin[0])*(q[1]-origin[1])-(q[0]-origin[0])*(p[1]-origin[1]);},0);
 if(!Number.isFinite(area)||area===0)return [];const orientation=area>0?1:-1;
 return points.map((point,index)=>{
  const a=points[(index+points.length-1)%points.length]!,b=points[(index+1)%points.length]!,ax=a[0]-point[0],ay=a[1]-point[1],bx=b[0]-point[0],by=b[1]-point[1];
  const raw=-orientation*Math.atan2(ax*by-ay*bx,ax*bx+ay*by)*180/Math.PI,degrees=raw<0?raw+360:raw;
  return {index,degrees,previousLength:Math.hypot(ax,ay),nextLength:Math.hypot(bx,by),orientation};
 });
}

/** Keep the corner and one arm fixed. Move only the other arm endpoint, retaining
 * its world length, native frame and extrusion. Neighboring edges may change. */
export function cadDraftDriveAngle(component:CadModelComponent,index:number,degrees:number,anchor:CadDraftAngleAnchor='previous'):CadModelComponent|null{
 const measured=cadDraftDrivingAngles(component),source=measured[index];
 if(component.kind!=='profile_extrusion'||!Number.isInteger(index)||!source||!Number.isFinite(degrees)||degrees<=0||degrees>=360||!['previous','next'].includes(anchor))return null;
 if(degrees===source.degrees)return structuredClone(component);
 const points=cadDraftPath(component)!.outline,corner=points[index]!,count=points.length,fixedIndex=(index+(anchor==='previous'?count-1:1))%count,movedIndex=(index+(anchor==='previous'?1:count-1))%count,fixed=points[fixedIndex]!;
 const fixedLength=anchor==='previous'?source.previousLength:source.nextLength,length=anchor==='previous'?source.nextLength:source.previousLength,ax=(fixed[0]-corner[0])/fixedLength,ay=(fixed[1]-corner[1])/fixedLength,angle=(anchor==='previous'?-1:1)*source.orientation*degrees;
 const quarter=((angle/90)%4+4)%4;
 const [x,y]=Number.isInteger(angle/90)?quarter===0?[ax,ay]:quarter===1?[-ay,ax]:quarter===2?[-ax,-ay]:[ay,-ax]:[ax*Math.cos(angle*Math.PI/180)-ay*Math.sin(angle*Math.PI/180),ax*Math.sin(angle*Math.PI/180)+ay*Math.cos(angle*Math.PI/180)];
 const point=cadDraftLocalPoint(component,[corner[0]+x!*length,corner[1]+y!*length]);if(!point)return null;
 const next=structuredClone(component);next.points[movedIndex]=point;if(cadDraftValidate(next))return null;
 const checked=cadDraftDrivingAngles(next)[index];if(!checked||checked.orientation!==source.orientation||Math.abs(checked.degrees-degrees)>1e-6||Math.abs((anchor==='previous'?checked.nextLength:checked.previousLength)-length)>Math.max(1,length)*1e-9)return null;
 return next;
}

export function cadDraftAngleCopy(locale='en-US'){
 const zh=locale.startsWith('zh');return {title:zh?'按内角修整':'Edit interior angle',corner:zh?'轮廓拐点':'Profile corner',anchor:zh?'固定边':'Fixed edge',previous:zh?'固定前一条边':'Keep previous edge',next:zh?'固定后一条边':'Keep next edge',target:zh?'目标内角':'Target interior angle',apply:zh?'应用内角':'Apply interior angle',invalid:zh?'内角须大于 0°、小于 360°，并保持轮廓有效。':'Enter an interior angle above 0° and below 360° that keeps the contour valid.',rejected:zh?'修改未被接受，轮廓与关联标注保留原值。':'The change was not accepted. Contour and linked measurements retain their original values.',hint:zh?'保持拐点和固定边不动，另一边长度不变，仅移动它的远端。该远端相邻的其他边会变化；请核对预览和数量。':'Keep the corner and fixed edge unchanged; retain the other edge length and move its far endpoint. Other edges adjoining that endpoint change; check the preview and quantities.',input:zh?'支持 °、deg、rad 和以 = 开头的角度表达式。':'Supports °, deg, rad and angle expressions beginning with =.'};
}
