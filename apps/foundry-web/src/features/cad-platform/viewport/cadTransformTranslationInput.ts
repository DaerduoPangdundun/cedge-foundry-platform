import {cadCreateTransformNumericInput,cadEditTransformNumericInput,cadReadTransformNumericInput,type CadTransformNumericInput} from './cadTransformNumericInput';
import type {CadTransformAxis,CadTransformConstraint} from '../modeling/cadObjectTransform';
export interface CadTransformTranslationInput {
 readonly components:readonly [CadTransformNumericInput,CadTransformNumericInput,CadTransformNumericInput];
 readonly active:number;
}
export const cadCreateTransformTranslationInput=():CadTransformTranslationInput=>({components:[cadCreateTransformNumericInput(),cadCreateTransformNumericInput(),cadCreateTransformNumericInput()],active:0});
export function cadTranslationInputAxes(constraint:CadTransformConstraint):readonly CadTransformAxis[]{
 const axes=['x','y','z'] as const;
 return !constraint?axes:constraint.plane?axes.filter(axis=>axis!==constraint.axis):[constraint.axis];
}
export function cadEditTransformTranslationInput(state:CadTransformTranslationInput,key:string,constraint:CadTransformConstraint,repeat=false,backward=false):CadTransformTranslationInput{
 const count=cadTranslationInputAxes(constraint).length,index=state.active%count;
 if(key==='Tab')return repeat?state:{...state,active:(index+(backward?count-1:1))%count};
 const next=cadEditTransformNumericInput(state.components[index]!,key,repeat);
 if(next===state.components[index])return state;
 const components=[...state.components] as [CadTransformNumericInput,CadTransformNumericInput,CadTransformNumericInput];components[index]=next;
 return {components,active:index};
}
export function cadReadTransformTranslationInput(state:CadTransformTranslationInput,constraint:CadTransformConstraint){
 const axes=cadTranslationInputAxes(constraint),inputs=axes.map((axis,index)=>({axis,...cadReadTransformNumericInput(state.components[index]!)}));
 const active=inputs.some(input=>input.display!=='');
 const values:[number,number,number]=[0,0,0];
 inputs.forEach(input=>{values['xyz'.indexOf(input.axis)]=input.value??0;});
 const translationInput=inputs.map((input,index)=>({axis:input.axis,display:input.display,active:index===state.active%axes.length}));
 return {active,valid:inputs.every(input=>input.valid),values,translationInput,display:active?translationInput.map(input=>`${input.axis.toUpperCase()}:${input.active?'[':''}${input.display}${input.active?']':''}`).join(' / '):''};
}
