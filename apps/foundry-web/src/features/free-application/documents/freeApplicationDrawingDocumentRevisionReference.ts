export interface DrawingDocumentNativeRevisionPreviewReference {
 comparisonResultId:string;comparisonResultSha256:string;focusRowId:string;side:'primary'|'secondary';
}
/** Only sealed locators cross the iframe boundary; source bounds come from a freshly authorized result. */
export function drawingDocumentNativeRevisionPreviewReference(value:unknown):DrawingDocumentNativeRevisionPreviewReference{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Native revision preview requires sealed references.');
 const r=value as Record<string,unknown>,keys=['comparisonResultId','comparisonResultSha256','focusRowId','side'];
 if(Object.keys(r).length!==keys.length||Object.keys(r).some(k=>!keys.includes(k))
  ||typeof r.comparisonResultId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(r.comparisonResultId)
  ||typeof r.comparisonResultSha256!=='string'||!/^[a-f0-9]{64}$/u.test(r.comparisonResultSha256)
  ||typeof r.focusRowId!=='string'||!/^pdf-revision:[a-f0-9]{64}$/u.test(r.focusRowId)||!['primary','secondary'].includes(String(r.side)))
  throw Error('Native revision preview requires an exact comparison, row and source-side reference.');
 return Object.freeze(Object.fromEntries(keys.map(k=>[k,r[k]]))) as unknown as DrawingDocumentNativeRevisionPreviewReference;
}
