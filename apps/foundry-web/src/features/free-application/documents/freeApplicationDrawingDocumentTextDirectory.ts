import type {DrawingDocumentIndexManifest} from '#shared/applications';

/** Browser transport/display checks. Current result grants and producer qualification belong to the server. */
export const DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE='sealed_text_directory_v1' as const;
export const DRAWING_DOCUMENT_TEXT_DIRECTORY_SCHEMA='drawing-document-native-text-directory.v1' as const;
export const DRAWING_DOCUMENT_TEXT_DIRECTORY_MATCH_SCHEMA='drawing-document-text-matches.sealed-directory.v1' as const;
export const DRAWING_DOCUMENT_TEXT_DIRECTORY_HOST_LIMITS={bytes:2*1024*1024,records:10_000_000,textCharacters:10_000_000} as const;

export interface DrawingDocumentTextDirectoryHostDescriptor {
 schemaVersion:typeof DRAWING_DOCUMENT_TEXT_DIRECTORY_SCHEMA;
 producerProfile:string;qualificationReceiptSha256:string;
 payload:{kind:'tool_result_artifact';blobRef:string;sha256:string;sizeBytes:number;mediaType:'application/json'};
 recordCount:number;textRecordCount:number;textCharacters:number;lineCount:number;
}
export interface DrawingDocumentTextDirectoryHostEvidence {
 schemaVersion:typeof DRAWING_DOCUMENT_TEXT_DIRECTORY_SCHEMA;sha256:string;producerProfile:string;qualificationReceiptSha256:string;
 verification:'producer-sealed-complete-lines';nonTextIntegrity:'verified-at-index-production';
}
const fail=():never=>{throw new Error('The sealed native text directory or its production-time evidence changed.');};
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const count=(v:unknown,max=10_000_000):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max;
function object(v:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))return fail();
 return v as Record<string,unknown>;
}
function freeze<T>(v:T):T{if(v&&typeof v==='object'&&!Object.isFrozen(v)){Object.values(v).forEach(freeze);Object.freeze(v);}return v;}

/** Call only after the host separately verifies the complete manifest bytes against its authorized result seal. */
export function readDrawingDocumentTextDirectoryDescriptor(value:unknown,summary:Pick<DrawingDocumentIndexManifest['summary'],'complete'|'textComplete'|'recordCount'|'textCount'|'textCharacters'>,
 expectedQualificationReceiptSha256?:string):Readonly<DrawingDocumentTextDirectoryHostDescriptor>{
 const d=object(value,['schemaVersion','producerProfile','qualificationReceiptSha256','payload','recordCount','textRecordCount','textCharacters','lineCount']);
 if(d.schemaVersion!==DRAWING_DOCUMENT_TEXT_DIRECTORY_SCHEMA||typeof d.producerProfile!=='string'||!d.producerProfile.length||d.producerProfile.length>256
  ||!sha(d.qualificationReceiptSha256)||!count(d.recordCount)||!count(d.textRecordCount)||!count(d.textCharacters)||!count(d.lineCount)
  ||summary.complete!==true||summary.textComplete!==true||d.recordCount!==summary.recordCount||d.textRecordCount!==summary.textCount||d.textCharacters!==summary.textCharacters
  ||d.textRecordCount>d.recordCount||d.lineCount>d.textRecordCount||(d.textRecordCount===0)!==(d.lineCount===0)||(d.textRecordCount===0)!==(d.textCharacters===0)
  ||expectedQualificationReceiptSha256!==undefined&&(!sha(expectedQualificationReceiptSha256)||d.qualificationReceiptSha256!==expectedQualificationReceiptSha256))return fail();
 const p=object(d.payload,['kind','blobRef','sha256','sizeBytes','mediaType']);
 if(p.kind!=='tool_result_artifact'||p.mediaType!=='application/json'||!sha(p.sha256)||!count(p.sizeBytes,2*1024*1024)||p.sizeBytes<1||typeof p.blobRef!=='string'||p.blobRef.length>2000)return fail();
 const address=/^(local|s3|oss):\/\/platform-blobs\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/([a-f0-9]{64})$/u.exec(p.blobRef);
 if(!address||address[4]!==p.sha256||[address[2],address[3]].some(part=>part==='.'||part==='..'))return fail();
 return freeze({schemaVersion:DRAWING_DOCUMENT_TEXT_DIRECTORY_SCHEMA,producerProfile:d.producerProfile,qualificationReceiptSha256:d.qualificationReceiptSha256,
  payload:{kind:'tool_result_artifact',blobRef:p.blobRef,sha256:p.sha256,sizeBytes:p.sizeBytes,mediaType:'application/json'},
  recordCount:d.recordCount,textRecordCount:d.textRecordCount,textCharacters:d.textCharacters,lineCount:d.lineCount});
}

/** A descriptive JSON object grants no authority; this links the displayed fast result to its separately sealed manifest. */
export function readDrawingDocumentTextDirectoryEvidence(value:unknown,descriptor:DrawingDocumentTextDirectoryHostDescriptor):Readonly<DrawingDocumentTextDirectoryHostEvidence>{
 const d=object(value,['schemaVersion','sha256','producerProfile','qualificationReceiptSha256','verification','nonTextIntegrity']);
 if(d.schemaVersion!==DRAWING_DOCUMENT_TEXT_DIRECTORY_SCHEMA||d.sha256!==descriptor.payload.sha256||d.producerProfile!==descriptor.producerProfile
  ||d.qualificationReceiptSha256!==descriptor.qualificationReceiptSha256||d.verification!=='producer-sealed-complete-lines'||d.nonTextIntegrity!=='verified-at-index-production')return fail();
 return freeze({schemaVersion:DRAWING_DOCUMENT_TEXT_DIRECTORY_SCHEMA,sha256:descriptor.payload.sha256,producerProfile:descriptor.producerProfile,
  qualificationReceiptSha256:descriptor.qualificationReceiptSha256,verification:'producer-sealed-complete-lines',nonTextIntegrity:'verified-at-index-production'});
}

// Source-profile qualification. Keep this pure section identical in the App and host.
export type PdfNativeTextProfileQualification=Readonly<{
 parserProfile:string;
 extractionReceiptSha256:string;
 directoryProducerProfile:string;
 directoryProducerReceiptSha256:string;
}>;
const NATIVE_TEXT_LEGACY_EXTRACTION_RECEIPTS:Readonly<Record<string,string>>=Object.freeze({
 'pymupdf:1.27.2.3:99bcf560afb564d86b81371e6cc78e5bff28aed50154338083c97f25408ed145':'98718640adbc036a627f7accefff5d0571b324631f651e002ca11fad739cc438',
 'pymupdf:1.27.2.3:d713daafbb43d303e4e488c974a5a7bc1c302e44f483055cceef6fab0ed9cabd':'390bcb65ebb1324e859467089f8ea09c47303e6a589b0244cb8a8cf6837f00f7'
});
const NATIVE_TEXT_PROFILE_QUALIFICATIONS:readonly PdfNativeTextProfileQualification[]=Object.freeze([
 Object.freeze({
  parserProfile:'pymupdf:1.27.2.3:99bcf560afb564d86b81371e6cc78e5bff28aed50154338083c97f25408ed145',
  extractionReceiptSha256:'98718640adbc036a627f7accefff5d0571b324631f651e002ca11fad739cc438',
  directoryProducerProfile:'native-text-directory-producer.v1:complete-line-bookends-exact-footer',
  directoryProducerReceiptSha256:'0facaba2e8a5f64c7753026083d0d3cd5f4e2014b02db278c17a9d439cddd003'
 }),
 Object.freeze({
  parserProfile:'pymupdf:1.27.2.3:f6c4322d484e400fc1a20605f67aaf34f15b5eb34cbc9c9beacc6a6b23125bd2',
  extractionReceiptSha256:'2c91614f6f68f1a10c30b6803457507065f3b3b430fd411dd9548e5635ff4c76',
  directoryProducerProfile:'native-text-directory-producer.v1:complete-line-bookends-exact-footer',
  directoryProducerReceiptSha256:'dc9cca2c312eba72d9d28121af0d0fb05cbf25555ac7402076e8bb4a702f354f'
 }),
 Object.freeze({
  parserProfile:'pymupdf:1.27.2.3:513fdb1fa8c856934c6c215fdf086f3a338d2c4179a20b13725354c632603e62',
  extractionReceiptSha256:'4c518af1e8f9030330a36e789d90336314291844ed39327d4fa6c41179091885',
  directoryProducerProfile:'native-text-directory-producer.v1:complete-line-bookends-exact-footer',
  directoryProducerReceiptSha256:'f9e528ef32772c4a3a367a2960dfb0619a9b1b868b6c1c96010a5f37feeb2e09'
 })
]);
const nativeTextProfileFailure=():never=>{throw new Error('The published native text source-profile qualification is unavailable or changed.');};
/** Internal closure only. Product callers cannot supply a replacement qualification registry. */
function createPdfNativeTextProfileQualificationReader(known:readonly PdfNativeTextProfileQualification[]){
 return (value:unknown):readonly PdfNativeTextProfileQualification[]=>{
  if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length>8||Reflect.ownKeys(value).length!==value.length+1)return nativeTextProfileFailure();
  const profiles=new Set<string>(),result:PdfNativeTextProfileQualification[]=[],keys=['parserProfile','extractionReceiptSha256','directoryProducerProfile','directoryProducerReceiptSha256'] as const;
  for(let i=0;i<value.length;i++){
   const slot=Object.getOwnPropertyDescriptor(value,String(i));if(!slot||!Object.hasOwn(slot,'value')||!slot.enumerable)return nativeTextProfileFailure();
   const item:unknown=slot.value;if(!item||typeof item!=='object'||Array.isArray(item)||(Object.getPrototypeOf(item)!==Object.prototype&&Object.getPrototypeOf(item)!==null)||Reflect.ownKeys(item).length!==keys.length)return nativeTextProfileFailure();
   const fields:Record<string,unknown>={};for(const key of keys){const field=Object.getOwnPropertyDescriptor(item,key);if(!field||!Object.hasOwn(field,'value')||!field.enumerable||typeof field.value!=='string')return nativeTextProfileFailure();fields[key]=field.value;}
   const match=known.find(entry=>keys.every(key=>entry[key]===fields[key]));if(!match||profiles.has(match.parserProfile))return nativeTextProfileFailure();
   profiles.add(match.parserProfile);result.push(Object.freeze({parserProfile:match.parserProfile,extractionReceiptSha256:match.extractionReceiptSha256,directoryProducerProfile:match.directoryProducerProfile,directoryProducerReceiptSha256:match.directoryProducerReceiptSha256}));
  }
  return Object.freeze(result);
 };
}
const readKnownPdfNativeTextProfileQualifications=createPdfNativeTextProfileQualificationReader(NATIVE_TEXT_PROFILE_QUALIFICATIONS);
/** Missing public fields use the caller's legacy path; an explicitly present array must pass this reader. */
export function readPdfNativeTextProfileQualifications(value:unknown):readonly PdfNativeTextProfileQualification[]{return readKnownPdfNativeTextProfileQualifications(value);}
/** Choose by the independently sealed index profile, never by finding a reusable receipt. */
export function resolvePdfNativeTextProfileQualification(parserProfile:string,qualifications:readonly PdfNativeTextProfileQualification[]):PdfNativeTextProfileQualification|undefined{return qualifications.find(entry=>entry.parserProfile===parserProfile);}
/** The d713 no-directory legacy exception has extraction qualification but no producer qualification. */
export function pdfNativeTextExtractionReceipt(parserProfile:string,qualifications?:readonly PdfNativeTextProfileQualification[]):string|undefined{
 if(qualifications===undefined)return Object.hasOwn(NATIVE_TEXT_LEGACY_EXTRACTION_RECEIPTS,parserProfile)?NATIVE_TEXT_LEGACY_EXTRACTION_RECEIPTS[parserProfile]:undefined;
 const entry=resolvePdfNativeTextProfileQualification(parserProfile,qualifications);if(entry)return entry.extractionReceiptSha256;
 return parserProfile==='pymupdf:1.27.2.3:d713daafbb43d303e4e488c974a5a7bc1c302e44f483055cceef6fab0ed9cabd'?NATIVE_TEXT_LEGACY_EXTRACTION_RECEIPTS[parserProfile]:undefined;
}
