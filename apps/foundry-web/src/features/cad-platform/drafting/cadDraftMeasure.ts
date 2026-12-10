import type {CadSketchPoint} from '../modeling/cadSketchGeometry';

export type CadDraftMeasurePoints=[CadSketchPoint,CadSketchPoint]|[CadSketchPoint,CadSketchPoint,CadSketchPoint];
export type CadDraftRuler={id:number;points:CadDraftMeasurePoints};
type MeasureHit={rulerId:number;kind:'point'|'midpoint'|'segment';index:number};
const pointValid=(point:CadSketchPoint|undefined)=>Array.isArray(point)&&point.length===2&&Number.isFinite(point[0])&&Number.isFinite(point[1])&&Math.abs(point[0])<=100000&&Math.abs(point[1])<=100000;
function pointsValid(points:readonly CadSketchPoint[]){if(!Array.isArray(points)||(points.length!==2&&points.length!==3))return false;for(let index=0;index<points.length;index++)if(!pointValid(points[index]))return false;return true;}
const distance=(a:CadSketchPoint,b:CadSketchPoint)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

/** Informational world-XY ruler only. Does not create or change native geometry. */
export function cadDraftMeasure(points:readonly CadSketchPoint[]):{segmentsM:number[];totalLengthM:number;angleDegrees:number|null}|null{
 if(!pointsValid(points))return null;
 const segmentsM=points.slice(1).map((point,index)=>distance(points[index]!,point));let angleDegrees:number|null=null;
 if(points.length===3&&segmentsM[0]!==0&&segmentsM[1]!==0){
  // Normalize first so very small nonzero segments do not underflow their dot
  // and cross products. atan2 still gives the unsigned middle internal angle.
  const a=[(points[0]![0]-points[1]![0])/segmentsM[0]!, (points[0]![1]-points[1]![1])/segmentsM[0]!],b=[(points[2]![0]-points[1]![0])/segmentsM[1]!, (points[2]![1]-points[1]![1])/segmentsM[1]!];
  angleDegrees=Math.atan2(Math.abs(a[0]!*b[1]!-a[1]!*b[0]!),a[0]!*b[0]!+a[1]!*b[1]!)*180/Math.PI;
 }
 return {segmentsM,totalLengthM:segmentsM.reduce((sum,value)=>sum+value,0),angleDegrees};
}

function segmentDistance(point:CadSketchPoint,a:CadSketchPoint,b:CadSketchPoint){
 const length=distance(a,b);if(!length)return distance(point,a);
 const x=(b[0]-a[0])/length,y=(b[1]-a[1])/length,along=Math.max(0,Math.min(length,(point[0]-a[0])*x+(point[1]-a[1])*y));
 return Math.hypot(point[0]-a[0]-x*along,point[1]-a[1]-y*along);
}
/** Priorities apply across all rulers: actual handles, two-point midpoint,
 * then bounded line segments. Later rulers win at the same priority. Midpoint
 * index0 denotes the sole segment; its new angle handle is inserted at index1. */
export function cadDraftMeasureHit(rulers:readonly CadDraftRuler[],point:CadSketchPoint,tolerance:number):MeasureHit|null{
 if(!Array.isArray(rulers)||!pointValid(point)||!Number.isFinite(tolerance)||tolerance<0)return null;
 for(const kind of ['point','midpoint','segment'] as const){
  for(let r=rulers.length-1;r>=0;r--){const ruler=rulers[r];if(!ruler||!Number.isFinite(ruler.id)||!pointsValid(ruler.points))continue;const points=ruler.points;let index=-1,best=Infinity;
   if(kind==='point'){for(let i=0;i<points.length;i++){const gap=distance(point,points[i]!);if(gap<=tolerance&&gap<=best){best=gap;index=i;}}}
   else if(kind==='midpoint'){if(points.length===2&&distance(point,[(points[0][0]+points[1][0])/2,(points[0][1]+points[1][1])/2])<=tolerance)index=0;}
   else for(let i=0;i<points.length-1;i++){const gap=segmentDistance(point,points[i]!,points[i+1]!);if(gap<=tolerance&&gap<=best){best=gap;index=i;}}
   if(index>=0)return {rulerId:ruler.id,kind,index};
  }
 }
 return null;
}
