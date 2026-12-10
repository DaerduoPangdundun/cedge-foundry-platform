import type {CadSourceIndexPins} from "./bridge_dwg_source_index.js";

/** Indexed-section read diagnostics, never proof of whole-drawing completeness. */
export interface CadAcDsReadEvidence {
  readonly schemaVersion:"cad-dwg-acds-read-evidence-v1";
  readonly scope:"indexed_sections";
  readonly status:"not_indexed"|"rejected"|"partial"|"covered_indexed";
  readonly sectionIndexed:boolean; readonly planValidated:boolean;
  readonly logicalBytes:number; readonly pageBytes:number; readonly storedPages:number;
  readonly logicalSlots:number; readonly missingSlots:number; readonly decodedPages:number;
  readonly pagesVerified:boolean; readonly allocatedSegmentsCovered:boolean; readonly parsedIndicesMatched:boolean;
  readonly pageReadError:number; readonly nativeParseError:number|null; readonly recoveryError:number|null;
  readonly sceneComplete:false; readonly quantityEligible:false;
}
export interface CadAcDsReadCatalogEvidence extends CadAcDsReadEvidence {
  readonly pins:Readonly<CadSourceIndexPins>; readonly surfaceProofSha256:string;
}
const keys=["schemaVersion","scope","status","sectionIndexed","planValidated","logicalBytes","pageBytes","storedPages","logicalSlots","missingSlots","decodedPages","pagesVerified","allocatedSegmentsCovered","parsedIndicesMatched","pageReadError","nativeParseError","recoveryError","sceneComplete","quantityEligible"] as const;
function fail():never {throw new Error("DWG AcDs read evidence: invalid fields or phase invariants");}
/** Structural only. The owned source/reader/surface binding supplies authority. */
export function parseCadAcDsReadEvidence(raw:unknown):Readonly<CadAcDsReadEvidence> {
  if(!raw||typeof raw!=="object"||Array.isArray(raw))fail();
  const v=raw as Record<string,unknown>;
  if(Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))fail();
  if(v.schemaVersion!=="cad-dwg-acds-read-evidence-v1"||v.scope!=="indexed_sections"||v.sceneComplete!==false||v.quantityEligible!==false)fail();
  for(const k of ["sectionIndexed","planValidated","pagesVerified","allocatedSegmentsCovered","parsedIndicesMatched"])if(typeof v[k]!=="boolean")fail();
  const integer=(key:string,max:number)=>{const n=v[key];if(typeof n!=="number"||!Number.isSafeInteger(n)||n<0||n>max)fail();return n;};
  const logical=integer("logicalBytes",0x2f000000),page=integer("pageBytes",0x8000),stored=integer("storedPages",1_000_000),slots=integer("logicalSlots",0x2f000000),missing=integer("missingSlots",0x2f000000),decoded=integer("decodedPages",1_000_000);
  const readError=integer("pageReadError",0xffffffff);
  for(const k of ["nativeParseError","recoveryError"])if(v[k]!==null)integer(k,0xffffffff);
  if(!v.sectionIndexed&&(v.planValidated||logical||page||stored||slots||missing||decoded||v.pagesVerified||v.allocatedSegmentsCovered||v.parsedIndicesMatched||v.nativeParseError!==null||v.recoveryError!==null))fail();
  if(!v.planValidated){if(logical||page||stored||slots||missing||decoded||v.pagesVerified||v.allocatedSegmentsCovered||v.parsedIndicesMatched)fail();}
  else if(!v.sectionIndexed||!logical||!page||!stored||slots!==Math.ceil(logical/page)||slots*page>0x2f000000||stored>slots||missing!==slots-stored||decoded>stored)fail();
  if(v.pagesVerified&&(!v.planValidated||decoded!==stored))fail();
  if(v.allocatedSegmentsCovered&&!v.pagesVerified)fail();
  if(v.nativeParseError!==null&&!v.allocatedSegmentsCovered)fail();
  if(v.parsedIndicesMatched&&(!v.allocatedSegmentsCovered||v.nativeParseError===null))fail();
  if(v.recoveryError!==null&&!v.parsedIndicesMatched)fail();
  const status=!v.sectionIndexed?"not_indexed":!v.allocatedSegmentsCovered||!v.parsedIndicesMatched||v.recoveryError===null?"rejected":missing||readError||v.nativeParseError||v.recoveryError?"partial":"covered_indexed";
  if(v.status!==status)fail();
  return Object.freeze({...v}) as unknown as Readonly<CadAcDsReadEvidence>;
}
