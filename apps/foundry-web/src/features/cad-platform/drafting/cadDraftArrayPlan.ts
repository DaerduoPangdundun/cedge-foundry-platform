import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadPrepareDuplicatePlan,cadTranslateDuplicatePlan} from '../modeling/cadDuplicatePlan';
import {cadDraftPath,cadDraftValidate} from './cadDraftGeometry';
export type CadDraftArrayPlan={sourceIds:string[];copies:CadModelComponent[];names:Record<string,string>};
/** Count includes the original group. Each group uses a world XY displacement. */
export function cadDraftArrayPlan(document:{components:readonly CadModelComponent[];names:Readonly<Record<string,string>>},ids:readonly string[],count:number,step:readonly[number,number]):CadDraftArrayPlan|null{
 if(!Number.isInteger(count)||count<2||count>100||step.length!==2||!step.every(Number.isFinite)||step.every(value=>value===0)||!ids.length||document.components.length+ids.length*(count-1)>100)return null;
 const selected=document.components.filter(component=>ids.includes(component.id));
 if(selected.length!==ids.length||selected.some(component=>cadDraftValidate(component)))return null;
 let scene=[...document.components],names={...document.names};const copies:CadModelComponent[]=[],sourceIds:string[]=[];
 for(let index=1;index<count;index++){
  const plan=cadPrepareDuplicatePlan({components:scene,names},ids);if(!plan)return null;
  const translated=cadTranslateDuplicatePlan(plan,[step[0]*index,step[1]*index]);if(!translated)return null;
  for(const copy of translated){const path=cadDraftPath(copy);if(cadDraftValidate(copy)||!path||path.footprint.some(point=>point.some(value=>!Number.isFinite(value)||Math.abs(value)>100000)))return null;}
  copies.push(...translated);sourceIds.push(...plan.sourceIds);scene=[...scene,...translated];names=plan.names;
 }
 return {sourceIds,copies,names};
}
