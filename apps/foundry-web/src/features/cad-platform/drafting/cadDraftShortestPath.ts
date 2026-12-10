import type {CadSketchPoint} from '../modeling/cadSketchGeometry';

/** The only two simple paths on a closed boundary. Distances use world geometry,
 * not screen pixels or local coordinates. Edges travel via their shared vertex. */
export function cadDraftShortestPath(points:readonly CadSketchPoint[],start:number,end:number,mode:'vertex'|'edge',fill=false):number[]|undefined{
 const count=points.length,valid=(index:number)=>Number.isInteger(index)&&index>=0&&index<count;
 if(count<3||count>256||!valid(start)||!valid(end)||points.some(point=>point.length!==2||!point.every(Number.isFinite)))return;
 if(start===end)return [end];
 const lengths=points.map((point,index)=>Math.hypot(point[0]-points[(index+1)%count]![0],point[1]-points[(index+1)%count]![1]));
 if(lengths.some(length=>!Number.isFinite(length)||length<=0))return;
 const walk=(direction:1|-1)=>{
  const indices=[start];let index=start,distance=0;
  while(index!==end){const next=(index+direction+count)%count;
   distance+=mode==='vertex'?lengths[direction===1?index:next]!:(lengths[index]!/2+lengths[next]!/2);
   indices.push(next);index=next;
  }
  return {indices,distance};
 };
 const forward=walk(1),backward=walk(-1);
 if(!Number.isFinite(forward.distance)||!Number.isFinite(backward.distance))return;
 const tied=Math.abs(forward.distance-backward.distance)<=Number.EPSILON*count*Math.max(forward.distance,backward.distance);
 if(tied&&fill)return [...new Set([...forward.indices,...backward.indices])];
 return tied?(forward.indices.length<=backward.indices.length?forward.indices:backward.indices):forward.distance<backward.distance?forward.indices:backward.indices;
}

export function cadDraftShortestPathHint(locale='en-US'){
 return locale.startsWith('zh')?' Ctrl 点击沿边界选最短路径；Ctrl Shift 点击选全部等长最短路径。':' Ctrl click selects the shortest boundary path; Ctrl Shift click includes all equal shortest paths.';
}
