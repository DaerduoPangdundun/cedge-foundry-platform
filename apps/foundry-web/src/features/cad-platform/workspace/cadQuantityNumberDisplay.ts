import {cadDrawingFormatNumber} from '../drawing/cadDrawingNumberFormat';

const measurementFields=new Set(['sourceValue','normalizedValue','annotatedValue','measuredValue','differenceRaw','deviationPct']);
export function cadQuantityNumericField(field:string){return measurementFields.has(field);}

/** Readable cell text only. Original strings remain in row data, titles and exports. */
export function cadQuantityNumberDisplay(field:string,value:string|undefined):string {
  if(value===undefined)return '';
  if(!cadQuantityNumericField(field)||value.length>256||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(value))return value;
  const numeric=Number(value),mantissa=value.split(/[eE]/)[0]!;
  if(!Number.isFinite(numeric)||numeric===0&&/[1-9]/.test(mantissa))return value;
  // Preserve large exact integer/decimal strings instead of coercing them into a rounded integer.
  if(Math.abs(numeric)>=1e12)return value;
  return cadDrawingFormatNumber(numeric);
}
