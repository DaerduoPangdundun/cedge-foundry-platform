import {cadSketchValidation,cadSketchWallFootprint,type CadSketchPoint} from './cadSketchGeometry';

type Edge={left:CadSketchPoint;right:CadSketchPoint};
const heightAt=({left,right}:Edge,x:number)=>left[1]+(right[1]-left[1])*((x-left[0])/(right[0]-left[0]));

/** Union area of the finite rectangular footprints of the drawn wall segments. */
export function cadWallFootprintArea(points:readonly CadSketchPoint[],thickness:number):number|undefined{
 if(points.length<2||points.length>101)return;
 const [ox,oy]=points[0]!;
 const local=points.map(([x,y]):CadSketchPoint=>[x-ox,y-oy]);
 return cadWallFootprintUnionArea(local.slice(1).map((end,index)=>cadSketchWallFootprint(local[index]!,end,thickness)));
}

export function cadWallFootprintUnionArea(polygons:readonly (readonly CadSketchPoint[])[]):number|undefined{
 return wallFootprintSweep(polygons);
}

/** Area of the closed centerline region left after the actual wall footprints are removed. */
export function cadWallLoopClearArea(boundary:CadSketchPoint[],polygons:readonly (readonly CadSketchPoint[])[]):number|undefined{
 if(cadSketchValidation(boundary))return;
 return wallFootprintSweep(polygons,boundary);
}

function wallFootprintSweep(polygons:readonly (readonly CadSketchPoint[])[],boundary?:readonly CadSketchPoint[]){

 if(!polygons.length||polygons.length>100||polygons.some(polygon=>polygon.length!==4))return;
 const [ox,oy]=polygons[0]![0]!;
 const cuts=new Set<number>();
 const polygonEdges=(source:readonly CadSketchPoint[])=>{
  const polygon=source.map(([x,y]):CadSketchPoint=>[x-ox,y-oy]);
  const edges:Edge[]=[];
  polygon.forEach((point,i)=>{
   const next=polygon[(i+1)%polygon.length]!;
   cuts.add(point[0]);
   if(point[0]!==next[0])edges.push(point[0]<next[0]?{left:point,right:next}:{left:next,right:point});
  });
  return edges;
 };
 const footprints=polygons.map(polygonEdges),boundaryEdges=boundary?polygonEdges(boundary):undefined;
 if(footprints.some(edges=>edges.length<2))return;
 const edges=[...footprints.flat(),...(boundaryEdges??[])];
 for(let i=0;i<edges.length;i++){
  const a=edges[i]!;
  for(let j=i+1;j<edges.length;j++){
   const b=edges[j]!,left=Math.max(a.left[0],b.left[0]),right=Math.min(a.right[0],b.right[0]);
   if(left>=right)continue;
   const before=heightAt(a,left)-heightAt(b,left),after=heightAt(a,right)-heightAt(b,right);
   if(before*after<0)cuts.add(left+(right-left)*before/(before-after));
  }
 }
 const xValues=[...cuts].sort((a,b)=>a-b);
 let area=0;
 // Endpoint order is fixed between cuts, so midpoint integration is exact for each linear slab.
 for(let i=1;i<xValues.length;i++){
  const left=xValues[i-1]!,width=xValues[i]!-left,x=left+width/2;
  if(x<=left||x>=xValues[i]!)continue;
  const heights=(edges:Edge[])=>edges.filter(edge=>edge.left[0]<x&&x<edge.right[0]).map(edge=>heightAt(edge,x)).sort((a,b)=>a-b);
  const spans:Array<[number,number]>=footprints.flatMap(footprint=>{
   const [low,high]=heights(footprint);
   return low===undefined||high===undefined?[]:[[low,high]];
  });
  spans.sort((a,b)=>a[0]-b[0]);
  if(boundaryEdges){
   const limits=heights(boundaryEdges);
   for(let j=0;j+1<limits.length;j+=2){
    const high=limits[j+1]!;
    let end=limits[j]!,clear=0;
    for(const [wallLow,wallHigh] of spans){
     if(wallHigh<=end)continue;
     if(wallLow>=high)break;
     clear+=Math.max(0,wallLow-end);
     end=Math.min(high,wallHigh);
     if(end>=high)break;
    }
    area+=width*(clear+high-end);
   }
  }else{
   let end=-Infinity;
   for(const [low,high] of spans){
    area+=width*Math.max(0,high-Math.max(low,end));
    end=Math.max(end,high);
   }
  }
 }
 return Number.isFinite(area)?area:undefined;
}
