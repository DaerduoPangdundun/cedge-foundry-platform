import {CadModelInputBudgetError} from './cadModelingMcp';

const record=(value:unknown):Record<string,unknown>|undefined=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:undefined;

export function cadModelingFailureText(cause:unknown,locale:string,kind:'wall'|'profile_extrusion'|'circle_extrusion'='wall'){
 if(cause instanceof CadModelInputBudgetError&&locale.startsWith('zh'))
  return `模型参数超过 ${cause.limitBytes/1024} KB，请减少构件数量或简化轮廓。`;
 const error=record(cause),details=record(error?.details),content=record(details?.structuredContent),result=record(content?.result);
 if(error?.kind==='tool'&&details?.isError===true&&content?.ok===false&&result?.ok===false&&
  record(result.operation)?.apiName==='platform.cad.modeling.from-source.v1'&&record(result.error)?.code==='cad_model_source_unsupported'){
  if(kind==='circle_extrusion')return locale.startsWith('zh')?'请选择模型空间中的原始水平圆形，并确认单位与拉伸高度。':'Select original horizontal model-space CIRCLE entities and confirm source units and extrusion height.';
  if(kind==='profile_extrusion')return locale.startsWith('zh')
    ?'所选轮廓不支持原图建模。请选择水平、闭合、无圆弧及线宽、具有 3 至 256 个顶点的原始 LWPOLYLINE；不要自动闭合或投影倾斜轮廓。'
    :'Select original closed horizontal zero-width straight-edged LWPOLYLINE boundaries with 3 to 256 vertices.';
  return locale==='zh-HK'
   ?'所選原圖對象無法生成豎直牆。請選擇模型空間的原始 LINE 直線，並確認兩端標高相同；兩端標高不同的空間斜線不能直接作為此類牆軸線。'
   :locale.startsWith('zh')
    ?'所选原图对象无法生成竖直墙。请选择模型空间的原始 LINE 直线，并确认两端标高相同；两端标高不同的空间斜线不能直接作为此类墙轴线。'
    :'Selected source geometry cannot define a vertical wall. Select original model-space LINE axes with equal endpoint elevations.';
 }
 return cause instanceof Error?cause.message:String(cause);
}
