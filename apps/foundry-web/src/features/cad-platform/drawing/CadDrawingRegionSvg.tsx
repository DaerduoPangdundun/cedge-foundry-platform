import {useEffect,useState} from 'react';
import type {CadDrawingEntity,CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingRegionAnalyze,cadRegionLoopEdges,cadRegionWorldPointAtEdge} from './cadDrawingRegion';

type Region=Extract<CadDrawingEntity,{kind:'region'}>;
type Analysis=ReturnType<typeof cadDrawingRegionAnalyze>;
type Point=CadDrawingPoint;
// Conservatively route display operands that overflow or underflow float32
// through the world evaluator. The authored double geometry stays intact.
const svgOperand=(value:number)=>Number.isFinite(value)&&Number.isFinite(Math.fround(value))&&(value===0||Math.fround(value)!==0);

/** Sampling is a display fallback only. The canonical facade supplies queries
 * and quantities independently of viewport resolution. */
function sampledEdge(edge:ReturnType<typeof cadRegionLoopEdges>[number],entity:Region,screen:(point:Point)=>Point,budget:{remaining:number},from=0,to=1):string{
 const at=(t:number):Point=>{
  if(--budget.remaining<0)throw Error('Region display budget exceeded');
  const p=screen([...cadRegionWorldPointAtEdge(edge,entity.frame,t)]);
  if(!p.every(Number.isFinite))throw Error('Region cannot be displayed at this zoom');
  return p;
 };
 const first=at(from),last=at(to),points:Point[]=[first];
 const split=(a:number,b:number,p:Point,q:Point,depth:number)=>{
  const mid=(a+b)/2,r=at(mid),dx=q[0]-p[0],dy=q[1]-p[1],length=Math.hypot(dx,dy);
  const distance=length?Math.abs(dx*(p[1]-r[1])-(p[0]-r[0])*dy)/length:Math.hypot(r[0]-p[0],r[1]-p[1]);
  // Quarter points prevent a major arc's midpoint from hiding curvature.
  if(distance>.35||depth<2){if(depth>=24)throw Error('Region display tolerance could not be reached');split(a,mid,p,r,depth+1);split(mid,b,r,q,depth+1);}else points.push(q);
 };
 split(from,to,first,last,0);
 return points.map((p,i)=>`${i?'L':'M'}${p.join(',')}`).join(' ');
}

function paths(entity:Region,analysis:Analysis,screen:(point:Point)=>Point,zoom:number,includeOutline:boolean,spatial=false){
 const {frame}=entity,[sx,sy]=screen([...frame.anchor]);
 const matrix=[zoom*frame.xAxis[0],-zoom*frame.xAxis[1],-zoom*frame.yAxis[0],zoom*frame.yAxis[1],sx,sy];
 const local=(p:readonly number[])=>{const point=[p[0]!-frame.origin[0],-(p[1]!-frame.origin[1])];if(!point.every(svgOperand))throw Error('Coordinates require display subdivision');return point;};
 const active=new Set(analysis.activeLoopIds),budget={remaining:50000};
 let fallback=spatial;
 const edgeCommand=(edge:ReturnType<typeof cadRegionLoopEdges>[number])=>{
  const end=local(edge.end);
  if(edge.bulge===0)return `L${end.join(',')}`;
  const chord=Math.hypot((edge.end[0]-edge.start[0])/2,(edge.end[1]-edge.start[1])/2),b=Math.abs(edge.bulge),radius=chord*(b+1/b)/2;
  if(!svgOperand(radius)||radius<=0)throw Error('Arc requires display subdivision');
  return `A${radius},${radius} 0 ${b>1?1:0} ${edge.bulge>0?0:1} ${end.join(',')}`;
 };
 let fill='';
 if(!spatial)try{
  if(!matrix.every(svgOperand))throw Error('Frame requires display subdivision');
  fill=entity.loops.filter(loop=>active.has(loop.id)).map(loop=>{const edges=cadRegionLoopEdges(loop);return `M${local(loop.points[0]!).join(',')} ${edges.map(edgeCommand).join(' ')} Z`;}).join(' ');
  if(/NaN|Infinity/u.test(fill))throw Error('Coordinates require display subdivision');
 }catch{
  fallback=true;
 }
 if(fallback){
  fill=entity.loops.filter(loop=>active.has(loop.id)).map(loop=>cadRegionLoopEdges(loop).map((edge,index)=>{const part=sampledEdge(edge,entity,screen,budget);return index?part.replace(/^M/u,'L'):part;}).join(' ')+' Z').join(' ');
 }
 const index=new Map(entity.loops.map(loop=>[loop.id,cadRegionLoopEdges(loop)]));
 // Exposed fragments alone form the selection outline. Shared seams vanish.
 const localOutline:string[]=[],worldOutline:string[]=[];
 if(includeOutline)for(const fragment of analysis.boundaryFragments){
  const edge=index.get(fragment.loopId)![fragment.edgeIndex]!;
  if(!fallback&&fragment.from===0&&fragment.to===1){
   try{localOutline.push(`M${local(edge.start).join(',')} ${edgeCommand(edge)}`);continue;}catch{/* Use the stable display evaluator for this fragment. */}
  }
  worldOutline.push(sampledEdge(edge,entity,screen,budget,fragment.from,fragment.to));
 }
 return {fill,localOutline:localOutline.join(' '),worldOutline:worldOutline.join(' '),transform:fallback?undefined:`matrix(${matrix.join(' ')})`,fallback};
}

export function CadDrawingRegionSvg({entity,screen,zoom,selected=false,hovered=false,preview=false,locale='zh-CN',spatial=false,layerInk,lockedLayer}:{entity:Region;screen:(point:Point)=>Point;zoom:number;selected?:boolean;hovered?:boolean;preview?:boolean;locale?:string;spatial?:boolean;layerInk?:string;lockedLayer?:boolean}){
 const [state,setState]=useState<{owner:Region;analysis?:Analysis;error?:string}>();
 useEffect(()=>{let current=true;try{const analysis=cadDrawingRegionAnalyze(entity);if(current)setState({owner:entity,analysis});}catch(error){if(current)setState({owner:entity,error:error instanceof Error?error.message:String(error)});}return()=>{current=false;};},[entity]);
 if(state?.owner!==entity)return null;
 let drawing:ReturnType<typeof paths>|undefined,error=state.error;
 const outline=selected||hovered||preview;
 if(state.analysis)try{drawing=paths(entity,state.analysis,screen,zoom,outline,spatial);}catch(reason){error=reason instanceof Error?reason.message:String(reason);}
 if(!drawing)return <g data-region-display-error={entity.id}><title>{error}</title><text x={12} y={42} fill="#a66321" fontSize={12}>{locale.startsWith('zh')?'填充区域显示未完成':'Region display incomplete'}{error?` · ${error}`:''}</text></g>;
 const color=selected&&!preview?'var(--cad-draft-selected, #d97916)':'var(--cad-draft-guide, #137cbd)';
 const width=hovered?3:selected?2.3:1.5;
 return <g data-entity-id={entity.id} data-entity-kind="region" data-preselected={hovered||undefined}
  data-draft-locked={lockedLayer&&!selected&&!hovered&&!preview||undefined}
  data-region-display-method={drawing.fallback?'adaptive-world-display':'local-affine-svg'} pointerEvents="none">
  <path d={drawing.fill} transform={drawing.transform} fill={preview||selected?color:layerInk??'#8aabbc'} fillOpacity={preview ? .27 : .22} fillRule="evenodd" stroke="none"/>
  {outline&&<><path d={drawing.localOutline} transform={drawing.transform} vectorEffect="non-scaling-stroke" fill="none" stroke={color} strokeWidth={width} strokeDasharray={preview?'6 3':undefined}/><path d={drawing.worldOutline} fill="none" stroke={color} strokeWidth={width} strokeDasharray={preview?'6 3':undefined}/></>}
 </g>;
}
