import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {setImmediate as yieldImmediate} from "node:timers/promises";
import type {DrawingDocumentBounds,DrawingDocumentIndexManifest,DrawingDocumentIndexRecord,DrawingDocumentRevisionAffine,
 DrawingDocumentRevisionOptions,DrawingDocumentRevisionPage,DrawingDocumentRevisionRecordReference,DrawingDocumentRevisionRow,
 DrawingDocumentRevisionSide,DrawingDocumentRevisionSource,DrawingDocumentRevisionStatus,DrawingDocumentRevisionNativeTextEvidence} from "#shared/applications";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import {readDrawingDocumentIndexChunk,pdfIndexSha} from "./platform_core_runtime_drawing_document_index_storage.js";
import {drawingDocumentViewRecord} from "./platform_core_runtime_drawing_document_index_query.js";
import {drawingDocumentRevisionOptionsSchema,PDF_REVISION_LIMITS} from "./platform_core_runtime_drawing_document_revision_contract.js";
import {DrawingDocumentCapacityError,DrawingDocumentBusyError} from "./platform_core_runtime_drawing_document_worker.js";
import {CompactUnalignedReferenceStore} from "./platform_core_runtime_drawing_document_revision_compact_store.js";
import {CompactAlignedSignatureStore} from "./platform_core_runtime_drawing_document_revision_aligned_store.js";
import {assertFoundryDrawingDocumentStoredIndex,readFoundryDrawingDocumentStoredIndexChunk,
 type FoundryDrawingDocumentStoredIndex} from "./drawing_document_stored_index_adapter.js";
import {snapshotDrawingDocumentResult} from "./drawing_document_result_snapshot.js";

const SCHEMA="drawing-document-revision.v1" as const;
const identity:DrawingDocumentRevisionAffine=[1,0,0,1,0,0];
const canonical=(value:unknown):string=>JSON.stringify(value&&typeof value==="object"?(Array.isArray(value)?value.map(item=>JSON.parse(canonical(item))):Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).filter(([,v])=>v!==undefined).map(([k,v])=>[k,JSON.parse(canonical(v))]))):value);
const hash=(value:unknown)=>pdfIndexSha(canonical(value));
const intersects=(a:DrawingDocumentBounds,b:DrawingDocumentBounds)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
const statuses:DrawingDocumentRevisionStatus[]=["unchanged","added","removed","geometry-change","text-change","style-change","unpaired"];
/** Preserve the exact record string prefix; a scalar limit is not a grapheme limit. */
function nativeTextEvidence(value:string):DrawingDocumentRevisionNativeTextEvidence {
 let originalScalarCount=0,text="";
 for(const scalar of value){const code=scalar.codePointAt(0)!;
  if(code>=0xD800&&code<=0xDFFF)throw new Error("The sealed native text record contains invalid Unicode scalar data.");
  if(originalScalarCount<256)text+=scalar;originalScalarCount++;
 }
 const returnedScalarCount=Math.min(originalScalarCount,256);
 return {text,originalScalarCount,returnedScalarCount,truncated:originalScalarCount>returnedScalarCount};
}
interface Entry {ref:DrawingDocumentRevisionRecordReference;geometry:string;style:string;text:string;anchor:string;content:string;unreliable?:string;used:boolean;ambiguous:boolean;}
interface ContextState {base:string;clips:ReturnType<typeof createHash>;}
export interface DrawingDocumentRevisionIndex {source:DrawingDocumentRevisionSource;manifest:DrawingDocumentIndexManifest;}
export interface DrawingDocumentStoredRevisionIndex {source:DrawingDocumentRevisionSource;storedIndex:FoundryDrawingDocumentStoredIndex;}
export interface DrawingDocumentRevisionEngineOptions {store:PlatformBlobStore;primary:DrawingDocumentRevisionIndex|DrawingDocumentStoredRevisionIndex;secondary:DrawingDocumentRevisionIndex|DrawingDocumentStoredRevisionIndex;
 comparison:DrawingDocumentRevisionOptions;bindingSha256:string;revalidateSources:()=>Promise<void>;signal?:AbortSignal;}
interface OwnedRevisionIndex {source:DrawingDocumentRevisionSource;manifest:FoundryDrawingDocumentStoredIndex["manifest"];storedIndex?:FoundryDrawingDocumentStoredIndex;}
type OwnedRevisionEngineOptions=Omit<DrawingDocumentRevisionEngineOptions,"primary"|"secondary">&{primary:OwnedRevisionIndex;secondary:OwnedRevisionIndex};
function ownRevisionIndex(index:DrawingDocumentRevisionIndex|DrawingDocumentStoredRevisionIndex):OwnedRevisionIndex {
 if(!Object.hasOwn(index,"storedIndex"))return index as DrawingDocumentRevisionIndex;
 const storedIndex=(index as DrawingDocumentStoredRevisionIndex).storedIndex;assertFoundryDrawingDocumentStoredIndex(storedIndex);
 if(Object.hasOwn(index,"manifest"))throw new Error("A native comparison requires one exact stored-index input, not mixed manifest ports.");
 const source=snapshotDrawingDocumentResult(index.source),frame=storedIndex.coordinateFrame;
 if(source.sourceSha256!==storedIndex.header.sourceSha256||source.expectedSourceSha256!==storedIndex.header.sourceSha256
  ||source.pageNumber!==storedIndex.header.pageNumber||source.indexManifestSha256!==storedIndex.manifestSha256
  ||source.parserProfile!==storedIndex.header.parserProfile||!isDeepStrictEqual(source.coordinateFrame,frame))
  throw new Error("The native comparison reader differs from its exact source/page/frame/profile seal.");
 return {source,manifest:storedIndex.manifest,storedIndex};
}
let active=false;

/** Affine control points, not a transformed old bounding box, determine cubic extrema. */
function tightBounds(record:DrawingDocumentIndexRecord):DrawingDocumentBounds {
 if(record.kind!=="vector"&&record.kind!=="clip")return record.bounds;
 const ps=record.points;if(record.shape!=="bezier")return [Math.min(...ps.map(p=>p[0])),Math.min(...ps.map(p=>p[1])),Math.max(...ps.map(p=>p[0])),Math.max(...ps.map(p=>p[1]))];
 const out:number[]=[];
 for(const axis of [0,1] as const){const [p0,p1,p2,p3]=ps.map(p=>p[axis]) as [number,number,number,number];
  const a=-p0+3*p1-3*p2+p3,b=2*(p0-2*p1+p2),c=p1-p0,ts:number[]=[];
  if(Math.abs(a)<1e-12){if(Math.abs(b)>1e-12)ts.push(-c/b);}else{const d=b*b-4*a*c;if(d>=0){ts.push((-b+Math.sqrt(d))/(2*a),(-b-Math.sqrt(d))/(2*a));}}
  const values=[p0,p3,...ts.filter(t=>t>0&&t<1).map(t=>(1-t)**3*p0+3*(1-t)**2*t*p1+3*(1-t)*t*t*p2+t**3*p3)];out.push(Math.min(...values),Math.max(...values));}
 return [out[0]!,out[2]!,out[1]!,out[3]!];
}
function normalizedGeometry(record:DrawingDocumentIndexRecord,tolerance:number):unknown {
 const q=(n:number)=>{if(!Number.isFinite(n)||Math.abs(n)>1e9)throw new Error("Aligned PDF coordinates exceed the fixed comparison range.");if(!tolerance)return n;const key=Math.round(n/tolerance);if(!Number.isSafeInteger(key))throw new Error("Coordinate tolerance cannot safely represent the aligned coordinate range.");return key;};
 const qs=(values:number[])=>values.map(q),common={kind:record.kind};
 if(record.kind==="vector"||record.kind==="clip")return {...common,shape:record.shape,points:record.points.map(qs),orientation:record.rectangleOrientation??null};
 if(record.kind==="text"){const length=Math.hypot(...record.direction),direction=length?record.direction.map(n=>n/length):record.direction;
  return {...common,bounds:qs(record.bounds),origin:qs(record.origin),direction:direction.map(n=>Math.round(n*1e9)/1e9),writingMode:record.writingMode,
   glyphs:record.glyphs?.map(g=>({origin:qs(g.origin),bounds:qs(g.bounds)}))??null};}
 if(record.kind==="image")return {...common,bounds:qs(record.bounds),transform:qs(record.transform)};
 if(record.kind==="context")return {...common,contextType:record.contextType,bounds:qs(record.bounds),scissor:record.scissor?qs(record.scissor):null};
 throw new Error("Unknown native comparison record kind.");
}
function rawStyle(record:DrawingDocumentIndexRecord):unknown {
 const common={layer:record.layer,clipLevel:record.clipLevel};
 if(record.kind==="vector"||record.kind==="clip")return {...common,style:record.style};
 if(record.kind==="text")return {...common,font:record.font,fontSize:record.fontSize,flags:record.flags,color:record.color};
 if(record.kind==="image")return {...common,pixelWidth:record.pixelWidth,pixelHeight:record.pixelHeight};
 if(record.kind==="context")return {...common,isolated:record.isolated??null,knockout:record.knockout??null,opacity:record.opacity??null,blendMode:record.blendMode??null};
 throw new Error("Unknown native comparison record kind.");
}
function textContent(record:DrawingDocumentIndexRecord):unknown {return record.kind==="text"?{text:record.text,glyphs:record.glyphs?.map(g=>({unicode:g.unicode,synthetic:g.synthetic??false}))??null}:null;}
function anchor(record:DrawingDocumentIndexRecord,tolerance:number):unknown {
 const q=(n:number)=>tolerance?Math.round(n/tolerance):n;
 if(record.kind==="text"){const length=Math.hypot(...record.direction);return {kind:record.kind,origin:record.origin.map(q),direction:record.direction.map(n=>Math.round((length?n/length:n)*1e9)/1e9),writingMode:record.writingMode};}
 if(record.kind==="vector"||record.kind==="clip")return {kind:record.kind,shape:record.shape,firstPoint:record.points[0]!.map(q),layer:record.layer,clipLevel:record.clipLevel};
 return normalizedGeometry(record,tolerance);
}

/** One sealed chunk at a time; only bounded hashes/references are retained. */
export async function compareDrawingDocumentIndices(input:DrawingDocumentRevisionEngineOptions):Promise<DrawingDocumentRevisionPage> {
 if(active)throw new DrawingDocumentBusyError("A native PDF comparison is already active; retry after it completes.");active=true;
 try{return await compare({...input,primary:ownRevisionIndex(input.primary),secondary:ownRevisionIndex(input.secondary)});}finally{active=false;}
}
async function compare(input:OwnedRevisionEngineOptions):Promise<DrawingDocumentRevisionPage> {
 const options=drawingDocumentRevisionOptionsSchema.parse(input.comparison),signal=input.signal,deadline=Date.now()+PDF_REVISION_LIMITS.wallTimeMs;
 const check=()=>{signal?.throwIfAborted();if(Date.now()>deadline)throw new DrawingDocumentCapacityError("PDF comparison exceeded its fixed time budget. Select a smaller explicit ROI.");};
 const aligned=options.sheetPairing.confirmed&&options.alignment.mode==="manual_affine"&&options.alignment.confirmed;
 const matrix=options.alignment.mode==="manual_affine"?options.alignment.matrix:identity;
 const filters={kinds:[...new Set(options.kinds??["vector","text","image","clip","context"])].sort(),bounds:options.bounds??null,excludedBounds:options.excludedBounds??[]};
 const comparisonSha256=hash({schemaVersion:SCHEMA,bindingSha256:input.bindingSha256,primary:input.primary.source,secondary:input.secondary.source,
  options:{...options,cursor:undefined,limit:undefined,recordPairs:[...(options.recordPairs??[])].sort((a,b)=>a.primaryRecordId.localeCompare(b.primaryRecordId)),kinds:filters.kinds}});
 let offset=0;if(options.cursor){if(!/^[A-Za-z0-9_-]+$/u.test(options.cursor))throw new Error("Invalid native comparison cursor.");
  const value=JSON.parse(Buffer.from(options.cursor,"base64url").toString("utf8"));if(value.version!==1||value.comparisonSha256!==comparisonSha256||!Number.isSafeInteger(value.offset)||value.offset<0||value.offset>PDF_REVISION_LIMITS.selectedRecords*2)throw new Error("Comparison cursor belongs to a different source, alignment, actor or filter.");offset=value.offset;}
 await input.revalidateSources();check();
 const entries:Record<DrawingDocumentRevisionSide,Map<string,Entry>>={primary:new Map(),secondary:new Map()};
 const summary:DrawingDocumentRevisionPage["summary"]={rowCount:0,rowsSha256:"",signatureBytes:0,counts:Object.fromEntries(statuses.map(s=>[s,0])) as Record<DrawingDocumentRevisionStatus,number>,changeCounts:{geometry:0,text:0,style:0},
  primary:{indexRecords:input.primary.manifest.summary.recordCount,scannedRecords:0,selectedRecords:0,excludedRecords:0},secondary:{indexRecords:input.secondary.manifest.summary.recordCount,scannedRecords:0,selectedRecords:0,excludedRecords:0}};
 let selected=0,signatureBytes=0,contextCount=0;
 const compact=options.signatureStorageProfile==="compact_unaligned_refs_v1"
  ?new CompactUnalignedReferenceStore({primary:input.primary.source,secondary:input.secondary.source},PDF_REVISION_LIMITS,check):null;
 const alignedCompact=options.signatureStorageProfile==="compact_aligned_signatures_v1"
  ?new CompactAlignedSignatureStore({primary:input.primary.source,secondary:input.secondary.source},PDF_REVISION_LIMITS,check):null;
 try{
 const collect=async(side:DrawingDocumentRevisionSide)=>{
  const {source,manifest,storedIndex}=input[side],contexts=new Map<string,ContextState>(),affine=side==="secondary"?matrix:identity;
  const chunks=storedIndex?storedIndex.chunks:(manifest as DrawingDocumentIndexManifest).chunks;
  for(const chunk of chunks){check();let rows:DrawingDocumentIndexRecord[];
   if(storedIndex){
    if(summary.primary.scannedRecords+summary.secondary.scannedRecords+chunk.recordCount>PDF_REVISION_LIMITS.scannedRecords)
     throw new DrawingDocumentCapacityError("PDF comparison exceeds its native scan budget.");
    // Full records are required: clips/contexts outside the ROI still change
    // dependent paint signatures. Never use the hybrid/query projection here.
    const batch=await readFoundryDrawingDocumentStoredIndexChunk(storedIndex,chunk.ordinal,undefined,signal);
    if(batch.slots.some(row=>row===null)||batch.usage.expandedRecords!==chunk.recordCount||batch.usage.expandedBytes!==chunk.decodedBytes)
     throw new Error("The native comparison requires every original logical record and its full expanded-byte charge.");
    rows=batch.slots as DrawingDocumentIndexRecord[];
   }else rows=await readDrawingDocumentIndexChunk(input.store,(manifest as DrawingDocumentIndexManifest).chunks[chunk.ordinal]!,signal);
   for(const original of rows){check();summary[side].scannedRecords++;if(summary.primary.scannedRecords+summary.secondary.scannedRecords>PDF_REVISION_LIMITS.scannedRecords)throw new DrawingDocumentCapacityError("PDF comparison exceeds its native scan budget.");
    const transformed=drawingDocumentViewRecord(original,affine);transformed.bounds=tightBounds(transformed);
    const geometry=normalizedGeometry(transformed,options.coordinateTolerance),nativeStyle=rawStyle(original);
    const parentIds=original.kind==="clip"?original.contextIds.slice(0,-1):original.contextIds;
    const parentKeys=parentIds.map(id=>contexts.get(id)?.clips.copy().digest("hex")??null);
    let unresolved=parentKeys.some(key=>key===null);
    if(original.kind==="context"){
     if(++contextCount>PDF_REVISION_LIMITS.contexts)throw new DrawingDocumentCapacityError("PDF comparison exceeds its native context budget; select a smaller source.");
     alignedCompact?.reserveContext(original.id);
     const base=hash({geometry,style:nativeStyle,parents:parentKeys});contexts.set(original.id,{base,clips:createHash("sha256").update(base)});
    }
    if(original.kind==="clip"){
     const context=contexts.get(original.contextIds.at(-1)??"");if(context)context.clips.update(canonical({geometry,style:nativeStyle}));else unresolved=true;
    }
    if(!filters.kinds.includes(original.kind)||filters.bounds&&!intersects(transformed.bounds,filters.bounds))continue;
    if(filters.excludedBounds.some(b=>intersects(transformed.bounds,b))){summary[side].excludedRecords++;continue;}
    if(++selected>PDF_REVISION_LIMITS.selectedRecords)throw new DrawingDocumentCapacityError("PDF comparison exceeds its selected-record budget. Select a smaller explicit ROI; a limited result cannot claim completeness.");
    summary[side].selectedRecords++;
    if(compact){compact.append(side,original,transformed.bounds,options.textEvidenceMode&&original.kind==="text"?nativeTextEvidence(original.text):undefined);continue;}
    if(alignedCompact){
     const geometryHash=hash(geometry),styleHash=hash({nativeStyle,contexts:parentKeys,scissor:transformed.scissor??null}),textHash=hash(textContent(original));
     alignedCompact.append(side,original,transformed.bounds,{geometry:geometryHash,style:styleHash,text:textHash,anchor:hash(anchor(transformed,options.coordinateTolerance)),content:hash([original.kind,geometryHash,styleHash,textHash])},
      unresolved?"unresolved-native-context":original.kind==="image"?"native-image-pixel-hash-unavailable":original.kind==="text"&&/[\uFFFD\u0000]/u.test(original.text)?"unmapped-native-text":undefined,
      options.textEvidenceMode&&original.kind==="text"?nativeTextEvidence(original.text):undefined);continue;
    }
    const ref:DrawingDocumentRevisionRecordReference={side,recordId:original.id,ordinal:original.ordinal,kind:original.kind,fileId:source.fileId,sourceSha256:source.sourceSha256,
     pageNumber:source.pageNumber,pageFingerprint:source.coordinateFrame.pageFingerprint,indexResultId:source.indexResultId,indexResultSha256:source.indexResultSha256,indexManifestSha256:source.indexManifestSha256,
     ...((original.kind==="vector"||original.kind==="clip")?{pathId:original.pathId,segmentIndex:original.segmentIndex}:{}),sourceBounds:original.bounds,alignedBounds:transformed.bounds,
     ...(options.textEvidenceMode&&original.kind==="text"?{nativeText:nativeTextEvidence(original.text)}:{})};
    const entry:Entry={ref,geometry:hash(geometry),style:hash({nativeStyle,contexts:parentKeys,scissor:transformed.scissor??null}),text:hash(textContent(original)),anchor:hash(anchor(transformed,options.coordinateTolerance)),content:"",used:false,ambiguous:false,
     ...(unresolved?{unreliable:"unresolved-native-context"}:original.kind==="image"?{unreliable:"native-image-pixel-hash-unavailable"}:original.kind==="text"&&/[\uFFFD\u0000]/u.test(original.text)?{unreliable:"unmapped-native-text"}:{})};
    entry.content=hash([entry.ref.kind,entry.geometry,entry.style,entry.text]);signatureBytes+=Buffer.byteLength(JSON.stringify(entry))+128;
    if(signatureBytes>PDF_REVISION_LIMITS.signatureBytes)throw new DrawingDocumentCapacityError("PDF comparison exceeds its bounded signature/reference memory budget. Select a smaller explicit ROI.");
    if(entries[side].has(original.id))throw new Error("A sealed native index contains duplicate record identities.");entries[side].set(original.id,entry);
   }
   await yieldImmediate();check();
  }
  if(summary[side].scannedRecords!==manifest.summary.recordCount)throw new Error("Native comparison scan did not reach the sealed index terminal.");
  if(alignedCompact){contexts.clear();alignedCompact.releaseContexts();}
 };
 await collect("primary");await collect("secondary");await input.revalidateSources();check();
 const records:DrawingDocumentRevisionRow[]=[],responseBudget=PDF_REVISION_LIMITS.responseBytes-Buffer.byteLength(JSON.stringify({primary:input.primary.source,secondary:input.secondary.source,alignment:options.alignment,sheetPairing:options.sheetPairing,filters}))-8192;
 let resultBytes=0,windowClosed=false,filteredRowCount=0;const rowsDigest=createHash("sha256");
 const emit=(status:DrawingDocumentRevisionStatus,primary:Entry|undefined,secondary:Entry|undefined,basis:DrawingDocumentRevisionRow["basis"],reason?:string)=>{
  check();const changes:DrawingDocumentRevisionRow["changes"]=primary&&secondary?[...(primary.geometry!==secondary.geometry?["geometry" as const]:[]),...(primary.text!==secondary.text?["text" as const]:[]),...(primary.style!==secondary.style?["style" as const]:[])]:[];
  const row:DrawingDocumentRevisionRow={id:`pdf-revision:${hash([comparisonSha256,status,primary?.ref.recordId??null,secondary?.ref.recordId??null,basis])}`,status,changes,basis,
   ...(primary?{primary:primary.ref}:{}),...(secondary?{secondary:secondary.ref}:{}),...(reason?{reason}:{}),quantityEligible:false,requiresHumanReview:true};
  if(primary)primary.used=true;if(secondary)secondary.used=true;
  const fullPosition=summary.rowCount++,line=canonical(row);rowsDigest.update(line+"\n");summary.counts[status]++;for(const change of changes)summary.changeCounts[change]++;
  if(options.rowFilter&&status==="unchanged")return;
  const position=options.rowFilter?filteredRowCount++:fullPosition;
  if(position>=offset&&!windowClosed){if(records.length>=options.limit||resultBytes+Buffer.byteLength(line)>responseBudget)windowClosed=true;else{records.push(row);resultBytes+=Buffer.byteLength(line);}}
 };
 const pair=(a:Entry,b:Entry,basis:DrawingDocumentRevisionRow["basis"])=>{
  if(a.ref.kind!==b.ref.kind){emit("unpaired",a,b,"unpaired","manual-pair-native-kind-mismatch");return;}
  if(a.unreliable||b.unreliable){emit("unpaired",a,b,"unpaired",a.unreliable??b.unreliable);return;}
  emit(a.geometry!==b.geometry?"geometry-change":a.text!==b.text?"text-change":a.style!==b.style?"style-change":"unchanged",a,b,basis);
 };
 if(compact){
  await compact.sealAndSort();signatureBytes=compact.peakCapacityBytes;
  for(let position=0;position<compact.length;position++){
   check();const ref=compact.referenceAt(position),primary=ref.side==="primary"?ref:undefined,secondary=ref.side==="secondary"?ref:undefined;
   const row:DrawingDocumentRevisionRow={id:`pdf-revision:${hash([comparisonSha256,"unpaired",primary?.recordId??null,secondary?.recordId??null,"unpaired"])}`,
    status:"unpaired",changes:[],basis:"unpaired",...(primary?{primary}:{}),...(secondary?{secondary}:{}),reason:"sheet-or-alignment-selection-unconfirmed",quantityEligible:false,requiresHumanReview:true};
   const fullPosition=summary.rowCount++,line=canonical(row);rowsDigest.update(line+"\n");summary.counts.unpaired++;
   const displayedPosition=options.rowFilter?filteredRowCount++:fullPosition;
   if(displayedPosition>=offset&&!windowClosed){if(records.length>=options.limit||resultBytes+Buffer.byteLength(line)>responseBudget)windowClosed=true;else{records.push(row);resultBytes+=Buffer.byteLength(line);}}
   if(summary.rowCount%256===0){await yieldImmediate();check();}
  }
 }
 else if(alignedCompact){
  alignedCompact.seal();
  const storedPair=(a:number,b:number,basis:DrawingDocumentRevisionRow["basis"])=>{pair(alignedCompact.entry(a),alignedCompact.entry(b),basis);alignedCompact.markUsed(a);alignedCompact.markUsed(b);};
  await alignedCompact.manualPairs(options.recordPairs??[],(a,b)=>storedPair(a,b,"manual-record-pair"));
  const sameNative=input.primary.source.sourceSha256===input.secondary.source.sourceSha256&&input.primary.source.pageNumber===input.secondary.source.pageNumber&&input.primary.source.parserProfile===input.secondary.source.parserProfile;
  if(sameNative)await alignedCompact.identicalSources((a,b)=>{emit("unchanged",alignedCompact.entry(a),alignedCompact.entry(b),"identical-source-identity");alignedCompact.markUsed(a);alignedCompact.markUsed(b);});
  for(const key of ["content","geometry","anchor"] as const)await alignedCompact.uniquePairs(key,(a,b)=>storedPair(a,b,key==="content"?"unique-native-content":key==="geometry"?"unique-native-geometry":"unique-native-anchor"));
  await alignedCompact.snapshotRemainingAnchors();
  await alignedCompact.remaining(index=>{
   const entry=alignedCompact.entry(index),side=entry.ref.side,ambiguous=entry.ambiguous||alignedCompact.oppositeRemainingAnchor(index);
   const reason=entry.unreliable??(ambiguous?"ambiguous-native-correspondence":!input.primary.manifest.summary.complete||!input.secondary.manifest.summary.complete?"incomplete-native-index":undefined);
   emit(reason?"unpaired":side==="primary"?"removed":"added",side==="primary"?entry:undefined,side==="secondary"?entry:undefined,reason?"unpaired":"no-counterpart",reason);alignedCompact.markUsed(index);
  });signatureBytes=alignedCompact.peakCapacityBytes;
 }
 else if(!aligned){for(const side of ["primary","secondary"] as const)for(const entry of [...entries[side].values()].sort((a,b)=>a.ref.recordId.localeCompare(b.ref.recordId))){emit("unpaired",side==="primary"?entry:undefined,side==="secondary"?entry:undefined,"unpaired","sheet-or-alignment-selection-unconfirmed");if(summary.rowCount%256===0){await yieldImmediate();check();}}}
 else{
  for(const manual of [...(options.recordPairs??[])].sort((a,b)=>a.primaryRecordId.localeCompare(b.primaryRecordId))){const a=entries.primary.get(manual.primaryRecordId),b=entries.secondary.get(manual.secondaryRecordId);if(!a||!b)throw new Error("Manual record pair is outside the selected sealed source/ROI.");pair(a,b,"manual-record-pair");}
  const sameNative=input.primary.source.sourceSha256===input.secondary.source.sourceSha256&&input.primary.source.pageNumber===input.secondary.source.pageNumber&&input.primary.source.parserProfile===input.secondary.source.parserProfile;
  if(sameNative)for(const a of entries.primary.values()){const b=entries.secondary.get(a.ref.recordId);if(!a.used&&b&&!b.used&&a.content===b.content){emit("unchanged",a,b,"identical-source-identity");if(summary.rowCount%256===0){await yieldImmediate();check();}}}
  const grouped=(side:DrawingDocumentRevisionSide,key:keyof Pick<Entry,"content"|"geometry"|"anchor">)=>{const groups=new Map<string,Entry[]>();for(const entry of entries[side].values())if(!entry.used&&!entry.unreliable&&!entry.ambiguous){const found=groups.get(entry[key])??[];found.push(entry);groups.set(entry[key],found);}return groups;};
  for(const key of ["content","geometry","anchor"] as const){const left=grouped("primary",key),right=grouped("secondary",key);
   for(const value of [...left.keys()].sort()){const a=left.get(value)!,b=right.get(value);if(!b)continue;
    if(a.length===1&&b.length===1)pair(a[0]!,b[0]!,key==="content"?"unique-native-content":key==="geometry"?"unique-native-geometry":"unique-native-anchor");
    else if(key==="content")for(const entry of [...a,...b])entry.ambiguous=true;
    if(summary.rowCount&&summary.rowCount%256===0){await yieldImmediate();check();}
   }await yieldImmediate();check();
  }
  const remainingAnchors={primary:new Set([...entries.primary.values()].filter(entry=>!entry.used).map(entry=>entry.anchor)),secondary:new Set([...entries.secondary.values()].filter(entry=>!entry.used).map(entry=>entry.anchor))};
  for(const side of ["primary","secondary"] as const)for(const entry of [...entries[side].values()].filter(x=>!x.used).sort((a,b)=>a.ref.recordId.localeCompare(b.ref.recordId))){
   const other=side==="primary"?"secondary":"primary";const ambiguous=entry.ambiguous||remainingAnchors[other].has(entry.anchor);
   const reason=entry.unreliable??(ambiguous?"ambiguous-native-correspondence":!input.primary.manifest.summary.complete||!input.secondary.manifest.summary.complete?"incomplete-native-index":undefined);
   emit(reason?"unpaired":side==="primary"?"removed":"added",side==="primary"?entry:undefined,side==="secondary"?entry:undefined,reason?"unpaired":"no-counterpart",reason);
   if(summary.rowCount%256===0){await yieldImmediate();check();}
  }
 }
 const displayedRowCount=options.rowFilter?filteredRowCount:summary.rowCount;
 if(options.rowFilter)summary.filteredRowCount=filteredRowCount;
 if(offset>displayedRowCount)throw new Error("Comparison cursor is beyond the sealed comparison terminal.");
 if(offset<displayedRowCount&&!records.length)throw new DrawingDocumentCapacityError("A native comparison row exceeds the bounded response budget.");
 await input.revalidateSources();check();
 const next=offset+records.length,pageComplete=next>=displayedRowCount;
 const limitations=["Native primitive differences are candidates requiring human review, not engineering changes or quantities.",
  "Unique coordinate keys may miss near-equal geometry across quantization boundaries; no nearest-neighbour or file-order matching is used.",
  "Native image pixels, hidden OCG alternatives, soft masks, shading and unsupported text/image clip association are not compared.",
  "Styles are original native values; explicit affine alignment does not silently rescale stroke widths or font sizes.",
  "Duplicate paint occurrences and ambiguous correspondence remain unpaired; added/removed are native-evidence candidates only."];
 if(input.primary.source.parserProfile!==input.secondary.source.parserProfile)limitations.push("Parser profiles differ; comparison does not prove extraction-strategy equivalence.");
 if(!input.primary.manifest.summary.complete||!input.secondary.manifest.summary.complete)limitations.push("An incomplete native index cannot prove added/removed evidence; unmatched records remain unpaired.");
 if(filters.excludedBounds.length)limitations.push("Explicitly excluded regions are outside comparison coverage; no automatic title-block/noise removal occurs.");
 const result:DrawingDocumentRevisionPage={schemaVersion:SCHEMA,comparisonSha256,primary:input.primary.source,secondary:input.secondary.source,
  alignment:options.alignment,sheetPairing:options.sheetPairing,coordinateTolerance:options.coordinateTolerance,records,
  nextCursor:pageComplete?null:Buffer.from(JSON.stringify({version:1,comparisonSha256,offset:next})).toString("base64url"),pageComplete,summary,
  coverage:{comparisonComplete:true,scope:"native-evidence-candidates",semanticCoverage:"unavailable",nativeIndexComplete:{primary:input.primary.manifest.summary.complete,secondary:input.secondary.manifest.summary.complete},
   ...(options.rowFilter?{rowFilter:options.rowFilter}:{}),
   ...(options.textEvidenceMode?{textEvidenceMode:options.textEvidenceMode}:{}),
   ...(options.signatureStorageProfile?{signatureStorageProfile:options.signatureStorageProfile}:{}),
   filters:filters as DrawingDocumentRevisionPage["coverage"]["filters"],limitations,matchingPolicy:"unique-evidence-and-explicit-manual-pairs.v1",coordinatesPolicy:"explicit-affine-and-quantized-coordinate-keys",stylePolicy:"original-native-style-values",imagePixelComparison:"unavailable"},
  quantityEligible:false,requiresHumanReview:true,engineeringChangeProven:false};
 Object.assign(result.summary,{rowsSha256:rowsDigest.digest("hex"),signatureBytes});
 if(Buffer.byteLength(JSON.stringify(result))>PDF_REVISION_LIMITS.responseBytes)throw new DrawingDocumentCapacityError("The native comparison response exceeds its fixed byte budget.");
 return result;
 }finally{compact?.release();alignedCompact?.release();}
}
