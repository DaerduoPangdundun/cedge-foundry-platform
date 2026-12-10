import {Euler,Matrix4,Quaternion,Vector3} from 'three';
import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadCopyTransform,cadTransformMatrix,cadValidTransform} from '../modeling/cadObjectTransform';
import {cadSketchOutline,cadSketchTranslate,cadSketchValidation,type CadSketchPoint as Point} from '../modeling/cadSketchGeometry';
import {cadDraftCircle} from '../modeling/cadDraftCircle';
import {cadDraftBatchPivot} from './cadDraftBatchTransform';
import {cadDraftLocalPoint,cadDraftPath,cadDraftValidate} from './cadDraftGeometry';

export type CadDraftMirrorReason='unsupported'|'vertices'|'bounds'|'edge'|'intersections'|'area';
export class CadDraftMirrorError extends Error{constructor(readonly reason:CadDraftMirrorReason){super(reason);}}
function validate(component:CadModelComponent){
 const path=cadDraftPath(component);if(!path)throw new CadDraftMirrorError('unsupported');
 if(component.kind!=='primitive'){
  if(!Number.isFinite(component.base)||Math.abs(component.base)>100000||!Number.isFinite(component.height)||component.height>100000)throw new CadDraftMirrorError('bounds');
  if(component.height<.001)throw new CadDraftMirrorError('edge');
  if(component.kind==='wall'){
   if(!Number.isFinite(component.thickness)||component.thickness>100000)throw new CadDraftMirrorError('bounds');
   if(component.thickness<.001)throw new CadDraftMirrorError('edge');
   if(component.openings?.some(opening=>![opening.offset,opening.width,opening.sill,opening.height].every(value=>Number.isFinite(value)&&value>=0&&value<=100000)||opening.width<.001||opening.height<.001))throw new CadDraftMirrorError('bounds');
  }
 }
 const invalid=cadDraftValidate(component);if(invalid)throw new CadDraftMirrorError(invalid==='bounds'||invalid==='vertices'||invalid==='edge'||invalid==='intersections'||invalid==='area'?invalid:'unsupported');
 if(component.transform&&!cadValidTransform(component.transform))throw new CadDraftMirrorError('bounds');
 const world=path.circle?path.footprint:path.outline,worldInvalid=path.circle?null:cadSketchValidation(world,path.closed);
 if(worldInvalid)throw new CadDraftMirrorError(worldInvalid);
 if([...world,...path.footprint].some(point=>point.some(value=>!Number.isFinite(value)||Math.abs(value)>100000)))throw new CadDraftMirrorError('bounds');
 return path;
}
const reflected=(point:Point,axis:'x'|'y',pivot:Point):Point=>axis==='x'?[2*pivot[0]-point[0],point[1]]:[point[0],2*pivot[1]-point[1]];
function reflectLocalX(source:CadModelComponent):CadModelComponent{
 const next=structuredClone(source);
 if(next.kind==='profile_extrusion')next.points=next.points.map(([x,y])=>[-x,y]);
 else if(next.kind==='wall'){next.start=[-next.start[0],next.start[1]];next.end=[-next.end[0],next.end[1]];}
 else if(next.kind==='slab')next.x=-next.x-next.width;
 if((next.kind==='slab'||next.kind==='profile_extrusion')&&next.cuts)for(const cut of next.cuts){
  cut.origin[0]=-cut.origin[0]-(cut.kind==='bore'&&cut.axis==='x'?cut.depth:0);
 }
 return next;
}
/** Mirror world X/Y coordinates around an explicit pivot. Whole objects retain
 * positive-scale native TRS by compensating a world reflection with local X
 * geometry reflection. Partial profile edits preserve the original transform. */
export function cadDraftMirror(component:CadModelComponent,axis:'x'|'y',pivot:Point,indices?:readonly number[]):CadModelComponent{
 if(axis!=='x'&&axis!=='y')throw new CadDraftMirrorError('unsupported');
 if(pivot.length!==2||pivot.some(value=>!Number.isFinite(value)||Math.abs(value)>100000))throw new CadDraftMirrorError('bounds');
 const path=validate(component);
 if(indices!==undefined){
  if(component.kind!=='profile_extrusion')throw new CadDraftMirrorError('unsupported');
  const chosen=new Set(indices);if(!chosen.size||indices.some(index=>!Number.isInteger(index)||index<0||index>=component.points.length))throw new CadDraftMirrorError('vertices');
  const next=structuredClone(component);
  for(const index of chosen){const local=cadDraftLocalPoint(component,reflected(path.outline[index]!,axis,pivot));if(!local)throw new CadDraftMirrorError('unsupported');next.points[index]=local;}
  validate(next);return next;
 }
 const operation=new Matrix4().makeTranslation(pivot[0],pivot[1],0).multiply(new Matrix4().makeScale(axis==='x'?-1:1,axis==='y'?-1:1,1)).multiply(new Matrix4().makeTranslation(-pivot[0],-pivot[1],0));
 let source=component,matrix=operation.clone().multiply(cadTransformMatrix(source.transform));
 // Rebase only if the virtual object origin overflows while real geometry may
 // remain legal. Intrinsic native dimensions, openings and Z are unchanged.
 if(component.kind!=='primitive'&&matrix.elements.slice(12,15).some(value=>Math.abs(value)>100000)){
  const points=cadSketchOutline(component),cx=(Math.min(...points.map(p=>p[0]))+Math.max(...points.map(p=>p[0])))/2,cy=(Math.min(...points.map(p=>p[1]))+Math.max(...points.map(p=>p[1])))/2;
  const location=new Vector3(cx,cy,0).applyMatrix4(cadTransformMatrix(component.transform)),transform=cadCopyTransform(component.transform);transform.location=location.toArray();
  source={...cadSketchTranslate(component,[-cx,-cy]),transform};matrix=operation.clone().multiply(cadTransformMatrix(source.transform));
 }
 matrix.multiply(new Matrix4().makeScale(-1,1,1));
 const position=new Vector3(),rotation=new Quaternion(),scale=new Vector3();matrix.decompose(position,rotation,scale);
 if(cadDraftCircle(source)){const radial=(scale.x+scale.y)/2;scale.x=radial;scale.y=radial;scale.z=source.transform?.scale[2]??1;}
 const euler=new Euler().setFromQuaternion(rotation,'ZYX'),clean=(value:number)=>Math.abs(value)<1e-12?0:value;
 const next={...reflectLocalX(source),transform:{location:position.toArray().map(clean) as [number,number,number],rotation:[euler.x,euler.y,euler.z].map(value=>clean(value*180/Math.PI)) as [number,number,number],scale:scale.toArray() as [number,number,number]}};
 validate(next);return next;
}
export function cadDraftMirrorBatch(components:readonly CadModelComponent[],axis:'x'|'y',pivot?:Point):CadModelComponent[]{
 let selectedPivot:Point;try{selectedPivot=pivot??cadDraftBatchPivot(components);}catch{throw new CadDraftMirrorError('unsupported');}
 if(!components.length||new Set(components.map(item=>item.id)).size!==components.length)throw new CadDraftMirrorError('unsupported');
 return components.map(component=>cadDraftMirror(component,axis,selectedPivot));
}
