import {cadDraftParseModalValue} from './cadDraftModalInput';
import {cadDraftTransformMatrix,type CadDraftTransformMode,type CadDraftTransformMotion} from './cadDraftTransform';

/** Display the same world operation used by the preview, including axis and snap. */
export function cadDraftTransformReadout(mode:CadDraftTransformMode,text:string,motion:CadDraftTransformMotion,locale:string,allowSignedScale=false):string {
 const zh=locale.startsWith('zh'),hk=locale==='zh-HK';
 const name=mode==='translate'?(hk?'移動':zh?'移动':'Move'):mode==='rotate'?(hk?'旋轉':zh?'旋转':'Rotate'):(hk?'縮放':zh?'缩放':'Scale');
 const axis=mode==='rotate'?'Z':motion.axis?.toUpperCase()??'XY';
 const parsed=cadDraftParseModalValue(text,mode==='translate'?'length':mode==='rotate'?'angle':'scale',allowSignedScale);
 const confirm=hk?'Enter 確認 / Esc 取消':zh?'Enter 确认 / Esc 取消':'Enter confirms / Esc cancels';
 const number=(value:number)=>Number((Math.abs(value)<1e-12?0:value).toPrecision(8)).toString();
 if(parsed.kind==='invalid'||parsed.kind==='incomplete')return `${name} ${axis} · ${text} · ${hk?'輸入未生效':zh?'输入未生效':'Input not applied'} · ${confirm}`;
 const numeric=parsed.kind==='valid'?parsed.value:undefined;
 try {
  const operation=cadDraftTransformMatrix(mode,{...motion,numeric},allowSignedScale);
  let value:string;
  if(mode==='translate') {
   const x=operation.elements[12]!,y=operation.elements[13]!;
   value=motion.axis?`${number(motion.axis==='x'?x:y)} m`:`X ${number(x)} m, Y ${number(y)} m`;
  } else if(mode==='rotate') {
   // Canvas integrates rotation so multiple revolutions remain visible.
   let degrees=numeric??motion.mouseValue;
   if(degrees===undefined)degrees=Math.atan2(operation.elements[1]!,operation.elements[0]!)*180/Math.PI;
   else if(motion.snap&&numeric===undefined)degrees=Math.round(degrees/15)*15;
   value=`${number(degrees)} °`;
  } else value=`${number(operation.elements[motion.axis==='y'?5:0]!)} ×`;
  return `${name} ${axis} · ${text.trim()?`${text.trim()} = `:''}${value} · ${confirm}`;
 } catch {
  return `${name} ${axis} · ${text} · ${hk?'數值無效':zh?'数值无效':'Invalid value'} · ${confirm}`;
 }
}
