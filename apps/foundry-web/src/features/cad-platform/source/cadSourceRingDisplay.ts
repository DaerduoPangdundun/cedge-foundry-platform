import {cadCreatePlacedSpatialPlaneWriter,type CadPlacedSpatialPrimitive,type CadSpatialPlaneWriterFactory} from '../../../shared/cad-preview/CadSpatialScene';
import {createCadPlanarPredicates} from '../geometry/cadPlanarPredicates';
import {cadPlanSourceCurve} from './cadSourceCurveDisplay';

type XYZ=readonly[number,number,number];
export interface CadSourceRingTopology {
 readonly segments:number;
 readonly outerStart:number;
 readonly innerStart?:number;
 readonly center:XYZ;
 readonly projection:readonly[number,number];
 readonly winding:1|-1;
}
export interface CadSourceRingPlan {
 readonly segments:number;
 readonly vertexCount:number;
 readonly indexCount:number;
 readonly bufferBytes:number;
 readonly chordBoundMetres:number;
 materialize():{coords:number[];triangles:number[];topology:CadSourceRingTopology};
}
function fail():never{throw Error('The source filled plane cannot retain its display geometry.');}

/** Explicit native R fill only. Circle/arc strokes and closed polylines do not
 * acquire surfaces here. The consumer reserves bufferBytes before materializing
 * and validates raw/metre/Float32 topology before publishing this display mesh. */
export function cadPlanSourceRing(primitive:CadPlacedSpatialPrimitive,scaleToMetres:number,createWriter?:CadSpatialPlaneWriterFactory):CadSourceRingPlan|null{
 if(primitive[0]!=='G3'||primitive[4][0]!=='R')return null;
 const ring=primitive[4];
 if(ring.length!==5||!ring.slice(1).every(v=>typeof v==='number'&&Number.isFinite(v)))return fail();
 const [,cx,cy,outer,inner]=ring as [string,number,number,number,number];
 if(!(outer>0&&inner>=0&&inner<outer))return fail();
 const boundary=cadPlanSourceCurve(['G3',primitive[1],primitive[2],primitive[3],['C',cx,cy,outer]],scaleToMetres,createWriter);
 if(!boundary||boundary.segments<4)return fail();
 const x=primitive[2],y=primitive[3],mx=Math.max(...x.map(Math.abs)),my=Math.max(...y.map(Math.abs));
 if(!(mx>0&&my>0))return fail();
 const candidates=([[1,2],[2,0],[0,1]] as const).map(axes=>({axes,size:Math.abs(x[axes[0]]/mx*y[axes[1]]/my-x[axes[1]]/mx*y[axes[0]]/my)})).sort((a,b)=>b.size-a.size),predicates=createCadPlanarPredicates();
 let projection:readonly[number,number]|undefined,winding:1|-1|undefined;
 for(const candidate of candidates){const [a,b]=candidate.axes,sign=predicates.orientation([0,0],[x[a],x[b]],[y[a],y[b]]);if(sign===1||sign===-1){projection=candidate.axes;winding=sign;break;}}
 if(!projection||!winding)return fail();
 const n=boundary.segments,annulus=inner>0,vertexCount=annulus?2*n:n+1,indexCount=(annulus?6:3)*n,write=createWriter?createWriter([cx,cy]):cadCreatePlacedSpatialPlaneWriter(primitive);
 const topologyProjection=projection,topologyWinding=winding;
 return {segments:n,vertexCount,indexCount,bufferBytes:vertexCount*12+indexCount*4,chordBoundMetres:boundary.chordBoundMetres,materialize:()=>{
  const coords=new Array<number>(vertexCount*3),triangles=new Array<number>(indexCount),center:[number,number,number]=[0,0,0],outerStart=annulus?0:1;
  write(cx,cy,0,0,center,0);if(!annulus){coords[0]=center[0];coords[1]=center[1];coords[2]=center[2];}
  for(let i=0;i<n;i++){
   const angle=2*Math.PI*i/n,c=Math.cos(angle),s=Math.sin(angle),next=(i+1)%n;
   write(cx,cy,outer*c,outer*s,coords,(outerStart+i)*3);
   if(annulus){
    write(cx,cy,inner*c,inner*s,coords,(n+i)*3);
    const t=i*6;triangles[t]=i;triangles[t+1]=next;triangles[t+2]=n+i;triangles[t+3]=next;triangles[t+4]=n+next;triangles[t+5]=n+i;
   }else{const t=i*3;triangles[t]=0;triangles[t+1]=outerStart+i;triangles[t+2]=outerStart+next;}
  }
  return {coords,triangles,topology:{segments:n,outerStart,...(annulus?{innerStart:n}:{}),center,projection:topologyProjection,winding:topologyWinding}};
 }};
}
