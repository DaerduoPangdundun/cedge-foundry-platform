import type {CadSourceLine} from './cadModelingContracts';
import {createCadPlanarPredicates as predicates,type CadPlanarPoint as Point} from '../geometry/cadPlanarPredicates';
export type CadSourceGeometryIssue={kind:'zero-edge'|'duplicate-vertex'|'self-intersection'|'zero-area'|'vertices'|'invalid-geometry'|'inconsistent-summary';edges:number[];vertices:number[]};
const same=(a:Point,b:Point)=>a[0]===b[0]&&a[1]===b[1];
const between=(a:Point,b:Point,p:Point)=>p[0]>=Math.min(a[0],b[0])&&p[0]<=Math.max(a[0],b[0])&&p[1]>=Math.min(a[1],b[1])&&p[1]<=Math.max(a[1],b[1]);
function analyze(line:CadSourceLine):CadSourceGeometryIssue|undefined{
 const geometry=line.sourceGeometry;
 if(geometry?.type==='LINE'){if(![geometry.start,geometry.end].every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)))return {kind:'invalid-geometry',edges:[],vertices:[]};return geometry.start.every((n,i)=>n===geometry.end[i])?{kind:'zero-edge',edges:[0],vertices:[0,1]}:undefined;}
 if(geometry?.type!=='LWPOLYLINE'||!line.sourceProfile||line.sourceProfile.curved||!line.sourceProfile.horizontal)return;
 const issue=(kind:CadSourceGeometryIssue['kind'],edges:number[]=[],vertices:number[]=[]):CadSourceGeometryIssue=>({kind,edges,vertices});
 if(!Array.isArray(geometry.points))return issue('invalid-geometry');
 if(geometry.closed!==line.sourceProfile.closed||geometry.points.length!==line.sourceProfile.vertexCount)return issue('inconsistent-summary');
 if(!geometry.closed)return;
 const raw=geometry.points;if(raw.length<3||raw.length>257||raw.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)))return issue('invalid-geometry');
 // Normalize an exactly repeated closing endpoint for inspection only. Never
 // rewrite native source coordinates or extend what the modeling service admits.
 const points=raw.length>1&&same(raw[0]!,raw.at(-1)!)?raw.slice(0,-1):raw,count=points.length;
 if(count<3)return issue('vertices',[],points.map((_,i)=>i));
 const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);if(!Number.isFinite(Math.max(...xs)-Math.min(...xs))||!Number.isFinite(Math.max(...ys)-Math.min(...ys)))return issue('invalid-geometry');
 for(let i=0;i<count;i++)if(same(points[i]!,points[(i+1)%count]!))return issue('zero-edge',[i],[i,(i+1)%count]);
 const seen=new Map<string,number>();
 for(let i=0;i<count;i++){const key=points[i]!.join(','),previous=seen.get(key);if(previous!==undefined)return issue('duplicate-vertex',[(previous+count-1)%count,previous,(i+count-1)%count,i],[previous,i]);seen.set(key,i);}
 const {orientation,areaSign}=predicates();
 for(let i=0;i<count;i++){
  const previous=(i+count-1)%count,a=points[previous]!,b=points[i]!,c=points[(i+1)%count]!;
  if(orientation(a,b,c)===0&&!between(a,c,b))return issue('self-intersection',[previous,i],[i]);
 }
 for(let i=0;i<count;i++)for(let j=i+1;j<count;j++){
  if(j===(i+1)%count||i===(j+1)%count)continue;
  const a=points[i]!,b=points[(i+1)%count]!,c=points[j]!,d=points[(j+1)%count]!;
  if(Math.max(a[0],b[0])<Math.min(c[0],d[0])||Math.max(c[0],d[0])<Math.min(a[0],b[0])||Math.max(a[1],b[1])<Math.min(c[1],d[1])||Math.max(c[1],d[1])<Math.min(a[1],b[1]))continue;
  const p=orientation(a,b,c),q=orientation(a,b,d),r=orientation(c,d,a),s=orientation(c,d,b);
  if(p*q<0&&r*s<0||p===0&&between(a,b,c)||q===0&&between(a,b,d)||r===0&&between(c,d,a)||s===0&&between(c,d,b))return issue('self-intersection',[i,j]);
 }
 if(areaSign(points)===0)return issue('zero-area',points.map((_,i)=>i));
}
const cache=new WeakMap<CadSourceLine,{signature:string;issue:CadSourceGeometryIssue|undefined}>();
/** Loaded exact source geometry only. Undefined is no known structural issue,
 * never native modeling acceptance or a claim of complete drawing coverage. */
export function cadSourceGeometryIssue(line:CadSourceLine){
 if(!line.sourceGeometry)return;
 const signature=JSON.stringify([line.sourceGeometry,line.sourceProfile]),known=cache.get(line);if(known?.signature===signature)return known.issue;
 const issue=analyze(line);cache.set(line,{signature,issue});return issue;
}
export function cadSourceGeometryIssueLabel(issue:CadSourceGeometryIssue,locale='en-US'){
 const zh=locale.startsWith('zh'),labels=zh?{'zero-edge':'源轮廓存在零长边','duplicate-vertex':'源轮廓重复经过同一顶点','self-intersection':'源轮廓存在自交或重叠边','zero-area':'源轮廓面积为零',vertices:'有效轮廓不足三个顶点','invalid-geometry':'源轮廓坐标不完整或超出可计算范围','inconsistent-summary':'源轮廓摘要与坐标不一致'}:{'zero-edge':'Zero-length source edge','duplicate-vertex':'Source contour revisits a vertex','self-intersection':'Self-intersecting or overlapping source edges','zero-area':'Zero-area source contour',vertices:'Fewer than three distinct contour vertices','invalid-geometry':'Incomplete or numerically unsupported source coordinates','inconsistent-summary':'Source contour summary and coordinates disagree'};
 const edges=issue.edges.slice(0,8).map(i=>i+1).join(', ');return labels[issue.kind]+(edges?` (${zh?'边':'edges'} ${edges})`:'');
}
