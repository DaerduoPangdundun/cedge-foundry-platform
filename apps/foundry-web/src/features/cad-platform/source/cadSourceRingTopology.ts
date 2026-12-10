import {createCadPlanarPredicates,type CadPlanarPoint} from '../geometry/cadPlanarPredicates';
import type {CadSourceRingTopology} from './cadSourceRingDisplay';
import {CAD_SOURCE_CURVE_MAX_SEGMENTS} from './cadSourceCurveDisplay';

type XYZ=readonly[number,number,number];
type Edge={a:CadPlanarPoint;b:CadPlanarPoint;minX:number;maxX:number;minY:number;maxY:number;loop:0|1};
export const CAD_SOURCE_RING_MAX_TOPOLOGY_WORK=2_000_000;
function fail():never{throw Error('A source filled boundary cannot retain its topology at display precision.');}
const between=(a:CadPlanarPoint,b:CadPlanarPoint,p:CadPlanarPoint)=>p[0]>=Math.min(a[0],b[0])&&p[0]<=Math.max(a[0],b[0])&&p[1]>=Math.min(a[1],b[1])&&p[1]<=Math.max(a[1],b[1]);

/** A positive star fan making exactly one turn proves each boundary is simple.
 * Matching nonzero sector triangles and disjoint nested boundaries then give
 * a degree-one annulus: the index strip cannot cover its hole or fold locally.
 * The x sweep is bounded separately from the position/index buffer budget. */
function validate(points:readonly CadPlanarPoint[],center:CadPlanarPoint,topology:CadSourceRingTopology){
 const {orientation}=createCadPlanarPredicates(),n=topology.segments,sign=topology.winding;
 let work=0;const tick=()=>{if(++work>CAD_SOURCE_RING_MAX_TOPOLOGY_WORK)throw Error('The source filled-boundary topology exceeds its work budget.');};
 const winding=(loop:readonly CadPlanarPoint[],p:CadPlanarPoint,strict:boolean)=>{
  let count=0;
  for(let i=0;i<n;i++){tick();const a=loop[i],b=loop[(i+1)%n],o=orientation(a,b,p);if(strict&&o===0&&between(a,b,p))return fail();if(a[1]<=p[1]){if(b[1]>p[1]&&o>0)count++;}else if(b[1]<=p[1]&&o<0)count--;}
  return count;
 };
 const star=(loop:readonly CadPlanarPoint[])=>{for(let i=0;i<n;i++){tick();if(orientation(center,loop[i],loop[(i+1)%n])!==sign)return fail();}if(winding(loop,center,true)!==sign)return fail();};
 const outer=points.slice(topology.outerStart,topology.outerStart+n);star(outer);
 if(topology.innerStart===undefined){
  const diskCenter=points[0];for(let i=0;i<n;i++){tick();if(orientation(diskCenter,outer[i],outer[(i+1)%n])!==sign)return fail();}return;
 }
 const inner=points.slice(topology.innerStart,topology.innerStart+n);star(inner);
 for(let i=0;i<n;i++){tick();const j=(i+1)%n;if(orientation(outer[i],outer[j],inner[i])!==sign||orientation(outer[j],inner[j],inner[i])!==sign)return fail();}
 if(winding(outer,inner[0],true)!==sign)return fail();
 const edges:Edge[]=[];
 for(const [loopIndex,loop]of [outer,inner].entries())for(let i=0;i<n;i++){const a=loop[i],b=loop[(i+1)%n];edges.push({a,b,minX:Math.min(a[0],b[0]),maxX:Math.max(a[0],b[0]),minY:Math.min(a[1],b[1]),maxY:Math.max(a[1],b[1]),loop:loopIndex as 0|1});}
 edges.sort((a,b)=>a.minX-b.minX||a.minY-b.minY);let active:[Edge[],Edge[]]=[[],[]];
 for(const edge of edges){
  active=active.map(list=>list.filter(item=>{tick();return item.maxX>=edge.minX;})) as [Edge[],Edge[]];
  for(const other of active[1-edge.loop]){
   tick();if(edge.maxY<other.minY||other.maxY<edge.minY)continue;
   const p=orientation(edge.a,edge.b,other.a),q=orientation(edge.a,edge.b,other.b),r=orientation(other.a,other.b,edge.a),s=orientation(other.a,other.b,edge.b);
   if(p*q<0&&r*s<0||p===0&&between(edge.a,edge.b,other.a)||q===0&&between(edge.a,edge.b,other.b)||r===0&&between(other.a,other.b,edge.a)||s===0&&between(other.a,other.b,edge.b))return fail();
  }
  active[edge.loop].push(edge);
 }
}

/** Validate the same coordinates used by the viewport, including its exact
 * Float32 conversion. No snapping, radius threshold, reordering or repair. */
export function cadValidateSourceRingDisplay(coords:readonly number[],vertices:readonly XYZ[],topology:CadSourceRingTopology,centerMetres:XYZ,triangles:readonly number[]):void{
 const n=topology.segments,count=topology.innerStart===undefined?n+1:2*n;
 if(!Number.isSafeInteger(n)||n<4||n>CAD_SOURCE_CURVE_MAX_SEGMENTS||vertices.length!==count||coords.length!==count*3||topology.center.length!==3||centerMetres.length!==3||!topology.center.every(Number.isFinite)||!centerMetres.every(Number.isFinite))return fail();
 if(topology.outerStart!==(topology.innerStart===undefined?1:0)||topology.innerStart!==undefined&&topology.innerStart!==n||![-1,1].includes(topology.winding))return fail();
 const annulus=topology.innerStart!==undefined;
 if(!triangles||triangles.length!==(annulus?6:3)*n)return fail();
 for(let i=0;i<n;i++){
  const next=(i+1)%n,t=i*(annulus?6:3);
  // Check the actual index buffer being published, not only the implied strip.
  if(annulus){if(triangles[t]!==i||triangles[t+1]!==next||triangles[t+2]!==n+i||triangles[t+3]!==next||triangles[t+4]!==n+next||triangles[t+5]!==n+i)return fail();}
  else if(triangles[t]!==0||triangles[t+1]!==1+i||triangles[t+2]!==1+next)return fail();
 }
 const [x,y]=topology.projection;if(![0,1,2].includes(x)||![0,1,2].includes(y)||x===y)return fail();
 const raw:CadPlanarPoint[]=[],metres:CadPlanarPoint[]=[],gpu:CadPlanarPoint[]=[];
 for(let i=0;i<count;i++){
  if(![coords[i*3],coords[i*3+1],coords[i*3+2]].every(Number.isFinite)||!vertices[i].every(v=>Number.isFinite(v)&&Number.isFinite(Math.fround(v))))return fail();
  raw.push([coords[i*3+x],coords[i*3+y]]);metres.push([vertices[i][x],vertices[i][y]]);gpu.push([Math.fround(vertices[i][x]),Math.fround(vertices[i][y])]);
 }
 validate(raw,[topology.center[x],topology.center[y]],topology);validate(metres,[centerMetres[x],centerMetres[y]],topology);validate(gpu,[centerMetres[x],centerMetres[y]],topology);
}
