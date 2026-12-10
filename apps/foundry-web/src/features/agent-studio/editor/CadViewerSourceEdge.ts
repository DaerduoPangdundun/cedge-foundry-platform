import {isCadWallEdgeRanges,type CadWallEdgeRange,type CadWallSourceSegmentEndpoints} from '#shared/agents';
import type {DrawItem} from './CadViewerScene';

/** Confirm a source-bound edge against the viewport's actual straight segments.
 * Sampled curved segments elsewhere in the polyline may shift its display index. */
export function cadViewerSourceEdge(items:readonly DrawItem[],hidden:ReadonlySet<number>,handle:string,edge:CadWallSourceSegmentEndpoints){
  const matched=items.filter(item=>item.entity[0].toUpperCase()===handle.toUpperCase()&&!item.ancestorHandles.length);
  if(matched.length!==1||hidden.has(matched[0]!.entity[2]))return;
  const {entity,matrix}=matched[0]!;
  const [kind,xy,closed]=entity[4];
  const coordinates=kind==='L'?entity[4].slice(1,5):kind==='P'&&Array.isArray(xy)?xy:[];
  if(coordinates.length<4)return;
  const [a,b]=edge;
  if(a[0]===b[0]&&a[1]===b[1])return;
  const tolerance=64*Number.EPSILON*Math.max(1,...a.map(Math.abs),...b.map(Math.abs));
  const match=(offset:number,point:readonly [number,number])=>{
    const x=Number(coordinates[offset]),y=Number(coordinates[offset+1]);
    return Math.abs(matrix[0]*x+matrix[2]*y+matrix[4]-point[0])<=tolerance&&
      Math.abs(matrix[1]*x+matrix[3]*y+matrix[5]-point[1])<=tolerance;
  };
  for(let offset=0;offset<coordinates.length;offset+=2){
    const next=offset+2<coordinates.length?offset+2:kind==='P'&&closed===true?0:-1;
    if(next<0)break;
    if(match(offset,a)&&match(next,b)||match(offset,b)&&match(next,a))return edge;
  }
}

export function cadViewerSourceEdgeHighlights(edge:CadWallSourceSegmentEndpoints,ranges:readonly CadWallEdgeRange[]|undefined):readonly CadWallSourceSegmentEndpoints[]{
  if(!isCadWallEdgeRanges(ranges))return [edge];
  const [a,b]=edge;
  const at=(ratio:number)=>[a[0]+(b[0]-a[0])*ratio,a[1]+(b[1]-a[1])*ratio] as const;
  return ranges.map(([start,end])=>[at(start),at(end)]);
}
