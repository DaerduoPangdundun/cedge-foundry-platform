import {createHash} from "node:crypto";
import {z} from "zod";
import type {DrawingDocumentIndexHeader,DrawingDocumentIndexManifest,DrawingDocumentIndexRecord,DrawingDocumentIndexSummary,DrawingDocumentTextRecord} from "#shared/applications";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";

export const PDF_NATIVE_TEXT_DIRECTORY_SCHEMA="drawing-document-native-text-directory.v1" as const;
export const PDF_NATIVE_TEXT_DIRECTORY_MODE="sealed_text_directory_v1" as const;
export const PDF_NATIVE_TEXT_DIRECTORY_MATCH_SCHEMA="drawing-document-text-matches.sealed-directory.v1" as const;
export const PDF_NATIVE_TEXT_DIRECTORY_LIMITS=Object.freeze({bytes:2*1024*1024,lineRecords:512,lineGlyphs:4096,lineUtf16:16384,lineBytes:1024*1024});
/** The extraction worker/profile is unchanged. This version identifies the independent streaming directory policy. */
export const PDF_NATIVE_TEXT_DIRECTORY_PRODUCER="native-text-directory-producer.v1:complete-line-bookends-exact-footer" as const;
export class DrawingDocumentTextDirectoryError extends Error {constructor(readonly code:string,message:string){super(message);this.name="DrawingDocumentTextDirectoryError";}}
function fail(message:string):never {throw new DrawingDocumentTextDirectoryError("text_directory_integrity",message);}
const capacity=():never=>{throw new DrawingDocumentTextDirectoryError("text_directory_capacity","The complete native text directory exceeds its fixed production budget; this index remains eligible only for explicit legacy search.");};
const sha=z.string().regex(/^[a-f0-9]{64}$/u),count=z.number().int().min(0).max(10_000_000);
const digest=(bytes:Buffer|string)=>createHash("sha256").update(bytes).digest("hex");
const sorted=(v:unknown):unknown=>Array.isArray(v)?v.map(sorted):v&&typeof v==="object"?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>[k,sorted(x)])):v;
export const drawingDocumentDirectoryValueSha=(value:unknown)=>digest(JSON.stringify(sorted(value)));
const equal=(a:unknown,b:unknown)=>drawingDocumentDirectoryValueSha(a)===drawingDocumentDirectoryValueSha(b);
const wellFormed=(v:string)=>[...v].every(cp=>cp.length!==1||cp.charCodeAt(0)<0xd800||cp.charCodeAt(0)>0xdfff);
const prefixSchema=z.object({textRecords:count,textCodePoints:count,otherRecords:count}).strict();
const witnessSchema=z.object({ordinal:count,id:z.string().min(1).max(256),kind:z.enum(["text","vector","image","clip","context"]),valueSha256:sha}).strict();
const rowSchema=z.object({ordinal:count,id:z.string().regex(/^pdf-text:[a-f0-9]{64}$/u),valueSha256:sha,codePoints:z.number().int().min(1).max(128)}).strict();
const lineSchema=z.object({startOrdinal:count,nextOrdinal:count,lineKey:z.tuple([count,count,z.union([z.literal(0),z.literal(1)])]),
  valueSha256:sha,glyphCount:count,utf16Count:count,prefix:prefixSchema,records:z.array(rowSchema).min(1).max(512),before:witnessSchema.nullable(),after:witnessSchema.nullable()}).strict();
export const drawingDocumentNativeTextDirectoryDescriptorSchema=z.object({schemaVersion:z.literal(PDF_NATIVE_TEXT_DIRECTORY_SCHEMA),
  producerProfile:z.literal(PDF_NATIVE_TEXT_DIRECTORY_PRODUCER),qualificationReceiptSha256:sha,
  payload:z.object({kind:z.literal("tool_result_artifact"),blobRef:z.string().min(1).max(2000),sha256:sha,sizeBytes:z.number().int().min(1).max(PDF_NATIVE_TEXT_DIRECTORY_LIMITS.bytes),mediaType:z.literal("application/json")}).strict(),
  recordCount:count,textRecordCount:count,textCharacters:count,lineCount:count}).strict();
export type DrawingDocumentNativeTextDirectoryDescriptor=z.infer<typeof drawingDocumentNativeTextDirectoryDescriptorSchema>;
export interface DrawingDocumentTextDirectoryProducerQualification {
  schemaVersion:"drawing-document-native-text-producer-qualification.v1";status:"producer_contract_qualified";
  producerProfile:typeof PDF_NATIVE_TEXT_DIRECTORY_PRODUCER;directorySchema:typeof PDF_NATIVE_TEXT_DIRECTORY_SCHEMA;
  qualificationReceiptSha256:string;parserProfiles:readonly string[];indexSchema:"drawing-document-index.v1";
  verification:"validated-original-production-stream";scope:string;
}
export function requireDrawingDocumentTextDirectoryProducerQualification(profile:string,receipt:string,parserProfile:string,
  values:readonly DrawingDocumentTextDirectoryProducerQualification[]):DrawingDocumentTextDirectoryProducerQualification {
  const q=values.find(v=>v.producerProfile===profile&&v.qualificationReceiptSha256===receipt&&v.parserProfiles.includes(parserProfile));
  if(!q||q.schemaVersion!=="drawing-document-native-text-producer-qualification.v1"||q.status!=="producer_contract_qualified"
    ||q.producerProfile!==PDF_NATIVE_TEXT_DIRECTORY_PRODUCER||q.directorySchema!==PDF_NATIVE_TEXT_DIRECTORY_SCHEMA||q.indexSchema!=="drawing-document-index.v1"
    ||q.verification!=="validated-original-production-stream"||!sha.safeParse(q.qualificationReceiptSha256).success||!q.scope||q.scope.length>2048)
    throw new DrawingDocumentTextDirectoryError("unsupported_directory_producer","The exact server-owned sealed text-directory producer has no independent production qualification.");
  return structuredClone(q);
}
type Witness=z.infer<typeof witnessSchema>;
type Entry=z.infer<typeof lineSchema>;
type Prefix=z.infer<typeof prefixSchema>;
const witness=(r:DrawingDocumentIndexRecord|null):Witness|null=>r?{ordinal:r.ordinal,id:r.id,kind:r.kind,valueSha256:drawingDocumentDirectoryValueSha(r)}:null;
function validateLine(header:DrawingDocumentIndexHeader,records:DrawingDocumentTextRecord[],before:DrawingDocumentIndexRecord|null,after:DrawingDocumentIndexRecord|null){
  const first=records[0]!;if(!first)fail("A directory line cannot be empty.");if(first.writingMode!==0&&first.writingMode!==1)fail("Invalid native writing mode.");const key:[number,number,0|1]=[first.blockNumber,first.lineNumber,first.writingMode];
  const same=(r:DrawingDocumentIndexRecord|null)=>r?.kind==="text"&&r.blockNumber===key[0]&&r.lineNumber===key[1];
  if(same(before)||same(after))fail("Complete native line bookends are missing.");
  if(before?.kind==="text"&&(before.blockNumber>key[0]||before.blockNumber===key[0]&&before.lineNumber>=key[1])
    ||after?.kind==="text"&&(after.blockNumber<key[0]||after.blockNumber===key[0]&&after.lineNumber<=key[1]))fail("Native block/line order does not advance at a bookend.");
  let glyphCount=0,utf16Count=0,bytes=0,previous:DrawingDocumentTextRecord|undefined;const ids=new Set<string>();
  for(const text of records){
    if(records.length>512)capacity();
    if(text.blockNumber!==key[0]||text.lineNumber!==key[1]||text.writingMode!==key[2])fail("Writing mode or native line identity changed inside a complete line.");
    const id="pdf-text:"+digest(JSON.stringify(["drawing-document-index.v1",header.sourceSha256,header.pageNumber,header.parserProfile,"text",text.blockNumber,text.lineNumber,text.spanNumber,text.partNumber]));
    if(text.id!==id||ids.has(id))fail("Native text ID does not match immutable source/page/profile lineage.");ids.add(id);
    if(!text.glyphs?.length||text.glyphs.length>128||!wellFormed(text.text)||text.glyphs.some(g=>!wellFormed(g.unicode)||[...g.unicode].length!==1)||text.glyphs.map(g=>g.unicode).join("")!==text.text)fail("Native glyph Unicode does not exactly reproduce its text record.");
    if(previous&&(text.ordinal!==previous.ordinal+1||text.spanNumber<previous.spanNumber))fail("Native span order changed.");
    if(!previous||previous.spanNumber!==text.spanNumber){if(text.partNumber!==0)fail("A complete span requires its native part-zero prefix.");}
    else if(text.partNumber!==previous.partNumber+1||previous.glyphs!.length!==128||!["font","fontSize","flags","color"].every(k=>(text as unknown as Record<string,unknown>)[k]===(previous as unknown as Record<string,unknown>)[k]))fail("Native span parts or style changed.");
    if(!equal(text.direction,first.direction))fail("Native line direction changed.");
    glyphCount+=text.glyphs!.length;utf16Count+=text.text.length;bytes+=Buffer.byteLength(JSON.stringify(text));
    if(glyphCount>4096||utf16Count>16384||bytes>1024*1024)capacity();previous=text;
  }
  return {lineKey:key,valueSha256:drawingDocumentDirectoryValueSha(records),glyphCount,utf16Count};
}

/** Receives each actual validated worker row once, before the existing producer writes its chunks. No kinds-only shortcut or second full audit. */
export class DrawingDocumentNativeTextDirectoryProducer {
  private count=0;private readonly counts={vector:0,clip:0,context:0,image:0,text:0};private scalars=0;
  private prefix:Prefix={textRecords:0,textCodePoints:0,otherRecords:0};private previous:DrawingDocumentIndexRecord|null=null;
  private pending:DrawingDocumentTextRecord[]=[];private before:DrawingDocumentIndexRecord|null=null;private linePrefix:Prefix={...this.prefix};
  private pendingBytes=0;private pendingGlyphs=0;private pendingUtf16=0;
  private readonly lines:Entry[]=[];private directoryBytes=4096;private finished=false;
  constructor(private readonly header:DrawingDocumentIndexHeader,readonly qualification:DrawingDocumentTextDirectoryProducerQualification){
    requireDrawingDocumentTextDirectoryProducerQualification(qualification.producerProfile,qualification.qualificationReceiptSha256,header.parserProfile,[qualification]);
  }
  private finishLine(after:DrawingDocumentIndexRecord|null){
    if(!this.pending.length)return;const values=validateLine(this.header,this.pending,this.before,after);
    const prior=this.lines.at(-1);if(prior&&(values.lineKey[0]<prior.lineKey[0]||values.lineKey[0]===prior.lineKey[0]&&values.lineKey[1]<=prior.lineKey[1]))fail("Original native block/line order must advance across the complete producer stream.");
    const entry:Entry={startOrdinal:this.pending[0]!.ordinal,nextOrdinal:this.pending.at(-1)!.ordinal+1,...values,prefix:{...this.linePrefix},
      records:this.pending.map(r=>({ordinal:r.ordinal,id:r.id,valueSha256:drawingDocumentDirectoryValueSha(r),codePoints:[...r.text].length})),before:witness(this.before),after:witness(after)};
    this.directoryBytes+=Buffer.byteLength(JSON.stringify(entry))+1;if(this.directoryBytes>PDF_NATIVE_TEXT_DIRECTORY_LIMITS.bytes)capacity();this.lines.push(entry);this.pending=[];this.pendingBytes=0;this.pendingGlyphs=0;this.pendingUtf16=0;
  }
  add(row:DrawingDocumentIndexRecord){
    if(this.finished||row.ordinal!==this.count)fail("Original production rows are missing, repeated or out of order.");
    const first=this.pending[0];if(first&&(row.kind!=="text"||row.blockNumber!==first.blockNumber||row.lineNumber!==first.lineNumber))this.finishLine(row);
    if(row.kind==="text"){
      if(!this.pending.length){this.before=this.previous;this.linePrefix={...this.prefix};}
      const rowBytes=Buffer.byteLength(JSON.stringify(row)),glyphs=row.glyphs?.length??0;
      // Check every unfinished-line budget BEFORE retaining the next record.
      if(this.pending.length>=512||this.pendingBytes+rowBytes>1024*1024||this.pendingUtf16+row.text.length>16384||this.pendingGlyphs+glyphs>4096)capacity();
      this.pending.push(row);this.pendingBytes+=rowBytes;this.pendingUtf16+=row.text.length;this.pendingGlyphs+=glyphs;
      this.scalars+=[...row.text].length;this.prefix.textRecords++;this.prefix.textCodePoints+=[...row.text].length;
    }else this.prefix.otherRecords++;
    this.count++;this.counts[row.kind]++;this.previous=row;
  }
  finish(manifest:DrawingDocumentIndexManifest){
    if(this.finished)fail("A native directory producer cannot be reused.");this.finishLine(null);this.finished=true;
    if(!equal(manifest.header,this.header))fail("The directory producer cannot finalize against a different native source header.");const s=manifest.summary;
    if(!s.complete||!s.textComplete||s.recordCount!==this.count||s.segmentCount!==this.counts.vector||s.clipCount!==this.counts.clip||s.contextCount!==this.counts.context||s.imageCount!==this.counts.image||s.textCount!==this.counts.text||s.textCharacters!==this.scalars)fail("The original production stream disagrees with its complete exact all-kind/scalar footer.");
    const directory={schemaVersion:PDF_NATIVE_TEXT_DIRECTORY_SCHEMA,producerProfile:this.qualification.producerProfile,qualificationReceiptSha256:this.qualification.qualificationReceiptSha256,
      binding:{sourceSha256:this.header.sourceSha256,pageNumber:this.header.pageNumber,parserProfile:this.header.parserProfile,pageFingerprint:manifest.coordinateFrame.pageFingerprint,
        baseManifestValueSha256:drawingDocumentDirectoryBaseManifestSha(manifest),summaryValueSha256:drawingDocumentDirectoryValueSha(s)},
      summary:{recordCount:s.recordCount,textRecordCount:s.textCount,textCharacters:s.textCharacters,lineCount:this.lines.length},lines:this.lines,
      verification:"validated-original-production-stream" as const,nonTextIntegrity:"verified-at-index-production" as const};
    const bytes=Buffer.from(JSON.stringify(directory));if(bytes.length>PDF_NATIVE_TEXT_DIRECTORY_LIMITS.bytes)capacity();return {directory,bytes};
  }
}
export function drawingDocumentDirectoryBaseManifestSha(manifest:DrawingDocumentIndexManifest):string {
  const {nativeTextDirectory:_directory,...base}=manifest;return drawingDocumentDirectoryValueSha(base);
}
const directorySchema=z.object({schemaVersion:z.literal(PDF_NATIVE_TEXT_DIRECTORY_SCHEMA),producerProfile:z.literal(PDF_NATIVE_TEXT_DIRECTORY_PRODUCER),qualificationReceiptSha256:sha,
  binding:z.object({sourceSha256:sha,pageNumber:z.number().int().min(1).max(500),parserProfile:z.string().min(1).max(256),pageFingerprint:sha,baseManifestValueSha256:sha,summaryValueSha256:sha}).strict(),
  summary:z.object({recordCount:count,textRecordCount:count,textCharacters:count,lineCount:count}).strict(),lines:z.array(lineSchema).max(10000),
  verification:z.literal("validated-original-production-stream"),nonTextIntegrity:z.literal("verified-at-index-production")}).strict();
export type DrawingDocumentSealedNativeTextDirectory=z.infer<typeof directorySchema>;
export function parseDrawingDocumentNativeTextDirectoryDescriptor(value:unknown):DrawingDocumentNativeTextDirectoryDescriptor {
  try{return drawingDocumentNativeTextDirectoryDescriptorSchema.parse(value);}catch {return fail("The declared native text-directory descriptor is malformed.");}
}
export function validateDrawingDocumentNativeTextDirectoryDescriptor(manifest:DrawingDocumentIndexManifest,originDescriptor:unknown,
  qualifications:readonly DrawingDocumentTextDirectoryProducerQualification[]){
  const descriptor=parseDrawingDocumentNativeTextDirectoryDescriptor(manifest.nativeTextDirectory);
  if(!equal(descriptor,originDescriptor))fail("The independently sealed index origin and manifest disagree about their native text directory.");
  const s=manifest.summary;if(descriptor.recordCount!==s.recordCount||descriptor.textRecordCount!==s.textCount||descriptor.textCharacters!==s.textCharacters)fail("The native directory descriptor disagrees with its exact index footer.");
  const qualification=requireDrawingDocumentTextDirectoryProducerQualification(descriptor.producerProfile,descriptor.qualificationReceiptSha256,manifest.header.parserProfile,qualifications);
  return {descriptor,qualification};
}
/** Private resolver proof is never accepted from a public request or descriptive JSON. */
const proofs=new WeakSet<object>(),resolverAuthority=Object.freeze({});
export class DrawingDocumentAuthorizedNativeTextDirectory {
  constructor(authority:object,readonly descriptor:DrawingDocumentNativeTextDirectoryDescriptor,private readonly directory:DrawingDocumentSealedNativeTextDirectory){
    if(authority!==resolverAuthority)fail("Only the authorized sealed-directory resolver may create query authority.");proofs.add(this);
  }
  private valid(){if(!proofs.has(this))fail("Only the authorized sealed-directory resolver may create query authority.");}
  assertPrefix(position:{recordOrdinal:number;prefix:Prefix}){
    this.valid();let textRecords=0,textCodePoints=0;
    for(const line of this.directory.lines){if(position.recordOrdinal>line.startOrdinal&&position.recordOrdinal<line.nextOrdinal)throw new DrawingDocumentTextDirectoryError("cursor_invalid","A directory cursor must start at a complete native line.");
      if(line.nextOrdinal<=position.recordOrdinal){textRecords+=line.records.length;textCodePoints+=line.records.reduce((n,r)=>n+r.codePoints,0);}else break;}
    if(!equal(position.prefix,{textRecords,textCodePoints,otherRecords:position.recordOrdinal-textRecords}))throw new DrawingDocumentTextDirectoryError("cursor_invalid","The authenticated cursor prefix disagrees with the producer-sealed native directory.");
  }
  nextTextOrEnd(ordinal:number){this.valid();return this.directory.lines.find(l=>l.startOrdinal>=ordinal)?.startOrdinal??this.directory.summary.recordCount;}
  assertLine(line:{startOrdinal:number;nextOrdinal:number;valueSha256:string;lineKey:[number,number,number];glyphCount:number;utf16Count:number;records:DrawingDocumentTextRecord[]},bookends:{before:DrawingDocumentIndexRecord|null;after:DrawingDocumentIndexRecord|null}){
    this.valid();const expected=this.directory.lines.find(l=>l.startOrdinal===line.startOrdinal);
    if(!expected||expected.nextOrdinal!==line.nextOrdinal||expected.valueSha256!==line.valueSha256||!equal(expected.lineKey,line.lineKey)||expected.glyphCount!==line.glyphCount||expected.utf16Count!==line.utf16Count
      ||!equal(expected.records,line.records.map(r=>({ordinal:r.ordinal,id:r.id,valueSha256:drawingDocumentDirectoryValueSha(r),codePoints:[...r.text].length}))))fail("Current complete native line values differ from the producer-sealed directory.");
    if(!equal(expected.before,witness(bookends.before))||!equal(expected.after,witness(bookends.after)))fail("Current native line bookends differ from their producer-sealed values.");
  }
}
export async function resolveDrawingDocumentNativeTextDirectory(options:{store:PlatformBlobStore;manifest:DrawingDocumentIndexManifest;originDescriptor:unknown;
  qualifications:readonly DrawingDocumentTextDirectoryProducerQualification[];namespace:string;signal?:AbortSignal}):Promise<DrawingDocumentAuthorizedNativeTextDirectory>{
  const {manifest,signal}=options,{descriptor}=validateDrawingDocumentNativeTextDirectoryDescriptor(manifest,options.originDescriptor,options.qualifications);
  const collection=`pdf-text-directory-${manifest.header.sourceSha256.slice(0,16)}-${manifest.header.pageNumber}-${digest(descriptor.producerProfile).slice(0,12)}`;
  if(!["local","s3","oss"].some(s=>descriptor.payload.blobRef===`${s}://platform-blobs/${options.namespace}/${collection}/${descriptor.payload.sha256}`))fail("The native text directory is outside the exact authorized storage namespace.");
  const buffers:Buffer[]=[];let size=0;const hash=createHash("sha256");
  for await(const bytes of options.store.stream(descriptor.payload.blobRef)){signal?.throwIfAborted();size+=bytes.length;if(size>descriptor.payload.sizeBytes||size>PDF_NATIVE_TEXT_DIRECTORY_LIMITS.bytes)fail("Native text-directory bytes exceed their exact sealed size.");hash.update(bytes);buffers.push(bytes);}
  signal?.throwIfAborted();if(size!==descriptor.payload.sizeBytes||hash.digest("hex")!==descriptor.payload.sha256)fail("The native text-directory byte seal changed.");
  let d:DrawingDocumentSealedNativeTextDirectory;try {d=directorySchema.parse(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(buffers,size))));}catch{return fail("The complete native directory schema or strict UTF-8 is invalid.");}
  const h=manifest.header,s=manifest.summary;
  if(d.producerProfile!==descriptor.producerProfile||d.qualificationReceiptSha256!==descriptor.qualificationReceiptSha256||!equal(d.binding,{sourceSha256:h.sourceSha256,pageNumber:h.pageNumber,parserProfile:h.parserProfile,pageFingerprint:manifest.coordinateFrame.pageFingerprint,baseManifestValueSha256:drawingDocumentDirectoryBaseManifestSha(manifest),summaryValueSha256:drawingDocumentDirectoryValueSha(s)})
    ||!equal(d.summary,{recordCount:s.recordCount,textRecordCount:s.textCount,textCharacters:s.textCharacters,lineCount:descriptor.lineCount})||d.lines.length!==descriptor.lineCount)fail("The native directory does not bind the exact source/frame/index/footer/producer.");
  let ordinal=0,textRecords=0,textCodePoints=0;let prior:Entry|undefined;
  for(const line of d.lines){signal?.throwIfAborted();if(line.startOrdinal<ordinal||line.nextOrdinal!==line.startOrdinal+line.records.length||line.nextOrdinal>s.recordCount
      ||!equal(line.prefix,{textRecords,textCodePoints,otherRecords:line.startOrdinal-textRecords})||line.records.some((r,i)=>r.ordinal!==line.startOrdinal+i)
      ||line.glyphCount!==line.records.reduce((n,r)=>n+r.codePoints,0)||line.glyphCount>4096||line.utf16Count<line.glyphCount||line.utf16Count>16384
      ||line.before?.ordinal!==line.startOrdinal-1&&!(line.startOrdinal===0&&line.before===null)||line.after?.ordinal!==line.nextOrdinal&&!(line.nextOrdinal===s.recordCount&&line.after===null)
      ||prior&&(line.lineKey[0]<prior.lineKey[0]||line.lineKey[0]===prior.lineKey[0]&&line.lineKey[1]<=prior.lineKey[1]))fail("The complete native directory has inconsistent line order, bookends or global prefixes.");
    textRecords+=line.records.length;textCodePoints+=line.records.reduce((n,r)=>n+r.codePoints,0);ordinal=line.nextOrdinal;prior=line;
  }
  if(textRecords!==s.textCount||textCodePoints!==s.textCharacters)fail("The complete native directory omits native text records or Unicode scalars.");
  return new DrawingDocumentAuthorizedNativeTextDirectory(resolverAuthority,descriptor,d);
}
