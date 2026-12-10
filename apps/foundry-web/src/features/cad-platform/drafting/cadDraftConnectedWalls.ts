import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadTransformMatrix} from '../modeling/cadObjectTransform';
import {cadSketchValidation,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
// Same metre tolerance as the authored wall-loop and wall-network eligibility.
const tolerance=1e-8;
export function cadDraftWallEndpoints(component:CadModelComponent){
 if(component.kind!=='wall'||cadDraftValidate(component))return;
 const matrix=cadTransformMatrix(component.transform).elements,path=cadDraftPath(component);
 if(!path||path.outline.length!==2||path.footprint.length!==4||cadSketchValidation(path.outline,false)||cadSketchValidation(path.footprint))return;
 const z=(point:CadSketchPoint)=>matrix[2]!*point[0]+matrix[6]!*point[1]+matrix[10]!*component.base+matrix[14]!;
 const elevation=z(component.start);
 if(matrix[10]!<=0||!Number.isFinite(elevation)||Math.abs(z(component.end)-elevation)>tolerance)return;
 return {id:component.id,points:path.outline,elevation};
}
/** Geometric selection only. Endpoint coincidence is not proof of a room or construction connectivity.
 * Call with the visible scene; preserved non-wall seeds stay selected. */
export function cadDraftConnectedWalls(components:readonly CadModelComponent[],selectedIds:readonly string[]):string[]|undefined{
 if(components.length>100||new Set(components.map(item=>item.id)).size!==components.length)return;
 const records=components.map(cadDraftWallEndpoints),seeds=records.flatMap((item,index)=>item&&selectedIds.includes(item.id)?[index]:[]);
 if(!seeds.length)return;
 const selected=new Set(selectedIds),touching=records.map(a=>records.map(b=>!!a&&!!b&&a.points.some(p=>b.points.some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<=tolerance))));
 for(const seed of seeds){
  const elevation=records[seed]!.elevation,visited=new Set([seed]),queue=[seed];
  while(queue.length){const current=queue.pop()!;selected.add(records[current]!.id);
   for(let next=0;next<records.length;next++)if(!visited.has(next)&&records[next]&&Math.abs(records[next]!.elevation-elevation)<=tolerance&&touching[current]![next]){visited.add(next);queue.push(next);}
  }
 }
 return components.filter(item=>selected.has(item.id)).map(item=>item.id);
}
export function cadDraftConnectedWallsCopy(locale:string){return locale==='zh-HK'?{
 title:'選取端點相連牆線',hint:'從所選牆擴選同一世界標高、端點相接的可見牆線（容差 1e-8 m）。交叉線與未閉合間隙不會自動接通；淨區域另行檢查。'
}:locale.startsWith('zh')?{
 title:'选中端点相连墙线',hint:'从所选墙扩选同一世界标高、端点相接的可见墙线（容差 1e-8 m）。交叉线与未闭合间隙不会自动接通；净区域另行检查。'
}:{title:'Select connected wall endpoints',hint:'Extend selected walls through visible shared endpoints at the same world elevation (1e-8 m tolerance). Crossings and gaps are not joined; clear regions are checked separately.'};}
