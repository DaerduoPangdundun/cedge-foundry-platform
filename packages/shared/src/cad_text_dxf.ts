import {cadDxfAffineCandidate} from './cad_dxf_affine.js';
type CadDxfTextPoint = [number, number];
export type CadDxfTextGeometry = {
  text: string;
  anchor: CadDxfTextPoint;
  height: number;
  xAxis: CadDxfTextPoint;
  yAxis: CadDxfTextPoint;
  widthFactor?: number;
  horizontalAlign?: 0|1|2|4;
  verticalAlign?: 0|1|2|3;
  referenceWidth?: number;
  attachmentPoint?: 1|2|3|4|5|6|7|8|9;
};

export const CAD_DXF_TEXT_LENGTH_LIMIT = 4096;

/** Source projection uses the same content and affine-frame validation before
 * choosing a local origin. Workspace bounds are checked by entity admission. */
export function cadValidateDxfTextGeometry(value: unknown): CadDxfTextGeometry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid drawing text geometry');
  const record = value as Record<string, unknown>;
  if (typeof record.text !== 'string' || !record.text.trim() || record.text.length > CAD_DXF_TEXT_LENGTH_LIMIT
    || /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/u.test(record.text) || /\r(?!\n)/u.test(record.text)) throw Error('Invalid drawing text content');
  for (const character of record.text) {
    const code = character.codePointAt(0)!;
    if (code >= 0xd800 && code <= 0xdfff) throw Error('Drawing text requires valid Unicode scalar values');
  }
  const vector = (input: unknown): CadDxfTextPoint => {
    if (!Array.isArray(input) || input.length !== 2 || ![0, 1].every(index => Object.hasOwn(input, index))
      || !input.every(value => typeof value === 'number' && Number.isFinite(value))) throw Error('Invalid drawing text position or basis');
    const x = input[0] as number, y = input[1] as number;
    return [x === 0 ? 0 : x, y === 0 ? 0 : y];
  };
  const text = record.text.replace(/\r\n/gu, '\n'), anchor = vector(record.anchor), height = record.height;
  if (typeof height !== 'number' || !Number.isFinite(height) || height <= 0) throw Error('Invalid drawing text height');
  const hasXAxis = Object.hasOwn(record, 'xAxis'), hasYAxis = Object.hasOwn(record, 'yAxis');
  if (hasXAxis !== hasYAxis) throw Error('Drawing text requires both basis vectors');
  const xAxis = hasXAxis ? vector(record.xAxis) : [1, 0] as CadDxfTextPoint;
  const yAxis = hasYAxis ? vector(record.yAxis) : [0, 1] as CadDxfTextPoint;
  const determinant = xAxis[0] * yAxis[1] - xAxis[1] * yAxis[0];
  if (!Number.isFinite(determinant) || determinant === 0) throw Error('Drawing text basis must be finite and independent');
  const widthFactor = record.widthFactor, referenceWidth = record.referenceWidth;
  if (widthFactor !== undefined && (typeof widthFactor !== 'number' || !Number.isFinite(widthFactor) || widthFactor <= 0)) throw Error('Invalid drawing text width factor');
  if (referenceWidth !== undefined && (typeof referenceWidth !== 'number' || !Number.isFinite(referenceWidth) || referenceWidth < 0)) throw Error('Invalid drawing text reference width');
  const horizontalAlign = record.horizontalAlign, verticalAlign = record.verticalAlign;
  let attachmentPoint = record.attachmentPoint;
  if (horizontalAlign !== undefined && (!Number.isInteger(horizontalAlign) || ![0, 1, 2, 4].includes(Number(horizontalAlign)))) throw Error('Drawing text fit and aligned modes require a second alignment endpoint');
  if (verticalAlign !== undefined && (!Number.isInteger(verticalAlign) || Number(verticalAlign) < 0 || Number(verticalAlign) > 3)) throw Error('Invalid drawing text vertical alignment');
  if (attachmentPoint !== undefined && (!Number.isInteger(attachmentPoint) || Number(attachmentPoint) < 1 || Number(attachmentPoint) > 9)) throw Error('Invalid drawing text attachment point');
  if (attachmentPoint === undefined && Number(referenceWidth) > 0) {
    const column = horizontalAlign === 2 ? 2 : horizontalAlign === 1 || horizontalAlign === 4 ? 1 : 0;
    const row = verticalAlign === 1 ? 2 : verticalAlign === 2 ? 1 : 0;
    attachmentPoint = 1 + column + 3 * row;
  }
  return {
    text, anchor, height, xAxis, yAxis,
    ...(widthFactor !== undefined ? {widthFactor: widthFactor as number} : {}),
    ...(referenceWidth !== undefined ? {referenceWidth: referenceWidth as number} : {}),
    ...(horizontalAlign !== undefined ? {horizontalAlign: horizontalAlign as 0|1|2|4} : {}),
    ...(verticalAlign !== undefined ? {verticalAlign: verticalAlign as 0|1|2|3} : {}),
    ...(attachmentPoint !== undefined ? {attachmentPoint: attachmentPoint as 1|2|3|4|5|6|7|8|9} : {})
  };
}


// Reorder positive products only when the ordinary evaluation overflows or
// underflows, so a representable result survives extreme affine basis scales.
function positiveProductRatio(a:number,b:number,divisor:number):number {
  const ordinary=a*(b/divisor);
  if(Number.isFinite(ordinary)&&ordinary>0)return ordinary;
  const dividedFirst=(a/divisor)*b;
  if(Number.isFinite(dividedFirst)&&dividedFirst>0)return dividedFirst;
  return(a*b)/divisor;
}

/** Perpendicular height distinguishes glyph height from a sheared Y-axis
 * length. Both helpers retain height as local metres in the persisted entity. */
export function cadDxfTextWorldHeight(entity:CadDxfTextGeometry):number {
  const determinant=entity.xAxis[0]*entity.yAxis[1]-entity.xAxis[1]*entity.yAxis[0];
  return positiveProductRatio(entity.height,Math.abs(determinant),Math.hypot(...entity.xAxis));
}

export function cadDxfTextLocalHeight(entity:CadDxfTextGeometry,worldHeight:number):number {
  if(!Number.isFinite(worldHeight)||worldHeight<=0)throw Error('Text height must be finite and positive');
  const determinant=entity.xAxis[0]*entity.yAxis[1]-entity.xAxis[1]*entity.yAxis[0];
  const height=positiveProductRatio(worldHeight,Math.hypot(...entity.xAxis),Math.abs(determinant));
  if(!Number.isFinite(height)||height<=0)throw Error('Text height cannot be represented in the current basis');
  return height;
}

const coordinateBits=new DataView(new ArrayBuffer(8));
function cadDxfTextCoordinateUlp(value:number):number{const a=Math.abs(value);if(!Number.isFinite(a))return Infinity;coordinateBits.setFloat64(0,a,false);const exponent=(coordinateBits.getUint32(0,false)>>>20)&2047;return exponent===0?Number.MIN_VALUE:2**(exponent-1075);}

export type CadDxfTextFrame={height:number;scaleX:number;scaleY:number;outerDegrees:number;innerDegrees:number;referenceWidth:number};
function product(a:number,b:number,c:number):number {
 const ordinary=a*b*c;
 if(Number.isFinite(ordinary)&&(ordinary!==0||a===0))return ordinary;
 for(const value of [a*c*b,b*c*a])if(Number.isFinite(value)&&(value!==0||a===0))return value;
 return ordinary;
}

/** A text-local SVD placement preserves shear and reflection through two
 * ordinary INSERTs. Keeping the original local height is the first choice;
 * equivalent height/basis scalings avoid an overflowing intermediate frame. */
export function cadDxfTextFrame(entity:CadDxfTextGeometry):CadDxfTextFrame {
 const widthFactor=entity.widthFactor??1;
 const physical=[product(entity.xAxis[0],entity.height,widthFactor),product(entity.xAxis[1],entity.height,widthFactor),entity.yAxis[0]*entity.height,entity.yAxis[1]*entity.height];
 const physicalMaximum=Math.max(...physical.map(Math.abs));
 const candidates=[entity.height,1,physicalMaximum];
 for(const height of candidates){
  if(!Number.isFinite(height)||height<=0)continue;
  const matrix=height===entity.height?[entity.xAxis[0]*widthFactor,entity.xAxis[1]*widthFactor,...entity.yAxis]:physical.map(value=>value/height);
  if(matrix.some(value=>!Number.isFinite(value)))continue;
  const maximum=Math.max(...matrix.map(Math.abs));if(maximum===0||!Number.isFinite(maximum))continue;
  const sourceSign=Math.sign(entity.xAxis[0]*entity.yAxis[1]-entity.xAxis[1]*entity.yAxis[0]);
  const placement=cadDxfAffineCandidate(matrix,cadDxfTextWorldHeight(entity)/height,sourceSign);
  if(!placement)continue;
  const {scaleX,scaleY,outerDegrees,innerDegrees,rebuilt}=placement;
  const referenceWidth=(entity.referenceWidth??0)===0?0:entity.referenceWidth!/widthFactor*(height/entity.height);
  if(!Number.isFinite(referenceWidth)||referenceWidth<0)continue;
  const rebuiltDeterminant=rebuilt[0]!*rebuilt[3]!-rebuilt[1]!*rebuilt[2]!;
  if(!Number.isFinite(rebuiltDeterminant)||Math.sign(rebuiltDeterminant)!==sourceSign)continue;
  const originalHeight=cadDxfTextWorldHeight(entity);
  const rebuiltHeight=cadDxfTextWorldHeight({...entity,height,widthFactor:1,xAxis:[rebuilt[0]!,rebuilt[1]!],yAxis:[rebuilt[2]!,rebuilt[3]!]});
  if(!Number.isFinite(rebuiltHeight)||rebuiltHeight<=0||Math.abs(originalHeight-rebuiltHeight)>64*(cadDxfTextCoordinateUlp(originalHeight)+cadDxfTextCoordinateUlp(rebuiltHeight)))continue;
  return {height,scaleX,scaleY,outerDegrees,innerDegrees,referenceWidth};
 }
 throw Error('Drawing text affine placement cannot be represented reliably in DXF');
}

// Plain text is never allowed to create group-code lines or active formatting.
export function cadDxfLiteralText(value:string,multiline:boolean) {
  let output="";
  for(const character of value.replace(/\r\n/gu,"\n")) {
    if(character==="\n")output+="\\P";
    else if(character==="\\")output+=multiline?"\\\\":"\\U+005C";
    else if(character==="%")output+="\\U+0025";
    else if(multiline&&(character==="{"||character==="}"))output+="\\"+character;
    else output+=character;
  }
  return output;
}

