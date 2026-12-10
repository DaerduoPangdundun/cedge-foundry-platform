export const holeNoteDecimal=String.raw`(?:\d{1,6}(?:\.\d{1,8})?|\.\d{1,8})`;
export const holeNoteUnitPattern=String.raw`(MM|毫米|IN\.?|INCH(?:ES)?|英寸|")`;

export function readHoleNoteUnit(unit:string|undefined){
  return unit?/^(MM|毫米)$/iu.test(unit)?'mm' as const:'in' as const:null;
}

export function splitCadHoleNote(text:string){
  return text.normalize('NFKC').replace(/\u2044/gu,'/').split(/[\r\n;；]+/u).map(part=>part.trim()).filter(Boolean);
}
