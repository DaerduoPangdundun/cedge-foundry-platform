import type {DrawingDocumentNativeTextPreviewReference} from "#shared/applications";
export type {DrawingDocumentNativeTextPreviewReference} from "#shared/applications";
const sha=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(value);
const id=(value:unknown):value is string=>typeof value==='string'&&value.trim()===value&&value.length>0&&value.length<=200;
const fields=['indexResultId','indexResultSha256','matchResultId','matchResultSha256','focusMatchId',
  'fileId','sourceResourceId','expectedSourceSha256','pageNumber','expectedPageFingerprint'] as const;

/** Opaque iframe input carries sealed references only. Actual results must be reopened by the host. */
export function drawingDocumentNativeTextPreviewReference(value:unknown):DrawingDocumentNativeTextPreviewReference {
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Native text preview requires exact sealed references.');
  const reference=value as Record<string,unknown>;
  if(Object.keys(reference).length!==fields.length||Object.keys(reference).some(key=>!fields.includes(key as typeof fields[number]))
    ||!uuid(reference.indexResultId)||!uuid(reference.matchResultId)||!sha(reference.indexResultSha256)||!sha(reference.matchResultSha256)
    ||!sha(reference.expectedSourceSha256)||!sha(reference.expectedPageFingerprint)||!id(reference.fileId)||!id(reference.sourceResourceId)
    ||!Number.isSafeInteger(reference.pageNumber)||Number(reference.pageNumber)<1||Number(reference.pageNumber)>500
    ||typeof reference.focusMatchId!=='string'||!/^pdf-text-match:[a-f0-9]{64}$/u.test(reference.focusMatchId))
    throw new Error('Native text preview requires an exact source, canonical page, index and sealed match reference.');
  // A fresh primitive-only copy prevents caller mutation while current source/manifest checks await.
  return Object.freeze(Object.fromEntries(fields.map(field=>[field,reference[field]]))) as unknown as DrawingDocumentNativeTextPreviewReference;
}
