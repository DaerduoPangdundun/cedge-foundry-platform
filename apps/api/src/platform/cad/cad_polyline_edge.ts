import {cadBulgeArc,cadPolylineFrame} from './cad_polyline_math.js';
import type {CadModelPoint} from './cad_source_model_geometry.js';

type Vertex={x:number;y:number;bulge:number;startWidth:number;endWidth:number};
type Segment={start:CadModelPoint;end:CadModelPoint;length:number;heading:number;arc?:ReturnType<typeof cadBulgeArc>};
const turn=2*Math.PI;
const wrap=(angle:number)=>(angle%turn+turn)%turn;
const determinant=(a:CadModelPoint,b:CadModelPoint,c:CadModelPoint)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);

function openSegmentTouches(point:CadModelPoint,segment:Segment,eps:number){
  const [x,y,z]=point;
  if(Math.abs(z-segment.start[2])>eps)return false;
  if(segment.arc){
    const {center,radius,sweep}=segment.arc,dx=x-center[0],dy=y-center[1];
    if(Math.abs(Math.hypot(dx,dy)-radius)>eps)return false;
    const offset=wrap(Math.sign(sweep)*(Math.atan2(dy,dx)-segment.heading));
    return offset<=Math.abs(sweep)+eps/radius||offset>=turn-eps/radius;
  }
  const [a,b]=[segment.start,segment.end],ux=(b[0]-a[0])/segment.length,uy=(b[1]-a[1])/segment.length;
  const station=(x-a[0])*ux+(y-a[1])*uy;
  return station>=-eps&&station<=segment.length+eps&&Math.abs((x-a[0])*uy-(y-a[1])*ux)<=eps;
}

function straightIntersections(a:Segment,b:Segment,eps:number){
  const verticesA=[a.start,a.end],verticesB=[b.start,b.end];
  if(verticesA.some(point=>openSegmentTouches(point,b,eps))||verticesB.some(point=>openSegmentTouches(point,a,eps)))return true;
  const ac=determinant(a.start,a.end,b.start),ad=determinant(a.start,a.end,b.end);
  const ca=determinant(b.start,b.end,a.start),cb=determinant(b.start,b.end,a.end);
  return ac*ad<0&&ca*cb<0;
}

function certifyClosedPath(segments:Segment[],length:number){
  const eps=Math.max(1e-8,length*1e-10);
  const seen=new Set(segments.map(segment=>JSON.stringify(segment.start)));
  if(seen.size!==segments.length)return null;
  const bends=segments.map((segment,index)=>{
    const next=segments[(index+1)%segments.length]!;
    const endHeading=segment.heading+(segment.arc?segment.arc.sweep+Math.sign(segment.arc.sweep)*Math.PI/2:0);
    const nextHeading=next.heading+(next.arc?Math.sign(next.arc.sweep)*Math.PI/2:0);
    const delta=nextHeading-endHeading;
    return Math.atan2(Math.sin(delta),Math.cos(delta));
  });
  if(bends.some(bend=>Math.abs(bend)>=Math.PI-1e-8))return null;
  if(segments.every(segment=>!segment.arc)){
    if(segments.length<3||segments.length>512)return null;
    for(const [index,segment] of segments.entries()){
      const stop=index===0?segments.length-1:segments.length;
      for(let other=index+2;other<stop;other++)if(straightIntersections(segment,segments[other]!,eps))return null;
    }
    return 'simple_closed_straight_polyline' as const;
  }
  // A single turn with consistently signed bends and arcs certifies a convex
  // closed boundary without sampling the retained circular segments.
  const turns=[...bends,...segments.flatMap(segment=>segment.arc?[segment.arc.sweep]:[])];
  const total=turns.reduce((sum,value)=>sum+value,0);
  if(Math.abs(Math.abs(total)-turn)>1e-6||turns.some(value=>Math.sign(total)*value< -1e-8))return null;
  return 'convex_closed_bulged_polyline' as const;
}

export function readCadPolylineEdge(geometry:Record<string,unknown>){
  if(geometry.type!=='LWPOLYLINE'||typeof geometry.closed!=='boolean'||!Number.isFinite(geometry.elevation)||
      geometry.widthsValid!==true||geometry.constantWidth!==undefined&&geometry.constantWidth!==0||
      !Array.isArray(geometry.points)||geometry.points.length<2||geometry.points.some((point:Vertex)=>
        !point||![point.x,point.y,point.bulge].every(Number.isFinite)||point.startWidth!==0||point.endWidth!==0))return;
  const frame=cadPolylineFrame(geometry.extrusion);
  if(!frame)return;
  const vertices=geometry.points as Vertex[];
  const first=vertices[0]!,last=vertices.at(-1)!;
  const repeated=first.x===last.x&&first.y===last.y;
  if(geometry.closed&&repeated&&last.bulge!==0)return;
  const closed=geometry.closed||repeated;
  const points=repeated?vertices.slice(0,-1):vertices;
  const z=Number(geometry.elevation);
  const segments:Segment[]=[];
  for(let i=0;i<(closed?points.length:points.length-1);i++){
    const point=points[i]!,next=points[(i+1)%points.length]!;
    const start:CadModelPoint=[point.x,point.y,z],end:CadModelPoint=[next.x,next.y,z];
    const chord=Math.hypot(next.x-point.x,next.y-point.y);
    if(!Number.isFinite(chord)||chord<=0)return;
    const arc=point.bulge?cadBulgeArc({start,end,bulge:point.bulge}):undefined;
    const length=arc?arc.radius*Math.abs(arc.sweep):chord;
    if(!Number.isFinite(length)||length<=0)return;
    const heading=arc?Math.atan2(point.y-arc.center[1],point.x-arc.center[0]):Math.atan2(next.y-point.y,next.x-point.x);
    segments.push({start,end,length,heading,arc});
  }
  const length=segments.reduce((sum,segment)=>sum+segment.length,0);
  if(!Number.isFinite(length)||length<=0)return;
  const matchesPoint=(point:CadModelPoint)=>{
    const local=frame.toLocal(point);
    return segments.some(segment=>openSegmentTouches(local,segment,Math.max(segment.length*1e-8,1e-8)));
  };
  return {length,matchesPoint,closedOutlineBasis:()=>closed?certifyClosedPath(segments,length):null};
}
