import {cadRegionEdgeWorldLength,cadRegionFragmentWorldLength,cadRegionWorldBounds as curveWorldBounds} from './cad_region_curves.js';
import {cadRegionActiveLoopIds,cadRegionBoundaryFragments,cadRegionCheckFrame,cadRegionFilledArea,cadRegionTopology,cadRegionTopologyEdges} from './cad_region_topology.js';
import type {CadRegionAnalysis,CadRegionBounds,CadRegionEdge,CadRegionFrame,CadRegionGeometry,CadRegionLength,CadRegionLoop,CadRegionPoint,CadRegionWorkOptions} from './cad_region_types.js';
export type * from './cad_region_types.js';
export {cadRegionExactScalarMath} from './cad_region_curves.js';
export type {CadRegionExactScalar} from './cad_region_curves.js';
export type {CadRegionLengthOptions} from './cad_region_curves.js';
export type {CadRegionCircleStartInterval,CadRegionCircleFrameCertificate} from './cad_region_curves.js';
export {cadRegionTransformFrameAtOrigin,cadRegionCircleFrameTransformCertificate,cadRegionControlFrameTransformCertificate} from './cad_region_curves.js';
export {cadRegionCircleWorldSupport,cadRegionCircleWorldArea,cadRegionCircleWorldPoint,cadRegionCircleWorldLength,CadRegionCurveError,cadRegionWorldPoint,cadRegionLocalPoint,cadRegionWorldPointAtEdge,cadRegionLoopEdges,cadRegionLocalBounds,cadRegionEdgeWorldLength} from './cad_region_curves.js';
export {CadRegionTopologyError,cadRegionTopology,cadRegionPointState,cadRegionIntersectsBox,cadRegionIntersectsSegment,cadRegionFullCircleWorldSupport} from './cad_region_topology.js';

export const CAD_REGION_MAXIMUM_VERTICES=100000;
const normalizedLoops=new WeakSet<readonly CadRegionLoop[]>(),normalizedFrames=new WeakSet<CadRegionFrame>(),normalizedGeometries=new WeakSet<CadRegionGeometry>();
const boundsCache=new WeakMap<readonly CadRegionLoop[],WeakMap<CadRegionFrame,CadRegionBounds>>();
const analysisCache=new WeakMap<readonly CadRegionLoop[],WeakMap<CadRegionFrame,Map<string,CadRegionAnalysis>>>();

function object(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid region geometry');
  return value as Record<string,unknown>;
}
function point(value:unknown):CadRegionPoint {
  if(!Array.isArray(value)||value.length!==2||![0,1].every(index=>Object.hasOwn(value,index))||!value.every(value=>typeof value==='number'&&Number.isFinite(value)))throw Error('Region positions and basis vectors must be dense finite XY tuples');
  return Object.freeze([value[0] as number,value[1] as number]);
}
function frame(value:unknown):CadRegionFrame {
  if(value&&typeof value==='object'&&normalizedFrames.has(value as CadRegionFrame))return value as CadRegionFrame;
  const input=value===undefined?{}:object(value);
  if(Object.keys(input).some(key=>!['origin','anchor','xAxis','yAxis'].includes(key)))throw Error('Unknown region frame field');
  const hasX=Object.hasOwn(input,'xAxis'),hasY=Object.hasOwn(input,'yAxis');
  if(hasX!==hasY)throw Error('A region frame requires both affine basis vectors');
  const result:CadRegionFrame=Object.freeze({origin:point(input.origin===undefined?[0,0]:input.origin),anchor:point(input.anchor===undefined?[0,0]:input.anchor),xAxis:point(hasX?input.xAxis:[1,0]),yAxis:point(hasY?input.yAxis:[0,1])});
  cadRegionCheckFrame(result);normalizedFrames.add(result);return result;
}
function loops(value:unknown):readonly CadRegionLoop[] {
  if(value&&typeof value==='object'&&normalizedLoops.has(value as readonly CadRegionLoop[]))return value as readonly CadRegionLoop[];
  if(!Array.isArray(value)||!value.length||value.length>CAD_REGION_MAXIMUM_VERTICES/2)throw Error('A region requires closed analytic loops within the vertex budget');
  let total=0;
  for(let index=0;index<value.length;index++){
    if(!Object.hasOwn(value,index))throw Error('Region loops must be dense');
    const loop=object(value[index]);
    if(!Array.isArray(loop.points)||loop.points.length<2||!Array.isArray(loop.bulges)||loop.bulges.length!==loop.points.length||(total+=loop.points.length)>CAD_REGION_MAXIMUM_VERTICES)throw Error('Region loop points and bulges exceed the vertex budget or have different counts');
  }
  const ids=new Set<string>();
  const result=Object.freeze(value.map(value=>{
    const loop=object(value),id=loop.id;
    if(Object.keys(loop).some(key=>!['id','points','bulges'].includes(key))||typeof id!=='string'||!id.trim()||id.length>128||/[\u0000-\u001f\u007f]/u.test(id)||ids.has(id))throw Error('Region loop identifiers must be distinct valid strings');
    ids.add(id);
    const points=Object.freeze(Array.from(loop.points as unknown[],point));
    const bulges=Object.freeze(Array.from(loop.bulges as unknown[],value=>{if(typeof value!=='number'||!Number.isFinite(value))throw Error('Region bulges must be finite');return value;}));
    for(let index=0;index<points.length;index++){const a=points[index]!,b=points[(index+1)%points.length]!;if(a[0]===b[0]&&a[1]===b[1]&&bulges[index]!==0)throw Error('A curved region edge requires distinct endpoints');}
    return Object.freeze({id,points,bulges});
  }));
  normalizedLoops.add(result);return result;
}

/** O(N) structural admission. Immutable local loops keep topology caches
 * valid across frame-only transforms and repeated document normalization. */
export function cadValidateRegionGeometry(value:unknown):CadRegionGeometry {
  if(value&&typeof value==='object'&&normalizedGeometries.has(value as CadRegionGeometry))return value as CadRegionGeometry;
  const input=object(value),hatchStyle=input.hatchStyle===undefined?0:input.hatchStyle;
  if(hatchStyle!==0&&hatchStyle!==1&&hatchStyle!==2)throw Error('Region hatch style must be Normal, Outer or Ignore');
  const result:CadRegionGeometry=Object.freeze({frame:frame(input.frame),loops:loops(input.loops),hatchStyle});
  cadRegionWorldBounds(result);normalizedGeometries.add(result);return result;
}
export function cadRegionWorldBounds(geometry:CadRegionGeometry):CadRegionBounds {
  const persistent=normalizedLoops.has(geometry.loops)&&normalizedFrames.has(geometry.frame);
  const cached=persistent?boundsCache.get(geometry.loops)?.get(geometry.frame):undefined;
  if(cached)return cached;
  const bounds=curveWorldBounds(geometry);
  if(![...bounds.min,...bounds.max].every(Number.isFinite))throw Error('Region world bounds cannot be represented');
  const result=Object.freeze({min:Object.freeze([...bounds.min]) as CadRegionPoint,max:Object.freeze([...bounds.max]) as CadRegionPoint});
  if(persistent){let frames=boundsCache.get(geometry.loops);if(!frames){frames=new WeakMap();boundsCache.set(geometry.loops,frames);}frames.set(geometry.frame,result);}
  return result;
}

export type CadRegionAnalyzeOptions=CadRegionWorkOptions&{maximumLengthEvaluations?:number};
export function cadRegionAnalyze(value:CadRegionGeometry,options:CadRegionAnalyzeOptions={}):CadRegionAnalysis {
  const geometry=cadValidateRegionGeometry(value),maximum=options.maximumLengthEvaluations??1_000_000;
  if(!Number.isSafeInteger(maximum)||maximum<0||maximum>4_000_000)throw Error('Invalid region length integration budget');
  const key=`${geometry.hatchStyle}:${maximum}`,cached=analysisCache.get(geometry.loops)?.get(geometry.frame)?.get(key);
  if(cached)return cached;
  const topology=cadRegionTopology(geometry.loops,options),area=cadRegionFilledArea(geometry),fragments=cadRegionBoundaryFragments(geometry.loops,geometry.hatchStyle);
  const edges=cadRegionTopologyEdges(geometry.loops),byId=new Map(edges.map(item=>[`${item.loopId}\u0000${item.edge.sourceIndex}`,item.edge]));
  const fullLengths=new Map<CadRegionEdge,CadRegionLength>();let remaining=maximum;
  const length=(edge:CadRegionEdge,from=0,to=1):CadRegionLength=>{
    const full=from===0&&to===1,known=full?fullLengths.get(edge):undefined;
    if(known)return known;
    if(!(from>=0&&to<=1&&to>from))return{value:null,method:'unavailable-boundary-fragment-length-v1',reason:'fragment_parameter_precision',evaluations:0};
    const result=full?cadRegionEdgeWorldLength(edge,geometry.frame,{maxEvaluations:remaining}):cadRegionFragmentWorldLength(edge,geometry.frame,from,to,{maxEvaluations:remaining});
    remaining=Math.max(0,remaining-(result.evaluations??0));
    if(full)fullLengths.set(edge,result);
    return result;
  };
  const sum=(values:Iterable<CadRegionLength>):CadRegionLength=>{
    let total=0,correction=0,error=0,evaluations=0;const methods=new Set<string>();
    for(const result of values){
      methods.add(result.method);evaluations+=result.evaluations??0;
      if(result.value===null)return{value:null,method:result.method,reason:result.reason??'length_unavailable',evaluations};
      const next=total+result.value;correction+=Math.abs(total)>=Math.abs(result.value)?(total-next)+result.value:(result.value-next)+total;total=next;error+=result.errorEstimate??0;
    }
    const value=total+correction,method=methods.size===1?[...methods][0]!:'mixed-affine-boundary-length-v1';
    if(!Number.isFinite(value)||!Number.isFinite(error))return{value:null,method,reason:'numeric_range',evaluations};
    return{value,method,...(error?{errorEstimate:error}:{}),evaluations};
  };
  function* allLengths(){for(const item of edges)yield length(item.edge);}
  function* boundaryLengths(){for(const fragment of fragments){const edge=byId.get(`${fragment.loopId}\u0000${fragment.edgeIndex}`);if(!edge)throw Error('Region boundary references a missing edge');yield length(edge,fragment.from,fragment.to);}}
  const result:CadRegionAnalysis=Object.freeze({topology,activeLoopIds:Object.freeze([...cadRegionActiveLoopIds(geometry.loops,geometry.hatchStyle)]),boundaryFragments:Object.freeze(fragments.map(fragment=>Object.freeze({...fragment}))),filledArea:area.value,...(area.errorEstimate?{filledAreaErrorEstimate:area.errorEstimate}:{}),filledAreaMethod:'analytic-local-fill-affine-determinant-v1',allLoopLength:Object.freeze(sum(allLengths())),filledBoundaryLength:Object.freeze(sum(boundaryLengths())),bounds:cadRegionWorldBounds(geometry)});
  let frames=analysisCache.get(geometry.loops);if(!frames){frames=new WeakMap();analysisCache.set(geometry.loops,frames);}
  let styles=frames.get(geometry.frame);if(!styles){styles=new Map();frames.set(geometry.frame,styles);}styles.set(key,result);
  return result;
}
