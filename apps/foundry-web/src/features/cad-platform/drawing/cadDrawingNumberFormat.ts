/** Display precision only. Geometry and exported numeric data retain their values. */
export function cadDrawingFormatNumber(value:number,locale?:string):string{
 const normalized=Object.is(value,-0)?0:value;
 const options:Intl.NumberFormatOptions={useGrouping:locale!==undefined};
 if(normalized!==0&&Math.abs(normalized)<.0001){
  options.notation='scientific';
  options.maximumSignificantDigits=4;
 }else options.maximumFractionDigits=4;
 return normalized.toLocaleString(locale??'en-US',options);
}
