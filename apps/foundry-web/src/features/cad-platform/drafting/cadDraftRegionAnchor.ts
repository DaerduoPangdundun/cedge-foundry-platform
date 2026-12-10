import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
/** Interior anchor for an already validated simple contour. Scan between vertex
 * levels, where even/odd edge pairs define interior intervals without vertex ties. */
export function cadDraftRegionAnchor(points:readonly CadSketchPoint[]):CadSketchPoint|null{
 if(points.length<3||points.length>256||points.some(p=>p.length!==2||p.some(v=>!Number.isFinite(v))))return null;
 const origin=points[0]!,local=points.map(p=>[p[0]-origin[0],p[1]-origin[1]] as CadSketchPoint),levels=[...new Set(local.map(p=>p[1]))].sort((a,b)=>a-b);
 let best:CadSketchPoint|null=null,width=0;
 for(let level=1;level<levels.length;level++){
  const lo=levels[level-1]!,hi=levels[level]!,y=lo+(hi-lo)/2;if(!(y>lo&&y<hi))continue;
  const intersections:number[]=[];
  for(let i=0;i<local.length;i++){
   const a=local[i]!,b=local[(i+1)%local.length]!;
   if((a[1]<=y&&b[1]>y)||(b[1]<=y&&a[1]>y))intersections.push(a[0]+(y-a[1])/(b[1]-a[1])*(b[0]-a[0]));
  }
  intersections.sort((a,b)=>a-b);
  for(let i=0;i+1<intersections.length;i+=2){const a=intersections[i]!,b=intersections[i+1]!;if(b-a>width){width=b-a;best=[origin[0]+a+(b-a)/2,origin[1]+y];}}
 }
 return best;
}
