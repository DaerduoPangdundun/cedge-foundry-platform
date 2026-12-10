import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
type Edge={a:CadSketchPoint;b:CadSketchPoint};
/** Independent vertical sweep for simple polygons, including concave inputs.
 * Used to check topology-library union area. Fail closed on excessive work. */
export function cadDraftRegionUnionArea(polygons:readonly (readonly CadSketchPoint[])[]):number|undefined{
 if(!polygons.length||polygons.length>100||polygons.reduce((sum,p)=>sum+p.length,0)>2048)return;
 const origin=polygons[0]![0];if(!origin)return;
 const cuts=new Set<number>(),groups:Edge[][]=[],budget=2000000;let work=0;
 for(const polygon of polygons){const p=polygon.map(v=>[v[0]-origin[0],v[1]-origin[1]] as CadSketchPoint),edges:Edge[]=[];p.forEach((a,i)=>{const b=p[(i+1)%p.length]!;cuts.add(a[0]);if(a[0]!==b[0])edges.push(a[0]<b[0]?{a,b}:{a:b,b:a});});groups.push(edges);}
 const edges=groups.flat(),at=(e:Edge,x:number)=>e.a[1]+(e.b[1]-e.a[1])*(x-e.a[0])/(e.b[0]-e.a[0]);
 for(let i=0;i<edges.length;i++)for(let j=i+1;j<edges.length;j++){
  if(++work>budget)return;const a=edges[i]!,b=edges[j]!,lo=Math.max(a.a[0],b.a[0]),hi=Math.min(a.b[0],b.b[0]);if(lo>=hi)continue;
  const before=at(a,lo)-at(b,lo),after=at(a,hi)-at(b,hi);if(before*after<0)cuts.add(lo+(hi-lo)*before/(before-after));
 }
 const xs=[...cuts].sort((a,b)=>a-b);let area=0;
 for(let i=1;i<xs.length;i++){
  const lo=xs[i-1]!,width=xs[i]!-lo,x=lo+width/2;if(x<=lo||x>=xs[i]!)continue;
  const spans:[number,number][]=[];
  for(const group of groups){const ys:number[]=[];for(const edge of group){if(++work>budget)return;if(edge.a[0]<x&&x<edge.b[0])ys.push(at(edge,x));}ys.sort((a,b)=>a-b);if(ys.length%2)return;for(let j=0;j<ys.length;j+=2)spans.push([ys[j]!,ys[j+1]!]);}
  spans.sort((a,b)=>a[0]-b[0]);let end=-Infinity,height=0;for(const [low,high] of spans){height+=Math.max(0,high-Math.max(low,end));end=Math.max(end,high);}area+=width*height;
 }
 return Number.isFinite(area)?area:undefined;
}
