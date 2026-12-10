/** Literal drawing identifiers only. This is not a fuzzy file-name search. */
export function isCadDrawingNumber(value:unknown):value is string {
  return typeof value==="string"&&/^[A-Z]{1,4}\d{1,4}[-.]\d{1,4}[A-Z]?$/iu.test(value);
}

export function matchesCadDrawingNumber(fileName:unknown,drawingNumber:unknown):boolean {
  if(typeof fileName!=="string"||!isCadDrawingNumber(drawingNumber))return false;
  const escaped=drawingNumber.replace(/[.*+?^${}()|[\]\\]/gu,"\\$&");
  return new RegExp(`(?:^|[ _.-])${escaped}$`,"iu").test(fileName.replace(/\.(?:dwg|dxf)$/iu,""));
}
