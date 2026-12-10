import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import type {CadWallEdgeRange,CadWallSourceSegmentEndpoints} from '#shared/agents';
import type {CadAreaBoundaryPresentation} from '../../../shared/cad-preview/contracts';

export type CadLocateSourceEntity = (file:CadProjectDrawing,handle:string,memberHandle?:string,
  keepQuantityReview?:boolean,contextHandles?:readonly string[],edge?:CadWallSourceSegmentEndpoints,edgeRanges?:readonly CadWallEdgeRange[],areaBoundary?:CadAreaBoundaryPresentation,areaScope?:AbortSignal)=>void;

export const cadSourceFocusHandle=/^[A-F0-9]{1,16}$/iu;
export const cadSourceFocusMaxHandles=16;

export function cadSourceFocusLabel(handle:string,contextHandles:readonly string[]=[]){
  return [handle,...contextHandles].map(value=>value.toUpperCase()).join(' · ');
}
