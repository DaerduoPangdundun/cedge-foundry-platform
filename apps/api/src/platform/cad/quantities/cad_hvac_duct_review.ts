import type {CadHvacTakeoff} from "./cad_hvac_takeoff.js";

export const cadDuctSupplementKinds=["elbow","reducing_tee","unlabeled_straight"] as const;
export type CadDuctSupplementKind=typeof cadDuctSupplementKinds[number];
const close=(a:number,b:number)=>Math.abs(a-b)<1e-6;
const rounded=(value:number)=>Number(value.toFixed(9));

/** A reconciliation of verified drawing pieces, independent of any model output. */
export function reviewCadDuctSupplement(takeoff:CadHvacTakeoff){
  const {ductSurface,ductFittings}=takeoff;
  if(!ductSurface)return;
  const firstPassUnmatchedMeters=Number(ductSurface.unmatchedCenterlineLengthMeters);
  const pieces=ductFittings?.pieces??[],allHandles=[...ductSurface.segments.map(row=>row.centerlineHandle),
    ...pieces.flatMap(piece=>piece.centerlineHandles)];
  const confirmedMeters=ductFittings?.lengthMeters??0,confirmedSurfaceSquareMeters=ductFittings?.areaSquareMeters??0;
  const unresolvedMeters=ductFittings?.unmatchedCenterlineLengthMeters??firstPassUnmatchedMeters;
  if(new Set(allHandles.map(handle=>handle.toUpperCase())).size!==allHandles.length||
      !close(firstPassUnmatchedMeters,confirmedMeters+unresolvedMeters)||
      !close(confirmedMeters,pieces.reduce((total,row)=>total+row.lengthMeters,0))||
      !close(confirmedSurfaceSquareMeters,pieces.reduce((total,row)=>total+row.areaSquareMeters,0)))
    throw Error("CAD duct supplement does not reconcile to independent drawing pieces");
  const groups=cadDuctSupplementKinds.map(kind=>{
    const selected=pieces.filter(piece=>piece.kind===kind);
    return {kind,pieces:selected.length,centerlineMeters:rounded(selected.reduce((total,piece)=>total+piece.lengthMeters,0)),
      surfaceSquareMeters:rounded(selected.reduce((total,piece)=>total+piece.areaSquareMeters,0))};
  });
  return {firstPassUnmatchedMeters,confirmedMeters,confirmedSurfaceSquareMeters,unresolvedMeters,
    pieceCount:pieces.length,checkedCenterlineCount:allHandles.length,groups};
}
