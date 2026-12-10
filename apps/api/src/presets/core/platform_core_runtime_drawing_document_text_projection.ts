import {createHash} from "node:crypto";
import type {DrawingDocumentTextRecord,DrawingDocumentBounds} from "#shared/applications";
import {DrawingDocumentTextMatchError as Failure,PDF_TEXT_MATCH_LIMITS as LIMITS,type DrawingDocumentCompleteNativeTextLine,
  type DrawingDocumentTextMatchBinding,type DrawingDocumentTextMatchProfile,type DrawingDocumentTextSourceRange,
  type DrawingDocumentTextGlyphBounds} from "./platform_core_runtime_drawing_document_text_contract.js";

export const drawingDocumentTextValueSha256=(value:unknown):string=>createHash("sha256").update(JSON.stringify(sorted(value))).digest("hex");
function sorted(value:unknown):unknown {return Array.isArray(value)?value.map(sorted):value&&typeof value==="object"
  ?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,v])=>[key,sorted(v)])):value;}
export const drawingDocumentTextWellFormed=(value:unknown):value is string=>typeof value==="string"&&
  [...value].every(cp=>cp.length!==1||cp.charCodeAt(0)<0xd800||cp.charCodeAt(0)>0xdfff);
const baseProfile={schemaVersion:"native-text-contribution-projection.v1" as const,normalization:"NFKC" as const,
  casing:"toLocaleLowerCase(en-US)" as const,unicodeVersion:process.versions.unicode??"unavailable",icuVersion:process.versions.icu??"unavailable",
  joinPolicy:"complete-pymupdf-native-line-order; no-inserted-whitespace-or-cross-line-join",
  contributionPolicy:"NFKD-component-lineage-with-canonical-and-lowercase-equivalence-check",
  geometryPolicy:"indexed-native-glyph-bounds-only; no-quad-invention"};
/** Bind the actual Node Unicode/ICU implementation; a changed normalization runtime changes cursors/match identities. */
export const DRAWING_DOCUMENT_TEXT_MATCH_PROFILE:DrawingDocumentTextMatchProfile=Object.freeze({...baseProfile,
  sha256:createHash("sha256").update(JSON.stringify(baseProfile)).digest("hex")});
export function normalizeDrawingDocumentTextMatchQuery(query:string):string {
  if(!process.versions.unicode||!process.versions.icu)throw new Failure("unsupported_normalization_profile","Native matches require an identifiable Node Unicode/ICU runtime.");
  if(!drawingDocumentTextWellFormed(query)||!query.length||query.length>LIMITS.queryUtf16)
    throw new Failure("invalid_request","The native decoded-text query must preserve Unicode scalar boundaries.");
  const result=query.normalize("NFKC").toLocaleLowerCase("en-US");
  if(!result.length||result.length>LIMITS.normalizedQueryUtf16)throw new Failure("invalid_request","The normalized query exceeds its bounded expansion policy.");
  return result;
}
type Contribution={atomId:number;componentIndex:number};
type Atom={id:number;glyphRef:number;recordIndex:number;recordId:string;ordinal:number;recordUtf16Start:number;recordUtf16End:number;
  spanUtf16Start:number;spanUtf16End:number;components:string[]};
type Glyph={recordId:string;glyphIndex:number;bounds:DrawingDocumentBounds;synthetic:boolean;atomIds:number[]};
type Unit={start:number;end:number;contributions:Contribution[]};
type Queue<T>=Map<string,{items:T[];offset:number}>;
function push<T>(queues:Queue<T>,key:string,value:T){let row=queues.get(key);if(!row){row={items:[],offset:0};queues.set(key,row);}row.items.push(value);}
function pop<T>(queues:Queue<T>,key:string):T {const row=queues.get(key);if(!row||row.offset===row.items.length)
  throw new Failure("normalization_mapping_unproved","Native Unicode contribution mapping could not be proven.");return row.items[row.offset++]!;}
function done<T>(queues:Queue<T>){if([...queues.values()].some(row=>row.offset!==row.items.length))
  throw new Failure("normalization_mapping_unproved","Native normalization components remain unmatched.");}
export interface PreparedDrawingDocumentNativeTextLine {
  sourceLine:DrawingDocumentCompleteNativeTextLine;normalized:string;atoms:Atom[];glyphs:Glyph[];units:Unit[];
}

/** Pure projection. Authority and complete-line coverage must already be established by the sealed loader. */
export function prepareDrawingDocumentNativeTextLine(line:DrawingDocumentCompleteNativeTextLine):PreparedDrawingDocumentNativeTextLine {
  let source="",spanOffset=0,prior:DrawingDocumentTextRecord|undefined,componentCount=0;
  const atoms:Atom[]=[],glyphs:Glyph[]=[],queues:Queue<Contribution>=new Map();
  for(const [recordIndex,row]of line.records.entries()){
    if(row.text.length>LIMITS.lineUtf16-source.length)throw new Failure("requires_capacity","Native line text exceeds the fixed projection budget before expansion.");
    if(!prior||row.spanNumber!==prior.spanNumber)spanOffset=0;
    let recordOffset=0;
    for(const [glyphIndex,glyph]of row.glyphs!.entries()){
      const ref=glyphs.length,cell:Glyph={recordId:row.id,glyphIndex,bounds:[...glyph.bounds],synthetic:glyph.synthetic===true,atomIds:[]};
      glyphs.push(cell);let glyphOffset=0;
      for(const cp of glyph.unicode){
        const components=[...cp.normalize("NFKD")];componentCount+=components.length;
        if(componentCount>LIMITS.decomposedCodePoints)throw new Failure("requires_capacity","Native Unicode decomposition exceeded its fixed budget; no fallback is authorized.");
        const atom:Atom={id:atoms.length,glyphRef:ref,recordIndex,recordId:row.id,ordinal:row.ordinal,
          recordUtf16Start:recordOffset+glyphOffset,recordUtf16End:recordOffset+glyphOffset+cp.length,
          spanUtf16Start:spanOffset+recordOffset+glyphOffset,spanUtf16End:spanOffset+recordOffset+glyphOffset+cp.length,components};
        atoms.push(atom);cell.atomIds.push(atom.id);for(const [componentIndex,value]of components.entries())push(queues,value,{atomId:atom.id,componentIndex});
        glyphOffset+=cp.length;
      }
      recordOffset+=glyph.unicode.length;
    }
    source+=row.text;spanOffset+=row.text.length;prior=row;
  }
  const decomposed=[...source.normalize("NFKD")],ordered=decomposed.map(cp=>pop(queues,cp));done(queues);
  const lowerWhole=[...decomposed.join("").toLocaleLowerCase("en-US")],perScalar:string[]=[],lineage:Array<Contribution&{sourceCp:string}>=[];
  if(lowerWhole.length>LIMITS.decomposedCodePoints)throw new Failure("requires_capacity","Native lowercase expansion exceeded its fixed scalar budget.");
  for(const [index,cp]of decomposed.entries())for(const value of cp.toLocaleLowerCase("en-US")){
    perScalar.push(value);lineage.push({sourceCp:cp,...ordered[index]!});
  }
  if(lowerWhole.length!==perScalar.length)throw new Failure("case_mapping_unproved","Context casing is outside the qualified native projection policy.");
  const loweredQueues:Queue<Contribution>=new Map();
  for(let i=0;i<lowerWhole.length;i++){
    const trace=lineage[i]!;
    if(lowerWhole[i]!==perScalar[i]&&!(trace.sourceCp==="\u03a3"&&perScalar[i]==="\u03c3"&&lowerWhole[i]==="\u03c2"))
      throw new Failure("case_mapping_unproved","Native context lowercase contributions could not be proven.");
    push(loweredQueues,lowerWhole[i]!,{atomId:trace.atomId,componentIndex:trace.componentIndex});
  }
  const normalized=source.normalize("NFKC").toLocaleLowerCase("en-US");
  if(normalized.length>LIMITS.normalizedLineUtf16)throw new Failure("requires_capacity","The normalized native line exceeds its explicit UTF-16 budget.");
  if(lowerWhole.join("").normalize("NFD")!==normalized.normalize("NFD"))
    throw new Failure("normalization_mapping_unproved","The actual Unicode runtime failed native canonical/lowercase equivalence.");
  const units:Unit[]=[];let utf16=0;
  for(const cp of normalized){units.push({start:utf16,end:utf16+cp.length,contributions:[...cp.normalize("NFD")].map(value=>pop(loweredQueues,value))});utf16+=cp.length;}
  done(loweredQueues);return {sourceLine:line,normalized,atoms,glyphs,units};
}
export interface CanonicalDrawingDocumentTextMatch {
  id:string;matchOrdinal:number;normalizedUtf16Start:number;normalizedUtf16End:number;normalizedText:string;
  lineKey:[number,number,number];lineSourceValueSha256:string;sourceRanges:DrawingDocumentTextSourceRange[];sourceDecodedText:string[];
  partialNativeCharacter:boolean;partialGlyph:boolean;syntheticGlyphPresent:boolean;bounds:DrawingDocumentBounds;glyphBounds:DrawingDocumentTextGlyphBounds[];
}

function rangesFor(atoms:Atom[],ids:Set<number>,records:DrawingDocumentTextRecord[]):DrawingDocumentTextSourceRange[] {
  const selected=[...ids].map(id=>atoms[id]!).sort((a,b)=>a.recordIndex-b.recordIndex||a.recordUtf16Start-b.recordUtf16Start);
  const result:DrawingDocumentTextSourceRange[]=[];
  for(const atom of selected){const last=result.at(-1),row=records[atom.recordIndex]!;
    if(last&&last.recordId===atom.recordId&&last.recordUtf16End===atom.recordUtf16Start){last.recordUtf16End=atom.recordUtf16End;last.spanUtf16End=atom.spanUtf16End;}
    else result.push({recordId:row.id,ordinal:row.ordinal,spanNumber:row.spanNumber,partNumber:row.partNumber,
      recordUtf16Start:atom.recordUtf16Start,recordUtf16End:atom.recordUtf16End,spanUtf16Start:atom.spanUtf16Start,spanUtf16End:atom.spanUtf16End});
  }
  return result;
}

/** Incremental output: a frequent one-character query does not materialize all its page/line matches. */
export function* iterateDrawingDocumentNativeTextMatches(prepared:PreparedDrawingDocumentNativeTextLine,binding:DrawingDocumentTextMatchBinding,
  normalizedQuery:string,fromMatchOrdinal=0):Generator<CanonicalDrawingDocumentTextMatch> {
  const {normalized,atoms,glyphs,units,sourceLine}=prepared,boundaries=new Set(units.flatMap(u=>[u.start,u.end]));
  let position=0,ordinal=0;
  for(;;){const start=normalized.indexOf(normalizedQuery,position);if(start<0)return;const end=start+normalizedQuery.length;
    if(!boundaries.has(start)||!boundaries.has(end))throw new Failure("invalid_request","A match would split a native Unicode scalar.");
    if(ordinal>=fromMatchOrdinal){
      const components=new Map<number,Set<number>>();
      for(const unit of units)if(unit.start>=start&&unit.end<=end)for(const item of unit.contributions){
        let set=components.get(item.atomId);if(!set){set=new Set();components.set(item.atomId,set);}set.add(item.componentIndex);
      }
      const ids=new Set(components.keys()),ranges=rangesFor(atoms,ids,sourceLine.records);
      const cells=[...new Set([...ids].map(id=>atoms[id]!.glyphRef))].sort((a,b)=>a-b).map(index=>glyphs[index]!);
      const bounds:DrawingDocumentBounds=[Math.min(...cells.map(c=>c.bounds[0])),Math.min(...cells.map(c=>c.bounds[1])),
        Math.max(...cells.map(c=>c.bounds[2])),Math.max(...cells.map(c=>c.bounds[3]))];
      const partialNativeCharacter=[...components].some(([id,set])=>set.size<atoms[id]!.components.length);
      const identity={sourceSha256:binding.sourceSha256,pageNumber:binding.pageNumber,pageFingerprint:binding.pageFingerprint,
        parserProfile:binding.parserProfile,projectionProfileSha256:DRAWING_DOCUMENT_TEXT_MATCH_PROFILE.sha256,
        lineKey:sourceLine.lineKey,normalizedQuery,normalizedUtf16:[start,end],ranges};
      yield {id:"pdf-text-match:"+createHash("sha256").update(JSON.stringify(identity)).digest("hex"),matchOrdinal:ordinal,
        normalizedUtf16Start:start,normalizedUtf16End:end,normalizedText:normalized.slice(start,end),lineKey:sourceLine.lineKey,
        lineSourceValueSha256:sourceLine.valueSha256,sourceRanges:ranges,
        sourceDecodedText:ranges.map(r=>sourceLine.records.find(row=>row.id===r.recordId)!.text.slice(r.recordUtf16Start,r.recordUtf16End)),
        partialNativeCharacter,partialGlyph:partialNativeCharacter||cells.some(c=>c.atomIds.some(id=>!ids.has(id))),
        syntheticGlyphPresent:cells.some(c=>c.synthetic),bounds,
        glyphBounds:cells.map(c=>({recordId:c.recordId,glyphIndex:c.glyphIndex,bounds:[...c.bounds],synthetic:c.synthetic}))};
    }
    ordinal++;position=start+(normalized.codePointAt(start)!>0xffff?2:1);
  }
}
