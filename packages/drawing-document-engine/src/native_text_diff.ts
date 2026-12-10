import {z} from "zod";
import {parsePdfIndexRecord, pdfCanonicalFrameSchema} from "./index_contract.js";
import {visualPolicySchema} from "./request_contract.js";
import type {DrawingDocumentTextRecord} from "./index_types.js";

const seal=z.string().regex(/^[a-f0-9]{64}$/u);
const source=z.object({sourceSha256:seal,indexManifestSha256:seal,parserProfile:z.string().min(1).max(256),
  frame:pdfCanonicalFrameSchema.strict(),records:z.array(z.unknown()).max(512)}).strict();
const request=z.object({primary:source,secondary:source,matrix:z.unknown(),positionTolerancePagePoints:z.number().finite().min(0).max(100)}).strict();
type Ref={id:string;ordinal:number;bounds:[number,number,number,number];text:string};
export interface DrawingDocumentNativeTextDifference {
  normalizedText:string;
  classification:"same_text_same_position"|"same_text_moved"|"unmatched_primary"|"unmatched_secondary"|"ambiguous";
  primary:Ref[];secondary:Ref[];
  centerDistancePagePoints?:number;
}

/** Compare only the provided native fragments. Callers must independently verify
 * the input seals and inventory completeness; this pure function performs no IO.
 * Duplicate text is deliberately never paired by arbitrary or nearest order. */
export function compareDrawingDocumentNativeText(input:unknown) {
  const value=request.parse(input),matrix=visualPolicySchema.parse({pairingConfirmed:true,matrix:value.matrix}).matrix;
  let inputTextBytes=0,inputRecordBytes=0;
  const encoder=new TextEncoder();
  const groups=new Map<string,{primary:Ref[];secondary:Ref[]}>(),ignoredEmpty={primary:0,secondary:0};
  for(const side of ["primary","secondary"] as const){
    const ids=new Set<string>(),ordinals=new Set<number>();
    for(const candidate of value[side].records){
      const recordBytes=encoder.encode(JSON.stringify(candidate)).length;inputRecordBytes+=recordBytes;
      if(recordBytes>32*1024||inputRecordBytes>2*1024*1024)throw new Error("Native text comparison exceeds its native-record byte budget.");
      const parsed=parsePdfIndexRecord(candidate);
      if(parsed.kind!=="text")throw new Error("Native text comparison accepts only validated text records.");
      const record=parsed as DrawingDocumentTextRecord;
      if(ids.has(record.id)||ordinals.has(record.ordinal))throw new Error("Duplicate record identity in native text inventory.");
      ids.add(record.id);ordinals.add(record.ordinal);
      inputTextBytes+=encoder.encode(record.text).length;
      if(inputTextBytes>64*1024)throw new Error("Native text comparison exceeds its 64 KiB text budget.");
      const normalized=record.text.normalize("NFKC").replace(/\s+/gu," ").trim();
      if(!normalized){ignoredEmpty[side]++;continue;}
      let group=groups.get(normalized);if(!group){group={primary:[],secondary:[]};groups.set(normalized,group);}
      group[side].push({id:record.id,ordinal:record.ordinal,bounds:[...record.bounds],text:record.text});
    }
  }
  const differences:DrawingDocumentNativeTextDifference[]=[];
  for(const normalizedText of [...groups.keys()].sort()){
    const group=groups.get(normalizedText)!;
    for(const side of ["primary","secondary"] as const)group[side].sort((a,b)=>a.ordinal-b.ordinal||(a.id<b.id?-1:a.id>b.id?1:0));
    let classification:DrawingDocumentNativeTextDifference["classification"],centerDistancePagePoints:number|undefined;
    if(group.primary.length>1||group.secondary.length>1)classification="ambiguous";
    else if(!group.primary.length)classification="unmatched_secondary";
    else if(!group.secondary.length)classification="unmatched_primary";
    else {
      const p=group.primary[0]!.bounds,s=group.secondary[0]!.bounds,px=(p[0]+p[2])/2,py=(p[1]+p[3])/2,sx=(s[0]+s[2])/2,sy=(s[1]+s[3])/2;
      const [a,b,c,d,e,f]=matrix;
      centerDistancePagePoints=Math.hypot(px-(a*sx+c*sy+e),py-(b*sx+d*sy+f));
      classification=centerDistancePagePoints<=value.positionTolerancePagePoints?"same_text_same_position":"same_text_moved";
    }
    differences.push({normalizedText,classification,...group,...(centerDistancePagePoints===undefined?{}:{centerDistancePagePoints})});
  }
  const evidence=(side:"primary"|"secondary")=>{const {records,...metadata}=value[side];return{...metadata,providedRecordCount:records.length};};
  const result={schemaVersion:"drawing-document-native-text-difference.v1" as const,
    coverageScope:"provided-native-text-fragments" as const,documentComplete:false as const,
    positionBasis:"aligned-native-record-box-centers" as const,
    normalization:"NFKC-whitespace-collapse-case-preserved" as const,matrix,positionTolerancePagePoints:value.positionTolerancePagePoints,
    primary:evidence("primary"),secondary:evidence("secondary"),ignoredEmpty,differences,
    requiresHumanReview:true as const,quantityEligible:false as const,
    limitations:["Input seals require independent revalidation.","Unmatched fragments are not proven whole-page additions or deletions.",
      "No OCR, outlined-text recognition, cross-fragment sentence matching, font/style comparison or engineering interpretation.",
      "Position compares aligned record-box centers, not exact glyph geometry."]};
  if(encoder.encode(JSON.stringify(result)).length>512*1024)throw new Error("Native text comparison exceeds its 512 KiB result budget.");
  return result;
}
