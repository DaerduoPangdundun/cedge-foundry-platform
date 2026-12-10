import type {CadSketchPoint as Point} from '../modeling/cadSketchGeometry';
import {cadDraftDistanceToSegment} from './cadDraftGeometry';

/** Edge i is the directed original ring segment i -> (i+1)%count. */
const validCount=(count:number)=>Number.isInteger(count)&&count>=3&&count<=256;
export function cadDraftEdgeIndices(values:readonly number[],count:number){return validCount(count)?[...new Set(values)].filter(index=>Number.isInteger(index)&&index>=0&&index<count).sort((a,b)=>a-b):[];}
export function cadDraftMergeEdges(previous:readonly number[],hits:readonly number[],mode:'replace'|'add'|'subtract',count:number){return cadDraftEdgeIndices(mode==='replace'?hits:mode==='add'?[...previous,...hits]:previous.filter(index=>!hits.includes(index)),count);}
export function cadDraftEdgesToVertices(edges:readonly number[],count:number){return cadDraftEdgeIndices(cadDraftEdgeIndices(edges,count).flatMap(index=>[index,(index+1)%count]),count);}
export function cadDraftVerticesToEdges(vertices:readonly number[],count:number){if(!validCount(count))return [];const selected=new Set(cadDraftEdgeIndices(vertices,count));return Array.from({length:count},(_,index)=>index).filter(index=>selected.has(index)&&selected.has((index+1)%count));}
export function cadDraftPickEdge(points:readonly Point[],point:Point,tolerance:number):number|null{
  if(!validCount(points.length)||points.some(p=>!p.every(Number.isFinite))||!Number.isFinite(tolerance)||tolerance<0||!point.every(Number.isFinite))return null;
  let best:number|null=null,distance=tolerance;
  points.forEach((a,index)=>{const next=cadDraftDistanceToSegment(point,a,points[(index+1)%points.length]!);if(next<=distance&&(best===null||next<distance)){distance=next;best=index;}});
  return best;
}
export function cadDraftBoxEdges(points:readonly Point[],start:Point,end:Point):number[]{
  if(!validCount(points.length)||points.some(p=>!p.every(Number.isFinite))||!start.every(Number.isFinite)||!end.every(Number.isFinite))return [];
  const minX=Math.min(start[0],end[0]),maxX=Math.max(start[0],end[0]),minY=Math.min(start[1],end[1]),maxY=Math.max(start[1],end[1]);
  const inside=([x,y]:Point)=>x>=minX&&x<=maxX&&y>=minY&&y<=maxY;
  const crosses=(a:Point,b:Point)=>{
    let low=0,high=1;
    for(const [position,delta,min,max] of [[a[0],b[0]-a[0],minX,maxX],[a[1],b[1]-a[1],minY,maxY]]){
      if(delta===0){if(position!<min!||position!>max!)return false;}
      else{const p=(min!-position!)/delta!,q=(max!-position!)/delta!;low=Math.max(low,Math.min(p,q));high=Math.min(high,Math.max(p,q));if(low>high)return false;}
    }
    return true;
  };
  return points.flatMap((a,index)=>{const b=points[(index+1)%points.length]!;return (end[0]>=start[0]?inside(a)&&inside(b):crosses(a,b))?[index]:[];});
}
