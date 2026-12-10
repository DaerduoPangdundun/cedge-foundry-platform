import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadDraftQuantities} from '../modeling/cadDraftQuantities';
import {cadSketchWallOpeningsValid} from '../modeling/cadSketchGeometry';

type BatchComponent=Exclude<CadModelComponent,{kind:'primitive'}>;
type Field='base'|'height'|'thickness';
export function cadDraftBatchComponents(components:readonly CadModelComponent[],ids:readonly string[]):BatchComponent[]|null{
 const selected=new Set(ids),items=components.filter(component=>selected.has(component.id));
 if(selected.size<2||items.length!==selected.size||items.some(component=>component.kind==='primitive'||component.kind!==items[0]!.kind||!cadDraftQuantities(component).ok))return null;
 return items as BatchComponent[];
}
export function cadDraftBatchUpdate(components:readonly BatchComponent[],field:Field,value:number):BatchComponent[]|null{
 if(!Number.isFinite(value)||value < (field==='base'?-100000:.001)||value>100000||field==='thickness'&&components.some(component=>component.kind!=='wall'))return null;
 const updates=components.map(component=>({...component,[field]:value}));
 if(updates.some(component=>component.kind==='wall'&&!cadSketchWallOpeningsValid(component)))return null;
 return updates;
}

