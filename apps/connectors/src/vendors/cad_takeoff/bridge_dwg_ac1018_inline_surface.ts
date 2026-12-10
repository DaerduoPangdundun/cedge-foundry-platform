import {cadCatalogJsonEquals} from "./bridge_dwg_catalog_writer.js";
import {createHash} from "node:crypto";
import {MAX_CAD_DWG_BS_OBJECT_SECTION_BYTES,cadSourceIndexDwgVersion,cadSourceIndexObjectHeaderEncoding,isCadSourceIndexProofForReceipt,type CadSourceIndexProof,type CadSourceIndexReceipt} from "./bridge_dwg_source_index.js";
import {isCadSourceClassInventoryForReceipt,type CadSourceClassInventory} from "./bridge_dwg_source_class_inventory.js";
import type {SourceObjectIdentity} from "./bridge_dwg_source_object_observer.js";
import {snapshotCadSurfaceAppearance,validateCadSurfaceAppearance,type CadSurfaceSourceAppearance} from "./bridge_dwg_surface_appearance.js";
import {validCadDwgSabEnvelope} from "./bridge_dwg_sab_envelope.js";
import {indexedClassCatalogAdmission} from "./bridge_dwg_source_class_inventory.js";
import {validCadSourceIndexDigest} from "./bridge_dwg_source_index.js";
import type {LibreDwgClassCatalog} from "./bridge_dwg_catalog_types.js";

export const MAX_CAD_AC1018_INLINE_SURFACE_BYTES=512*1024*1024;
const families=new Set(["EXTRUDEDSURFACE","LOFTEDSURFACE","REVOLVEDSURFACE","SWEPTSURFACE","PLANESURFACE"]);
function fail(why:string):never{throw new Error(`AC1018 inline surface: ${why}`);}
function fields(raw:unknown,keys:readonly string[]):Record<string,unknown>{
  if(!raw||typeof raw!=="object"||Array.isArray(raw))fail("invalid object");
  const value=raw as Record<string,unknown>;
  if(Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))fail("invalid fields");return value;
}
function integer(v:unknown,min:number,max:number):number{if(typeof v!=="number"||!Number.isSafeInteger(v)||v<min||v>max)fail("integer bounds");return v;}
function hex(v:unknown,max:number):Buffer{if(typeof v!=="string"||!v.length||v.length%2||v.length>max*2||!/^[0-9A-F]+$/u.test(v))fail("canonical hex");return Buffer.from(v,"hex");}
function digest(bytes:Buffer):string{return createHash("sha256").update(bytes).digest("hex");}
class Bits {
  constructor(readonly bytes:Buffer,public at:number,readonly end:number){if(at<0||at>end||end>bytes.length*8)fail("bit range");}
  get(n:number):number{if(!Number.isInteger(n)||n<0||n>32||n>this.end-this.at)fail("bit boundary");let value=0;for(let i=0;i<n;++i,++this.at)value=value*2+((this.bytes[this.at>>3]>>(7-this.at%8))&1);return value;}
  le(n:number):number{let value=0;for(let i=0;i<n;++i)value+=this.get(8)*2**(8*i);return value;}
  bs():number{const code=this.get(2);return code===0?this.le(2):code===1?this.get(8):code===2?0:256;}
}
function crc(bytes:Buffer,start:number,end:number):number{let value=0xc0c1;for(let i=start;i<end;++i){value^=bytes[i];for(let j=0;j<8;++j)value=(value>>1)^((value&1)?0xa001:0);}return value;}
/** Recheck every logical Handles entry and indexed object against the same
 * branded proof used by the catalog observer. No format auto-detection. */
function verifySections(map:Buffer,objects:Buffer,proof:CadSourceIndexProof):readonly number[]{
  let at=0,index=0,last=0n;const dataBits:number[]=[];
  const modular=(end:number,signed:boolean):bigint=>{let value=0n;for(let shift=0;shift<(signed?35:56);shift+=7){if(at>=end)fail("modular bounds");const byte=map[at++];if(!(byte&128)){value|=BigInt(byte&(signed?63:127))<<BigInt(shift);if(signed&&value>0x7fffffffn)fail("signed modular range");return signed&&(byte&64)?-value:value;}value|=BigInt(byte&127)<<BigInt(shift);}return fail("modular width");};
  for(;;){
    const start=at;if(map.length-at<4)fail("Handles page prefix");const size=map.readUInt16BE(at);at+=2;const end=start+size;
    if(size<2||size>2040||end+2>map.length||crc(map,start,end)!==map.readUInt16BE(end))fail("Handles page CRC or size");
    let handle=0n,address=0;
    while(at<end){
      const delta=modular(end,false);if(delta<=0n)fail("handle delta");handle+=delta;
      const displacement=Number(modular(end,true));address+=displacement;
      const row=proof.records[index++];
      if(!row||handle<=last||handle>0xffffffffffffffffn||handle.toString(16).toUpperCase()!==row.handle||address!==row.offset)fail("Handles/index identity");last=handle;
      let pos=address,objectSize=0,done=false;
      for(let shift=0;shift<=15;shift+=15){if(pos<0||objects.length-pos<2)fail("MS bounds");const word=objects.readUInt16LE(pos);pos+=2;objectSize+=(word&32767)*2**shift;if(!(word&32768)){done=true;break;}}
      const objectEnd=pos+objectSize;
      if(!done||!objectSize||pos!==row.bodyOffset||objectSize!==row.size||objectEnd+2>objects.length||crc(objects,address,objectEnd)!==objects.readUInt16LE(objectEnd))fail("object size or CRC");
      const bits=new Bits(objects,pos*8,objectEnd*8);if(bits.bs()!==row.rawType)fail("source raw type");const count=bits.le(4);
      if(count>objectSize*8)fail("source data bits");const own=bits.get(8);if(own>>4||(own&15)<1||(own&15)>8)fail("self handle header");
      let self=0n;for(let i=0;i<(own&15);++i)self=(self<<8n)|BigInt(bits.get(8));
      if(self!==handle||bits.at-pos*8>count)fail("self handle or bit boundary");dataBits.push(count);
    }
    if(at!==end)fail("Handles page tail");at=end+2;
    if(size===2){if(at!==map.length||index!==proof.objectCount)fail("complete logical index required");return Object.freeze(dataBits);}
  }
}
function sliced(bytes:Buffer,start:number,count:number):Buffer{const bits=new Bits(bytes,start,start+count*8),out=Buffer.alloc(count);for(let i=0;i<count;++i)out[i]=bits.get(8);return out;}
function handle(raw:unknown):string{if(raw===undefined||raw===null)return "";if(!Array.isArray(raw)||raw.length<3||raw.length>4)fail("source handle");return integer(raw.at(-1),1,Number.MAX_SAFE_INTEGER).toString(16).toUpperCase();}
export interface CadAc1018SourceTransparency {
  readonly schemaVersion:"cad-dwg-source-color-transparency-v1";
  readonly alphaRaw:number;readonly alphaType:number;readonly alpha:number;
}
function appearance(raw:Record<string,unknown>){
  if(!raw.color||typeof raw.color!=="object"||Array.isArray(raw.color))fail("source color");
  const color=raw.color as Record<string,unknown>;
  if(Object.keys(color).some(k=>!["index","raw","rgb","flag","name","alpha_raw","alpha_type","alpha"].includes(k)))fail("unhandled source color field");
  const {alpha_raw,alpha_type,alpha,...legacyColor}=color;
  let sourceColorTransparency:Readonly<CadAc1018SourceTransparency>|null=null;
  if(alpha_raw!==undefined||alpha_type!==undefined||alpha!==undefined){
    const alphaRaw=integer(alpha_raw,0,0xffffffff),alphaType=integer(alpha_type,0,3),value=integer(alpha,0,255);
    if(Math.floor(alphaRaw/0x1000000)!==alphaType||alphaRaw%0x1000000!==value)fail("inconsistent source transparency");
    sourceColorTransparency=Object.freeze({schemaVersion:"cad-dwg-source-color-transparency-v1",alphaRaw,alphaType,alpha:value});
  }
  const sourceAppearance=validateCadSurfaceAppearance(snapshotCadSurfaceAppearance({color:legacyColor,invisible:raw.invisible,linewt:raw.linewt,ltype_scale:raw.ltype_scale,ltype_flags:raw.ltype_flags,ltype:raw.ltype}));
  return {sourceAppearance,sourceColorTransparency};
}
export interface CadAc1018InlineSurfaceRecord {
  readonly entityType:string;readonly classId:number;readonly handle:string;readonly ownerHandle:string;readonly layerHandle:string;
  readonly sourceObjectIndex:number;readonly sourceObjectSize:number;readonly sourceEntityMode:0|1|2|null;
  readonly sourceAppearance:Readonly<CadSurfaceSourceAppearance>;readonly acisDataBytes:number;readonly acisDataSha256:string;
  /** Raw source facts; this field does not claim resolved/rendered opacity. */
  readonly sourceColorTransparency:Readonly<CadAc1018SourceTransparency>|null;
  readonly sourceObjectOffset:number;readonly sourceBodyOffset:number;readonly sabStartLogicalObjectBit:number;readonly quantityEligible:false;
}
export interface CadAc1018InlineSurfaceEvidence {
  readonly schemaVersion:"cad-dwg-inline-custom-surface-payloads-v1";readonly scope:"indexed_objects";
  readonly storageDomain:"inline_custom_surface_object";readonly sourceDwgVersion:"AC1018";readonly producerDwgVersion:31;
  readonly sceneComplete:false;readonly quantityEligible:false;readonly pins:CadSourceIndexReceipt["pins"];
  readonly inlineSurfaceProofSha256:string;readonly sourceIndexJsonl:string;readonly producerProofJsonl:string;
  readonly records:readonly Readonly<CadAc1018InlineSurfaceRecord>[];
}
type Binding={proof:CadSourceIndexProof;receipt:Readonly<CadSourceIndexReceipt>;inventory:Readonly<CadSourceClassInventory>;committed:boolean};
const bindings=new WeakMap<object,Binding>();
export function isCadAc1018InlineSurfaceEvidenceForInventory(value:unknown,inventory:unknown):value is Readonly<CadAc1018InlineSurfaceEvidence>{
  if(!value||typeof value!=="object")return false;const b=bindings.get(value);
  return Boolean(b?.committed&&b.inventory===inventory&&isCadSourceIndexProofForReceipt(b.proof,b.receipt)&&isCadSourceClassInventoryForReceipt(inventory,b.receipt));
}
/** Keep every prior catalog field, including v32 authoring and block evidence.
 * This builder adds an independent origin; native legacy validators still own
 * the validation and rejection rules for any legacy payload fields present. */
export function createCadAc1018InlineSurfaceClassCatalog<T extends LibreDwgClassCatalog>(catalog:T,evidence:Readonly<CadAc1018InlineSurfaceEvidence>): Readonly<
  Omit<T,"schemaVersion"|"sourceInventoryAdmission"|"sourceMpolygons"|"sourceInlineSurfacePayloads"> & {
    schemaVersion:"cad-libredwg-class-catalog-v33";
    sourceInventoryAdmission:"partial_indexed_objects";
    sourceMpolygons:NonNullable<LibreDwgClassCatalog["sourceMpolygons"]>;
    sourceInlineSurfacePayloads:Readonly<CadAc1018InlineSurfaceEvidence>;
  }
>{
  const inventory=catalog.sourceClassInventory;
  if(!inventory||!isCadAc1018InlineSurfaceEvidenceForInventory(evidence,inventory)||catalog.sourceSha256!==evidence.pins.sourceSha256||!validCadSourceIndexDigest(catalog.canonicalDxfSha256))fail("committed matching catalog/source evidence required");
  if(catalog.sourceInlineSurfacePayloads!==undefined||!["cad-libredwg-class-catalog-v27","cad-libredwg-class-catalog-v28","cad-libredwg-class-catalog-v29","cad-libredwg-class-catalog-v30","cad-libredwg-class-catalog-v31","cad-libredwg-class-catalog-v32"].includes(catalog.schemaVersion))fail("explicit compatible catalog required");
  if(catalog.schemaVersion==="cad-libredwg-class-catalog-v32"&&!catalog.sourceExtrudedMetadata)fail("v32 authoring fields required");
  const admission=indexedClassCatalogAdmission(inventory);
  if(admission.sourceInventoryAdmission!==catalog.sourceInventoryAdmission)fail("source discrepancy ledger admission differs");
  const classes=new Map(catalog.classes.map(c=>[c.classId,c]));
  if(classes.size!==catalog.classes.length||classes.size!==inventory.classes.length)fail("source class coverage differs");
  for(const saved of inventory.classes){const cls=classes.get(saved.classId);
    if(!cls||cls.name!==saved.className||(cls.instanceCountSourceVersion===undefined?cls.instanceCount:null)!==saved.declaredCount)fail("source class metadata differs");}
  for(const record of evidence.records){const cls=classes.get(record.classId);if(cls?.itemClassId!==498||cls.name!==record.entityType)fail("surface entity class differs");}
  // The inherited v26 native display contract requires an explicit array even
  // when no MPOLYGON was indexed. Raw framer records omit empty collections.
  // Never fabricate emptiness when the completed inventory says otherwise.
  const mpolygonCount=inventory.classes.filter(c=>c.className==="MPOLYGON").reduce((sum,c)=>sum+c.indexedCount,0);
  const sourceMpolygons=catalog.sourceMpolygons===undefined?(mpolygonCount===0?[]:fail("indexed MPOLYGON source evidence required")):catalog.sourceMpolygons;
  if(!Array.isArray(sourceMpolygons)||sourceMpolygons.length!==mpolygonCount)fail("MPOLYGON source collection differs from indexed coverage");
  return Object.freeze({...catalog,schemaVersion:"cad-libredwg-class-catalog-v33" as const,sourceInventoryAdmission:"partial_indexed_objects" as const,sourceMpolygons,sourceInlineSurfacePayloads:evidence});
}
/** Pending source evidence is never publishable. The owning spool commits only
 * after source/toolchain, artifact identity and owned-cleanup postconditions. */
export function prepareCadAc1018InlineSurface(bytes:Buffer,proof:CadSourceIndexProof,indexBytes:Buffer){
  if(cadSourceIndexDwgVersion(proof)!==31||cadSourceIndexObjectHeaderEncoding(proof)!=="MS_BS_RL")fail("explicit AC1018 source proof required");
  if(!Buffer.isBuffer(indexBytes)||digest(indexBytes)!==proof.pins.proofSha256)fail("exact source-index bytes required");
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_CAD_AC1018_INLINE_SURFACE_BYTES)fail("artifact budget");
  let text:string;try{text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{fail("invalid UTF-8");}
  if(!text.endsWith("\n"))fail("incomplete proof");const lines=text.slice(0,-1).split("\n");
  const artifactSha=digest(bytes),indexText=indexBytes.toString("utf8");
  if(lines.length<2||lines.length>10002)fail("candidate count");
  const parsed=lines.map(line=>{let value:unknown;try{value=JSON.parse(line);}catch{fail("invalid JSON");}if(!cadCatalogJsonEquals(value,line))fail("noncanonical or duplicate fields");return value;});
  const h=fields(parsed[0],["schemaVersion","scope","sourceFormat","producerDwgVersion","objectCount","logicalObjectsHex","logicalHandlesHex"]);
  const f=fields(parsed.at(-1),["end","candidateCount"]);
  if(h.schemaVersion!=="cad-dwg-inline-custom-surface-v1"||h.scope!=="indexed_objects"||h.sourceFormat!=="AC1018"||h.producerDwgVersion!==31||h.objectCount!==proof.objectCount||f.end!==true||f.candidateCount!==parsed.length-2)fail("source header/footer");
  const objects=hex(h.logicalObjectsHex,MAX_CAD_DWG_BS_OBJECT_SECTION_BYTES),map=hex(h.logicalHandlesHex,16*1024*1024);
  const dataBits=verifySections(map,objects,proof);let previous=-1,total=0;
  const rows=parsed.slice(1,-1).map(raw=>{
    const r=fields(raw,["index","handle","rawType","entityType","objectSize","objectDataBits","unknownBits","unknownHex","sabStartBodyBit","sabBytes","sabHex"]);
    const index=integer(r.index,0,proof.objectCount-1),source=proof.records[index];
    if(index<=previous||r.handle!==source.handle||r.rawType!==source.rawType||r.objectSize!==source.size||r.objectDataBits!==dataBits[index]||typeof r.entityType!=="string"||!families.has(r.entityType))fail("source identity or order");previous=index;
    const unknownBits=integer(r.unknownBits,1,Math.min(source.size*8,16*1024*1024*8));
    const unknown=hex(r.unknownHex,16*1024*1024);if(unknown.length!==Math.ceil(unknownBits/8))fail("unknown body size");
    const start=source.size*8-unknownBits,original=new Bits(objects,source.bodyOffset*8+start,(source.bodyOffset+source.size)*8);
    for(let i=0;i<Math.floor(unknownBits/8);++i)if(original.get(8)!==unknown[i])fail("unknown source bytes");
    if(unknownBits%8){let tail=0;for(let i=0;i<unknownBits%8;++i)tail|=original.get(1)<<i;if(tail!==unknown.at(-1))fail("unknown source tail");}
    const acis=new Bits(objects,source.bodyOffset*8+start,source.bodyOffset*8+dataBits[index]);
    if(acis.get(1)!==0||acis.get(1)!==0||acis.bs()!==2||acis.at-source.bodyOffset*8!==r.sabStartBodyBit)fail("inline framing or source start");
    const sabBytes=integer(r.sabBytes,1,16*1024*1024),sab=hex(r.sabHex,16*1024*1024);
    if(sab.length!==sabBytes||sabBytes*8>acis.end-acis.at||!sliced(objects,acis.at,sabBytes).equals(sab)||!validCadDwgSabEnvelope(sab)||(total+=unknown.length+sab.length)>32*1024*1024)fail("source SAB bytes or envelope");
    return {row:r,index,source,unknownBits,start,sabBytes,sabSha:digest(sab),sabStart:acis.at};
  });
  const wanted=new Map(rows.map(row=>[row.index,row]));
  const observed=new Map<number,Readonly<CadAc1018InlineSurfaceRecord>>();let sealed=false;
  return Object.freeze({
    retainBody(identity:Readonly<SourceObjectIdentity>):boolean{return wanted.has(identity.index);},
    observeRetained(identity:Readonly<SourceObjectIdentity>,raw:unknown):void{
      if(sealed)fail("observer sealed");const row=wanted.get(identity.index);if(!row)return;
      if(observed.has(identity.index)||identity.handle!==row.source.handle||identity.rawType!==row.source.rawType||identity.size!==row.source.size||!raw||typeof raw!=="object"||Array.isArray(raw))fail("retained identity");
      const v=raw as Record<string,unknown>;
      if((v.entity!=="UNKNOWN_ENT"&&v.entity!==row.row.entityType)||v.num_unknown_bits!==row.unknownBits||v.unknown_bits!==row.row.unknownHex||v.bitsize!==row.row.objectDataBits||handle(v.handle)!==identity.handle||(v.has_ds_data!==undefined&&v.has_ds_data!==0))fail("retained source body");
      const mode=v.entmode===undefined?null:integer(v.entmode,0,2) as 0|1|2;
      const sourceStyle=appearance(v);
      observed.set(identity.index,Object.freeze({entityType:row.row.entityType as string,classId:identity.rawType,handle:identity.handle,ownerHandle:handle(v.ownerhandle),layerHandle:handle(v.layer),sourceObjectIndex:identity.index,sourceObjectSize:identity.size,sourceEntityMode:mode,...sourceStyle,acisDataBytes:row.sabBytes,acisDataSha256:row.sabSha,sourceObjectOffset:row.source.offset,sourceBodyOffset:row.source.bodyOffset,sabStartLogicalObjectBit:row.sabStart,quantityEligible:false}));
    },
    bind(receipt:Readonly<CadSourceIndexReceipt>,inventory:Readonly<CadSourceClassInventory>){
      if(sealed||observed.size!==rows.length)fail("retained coverage incomplete");sealed=true;
      if(!isCadSourceIndexProofForReceipt(proof,receipt)||!isCadSourceClassInventoryForReceipt(inventory,receipt))fail("same completed proof and inventory required");
      const classes=new Map(inventory.classes.filter(c=>families.has(c.className)).map(c=>[c.classId,c.className]));
      const expected=proof.records.filter(r=>classes.has(r.rawType));
      if(expected.length!==rows.length||expected.some((r,i)=>r.index!==rows[i].index||classes.get(r.rawType)!==rows[i].row.entityType))fail("complete source class coverage required");
      const evidence:Readonly<CadAc1018InlineSurfaceEvidence>=Object.freeze({schemaVersion:"cad-dwg-inline-custom-surface-payloads-v1",scope:"indexed_objects",storageDomain:"inline_custom_surface_object",sourceDwgVersion:"AC1018",producerDwgVersion:31,sceneComplete:false,quantityEligible:false,pins:receipt.pins,inlineSurfaceProofSha256:artifactSha,sourceIndexJsonl:indexText,producerProofJsonl:text,records:Object.freeze(rows.map(r=>observed.get(r.index)!))});
      const binding:Binding={proof,receipt,inventory,committed:false};bindings.set(evidence,binding);let closed=false;
      return Object.freeze({evidence,commit(){if(closed)fail("transaction closed");binding.committed=true;closed=true;},revoke(){bindings.delete(evidence);closed=true;}});
    }
  });
}
