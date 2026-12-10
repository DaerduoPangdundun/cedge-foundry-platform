import {setImmediate as immediate} from "node:timers/promises";
import type {DrawingDocumentBounds,DrawingDocumentLegacyTextMatchPage} from "#shared/applications";
import type {PlatformToolRun} from "../../core/runtime/platform_runtime_services.js";
import {recordValue,toolCall} from "./platform_core_runtime_tool_helpers.js";
import {PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL as TOOL} from "./platform_core_runtime_drawing_document_descriptor.js";
import {withDrawingHeavyWorker,DrawingHeavyWorkerBusyError} from "./drawing_heavy_worker_admission.js";
import {drawingDocumentViewAffine} from "./platform_core_runtime_drawing_document_index_query.js";
import {pdfIndexFrame} from "./platform_core_runtime_drawing_document_index_storage.js";
import {DrawingDocumentTextMatchError as Failure,PDF_TEXT_MATCH_SCHEMA,PDF_TEXT_MATCH_LIMITS as LIMITS,
  parseDrawingDocumentTextMatchRequest,drawingDocumentTextMatchRequestSchema,type DrawingDocumentTextMatchRequest,
  type DrawingDocumentTextMatchPage,type DrawingDocumentTextMatch,type DrawingDocumentTextCursorPosition} from "./platform_core_runtime_drawing_document_text_contract.js";
import {DRAWING_DOCUMENT_TEXT_MATCH_PROFILE as PROFILE,normalizeDrawingDocumentTextMatchQuery,prepareDrawingDocumentNativeTextLine,
  iterateDrawingDocumentNativeTextMatches,drawingDocumentTextValueSha256,type CanonicalDrawingDocumentTextMatch} from "./platform_core_runtime_drawing_document_text_projection.js";
import {openSealedDrawingDocumentTextSearchSource,requireDrawingDocumentTextSource,DrawingDocumentSealedTextReader,
  closeDrawingDocumentTextSearchSource,DrawingDocumentTextReadWindowError,type DrawingDocumentTextSource,type DrawingDocumentTextMatchDependencies} from "./platform_core_runtime_drawing_document_text_source.js";
import {openDrawingDocumentTextMatchCursor,sealDrawingDocumentTextMatchCursor} from "./platform_core_runtime_drawing_document_text_cursor.js";

import {PDF_NATIVE_TEXT_DIRECTORY_MODE,PDF_NATIVE_TEXT_DIRECTORY_MATCH_SCHEMA,DrawingDocumentTextDirectoryError} from "./platform_core_runtime_drawing_document_text_directory.js";
function transformBounds(b:DrawingDocumentBounds,m:ReturnType<typeof drawingDocumentViewAffine>):DrawingDocumentBounds {
  const points=[[b[0],b[1]],[b[0],b[3]],[b[2],b[1]],[b[2],b[3]]].map(([x,y])=>[m[0]*x!+m[2]*y!+m[4],m[1]*x!+m[3]*y!+m[5]]);
  return [Math.min(...points.map(p=>p[0]!)),Math.min(...points.map(p=>p[1]!)),Math.max(...points.map(p=>p[0]!)),Math.max(...points.map(p=>p[1]!))];
}
function viewMatch(match:CanonicalDrawingDocumentTextMatch,affine:ReturnType<typeof drawingDocumentViewAffine>):DrawingDocumentTextMatch {
  const {bounds,glyphBounds,...native}=match;
  return {...native,geometry:{kind:"native_glyph_axis_aligned_bounds",bounds:transformBounds(bounds,affine),canonicalBounds:[...bounds],
    glyphBounds:glyphBounds.map(g=>({...g,bounds:transformBounds(g.bounds,affine)})),coordinateSpace:"view",quadStatus:"not_present_in_frozen_index",
    quadEvidence:[],visibility:"unknown",clipAssociation:"unavailable",inkOutline:"unavailable"},quantityEligible:false,requiresHumanReview:true};
}
const intersects=(a:DrawingDocumentBounds,b:DrawingDocumentBounds)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];

/** Already admitted. A source handle is server-created and cannot be supplied through request JSON. */
export async function queryDrawingDocumentTextMatches(source:DrawingDocumentTextSource,requestValue:DrawingDocumentTextMatchRequest):Promise<DrawingDocumentTextMatchPage> {
  const state=requireDrawingDocumentTextSource(source),request=drawingDocumentTextMatchRequestSchema.parse(requestValue),signal=state.signal;
  for(const [field,expected]of Object.entries({fileId:source.source.fileId,expectedSourceSha256:source.binding.sourceSha256,pageNumber:source.binding.pageNumber,
    indexResultId:source.binding.indexResultId,indexResultSha256:source.binding.indexResultSha256}))
    if((request as unknown as Record<string,unknown>)[field]!==expected)throw new Failure("source_binding_mismatch","The query differs from the server-opened immutable native source.");
  if(request.sourceResourceId!==undefined&&request.sourceResourceId!==source.source.resourceId
    ||request.expectedPageFingerprint!==undefined&&request.expectedPageFingerprint!==source.binding.pageFingerprint)
    throw new Failure("source_binding_mismatch","The query resource/canonical frame differs from the exact authorized source.");
  const normalizedQuery=normalizeDrawingDocumentTextMatchQuery(request.text),filters={text:request.text,normalizedText:normalizedQuery,
    rotation:request.rotation,...(request.bounds?{bounds:request.bounds}:{}),...(request.layer!==undefined?{layer:request.layer}:{}),limit:request.limit,scanRecords:request.scanRecords,...(request.searchMode?{searchMode:request.searchMode}:{})};
  const directory=request.searchMode===PDF_NATIVE_TEXT_DIRECTORY_MODE?state.directory:undefined;
  if(request.searchMode===PDF_NATIVE_TEXT_DIRECTORY_MODE&&!directory)throw new Failure("text_directory_unavailable","This immutable index has no qualified original-stream native text directory; explicitly choose legacy search before a new request.");
  const cursorBindingSha256=drawingDocumentTextValueSha256({namespace:"native-text-matches",schemaVersion:directory?PDF_NATIVE_TEXT_DIRECTORY_MATCH_SCHEMA:PDF_TEXT_MATCH_SCHEMA,...(directory?{searchMode:request.searchMode,directory:directory.descriptor}:{}),
    authority:state.authorityBinding,projectionProfile:PROFILE,query:filters,limits:LIMITS});
  let position:DrawingDocumentTextCursorPosition=request.cursor?openDrawingDocumentTextMatchCursor(cursorBindingSha256,request.cursor):
    {recordOrdinal:0,matchOrdinal:0,prefix:{textRecords:0,textCodePoints:0,otherRecords:0}};
  const summary=state.manifest.summary;
  directory?.assertPrefix(position);
  if(position.recordOrdinal>source.recordCount||position.prefix.textRecords>summary.textCount||position.prefix.textCodePoints>summary.textCharacters
    ||position.prefix.otherRecords>source.recordCount-summary.textCount||position.recordOrdinal===source.recordCount&&(position.matchOrdinal||position.lineValueSha256))
    throw new Failure("cursor_invalid","The native match cursor is outside this exact sealed footer.");
  signal?.throwIfAborted();await state.revalidate();
  // Run the real existing governed origin guard only after the independent cursor
  // MAC/profile binding is accepted. Bad cursors never load a native chunk.
  await state.legacyGuard();signal?.throwIfAborted();
  const reader=new DrawingDocumentSealedTextReader(source),affine=drawingDocumentViewAffine(source.coordinateFrame,request.rotation);
  const base=state.manifest.header.coordinateFrame,swaps=request.rotation===90||request.rotation===270;
  const coordinateFrame=pdfIndexFrame(source.binding.sourceSha256,{...base,width:swaps?base.height:base.width,height:swaps?base.width:base.height,
    rotation:((base.rotation+request.rotation)%360) as typeof base.rotation});
  const matches:DrawingDocumentTextMatch[]=[];let responseBytes=0,scannedRecords=0,scannedLines=0,directorySkippedRecords=0;
  const scanStartOrdinal=position.recordOrdinal;let stopReason:DrawingDocumentTextMatchPage["coverage"]["stopReason"]="index_end";
  const prefix={...position.prefix};
  outer:while(position.recordOrdinal<source.recordCount){
    signal?.throwIfAborted();
    if(directory){
      const next=directory.nextTextOrEnd(position.recordOrdinal);
      if(next>position.recordOrdinal){if(position.matchOrdinal||position.lineValueSha256)throw new Failure("cursor_invalid","A native match continuation cannot point into a producer-verified non-text gap.");
        const skipped=next-position.recordOrdinal;prefix.otherRecords+=skipped;directorySkippedRecords+=skipped;
        position={recordOrdinal:next,matchOrdinal:0,prefix:{...prefix}};await immediate();signal?.throwIfAborted();continue;}
    }
    if(scannedRecords>=request.scanRecords){stopReason="scan_window";break;}
    if(reader.expired()){if(scannedRecords||matches.length){stopReason="deadline";break;}throw new Failure("requires_capacity","The native text scan expired before safe progress.");}
    if(!reader.canReadOrdinal(position.recordOrdinal)){
      if(scannedRecords||matches.length){stopReason="read_window";break;}throw new Failure("requires_capacity","The native scan cannot advance within its sealed read window.");
    }
    let row;
    try {row=await reader.row(position.recordOrdinal);}catch(error){
      if(error instanceof DrawingDocumentTextReadWindowError&&scannedRecords){stopReason=error.windowKind;break;}throw error;
    }
    if(!row)throw new Failure("index_integrity","The sealed directory ended before its record footer.");
    if(row.kind!=="text"){
      if(position.matchOrdinal||position.lineValueSha256)throw new Failure("cursor_invalid","The match cursor no longer refers to a native text line.");
      prefix.otherRecords++;position={recordOrdinal:row.ordinal+1,matchOrdinal:0,prefix:{...prefix}};scannedRecords++;
    }else {
      let line;
      try {line=await reader.line(position.recordOrdinal);}catch(error){
        // Prior complete lines/records remain usable. The cursor stays at this
        // exact native line start and preserves its uncommitted prefix/match
        // position; partial row reads never advance decoded span offsets.
        if(error instanceof DrawingDocumentTextReadWindowError&&scannedRecords){stopReason=error.windowKind;break;}throw error;
      }
      directory?.assertLine(line,reader.lineBookends(line));
      scannedLines++;scannedRecords+=line.records.length;
      if(position.lineValueSha256&&position.lineValueSha256!==line.valueSha256)throw new Failure("cursor_invalid","The complete native line values differ from the cursor's immutable source fingerprint.");
      const prepared=prepareDrawingDocumentNativeTextLine(line),rows=new Map(line.records.map(r=>[r.id,r]));let produced=0;
      for(const native of iterateDrawingDocumentNativeTextMatches(prepared,source.binding,normalizedQuery,position.matchOrdinal)){
        signal?.throwIfAborted();if(++produced%32===0)await immediate();signal?.throwIfAborted();
        const match=viewMatch(native,affine);
        if(match.sourceRanges.length>LIMITS.matchSourceRanges)throw new Failure("requires_capacity","Exact native source ranges exceed the bounded per-match evidence budget.");
        if(request.layer!==undefined&&match.sourceRanges.some(r=>rows.get(r.recordId)!.layer!==request.layer)
          ||request.bounds&&!intersects(match.geometry.bounds,request.bounds))continue;
        const next={recordOrdinal:line.startOrdinal,matchOrdinal:match.matchOrdinal,lineValueSha256:line.valueSha256,prefix:{...prefix}};
        if(reader.expired()){
          if(!matches.length)throw new Failure("requires_capacity","Native projection exceeded its bounded deadline before a safe result.");
          position=next;stopReason="deadline";break outer;
        }
        if(matches.length>=request.limit){position=next;stopReason="match_window";break outer;}
        const bytes=Buffer.byteLength(JSON.stringify(match));
        if(bytes>LIMITS.responseBytes-8192)throw new Failure("requires_capacity","One exact native match exceeds the bounded response; no approximate result or OCR is authorized.");
        if(responseBytes+bytes>LIMITS.responseBytes-8192){position=next;stopReason="response_window";break outer;}
        matches.push(match);responseBytes+=bytes;
      }
      prefix.textRecords+=line.records.length;prefix.textCodePoints+=line.records.reduce((sum,r)=>sum+[...r.text].length,0);
      position={recordOrdinal:line.nextOrdinal,matchOrdinal:0,prefix:{...prefix}};
    }
    await immediate();signal?.throwIfAborted();
  }
  const complete=position.recordOrdinal===source.recordCount;
  if(prefix.textRecords>summary.textCount||prefix.textCodePoints>summary.textCharacters||prefix.otherRecords>summary.recordCount-summary.textCount)
    throw new Failure("index_footer_mismatch","Verified native prefix counts exceed the exact sealed footer.");
  if(complete&&(prefix.textRecords!==summary.textCount||prefix.textCodePoints!==summary.textCharacters||prefix.otherRecords+prefix.textRecords!==summary.recordCount))
    throw new Failure("index_footer_mismatch","The verified native text stream does not match its exact sealed footer counts.");
  signal?.throwIfAborted();await state.revalidate();signal?.throwIfAborted();
  const legacy:DrawingDocumentLegacyTextMatchPage={schemaVersion:PDF_TEXT_MATCH_SCHEMA,operation:"search_matches",binding:{...source.binding},
    coordinateFrame,canonicalFrame:structuredClone(source.coordinateFrame),profile:{...PROFILE},
    qualification:{parserProfile:source.qualification.parserProfile,receiptSha256:source.qualification.qualificationReceiptSha256,scope:source.qualification.scope},
    matches,nextCursor:complete?null:sealDrawingDocumentTextMatchCursor(cursorBindingSha256,position),pageComplete:complete,
    coverage:{indexComplete:true,nativeTextComplete:true,scanStartOrdinal,nextScanOrdinal:position.recordOrdinal,scannedRecords,scannedLines,
      ...reader.stats(),totalRecordCount:source.recordCount,stopReason:complete?"index_end":stopReason,readingOrder:"native-line-order-only",semanticCoverage:"unavailable"},
    filters,sourceRangePolicy:"record-local and complete-span decoded-native UTF-16; not PDF operator/byte/CID/GID offsets",quantityEligible:false,requiresHumanReview:true};
  const result:DrawingDocumentTextMatchPage=directory?{...legacy,schemaVersion:PDF_NATIVE_TEXT_DIRECTORY_MATCH_SCHEMA,mode:PDF_NATIVE_TEXT_DIRECTORY_MODE,
    directory:{schemaVersion:directory.descriptor.schemaVersion,sha256:directory.descriptor.payload.sha256,producerProfile:directory.descriptor.producerProfile,qualificationReceiptSha256:directory.descriptor.qualificationReceiptSha256,verification:"producer-sealed-complete-lines",nonTextIntegrity:"verified-at-index-production"},
    coverage:{...legacy.coverage,directorySkippedRecords},filters:{...legacy.filters,searchMode:PDF_NATIVE_TEXT_DIRECTORY_MODE}}:legacy;
  if(Buffer.byteLength(JSON.stringify(result))>LIMITS.responseBytes)throw new Failure("requires_capacity","The exact native match envelope exceeds the bounded result policy.");
  return result;
}

/** Central dispatcher already owns the shared heavy lease. Do not acquire another here. */
export async function createDrawingDocumentTextMatchToolRun(input:unknown,dependencies:DrawingDocumentTextMatchDependencies,
  options:{signal?:AbortSignal;now?:()=>number}={}):Promise<PlatformToolRun> {
  const completed=(result:Record<string,unknown>,summary:string):PlatformToolRun=>({tool:TOOL,call:toolCall(TOOL,input,summary),result});
  let openedSource:DrawingDocumentTextSource|undefined;
  try {
    options.signal?.throwIfAborted();const request=parseDrawingDocumentTextMatchRequest(recordValue(input));
    normalizeDrawingDocumentTextMatchQuery(request.text);
    const source=await openSealedDrawingDocumentTextSearchSource(input,request,dependencies,options);openedSource=source;
    const textMatches=await queryDrawingDocumentTextMatches(source,request);
    return completed({ok:true,kind:"drawing_document",operation:"search_matches",projectId:source.source.projectId,source:{...source.source},
      page:{...textMatches.coordinateFrame,coordinateFrame:textMatches.coordinateFrame},textMatches,artifacts:[],quantityEligible:false,requiresHumanReview:true,
      guidance:"Exact ranges refer to sealed native decoded Unicode across complete native spans/parts. Available geometry is indexed glyph bbox evidence; native engine cells, visible clipping and ink outlines are unavailable. Continue the authenticated cursor for more matches or scan progress; resource limits do not authorize OCR/VLM."},
      `Read ${textMatches.matches.length} exact native decoded-text matches in the authorized bounded scan.`);
  } catch(error){
    if(options.signal?.aborted)throw error;
    const failure=error instanceof Failure||error instanceof DrawingDocumentTextDirectoryError?error:new Failure("native_text_unavailable","The sealed native text-match source or index is unavailable.");
    return completed({ok:false,kind:"drawing_document",operation:"search_matches",code:failure.code,error:failure.message,
      ...(error instanceof DrawingHeavyWorkerBusyError?{retryable:true,retryAfterMs:error.retryAfterMs}:{}),artifacts:[],quantityEligible:false,requiresHumanReview:true},
      "Bounded native decoded-text matching failed.");
  }finally {if(openedSource)await closeDrawingDocumentTextSearchSource(openedSource);}
}
/** Standalone direct server callers use this wrapper; central admitted dispatch uses create… above. */
export function createDrawingDocumentTextMatchToolRunWithAdmission(input:unknown,dependencies:DrawingDocumentTextMatchDependencies,
  options:{signal?:AbortSignal;now?:()=>number}={}):Promise<PlatformToolRun>{
  return withDrawingHeavyWorker(()=>createDrawingDocumentTextMatchToolRun(input,dependencies,options),options.signal);
}
