import type {CadDrawingEntity,CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingArcContainsAngle,cadDrawingArcPoint,type CadDrawingArcGeometry} from './cadDrawingArc';
import {CAD_DRAWING_PATH_MITER_LIMIT,cadDrawingPathEdges} from './cadDrawingPath';

type Point=CadDrawingPoint;
type Path=Extract<CadDrawingEntity,{kind:'path'}>;
type Line={kind:'line';start:Point;end:Point};
type Arc={kind:'arc'}&CadDrawingArcGeometry;
type Band={arc:CadDrawingArcGeometry;inner:number;outer:number};
/** Analytic visible stroke components. These are temporary picking geometry;
 * source quantities and linked dimensions continue to use the centreline. */
export type CadDrawingPathStroke={polygons:Point[][];bands:Band[];boundaries:(Line|Arc)[]};

function segmentDistance(point:Point,start:Point,end:Point):number{
 const dx=end[0]-start[0],dy=end[1]-start[1],den=dx*dx+dy*dy;
 const t=den?Math.max(0,Math.min(1,((point[0]-start[0])*dx+(point[1]-start[1])*dy)/den)):0;
 return Math.hypot(point[0]-start[0]-t*dx,point[1]-start[1]-t*dy);
}
function polygonContains(polygon:readonly Point[],point:Point):boolean{
 let inside=false;
 for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
  const a=polygon[i]!,b=polygon[j]!;
  if(segmentDistance(point,a,b)===0)return true;
  if((a[1]>point[1])!==(b[1]>point[1])&&point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;
 }
 return inside;
}
function bandContains(band:Band,point:Point):boolean{
 const dx=point[0]-band.arc.center[0],dy=point[1]-band.arc.center[1],radius=Math.hypot(dx,dy);
 return radius>=band.inner&&radius<=band.outer&&(radius===0||cadDrawingArcContainsAngle(band.arc,Math.atan2(dy,dx),0));
}
function arcDistance(arc:CadDrawingArcGeometry,point:Point):number{
 const dx=point[0]-arc.center[0],dy=point[1]-arc.center[1];
 if(cadDrawingArcContainsAngle(arc,Math.atan2(dy,dx),0))return Math.abs(Math.hypot(dx,dy)-arc.radius);
 return Math.min(Math.hypot(point[0]-cadDrawingArcPoint(arc,0)[0],point[1]-cadDrawingArcPoint(arc,0)[1]),Math.hypot(point[0]-cadDrawingArcPoint(arc,1)[0],point[1]-cadDrawingArcPoint(arc,1)[1]));
}
export function cadDrawingPathStrokeGeometry(path:Path):CadDrawingPathStroke{
 const half=(path.constantWidth??0)/2,result:CadDrawingPathStroke={polygons:[],bands:[],boundaries:[]};
 const edges=cadDrawingPathEdges(path);
 const addPolygon=(polygon:Point[])=>{
  result.polygons.push(polygon);
  for(let i=0;i<polygon.length;i++)result.boundaries.push({kind:'line',start:polygon[i]!,end:polygon[(i+1)%polygon.length]!});
 };
 const addBand=(arc:CadDrawingArcGeometry,inner:number,outer:number)=>{
  result.bands.push({arc,inner,outer});
  result.boundaries.push({kind:'arc',...arc,radius:outer});
  if(inner>0)result.boundaries.push({kind:'arc',...arc,radius:inner});
  for(const ratio of [0,1])result.boundaries.push({kind:'line',start:inner>0?cadDrawingArcPoint({...arc,radius:inner},ratio):[...arc.center],end:cadDrawingArcPoint({...arc,radius:outer},ratio)});
 };
 const tangent=(index:number,end:boolean):Point=>{
  const edge=edges[index]!,point=end?edge.end:edge.start;
  const vector:Point=edge.arc?[Math.sign(edge.arc.sweepAngle)*-(point[1]-edge.arc.center[1]),Math.sign(edge.arc.sweepAngle)*(point[0]-edge.arc.center[0])]:[edge.end[0]-edge.start[0],edge.end[1]-edge.start[1]];
  const length=Math.hypot(...vector);return[vector[0]/length,vector[1]/length];
 };
 for(let index=0;index<edges.length;index++){
  const edge=edges[index]!;
  if(half===0){result.boundaries.push(edge.arc?{kind:'arc',...edge.arc}:{kind:'line',start:edge.start,end:edge.end});continue;}
  if(edge.arc){
   addBand(edge.arc,Math.max(0,edge.arc.radius-half),edge.arc.radius+half);
   if(half>edge.arc.radius)addBand({...edge.arc,startAngle:edge.arc.startAngle+Math.PI},0,half-edge.arc.radius);
  }else{
   const direction=tangent(index,false),normal:Point=[-direction[1]*half,direction[0]*half];
   addPolygon([[edge.start[0]+normal[0],edge.start[1]+normal[1]],[edge.end[0]+normal[0],edge.end[1]+normal[1]],[edge.end[0]-normal[0],edge.end[1]-normal[1]],[edge.start[0]-normal[0],edge.start[1]-normal[1]]]);
  }
 }
 if(half>0)for(let index=path.closed?0:1;index<edges.length;index++){
  const previous=(index-1+edges.length)%edges.length,vertex=edges[index]!.start,a=tangent(previous,true),b=tangent(index,false),den=1+a[0]*b[0]+a[1]*b[1];
  const miter:Point=den>0?[(-a[1]-b[1])/den,(a[0]+b[0])/den]:[Infinity,Infinity];
  const finiteMiter=Math.hypot(...miter)<=CAD_DRAWING_PATH_MITER_LIMIT;
  for(const side of [-1,1]){
   const start:Point=[vertex[0]-a[1]*half*side,vertex[1]+a[0]*half*side],end:Point=[vertex[0]-b[1]*half*side,vertex[1]+b[0]*half*side];
   addPolygon(finiteMiter?[[...vertex],start,[vertex[0]+miter[0]*half*side,vertex[1]+miter[1]*half*side],end]:[[...vertex],start,end]);
  }
 }
 return result;
}
/** Distance to the filled butt-cap/miter-join stroke, including its boundary. */
export function cadDrawingPathStrokeDistance(stroke:CadDrawingPathStroke,point:Point):number{
 if(stroke.polygons.some(polygon=>polygonContains(polygon,point))||stroke.bands.some(band=>bandContains(band,point)))return 0;
 let distance=Infinity;
 for(const boundary of stroke.boundaries)distance=Math.min(distance,boundary.kind==='line'?segmentDistance(point,boundary.start,boundary.end):arcDistance(boundary,point));
 return distance;
}
