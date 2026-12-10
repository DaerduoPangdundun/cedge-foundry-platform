import type {CadDrawingEntity} from './cadDrawingDocument';
export type CadDrawingEdgeSelectableEntity=Extract<CadDrawingEntity,{kind:'line'|'polyline'|'path'}>;
export type CadDrawingResolvedEdgeSelection={readonly kind:'edge';readonly edgeIndex:number}|{readonly kind:'none'}|{readonly kind:'ambiguous'};
const NONE:CadDrawingResolvedEdgeSelection=Object.freeze({kind:'none'}),AMBIGUOUS:CadDrawingResolvedEdgeSelection=Object.freeze({kind:'ambiguous'});
/** Resolve topology, never a guessed nearest edge. The owner admits geometry;
 * this local read only examines the vertex count and selected vertex indices.
 * A closed two-vertex analytic path has two different edges with the same
 * endpoint pair, so vertex selection alone cannot identify one of its arcs. */
export function cadDrawingResolveSelectedEdge(entity:CadDrawingEdgeSelectableEntity,indices:readonly number[]):CadDrawingResolvedEdgeSelection{
 if(!Array.isArray(indices))return AMBIGUOUS;
 if(indices.length===0)return NONE;
 if(indices.length!==2||!Object.hasOwn(indices,0)||!Object.hasOwn(indices,1)||!indices.every(Number.isInteger)||indices[0]===indices[1])return AMBIGUOUS;
 if(!entity||!['line','polyline','path'].includes(entity.kind))return AMBIGUOUS;
 const line=entity.kind==='line';
 if(!line&&(!Array.isArray(entity.points)||typeof entity.closed!=='boolean'))return AMBIGUOUS;
 const count=line?2:entity.points.length,closed=!line&&entity.closed;
 if(count<2||indices.some(index=>index<0||index>=count||!line&&!Object.hasOwn(entity.points,index)))return AMBIGUOUS;
 const low=Math.min(indices[0]!,indices[1]!),high=Math.max(indices[0]!,indices[1]!);
 const consecutive=high-low===1,seam=closed&&low===0&&high===count-1;
 if(consecutive&&seam||!consecutive&&!seam)return AMBIGUOUS;
 return Object.freeze({kind:'edge',edgeIndex:seam?count-1:low});
}
