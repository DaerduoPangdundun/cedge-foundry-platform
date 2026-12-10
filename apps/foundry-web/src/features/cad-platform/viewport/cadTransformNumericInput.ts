import {cadTransformNumber} from '../modeling/cadObjectTransform';
/** Simple modal numeric input only. No expressions, dimensions or authoring writes. */
export interface CadTransformNumericInput {readonly text:string;readonly inverse:boolean}
export const cadCreateTransformNumericInput=():CadTransformNumericInput=>({text:'',inverse:false});
export function cadEditTransformNumericInput(state:CadTransformNumericInput,key:string,repeat=false):CadTransformNumericInput{
 if(key==='-'||key==='/'){
  if(repeat)return state;
  if(key==='/')return {...state,inverse:!state.inverse};
  return {...state,text:state.text.startsWith('-')?state.text.slice(1):'-'+state.text};
 }
 if(key==='Backspace')return state.text===''?{text:'',inverse:false}:{...state,text:state.text.slice(0,-1)};
 if(/^[0-9.]$/.test(key))return {...state,text:state.text+key};
 return state;
}
export function cadReadTransformNumericInput(state:CadTransformNumericInput):{display:string;value:number|undefined;valid:boolean}{
 const active=state.text!==''||state.inverse,parsed=cadTransformNumber(state.text);
 const value=parsed===undefined?undefined:state.inverse?1/parsed:parsed;
 return {display:state.inverse?`1 / (${state.text})`:state.text,value:Number.isFinite(value)?value:undefined,valid:!active||value!==undefined&&Number.isFinite(value)};
}
