import {cadDrawingAdjacentArcSupportError} from './cadDrawingArcPrecision';
import {cadDrawingBoundaryAssemblyTask,cadDrawingBoundaryEndpointEnvelope} from './cadDrawingBoundaryAssembly';
import {cadDrawingArcBounds,cadDrawingArcContainsAngle,cadDrawingArcPoint,cadDrawingNormalizeAngle} from './cadDrawingArc';
import {createCadPlanarPredicates} from '../geometry/cadPlanarPredicates';
import {createCadDrawingBoundaryPredicates} from './cadDrawingBoundaryPredicates';
import type {CadDrawingDocument,CadDrawingPoint as Point} from './cadDrawingDocument';
import type {CadDrawingBoundarySegment as Segment,CadDrawingBoundaryContour as Contour,CadDrawingBoundaryOptions,CadDrawingBoundaryReport,CadDrawingBoundaryAsyncOptions} from './cadDrawingBoundaryTypes';
export type * from './cadDrawingBoundaryTypes';
export const CAD_DRAWING_BOUNDARY_COMPARISON_LIMIT=2_000_000;
const EPS=Number.EPSILON;
const fail=(message:string):never=>{throw Error('Cannot analyze boundaries: '+message);};
type Box={min:Point;max:Point};
type Edge={segment:Segment;contour:number;index:number;box:Box};
const overlap=(a:Box,b:Box)=>a.min[0]<=b.max[0]&&b.min[0]<=a.max[0]&&a.min[1]<=b.max[1]&&b.min[1]<=a.max[1];
const same=(a:Point,b:Point)=>a[0]===b[0]&&a[1]===b[1];
function compensated(){let sum=0,error=0;return{add(x:number){const total=sum+x;error+=Math.abs(sum)>=Math.abs(x)?(sum-total)+x:(x-total)+sum;sum=total;},value:()=>sum+error};}
function* sort<T>(values:T[],compare:(a:T,b:T)=>number):Generator<void,T[],unknown>{let a=values.slice(),b=Array<T>(a.length);for(let width=1;width<a.length;width*=2){for(let k=0;k<a.length;k+=2*width){let i=k,j=Math.min(k+width,a.length),end=Math.min(k+2*width,a.length),middle=j;for(let out=k;out<end;out++){b[out]=j>=end||i<middle&&compare(a[i]!,a[j]!)<=0?a[i++]!:a[j++]!;yield;}}[a,b]=[b,a];}return a;}
function segmentBox(s:Segment):Box{if(s.arc){const bounds=cadDrawingArcBounds(s.arc);return{min:[Math.min(bounds.min[0],s.start[0],s.end[0]),Math.min(bounds.min[1],s.start[1],s.end[1])],max:[Math.max(bounds.max[0],s.start[0],s.end[0]),Math.max(bounds.max[1],s.start[1],s.end[1])]};}return{min:[Math.min(s.start[0],s.end[0]),Math.min(s.start[1],s.end[1])],max:[Math.max(s.start[0],s.end[0]),Math.max(s.start[1],s.end[1])]};}

function* calculate(input:CadDrawingDocument,options:CadDrawingBoundaryOptions):Generator<void,CadDrawingBoundaryReport,unknown>{
 const scope=options?.scope,includeHidden=options?.includeHidden??false,pathEntityIds=new Set(input.entities.filter(entity=>entity.kind==='path').map(entity=>entity.id));
 const assembly=yield* cadDrawingBoundaryAssemblyTask(input,options),contours=assembly.contours,edges:Edge[]=[],planar=createCadPlanarPredicates(),exact=createCadDrawingBoundaryPredicates();let comparisons=0;
 const tick=()=>{if(++comparisons>CAD_DRAWING_BOUNDARY_COMPARISON_LIMIT)fail('global topology comparison budget exceeded');};
 for(let c=0;c<contours.length;c++)for(let i=0;i<contours[c]!.segments.length;i++){const segment=contours[c]!.segments[i]!;edges.push({segment,contour:c,index:i,box:segmentBox(segment)});yield;}
 function allowed(a:Edge,b:Edge):Point[]{if(a.contour!==b.contour)return[];const count=contours[a.contour]!.segments.length,points:Point[]=[];if((a.index+1)%count===b.index)points.push(a.segment.end);if((b.index+1)%count===a.index)points.push(b.segment.end);return points;}
 function hit(point:Point,a:Edge,b:Edge,joins:Point[]){const envelope=cadDrawingBoundaryEndpointEnvelope(a.segment)+cadDrawingBoundaryEndpointEnvelope(b.segment);if(!joins.some(join=>same(point,join)||Math.hypot(point[0]-join[0],point[1]-join[1])<=envelope))fail('boundaries intersect, touch or coincide');}
 function arcAccept(s:Segment,p:Point){if(!s.arc)return true;const envelope=cadDrawingBoundaryEndpointEnvelope(s);if([s.start,s.end].some(end=>same(p,end)||Math.hypot(p[0]-end[0],p[1]-end[1])<=envelope))return true;return cadDrawingArcContainsAngle(s.arc,Math.atan2(p[1]-s.arc.center[1],p[0]-s.arc.center[0]),0);}
 function lineLine(a:Edge,b:Edge,joins:Point[]){const p=a.segment.start,q=a.segment.end,r=b.segment.start,s=b.segment.end,o1=planar.orientation(p,q,r),o2=planar.orientation(p,q,s),o3=planar.orientation(r,s,p),o4=planar.orientation(r,s,q);const on=(x:Point,y:Point,z:Point)=>z[0]>=Math.min(x[0],y[0])&&z[0]<=Math.max(x[0],y[0])&&z[1]>=Math.min(x[1],y[1])&&z[1]<=Math.max(x[1],y[1]);
  if(o1*o2<0&&o3*o4<0)fail('line boundaries cross');
  if(!o1&&!o2){const axis=Math.abs(q[0]-p[0])>=Math.abs(q[1]-p[1])?0:1;if(Math.min(Math.max(p[axis]!,q[axis]!),Math.max(r[axis]!,s[axis]!))>Math.max(Math.min(p[axis]!,q[axis]!),Math.min(r[axis]!,s[axis]!)))fail('line boundaries overlap');}
  if(!o1&&on(p,q,r))hit(r,a,b,joins);if(!o2&&on(p,q,s))hit(s,a,b,joins);if(!o3&&on(r,s,p))hit(p,a,b,joins);if(!o4&&on(r,s,q))hit(q,a,b,joins);
 }
 function lineArc(line:Edge,curved:Edge,joins:Point[]){const a=line.segment.start,b=line.segment.end,arc=curved.segment.arc!,dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy),ux=dx/length,uy=dy/length;
  // Assembly-certified shared endpoints are known roots. Deflate there rather
  // than amplifying roundoff in a tangent discriminant through sqrt(EPS).
  const envelope=cadDrawingBoundaryEndpointEnvelope(line.segment)+cadDrawingBoundaryEndpointEnvelope(curved.segment),known=[a,b].filter(endpoint=>joins.some(join=>same(endpoint,join)||Math.hypot(endpoint[0]-join[0],endpoint[1]-join[1])<=envelope));
  if(known.length){for(const q of known)hit(q,line,curved,joins);if(known.length===2)return;const q=known[0]!,t0=q===a?0:length,delta=2*((arc.center[0]-q[0])*ux+(arc.center[1]-q[1])*uy),t=t0+delta;if(t>=0&&t<=length){const p:Point=[q[0]+delta*ux,q[1]+delta*uy];if(arcAccept(curved.segment,p))hit(p,line,curved,joins);}return;}
  const sign=exact.lineCircle(a,b,arc.center,arc.radius);if(sign<0)return;for(const endpoint of [a,b])if(exact.pointCircle(endpoint,arc.center,arc.radius)===0&&arcAccept(curved.segment,endpoint))hit(endpoint,line,curved,joins);const vx=arc.center[0]-a[0],vy=arc.center[1]-a[1],along=vx*ux+vy*uy,perp=vx*uy-vy*ux,gap=arc.radius*arc.radius-perp*perp;
  if(sign>0&&gap<=EPS*64*Math.max(arc.radius*arc.radius,perp*perp))fail('line and arc intersection is numerically uncertain');
  const step=sign===0?0:Math.sqrt(gap);for(const t of sign===0?[along]:[along-step,along+step]){if(t<0||t>length)continue;const p:Point=[a[0]+t*ux,a[1]+t*uy];if(arcAccept(curved.segment,p))hit(p,line,curved,joins);}
 }

 function arcArc(a:Edge,b:Edge,joins:Point[]){const x=a.segment.arc!,y=b.segment.arc!;
  // Bulge subdivision reconstructs each child support circle independently.
  // Only same-path certified adjacent pieces can share this conditioning-bound
  // support certificate. Unrelated circles are never fused by world epsilon.
  let certifiedSupport=false;
  if(a.segment.entityId===b.segment.entityId&&pathEntityIds.has(a.segment.entityId)&&joins.length&&Math.sign(x.sweepAngle)===Math.sign(y.sweepAngle)){
   const bound=cadDrawingAdjacentArcSupportError(a.segment,b.segment);
   certifiedSupport=!!bound&&Math.hypot(x.center[0]-y.center[0],x.center[1]-y.center[1])<=bound.center&&Math.abs(x.radius-y.radius)<=bound.radius;
  }
  if(same(x.center,y.center)&&x.radius===y.radius||certifiedSupport){
   for(const [s,t] of [[a,b],[b,a]] as const){const middle=cadDrawingArcPoint(s.segment.arc!,.5);if(arcAccept(t.segment,middle))fail('circular boundaries overlap');for(const point of [s.segment.start,s.segment.end])if(arcAccept(t.segment,point))hit(point,a,b,joins);}return;
  }
  // Two-circle intersections are mirror images across the centre line.
  // With an Assembly-certified shared endpoint, reflect that known root
  // directly: a smooth tangent remains a double root without sqrt(EPS).
  if(joins.length){const dx=y.center[0]-x.center[0],dy=y.center[1]-x.center[1],distance=Math.hypot(dx,dy);if(!distance)fail('concentric joined arcs are numerically uncertain');for(const point of joins)hit(point,a,b,joins);if(joins.length>=2)return;const p=joins[0]!,nx=-dy/distance,ny=dx/distance,normal=(p[0]-x.center[0])*nx+(p[1]-x.center[1])*ny,other:Point=[p[0]-2*normal*nx,p[1]-2*normal*ny];if(!other.every(Number.isFinite))fail('joined arc intersection is numerically uncertain');if(arcAccept(a.segment,other)&&arcAccept(b.segment,other))hit(other,a,b,joins);return;}
  for(const [first,second] of [[a,b],[b,a]] as const)for(const endpoint of [first.segment.start,first.segment.end])if(exact.pointCircle(endpoint,second.segment.arc!.center,second.segment.arc!.radius)===0&&arcAccept(second.segment,endpoint))hit(endpoint,a,b,joins);
  const signs=exact.circles(x.center,x.radius,y.center,y.radius);if(signs.outer>0||signs.inner<0)return;
  const dx=y.center[0]-x.center[0],dy=y.center[1]-x.center[1],d=Math.hypot(dx,dy);if(!d)fail('concentric circles have uncertain radii');const along=((x.radius-y.radius)*(x.radius+y.radius)+d*d)/(2*d),gap=x.radius*x.radius-along*along,tangent=signs.outer===0||signs.inner===0;
  if(!tangent&&gap<=EPS*64*Math.max(x.radius*x.radius,along*along))fail('arc intersection is numerically uncertain');
  const h=tangent?0:Math.sqrt(gap),ux=dx/d,uy=dy/d;for(const side of tangent?[0]:[-1,1]){const point:Point=[x.center[0]+along*ux-side*h*uy,x.center[1]+along*uy+side*h*ux];if(arcAccept(a.segment,point)&&arcAccept(b.segment,point))hit(point,a,b,joins);}
 }
 let sweepAxis:0|1=0;const globalMin:Point=[Infinity,Infinity],globalMax:Point=[-Infinity,-Infinity];for(const edge of edges){for(const axis of [0,1] as const){globalMin[axis]=Math.min(globalMin[axis],edge.box.min[axis]);globalMax[axis]=Math.max(globalMax[axis],edge.box.max[axis]);}yield;}if(globalMax[1]-globalMin[1]>globalMax[0]-globalMin[0])sweepAxis=1;
 const ordered=yield* sort(edges,(a,b)=>a.box.min[sweepAxis]-b.box.min[sweepAxis]||a.box.min[1-sweepAxis]!-b.box.min[1-sweepAxis]!);
 for(let i=0;i<ordered.length;i++)for(let j=i+1;j<ordered.length;j++){const a=ordered[i]!,b=ordered[j]!;if(b.box.min[sweepAxis]>a.box.max[sweepAxis])break;tick();yield;if(!overlap(a.box,b.box))continue;const joins=allowed(a,b);if(!a.segment.arc&&!b.segment.arc)lineLine(a,b,joins);else if(a.segment.arc&&b.segment.arc)arcArc(a,b,joins);else lineArc(a.segment.arc?b:a,a.segment.arc?a:b,joins);}

 /** Horizontal ray winding, split only at analytic y-extrema, never into chords. */
 function* inside(point:Point,contour:Contour):Generator<void,boolean,unknown>{let winding=0;for(const s of contour.segments){tick();yield;
  if(!s.arc){const side=planar.orientation(s.start,s.end,point);if(s.start[1]<=point[1]&&s.end[1]>point[1]&&side>0)winding++;else if(s.end[1]<=point[1]&&s.start[1]>point[1]&&side<0)winding--;continue;}
  const arc=s.arc,ratios=[0,1];for(const angle of [Math.PI/2,3*Math.PI/2]){const delta=cadDrawingNormalizeAngle((angle-arc.startAngle)*Math.sign(arc.sweepAngle)),ratio=delta/Math.abs(arc.sweepAngle);if(ratio>0&&ratio<1)ratios.push(ratio);}ratios.sort((a,b)=>a-b);
  for(let k=0;k<ratios.length-1;k++){tick();yield;const t0=ratios[k]!,t1=ratios[k+1]!,p=t0===0?s.start:cadDrawingArcPoint(arc,t0),q=t1===1?s.end:cadDrawingArcPoint(arc,t1);if(!(p[1]<=point[1]&&q[1]>point[1]||q[1]<=point[1]&&p[1]>point[1]))continue;const dy=point[1]-arc.center[1],gap=(arc.radius-dy)*(arc.radius+dy);if(gap<0)fail('arc winding is numerically uncertain');const angle=arc.startAngle+arc.sweepAngle*(t0+t1)/2,x=arc.center[0]+Math.sign(Math.cos(angle))*Math.sqrt(gap),difference=x-point[0];if(Math.abs(difference)<=EPS*64*Math.max(Math.abs(x),Math.abs(point[0]),arc.radius))fail('contour containment is numerically uncertain');if(difference>0)winding+=q[1]>p[1]?1:-1;}
 }return winding!==0;}
 const containers=contours.map(()=>[] as number[]),sortedContours=yield* sort(contours.map((contour,index)=>({contour,index})),(a,b)=>a.contour.bounds.min[sweepAxis]-b.contour.bounds.min[sweepAxis]);
 for(let i=0;i<sortedContours.length;i++)for(let j=i+1;j<sortedContours.length;j++){const a=sortedContours[i]!,b=sortedContours[j]!;if(b.contour.bounds.min[sweepAxis]>a.contour.bounds.max[sweepAxis])break;tick();yield;if(!overlap(a.contour.bounds,b.contour.bounds))continue;const ab=yield* inside(a.contour.segments[0]!.start,b.contour),ba=yield* inside(b.contour.segments[0]!.start,a.contour);if(ab&&ba)fail('ambiguous contour containment');if(ab)containers[a.index]!.push(b.index);if(ba)containers[b.index]!.push(a.index);}
 const rows:CadDrawingBoundaryReport['contours']=[],positive=compensated(),holes=compensated(),net=compensated(),boundary=compensated();let rootCount=0,holeCount=0,islandCount=0;
 for(let i=0;i<contours.length;i++){const contour=contours[i]!,ancestors=containers[i]!,depth=ancestors.length;let parent:number|null=null,parentDepth=-1;for(const index of ancestors){tick();yield;const candidateDepth=containers[index]!.length;if(candidateDepth===parentDepth)fail('ambiguous containment parents');if(candidateDepth>parentDepth){parent=index;parentDepth=candidateDepth;}}if(depth&&parentDepth!==depth-1)fail('containment is not a unique hierarchy');const role=depth===0?'outer':depth%2?'hole':'island',sign=depth%2?-1:1;if(role==='outer')rootCount++;else if(role==='hole')holeCount++;else islandCount++;if(sign===1)positive.add(contour.area);else holes.add(contour.area);net.add(sign*contour.area);boundary.add(contour.perimeter);rows.push({...contour,parentId:parent===null?null:contours[parent]!.id,depth,role,sign});yield;}
 const netArea=net.value(),positiveArea=positive.value(),holeArea=holes.value(),boundaryLength=boundary.value();if(![netArea,positiveArea,holeArea,boundaryLength].every(Number.isFinite)||rows.length&&(netArea<=0||netArea<=EPS*64*(positiveArea+holeArea)))fail('net area is numerically uncertain');
 return{...assembly,scope,includeHidden,contours:rows,netArea,positiveArea,holeArea,boundaryLength,rootCount,holeCount,islandCount};
}
export {calculate as cadDrawingBoundaryReportTask};
export function cadDrawingBoundaryReport(input:CadDrawingDocument,options:CadDrawingBoundaryOptions):CadDrawingBoundaryReport{const task=calculate(input,options);for(;;){const next=task.next();if(next.done)return next.value;}}
export async function cadDrawingBoundaryReportAsync(input:CadDrawingDocument,options:CadDrawingBoundaryOptions,asyncOptions:CadDrawingBoundaryAsyncOptions={}):Promise<CadDrawingBoundaryReport>{const task=calculate(input,options),check=()=>{if(asyncOptions.signal?.aborted){const error=Error('Boundary analysis was aborted');error.name='AbortError';throw error;}},pause=asyncOptions.yieldTask??(()=>new Promise<void>(resolve=>setTimeout(resolve,0)));let first=true,start=performance.now();try{for(;;){check();const next=task.next();if(next.done){check();return next.value;}if(first||performance.now()-start>=8){first=false;await pause();check();start=performance.now();}}}finally{task.return(undefined as never);}}
