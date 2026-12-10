import {cadCreatePlacedSpatialPlaneWriter,type CadPlacedSpatialPrimitive,type CadSpatialPlaneWriterFactory} from '../../../shared/cad-preview/CadSpatialScene';

/** Analytic curve-to-chord criterion, not total GPU error or measurement accuracy. */
export const CAD_SOURCE_CURVE_CHORD_TOLERANCE_METRES=1e-4;
export const CAD_SOURCE_CURVE_MAX_SEGMENTS=65536;
export interface CadSourceCurvePlan {
 readonly segments:number;
 readonly chordBoundMetres:number;
 /** Ordered XYZ vertices, N+1 for N chords; no synthetic closing chord on an arc. */
 coordinates():number[];
}
const turn=2*Math.PI;
const empty=():CadSourceCurvePlan=>({segments:0,chordBoundMetres:0,coordinates:()=>[]});
function fail():never{throw Error('The source curve exceeds its display precision or segment budget.');}

/** Consume existing placed analytic C/A geometry only. Plan before allocating:
 * the caller must reserve the final 24 bytes per chord in its shared budget. */
export function cadPlanSourceCurve(primitive:CadPlacedSpatialPrimitive,scaleToMetres:number,createWriter?:CadSpatialPlaneWriterFactory):CadSourceCurvePlan|null{
 if(primitive[0]!=='G3')return null;
 const curve=primitive[4],kind=curve[0];
 if(kind!=='C'&&kind!=='A')return null;
 if(curve.length!==(kind==='C'?4:6)||!curve.slice(1).every(v=>typeof v==='number'&&Number.isFinite(v))||!Number.isFinite(scaleToMetres)||scaleToMetres<=0)return fail();
 const [,cx,cy,radius]=curve as [string,number,number,number];
 if(!(radius>0))return fail();
 const start=kind==='C'?0:curve[4] as number,end=kind==='C'?turn:curve[5] as number,raw=end-start;
 if(!Number.isFinite(raw))return fail();
 // Same default forward arc convention as the existing Canvas paint/stroke ports.
 const full=raw>=turn,remainder=raw%turn;
 // Adding a turn to an already positive span can round a tiny/near-full arc
 // into zero. Preserve positive spans and wrap only a negative remainder.
 const sweep=full?turn:remainder<0?turn+remainder:remainder;
 if(sweep===0)return empty();
 const axisLength=Math.hypot(...primitive[2],...primitive[3]);
 if(axisLength===0)return empty();
 const rho=radius*axisLength*scaleToMetres;
 if(!Number.isFinite(rho)||rho<=0)return fail();
 const cosine=Math.cos(start),sine=Math.sin(start),localEndCos=Math.cos(sweep),localEndSin=Math.sin(sweep);
 // Rotate a bounded local parameter instead of adding tiny angles to a huge start.
 // Reject an unreliable wrapped endpoint rather than joining a different curve.
 if(!full&&Math.hypot(cosine*localEndCos-sine*localEndSin-Math.cos(end),sine*localEndCos+cosine*localEndSin-Math.sin(end))*rho>CAD_SOURCE_CURVE_CHORD_TOLERANCE_METRES/8)return fail();
 const maxStep=Math.min(Math.PI/2,4*Math.asin(Math.sqrt(Math.min(1,CAD_SOURCE_CURVE_CHORD_TOLERANCE_METRES/(2*rho)))));
 let segments=Math.max(1,Math.ceil(sweep/maxStep));
 const bound=(count:number)=>2*rho*Math.sin(sweep/(4*count))**2;
 if(!Number.isSafeInteger(segments)||segments>CAD_SOURCE_CURVE_MAX_SEGMENTS)return fail();
 if(bound(segments)>CAD_SOURCE_CURVE_CHORD_TOLERANCE_METRES)segments++;
 if(segments>CAD_SOURCE_CURVE_MAX_SEGMENTS||bound(segments)>CAD_SOURCE_CURVE_CHORD_TOLERANCE_METRES)return fail();
 const write=createWriter?createWriter([cx,cy]):cadCreatePlacedSpatialPlaneWriter(primitive);
 return {segments,chordBoundMetres:bound(segments),coordinates:()=>{
  const coordinates=new Array<number>((segments+1)*3);
  for(let i=0;i<=segments;i++){
   if(full&&i===segments){coordinates[i*3]=coordinates[0];coordinates[i*3+1]=coordinates[1];coordinates[i*3+2]=coordinates[2];continue;}
   const angle=sweep*i/segments,c=Math.cos(angle),s=Math.sin(angle);
   const u=cosine*c-sine*s,v=sine*c+cosine*s;
   write(cx,cy,radius*u,radius*v,coordinates,i*3);
  }
  return coordinates;
 }};
}
