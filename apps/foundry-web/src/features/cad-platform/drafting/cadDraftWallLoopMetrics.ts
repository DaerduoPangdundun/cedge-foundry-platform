import {cadWallDimensionValid} from '../modeling/cadDraftShape';
import {cadSketchClosure,cadSketchWallFootprint,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadWallFootprintUnionArea,cadWallLoopClearArea} from '../modeling/cadWallFootprintArea';

export type CadDraftWallLoopMetrics=ReturnType<typeof cadDraftWallLoopMetrics>;
/** Only accepted draft points plus the proposed closing edge; no pointer samples. */
export function cadDraftWallLoopMetrics(points:readonly CadSketchPoint[],thickness:number){
 const closure=cadSketchClosure([...points]);
 if(closure.error)return {ok:false as const,reason:'profile' as const,error:closure.error};
 if(!cadWallDimensionValid(thickness))return {ok:false as const,reason:'thickness' as const};
 if(points.length>100)return {ok:false as const,reason:'capacity' as const};
 let axisLengthM=0;
 for(let index=0;index<points.length;index++){
  const a=points[index]!,b=points[(index+1)%points.length]!,length=Math.hypot(b[0]-a[0],b[1]-a[1]);
  if(length<.001)return {ok:false as const,reason:'wall_length' as const};axisLengthM+=length;
 }
 const footprints=points.map((point,index)=>cadSketchWallFootprint(point,points[(index+1)%points.length]!,thickness));
 const footprintM2=cadWallFootprintUnionArea(footprints),clearAreaM2=cadWallLoopClearArea([...points],footprints),grossAreaM2=axisLengthM*thickness;
 if(footprintM2===undefined||clearAreaM2===undefined||![axisLengthM,footprintM2,clearAreaM2,grossAreaM2].every(Number.isFinite)||footprintM2<0||clearAreaM2<0)return {ok:false as const,reason:'area' as const};
 return {ok:true as const,axisLengthM,centreAreaM2:closure.areaM2!,grossAreaM2,footprintM2,clearAreaM2};
}
