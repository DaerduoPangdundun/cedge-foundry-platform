import {readDuctHandle,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";

export type PipePoint=[number,number,number];
export type PipePort={point:PipePoint;handle:string};
type Row=Record<string,string>;
export const pipeDistance=(a:PipePoint,b:PipePoint)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
export const finitePipePoint=(p:unknown):p is PipePoint=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);
const model=(r:Row)=>r.containerName==="Model"&&r.containerType==="layout";

export function visiblePipeMeasure(row:Row,byEntity:ReturnType<typeof uniqueDuctSourceRows>,sha:string){
  const evidence=byEntity.get(row.entityId!);
  if(!evidence||!model(row)||!model(evidence)||!row.ownerHandle||!row.handle||readDuctHandle(row.handle)===undefined||
    evidence.handle!==row.handle||evidence.layer!==row.layer||evidence.entityType!==row.entityType||
    evidence.quantityScope!=="placed_entity"||evidence.quantityKind!=="length"||evidence.normalizedUnit!=="m")return;
  const source=nativePrimitiveVisibility(evidence,sha);
  const value=source?.sourceVisible?.normalizedValue;
  if(source?.status==="source_visible"&&source.visibleSourcePrimitiveContributions==="1"&&value&&Number(value)>0)return value;
}

/** Restrict endpoint searches by X before testing the complete 3D locations. */
export function pipePortIndex(ports:PipePort[]){
  const sorted=[...ports].sort((a,b)=>a.point[0]-b.point[0]);
  return (center:PipePoint,radius:number)=>{
    let from=0,to=sorted.length;
    while(from<to){const mid=Math.floor((from+to)/2);if(sorted[mid]!.point[0]<center[0]-radius)from=mid+1;else to=mid;}
    const candidates:PipePort[]=[];
    for(let i=from;i<sorted.length&&sorted[i]!.point[0]<=center[0]+radius;i++){
      const port=sorted[i]!;
      if(Math.abs(port.point[1]-center[1])<=radius&&Math.abs(port.point[2]-center[2])<=radius)candidates.push(port);
    }
    return candidates;
  };
}
