import {cadDrawingEllipseWorldLength} from './cadDrawingEllipse';
import {cadRegionEdgeWorldLength,cadRegionLoopEdges} from '#shared/cad-region';
import {cadDrawingRegionControlRanges} from './cadDrawingRegion';
import {cadDrawingControlVertexRef,cadDrawingAssertControlOwner,type CadDrawingControlOwner,type CadDrawingControlSelection,type CadDrawingControlRef} from './cadDrawingControlSelection';
import {cadDrawingPlanControlTransform,type CadDrawingControlTransformSpec} from './cadDrawingControlTransform';
import {cadDrawingControlTransformControlPoint,cadDrawingControlTransformWeightedPoint} from './cadDrawingControlTransformGeometry';
import {cadDrawingPathEdge} from './cadDrawingPath';
import {cadValidateDrawingDocument,type CadDrawingPoint as Point} from './cadDrawingDocument';
export type CadDrawingControlInfluenceSpec={transform:CadDrawingControlTransformSpec;proportional:{radius:number;falloff:'smooth'|'linear';connectedOnly:boolean}};
export type CadDrawingControlInfluenceTarget={ref:CadDrawingControlRef;point:Point;distance:number|null;reachable:boolean;weight:number;target:Point};
export type CadDrawingControlInfluencePlan={spec:CadDrawingControlInfluenceSpec;sourceSelection:CadDrawingControlSelection;sourceDocumentKey:string;pivot:Point;targets:CadDrawingControlInfluenceTarget[];work:number};
export type CadDrawingControlInfluenceLimits={maxNodes?:number;maxWork?:number};
const fail=(message:string):never=>{throw Error('Control influence: '+message);};
const key=(ref:CadDrawingControlRef)=>JSON.stringify(ref);
/** Pure influence/target prototype, NOT a geometry document producer or commit authority.
 * Final analytic ARC reconstruction must use the existing certified producer. */
export function cadDrawingPlanControlInfluence(selection:CadDrawingControlSelection,owner:CadDrawingControlOwner,revision:number,input:CadDrawingControlInfluenceSpec,limits:CadDrawingControlInfluenceLimits={}):CadDrawingControlInfluencePlan{
 const maxNodes=limits.maxNodes??100000,maxWork=limits.maxWork??2000000;
 if(!Number.isSafeInteger(maxNodes)||maxNodes<1||maxNodes>100000||!Number.isSafeInteger(maxWork)||maxWork<1||maxWork>2000000)fail('invalid computation budget');
 let work=0;const tick=(n=1)=>{work+=n;if(work>maxWork)fail('computation budget exceeded; no partial influence was produced');};
 const spec=structuredClone(input),prop=spec?.proportional;
 if(!spec||Object.keys(spec).some(k=>k!=='transform'&&k!=='proportional')||!prop||Object.keys(prop).some(k=>!['radius','falloff','connectedOnly'].includes(k))||!Number.isFinite(prop.radius)||!(prop.radius>0)||prop.falloff!=='smooth'&&prop.falloff!=='linear'||typeof prop.connectedOnly!=='boolean')fail('invalid proportional settings');
 const entities=cadDrawingAssertControlOwner(selection,owner,revision);
 let count=0;
 for(const entity of entities){
  tick();
  if(entity.kind==='region')for(const loop of entity.loops){tick();count+=loop.points.length;}
  else count+=entity.kind==='spline'?entity.controlPoints.length:entity.kind==='point'?1:entity.kind==='line'||entity.kind==='arc'||entity.kind==='ellipse'?2:entity.kind==='path'||entity.kind==='polyline'?entity.points.length:0;
  if(count>maxNodes)fail('control-node budget exceeded');
 }
 // Admit the original transform and derive pivot only from original selected controls.
 const transform=spec.transform;
 if(!transform||Object.keys(transform).some(k=>!['mode','axis','pivot','bezierNodes',...(transform.mode==='translate'?['delta']:transform.mode==='rotate'?['radians']:transform.mode==='scale'?['factor']:[])].includes(k))||!['translate','rotate','scale'].includes(transform.mode)||transform.axis!==null&&transform.axis!=='x'&&transform.axis!=='y')fail('invalid transform');
 if(transform.mode==='rotate'&&(transform.axis!==null||!Number.isFinite(transform.radians))||transform.mode==='scale'&&!Number.isFinite(transform.factor))fail('invalid angle, scale or rotation axis');
 if(transform.mode==='translate'&&(!Array.isArray(transform.delta)||transform.delta.length!==2||![0,1].every(i=>Object.hasOwn(transform.delta,i)&&Number.isFinite(transform.delta[i]))))fail('invalid translation');
 if(Object.hasOwn(transform,'bezierNodes')&&transform.bezierNodes!==true)fail('invalid Bezier transform semantics');
 const base=cadDrawingPlanControlTransform(selection,owner,revision,{mode:'translate',delta:[0,0],axis:null,pivot:transform.pivot,...(transform.bezierNodes?{bezierNodes:true}:{})});
 // Zero G only: pivot/authority admission cannot pre-reject a valid weighted target cohort.
 spec.transform={...transform,pivot:base.spec.pivot};
 tick(selection.controls.length);const selected=new Set(selection.controls.map(key)),refs:CadDrawingControlRef[]=[],points:Point[]=[],ranges:{start:number;end:number}[]=[];
 for(const entity of entities){
  const start=refs.length;
  if(entity.kind==='region'){
   for(const range of cadDrawingRegionControlRanges(entity))for(let index=range.start;index<range.end;index++){
    tick();const ref:CadDrawingControlRef={entityId:entity.id,kind:'vertex',index,loopId:range.loopId};
    refs.push(ref);points.push(cadDrawingControlTransformControlPoint(entity,ref));
   }
  }else{
   const n=entity.kind==='spline'?entity.controlPoints.length:entity.kind==='point'?1:entity.kind==='line'||entity.kind==='arc'||entity.kind==='ellipse'?2:entity.kind==='path'||entity.kind==='polyline'?entity.points.length:0;
   for(let i=0;i<n;i++){
    tick();const ref:CadDrawingControlRef=entity.kind==='arc'||entity.kind==='ellipse'?{entityId:entity.id,kind:'arc-endpoint',endpoint:i===0?'start':'end'}:cadDrawingControlVertexRef(entity,i);
    refs.push(ref);points.push(cadDrawingControlTransformControlPoint(entity,ref));
   }
  }
  ranges.push({start,end:refs.length});
 }
 const seeds:number[]=[];for(let i=0;i<refs.length;i++){tick();if(selected.has(key(refs[i]!)))seeds.push(i);}if(!seeds.length)fail('select at least one control');
 tick(points.length);const distances:number[]=Array(points.length).fill(Infinity);
 if(seeds.length===points.length){
  // Every control is already a selected seed: no topology or nearest query is needed.
  tick(points.length);distances.fill(0);
 }else if(prop.connectedOnly){
  tick(points.length);const adjacency:{to:number;length:number}[][]=Array.from({length:points.length},()=>[]);
  const edge=(a:number,b:number,length:number)=>{tick();if(!Number.isFinite(length)||length<0)fail('invalid topology edge length');adjacency[a]!.push({to:b,length});adjacency[b]!.push({to:a,length});};
  for(let e=0;e<entities.length;e++){
   tick();const entity=entities[e]!,range=ranges[e]!,n=range.end-range.start;
   if(entity.kind==='region'){
    tick(entity.loops.length);
    const loops=new Map(entity.loops.map(loop=>[loop.id,loop]));
    for(const localRange of cadDrawingRegionControlRanges(entity)){
     const loop=loops.get(localRange.loopId)!;
     tick(loop.points.length);
     const retained=new Map(cadRegionLoopEdges(loop).map(edge=>[edge.sourceIndex,edge]));
     for(let index=0;index<loop.points.length;index++){
      tick();const a=range.start+localRange.start+index,b=range.start+localRange.start+(index+1)%loop.points.length,source=retained.get(index);
      let length=0;
      if(source){
       const result=cadRegionEdgeWorldLength(source,entity.frame,{maxEvaluations:Math.max(0,maxWork-work)});
       tick(result.evaluations??0);
       if(result.value===null)fail('region affine boundary length is unavailable: '+result.reason);
       length=result.value!;
      }else{
       const start=loop.points[index]!,end=loop.points[(index+1)%loop.points.length]!;
       if(loop.bulges[index]!==0||start[0]!==end[0]||start[1]!==end[1])fail('region boundary edge inventory is incomplete');
      }
      edge(a,b,length);
     }
    }
   }else if(entity.kind==='ellipse'){
    const result=cadDrawingEllipseWorldLength(entity,{maxEvaluations:Math.max(0,maxWork-work)});
    tick(result.evaluations??0);
    if(result.value===null)fail('ellipse affine boundary length is unavailable: '+result.reason);
    edge(range.start,range.start+1,result.value!);
   }else if(entity.kind==='arc')edge(range.start,range.start+1,entity.radius*Math.abs(entity.sweepAngle));else{const closed=(entity.kind==='spline'||entity.kind==='polyline'||entity.kind==='path')&&entity.closed;for(let i=0;i<n-(closed?0:1);i++){tick();const a=range.start+i,b=range.start+(i+1)%n;let length=Math.hypot(points[b]![0]-points[a]![0],points[b]![1]-points[a]![1]);if(entity.kind==='path'){const arc=cadDrawingPathEdge(entity,i).arc;if(arc)length=arc.radius*Math.abs(arc.sweepAngle);}edge(a,b,length);}}}
  const heap:{node:number;distance:number}[]=[];
  const push=(v:typeof heap[number])=>{tick();heap.push(v);let i=heap.length-1;while(i){tick();const parent=(i-1)>>1;if(heap[parent]!.distance<=v.distance)break;heap[i]=heap[parent]!;i=parent;}heap[i]=v;};
  const pop=()=>{tick();const first=heap[0]!,last=heap.pop()!;if(heap.length){let i=0;while(i*2+1<heap.length){tick();let child=i*2+1;if(child+1<heap.length&&heap[child+1]!.distance<heap[child]!.distance)child++;if(last.distance<=heap[child]!.distance)break;heap[i]=heap[child]!;i=child;}heap[i]=last;}return first;};
  for(const seed of seeds){tick();distances[seed]=0;push({node:seed,distance:0});}
  while(heap.length){const item=pop();if(item.distance!==distances[item.node])continue;for(const next of adjacency[item.node]!){tick();const distance=item.distance+next.length;if(!Number.isFinite(distance))fail('topology distance overflow');if(distance<distances[next.to]!){distances[next.to]=distance;push({node:next.to,distance});}}}
 }else{
  type KD={index:number;axis:0|1;left:KD|null;right:KD|null};
  const build=(indices:number[],depth:number):KD|null=>{tick(indices.length+1);if(!indices.length)return null;const axis=depth%2 as 0|1;indices.sort((a,b)=>{tick();return points[a]![axis]-points[b]![axis]||a-b;});const mid=indices.length>>1;return{index:indices[mid]!,axis,left:build(indices.slice(0,mid),depth+1),right:build(indices.slice(mid+1),depth+1)};};
  const tree=build([...seeds],0);
  for(let i=0;i<points.length;i++){tick();if(selected.has(key(refs[i]!))){distances[i]=0;continue;}const point=points[i]!;let nearest=Infinity;const visit=(node:KD|null)=>{tick();if(!node)return;const seed=points[node.index]!,distance=Math.hypot(point[0]-seed[0],point[1]-seed[1]);nearest=Math.min(nearest,distance);const delta=point[node.axis]-seed[node.axis];visit(delta<=0?node.left:node.right);if(Math.abs(delta)<=nearest)visit(delta<=0?node.right:node.left);};visit(tree);if(!Number.isFinite(nearest))fail('nearest selected distance is not finite');distances[i]=nearest;}
 }
 const targets=refs.map((ref,i)=>{tick();const distance=distances[i]!,reachable=Number.isFinite(distance),point=points[i]!;let weight=selected.has(key(ref))?1:!reachable||distance>=prop.radius?0:prop.falloff==='linear'?1-distance/prop.radius:(1-distance/prop.radius)**2*(1+2*distance/prop.radius);if(!Number.isFinite(weight)||weight<0||weight>1)fail('invalid influence weight');const target=cadDrawingControlTransformWeightedPoint(point,base.pivot,spec.transform,weight);return{ref:{...ref},point:[...point] as Point,distance:reachable?distance:null,reachable,weight,target};});
 cadDrawingAssertControlOwner(selection,owner,revision);if(JSON.stringify(cadValidateDrawingDocument(owner.document))!==base.sourceDocumentKey||JSON.stringify(selection.controls)!==JSON.stringify(base.sourceSelection.controls)||JSON.stringify(selection.editEntityIds)!==JSON.stringify(base.sourceSelection.editEntityIds))fail('source changed during influence planning');
 return{spec,sourceSelection:base.sourceSelection,sourceDocumentKey:base.sourceDocumentKey,pivot:[...base.pivot],targets,work};
}
