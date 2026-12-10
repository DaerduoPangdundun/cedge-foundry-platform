import type {CadModelComponent} from '../modeling/cadModelingContracts';
import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftQuantities} from '../modeling/cadDraftQuantities';
import {cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
import {cadDraftBatchTopologyEdit} from './cadDraftBatchTopology';
import {cadDraftEdgesToVertices} from './cadDraftEdgeSelection';
export class CadDraftDissolveError extends Error{}
type Selection={mode:'vertex'|'edge';indices:readonly number[];activeIndex?:number};
function straight(a:CadSketchPoint,b:CadSketchPoint,c:CadSketchPoint){
 const x=b[0]-a[0],y=b[1]-a[1],u=c[0]-b[0],v=c[1]-b[1];
 if(x*u+y*v<=0)return false;
 // Floating-point roundoff budget, not a user-space angle or distance tolerance.
 const coordinates=Math.max(1,...a.map(Math.abs),...b.map(Math.abs),...c.map(Math.abs));
 const error=32*Number.EPSILON*(Math.abs(x*v)+Math.abs(y*u))+8*Number.EPSILON*coordinates*(Math.hypot(x,y)+Math.hypot(u,v));
 return Math.abs(x*v-y*u)<=error;
}
/** Limited dissolve retains real corners, original coordinates and native identity.
 * Edge mode requires both incident original edges; vertex unions are insufficient. */
export function cadDraftDissolve(component:CadModelComponent,selection:Selection){
 if(component.kind!=='profile_extrusion'||cadDraftValidate(component))throw new CadDraftDissolveError('unsupported');
 const count=component.points.length,selected=new Set(selection.indices),path=cadDraftPath(component);
 if(!path||!selected.size||selection.indices.some(i=>!Number.isInteger(i)||i<0||i>=count))throw new CadDraftDissolveError('vertices');
 const removed:number[]=[];
 for(let i=0;i<count;i++){
  const previous=(i+count-1)%count,next=(i+1)%count,chosen=selection.mode==='vertex'?selected.has(i):selected.has(previous)&&selected.has(i);
  if(chosen&&straight(component.points[previous]!,component.points[i]!,component.points[next]!)&&straight(path.outline[previous]!,path.outline[i]!,path.outline[next]!))removed.push(i);
 }
 if(!removed.length)throw new CadDraftDissolveError('no_collinear');
 const result=cadDraftBatchTopologyEdit(component,removed,'remove'),deleted=new Set(removed),survivors=component.points.map((_,i)=>i).filter(i=>!deleted.has(i));
 const a=cadDraftQuantities(component),b=cadDraftQuantities(result.candidate);
 if(!a.ok||!b.ok)throw new CadDraftDissolveError('unsupported');
 const coordinateScale=Math.max(1,...path.outline.flat().map(Math.abs)),lengthTolerance=128*Number.EPSILON*coordinateScale*count;
 if(Math.abs(a.perimeterM-b.perimeterM)>lengthTolerance||Math.abs(a.areaM2-b.areaM2)>lengthTolerance*Math.max(1,a.perimeterM))throw new CadDraftDissolveError('area');
 const selectedEdges:number[]=[],edgeMapping=new Map<number,number>();
 if(selection.mode==='edge')for(let i=0;i<survivors.length;i++){
  const end=survivors[(i+1)%survivors.length]!,span:number[]=[];
  for(let j=survivors[i]!;j!==end;j=(j+1)%count)span.push(j);
  if(span.every(edge=>selected.has(edge))){selectedEdges.push(i);span.forEach(edge=>edgeMapping.set(edge,i));}
 }
 let selectedIndices=selection.mode==='vertex'?survivors.flatMap((old,i)=>selected.has(old)?[i]:[]):cadDraftEdgesToVertices(selectedEdges,survivors.length);
 const oldActive=selection.activeIndex??selection.indices.at(-1)!,successor=survivors.find(i=>i>=oldActive)??survivors[0]!,mapped=survivors.indexOf(successor);
 if(!selectedIndices.length)selectedIndices=[mapped];
 const activeIndex=selectedIndices.includes(mapped)?mapped:selectedIndices[0]!;
 const activeEdge=selection.mode==='edge'?(edgeMapping.get(oldActive)??selectedEdges[0]):undefined;
 return {...result,selectedIndices,activeIndex,selectedEdges,activeEdge,removedIndices:removed};
}
