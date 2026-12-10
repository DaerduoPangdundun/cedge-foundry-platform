import {cadDrawingSplineControlPoints} from './cadDrawingSplineControls';
import {cadDrawingRegionWorldVertices,cadDrawingRegionControlRanges} from './cadDrawingRegion';
import {cadValidateDrawingEntity,type CadDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';
export type CadDrawingVertexSelectionOperation='all'|'none'|'invert'|'more'|'less'|'linked';
export type CadDrawingVertexBoxSelectionOperation='replace'|'add'|'subtract';
type VertexEntity=Extract<CadDrawingEntity,{kind:'spline'|'point'|'line'|'polyline'|'path'|'region'}>;
function prepare(entity:CadDrawingEntity,current:readonly number[]){
 if(!entity||entity.kind!=='spline'&&entity.kind!=='point'&&entity.kind!=='line'&&entity.kind!=='polyline'&&entity.kind!=='path'&&entity.kind!=='region')throw Error('Vertex selection requires a line, polyline or analytic path; circles and standalone arcs have no persistent control vertices');
 const checked=cadValidateDrawingEntity(entity) as VertexEntity,points=checked.kind==='spline'?cadDrawingSplineControlPoints(checked):checked.kind==='point'?[checked.position]:checked.kind==='line'?[checked.start,checked.end]:checked.kind==='region'?cadDrawingRegionWorldVertices(checked):checked.points,n=points.length;
 if(!Array.isArray(current)||current.length>n)throw Error('Invalid ordered vertex selection');
 const old=new Uint8Array(n),ordered:number[]=[];
 for(let i=0;i<current.length;i++){const index=current[i];if(!Object.hasOwn(current,i)||!Number.isInteger(index)||index!<0||index!>=n||old[index!]!==0)throw Error('Vertex selection indices must be dense, unique integers in range');old[index!]=1;ordered.push(index!);}
 const ranges=checked.kind==='region'?cadDrawingRegionControlRanges(checked).map(range=>({...range,closed:true})):[{start:0,end:n,closed:checked.kind!=='point'&&checked.kind!=='line'&&checked.closed}];
 const previous=new Int32Array(n).fill(-1),next=new Int32Array(n).fill(-1);
 for(const range of ranges)for(let i=range.start;i<range.end;i++){
  previous[i]=i>range.start?i-1:range.closed?range.end-1:-1;
  next[i]=i+1<range.end?i+1:range.closed?range.start:-1;
 }
 return{points,ranges,previous,next,old,ordered,n};
}
/** Preserve surviving selection order. New indices precede a surviving active
 * handle. Invert/box replace choose the highest resulting index if it vanished. */
function orderedResult(mask:Uint8Array,old:Uint8Array,ordered:readonly number[],highestFallback=false):number[]{
 const active=ordered[ordered.length-1],keepActive=active!==undefined&&mask[active]===1,result:number[]=[];
 for(const index of ordered)if(mask[index]===1&&(!keepActive||index!==active))result.push(index);
 for(let index=0;index<mask.length;index++)if(mask[index]===1&&old[index]===0)result.push(index);
 if(keepActive)result.push(active!);
 else if(highestFallback&&result.length){let highest=result[0]!;for(const index of result)highest=Math.max(highest,index);const position=result.indexOf(highest);result.splice(position,1);result.push(highest);}
 return result;
}
/** Sequence adjacency only: a geometric crossing or equal coordinate never
 * creates another graph connection. Selection changes never edit geometry. */
export function cadDrawingVertexSelection(entity:CadDrawingEntity,currentOrderedIndices:readonly number[],operation:CadDrawingVertexSelectionOperation):number[]{
 if(!['all','none','invert','more','less','linked'].includes(operation))throw Error('Invalid vertex selection operation');
 const {n,ranges,previous,next,old,ordered}=prepare(entity,currentOrderedIndices),mask=new Uint8Array(n);
 if(operation==='all')mask.fill(1);
 else if(operation==='linked'){
  for(const range of ranges){
   let selected=false;
   for(let index=range.start;index<range.end;index++)if(old[index]===1){selected=true;break;}
   if(selected)mask.fill(1,range.start,range.end);
  }
 }
 else if(operation==='invert')for(let i=0;i<n;i++)mask[i]=old[i]===1?0:1;
 else if(operation==='more'||operation==='less'){
  for(let i=0;i<n;i++){
   const before=previous[i]!,after=next[i]!;
   if(operation==='more')mask[i]=old[i]===1||before>=0&&old[before]===1||after>=0&&old[after]===1?1:0;
   else mask[i]=old[i]===1&&(before<0||old[before]===1)&&(after<0||old[after]===1)?1:0;
  }
 }
 return orderedResult(mask,old,ordered,operation==='invert');
}
function finitePoint(point:CadDrawingPoint){if(!Array.isArray(point)||point.length!==2||!Object.hasOwn(point,0)||!Object.hasOwn(point,1)||point.some(v=>typeof v!=='number'||!Number.isFinite(v)))throw Error('Vertex box corners must be finite XY points');}
/** Test stored control points inclusively, never tessellated arc samples or
 * geometric edge intersections. Rectangle corners are finite auxiliary inputs. */
export function cadDrawingVertexBoxSelection(entity:CadDrawingEntity,currentOrderedIndices:readonly number[],start:CadDrawingPoint,end:CadDrawingPoint,operation:CadDrawingVertexBoxSelectionOperation):number[]{
 if(!['replace','add','subtract'].includes(operation))throw Error('Invalid vertex box selection operation');finitePoint(start);finitePoint(end);
 const {points,n,old,ordered}=prepare(entity,currentOrderedIndices),mask=new Uint8Array(n),minX=Math.min(start[0],end[0]),maxX=Math.max(start[0],end[0]),minY=Math.min(start[1],end[1]),maxY=Math.max(start[1],end[1]);
 for(let i=0;i<n;i++){const p=points[i]!,inside=p[0]>=minX&&p[0]<=maxX&&p[1]>=minY&&p[1]<=maxY;mask[i]=operation==='replace'?Number(inside):operation==='add'?Number(inside||old[i]===1):Number(old[i]===1&&!inside);}
 return orderedResult(mask,old,ordered,operation==='replace');
}
