import {createHash} from "node:crypto";
import {cadSourceIndexDwgVersion,isCadSourceIndexProofForReceipt,type CadSourceIndexProof,type CadSourceIndexReceipt} from "./bridge_dwg_source_index.js";
import {isCadSourceClassInventoryForReceipt,type CadSourceClassInventory} from "./bridge_dwg_source_class_inventory.js";
import {isCadSurfaceSabEvidenceForInventory,type CadSurfaceSabEvidence} from "./bridge_dwg_surface_sab.js";
import type {SourceObjectIdentity} from "./bridge_dwg_source_object_observer.js";

export const MAX_CAD_EXTRUDED_METADATA_BYTES=64*1024*1024;
const MAX_INPUT=1024*1024,MAX_TOTAL=8*1024*1024;
export interface CadExtrudedMetadataRecord {
  readonly sourceObjectIndex:number;readonly handle:string;readonly classId:number;
  readonly entityType:"EXTRUDEDSURFACE";readonly sourceObjectSize:number;readonly moduleStatus:number;
  readonly sourceSabSha256:string;readonly sourceUnknownSha256?:string;
  readonly metadata?:Readonly<Record<string,unknown>>;
}
export interface CadExtrudedMetadataEvidence {
  readonly schemaVersion:"cad-dwg-extruded-metadata-binding-v1";
  readonly scope:"indexed_objects";readonly sceneComplete:false;readonly quantityEligible:false;
  readonly pins:CadSourceIndexReceipt["pins"];readonly surfaceProofSha256:string;
  readonly authoringProofSha256:string;readonly records:readonly Readonly<CadExtrudedMetadataRecord>[];
}
type Binding={surface:Readonly<CadSurfaceSabEvidence>;inventory:Readonly<CadSourceClassInventory>;receipt:Readonly<CadSourceIndexReceipt>;committed:boolean;sourceProof:string};
const bindings=new WeakMap<object,Binding>();
export function isCadExtrudedMetadataEvidenceForSurface(value:unknown,surface:unknown):value is Readonly<CadExtrudedMetadataEvidence>{
  if(!value||typeof value!=="object")return false;
  const b=bindings.get(value);
  return Boolean(b?.committed&&b.surface===surface&&isCadSourceClassInventoryForReceipt(b.inventory,b.receipt)&&isCadSurfaceSabEvidenceForInventory(surface,b.inventory));
}
/** Exact immutable producer bytes for an explicit native source contract.
 * Pending, copied, revoked and unrelated evidence cannot export the proof. */
export function cadExtrudedMetadataSourceProof(value:unknown,surface:unknown):string{
  if(!isCadExtrudedMetadataEvidenceForSurface(value,surface))fail("committed matching source evidence required");
  return bindings.get(value)!.sourceProof;
}
function fail(reason:string):never{throw new Error(`DWG extruded metadata: ${reason}`);}
function object(value:unknown,keys:readonly string[]):Record<string,unknown>{
  if(!value||typeof value!=="object"||Array.isArray(value))fail("invalid object");
  const row=value as Record<string,unknown>;
  if(Object.keys(row).length!==keys.length||keys.some(k=>!Object.hasOwn(row,k)))fail("invalid fields");
  return row;
}
function integer(v:unknown,min:number,max:number):number{if(typeof v!=="number"||!Number.isSafeInteger(v)||v<min||v>max)fail("integer bounds");return v;}
function hex(v:unknown,bytes:number):Buffer{if(typeof v!=="string"||v.length!==bytes*2||!/^[0-9A-F]*$/u.test(v))fail("invalid hex");return Buffer.from(v,"hex");}
function digest(v:Buffer):string{return createHash("sha256").update(v).digest("hex");}
class Bits {
  at:number;
  constructor(readonly data:Buffer,readonly end:number,at:number){this.at=at;}
  get(n:number):number{if(n<0||n>32||this.at>this.end||n>this.end-this.at)fail("source bit boundary");let v=0;for(let i=0;i<n;++i){v=v*2+((this.data[this.at>>3]>>(7-this.at%8))&1);++this.at;}return v;}
  le(bytes:number):number{let n=0;for(let i=0;i<bytes;++i)n+=this.get(8)*2**(8*i);return n;}
  bs():number{const t=this.get(2);return t===0?this.le(2):t===1?this.get(8):t===2?0:256;}
  bl():number{const t=this.get(2);if(t===3)fail("invalid source BL tag");return t===0?this.le(4):t===1?this.get(8):0;}
  bd():number{const t=this.get(2);if(t===3)fail("invalid source BD tag");if(t===1)return 1;if(t===2)return 0;const b=Buffer.allocUnsafe(8);for(let i=0;i<8;++i)b[i]=this.get(8);const v=b.readDoubleLE();if(!Number.isFinite(v))fail("nonfinite source value");return v;}
}
function numbers(value:unknown,count:number,bits:Bits):readonly number[]{
  const bytes=hex(value,count*8),result:number[]=[];
  for(let i=0;i<count;++i){const n=bytes.readDoubleLE(i*8);if(!Number.isFinite(n)||!Object.is(n,bits.bd()))fail("binary64 differs from source");result.push(n);}
  return Object.freeze(result);
}
function bitSlice(bytes:Buffer,start:number,count:number):Buffer{
  const result=Buffer.alloc(Math.ceil(count/8)),shift=start%8,base=Math.floor(start/8);
  for(let i=0;i<result.length;++i)result[i]=((bytes[base+i]<<shift)&255)|(shift?((bytes[base+i+1]??0)>>(8-shift)):0);
  if(count%8)result[result.length-1]&=255<<(8-count%8);
  return result;
}
type Input={row:Record<string,unknown>;bytes:Buffer;unknownBits:number;dataBits:number;start:number;dataSize:number};
function input(raw:unknown,size:number):Input|undefined{
  if(raw===null)return undefined;
  const row=object(raw,["unknownBits","objectDataBits","unknownStartBodyBit","dataBits","unknownHex"]);
  const unknownBits=integer(row.unknownBits,1,Math.min(size*8,MAX_INPUT*8));
  const bytes=hex(row.unknownHex,Math.ceil(unknownBits/8));
  const start=integer(row.unknownStartBodyBit,0,size*8),dataSize=integer(row.objectDataBits,1,size*8),dataBits=integer(row.dataBits,1,unknownBits-1);
  if(start!==size*8-unknownBits||dataSize-1-start!==dataBits||((bytes[dataBits>>3]>>(7-dataBits%8))&1)!==0)fail("source input framing differs");
  return {row,bytes,unknownBits,dataBits,start,dataSize};
}
function metadata(raw:unknown,source:Input):Readonly<Record<string,unknown>>{
  const m=object(raw,["uIsolines","vIsolines","surfaceBit","subtypeBit","profileBit","endBit","profileClass","profileBits","scalarsBinary64","flags","referenceBinary64","profileMatrixBinary64","pathMatrixBinary64","sweepVectorBinary64","sweepMatrixBinary64","profileHex"]);
  const surfaceBit=integer(m.surfaceBit,0,source.dataBits),subtypeBit=integer(m.subtypeBit,surfaceBit,source.dataBits),profileBit=integer(m.profileBit,subtypeBit,source.dataBits);
  const endBit=integer(m.endBit,profileBit,source.dataBits),profileBits=integer(m.profileBits,1,MAX_INPUT*8),profileClass=integer(m.profileClass,1,0xffffffff);
  const u=integer(m.uIsolines,0,65535),v=integer(m.vIsolines,0,65535),r=new Bits(source.bytes,source.dataBits,surfaceBit);
  if(r.bs()!==u||r.bs()!==v||r.at!==subtypeBit)fail("surface fields differ from source");
  const scalars=numbers(m.scalarsBinary64,6,r);
  if(!Array.isArray(m.flags)||m.flags.length!==8)fail("invalid flags");
  const flags=m.flags.map((n,i)=>integer(n,0,i===1||i===2?65535:1));
  const actual=[r.get(1),r.bs(),r.bs(),r.get(1),r.get(1),r.get(1),r.get(1),r.get(1)];
  if(flags.some((n,i)=>n!==actual[i]))fail("flags differ from source");
  const reference=numbers(m.referenceBinary64,3,r),profileMatrix=numbers(m.profileMatrixBinary64,16,r),pathMatrix=numbers(m.pathMatrixBinary64,16,r),sweepVector=numbers(m.sweepVectorBinary64,3,r),sweepMatrix=numbers(m.sweepMatrixBinary64,16,r);
  if(r.bl()!==profileClass||r.bl()!==profileBits||r.at!==profileBit||endBit!==source.dataBits||profileBits!==endBit-profileBit)fail("profile range differs from source");
  const profile=hex(m.profileHex,Math.ceil(profileBits/8));
  if(!profile.equals(bitSlice(source.bytes,profileBit,profileBits)))fail("profile bytes differ from source");
  return Object.freeze({...m,scalars,flags:Object.freeze(flags),reference,profileMatrix,pathMatrix,sweepVector,sweepMatrix,profileSha256:digest(profile)});
}

/** Capture exact original bodies already retained by the production framer.
 * Evidence stays uncommitted until the owning spool finishes its final checks. */
export function prepareCadExtrudedMetadata(bytes:Buffer,proof:CadSourceIndexProof){
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_CAD_EXTRUDED_METADATA_BYTES)fail("artifact bounds");
  let text:string;try{text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{fail("invalid UTF-8");}
  if(!text.endsWith("\n"))fail("incomplete framing");
  const lines=text.slice(0,-1).split("\n");if(lines.length<2||lines.length>10002)fail("record count");
  const parsed=lines.map(line=>{if(!line||line.length>MAX_INPUT*4+8192)fail("line bounds");let v:unknown;try{v=JSON.parse(line);}catch{fail("invalid JSON");}if(JSON.stringify(v)!==line)fail("noncanonical or duplicate fields");return v;});
  const header=object(parsed[0],["schemaVersion","scope","objectCount","candidateCount","producerDwgVersion"]),footer=object(parsed.at(-1),["end","candidateCount","decodedCount"]);
  const count=integer(header.candidateCount,0,10000),version=integer(header.producerDwgVersion,1,255);
  if(header.schemaVersion!=="cad-dwg-extruded-metadata-v1"||header.scope!=="indexed_objects"||header.objectCount!==proof.objectCount||version!==cadSourceIndexDwgVersion(proof)||parsed.length!==count+2||footer.end!==true||footer.candidateCount!==count)fail("header/footer scope differs");
  let total=0,last=-1;
  const rows=parsed.slice(1,-1).map(raw=>{
    const row=object(raw,["index","handle","rawType","entityType","objectSize","status","input","metadata"]),index=integer(row.index,0,proof.objectCount-1),original=proof.records[index];
    if(index<=last||row.handle!==original.handle||row.rawType!==original.rawType||row.objectSize!==original.size||row.entityType!=="EXTRUDEDSURFACE")fail("source identity or order differs");last=index;
    const status=integer(row.status,0,7),source=input(row.input,original.size);
    if(source){if(version!==40||(total+=source.bytes.length)>MAX_TOTAL)fail("input version or total bounds");}
    else if(status!==5&&status!==6)fail("missing source input");
    if((status===0)!==(row.metadata!==null)||(!source&&row.metadata!==null))fail("decoded status differs");
    return {row,index,original,status,source};
  });
  if(footer.decodedCount!==rows.filter(r=>r.status===0).length)fail("decoded count differs");
  const expected=new Map(rows.filter(r=>r.source).map(r=>[r.index,r]));
  const observed=new Set<number>();let bound=false;
  const artifactSha=digest(bytes);
  return Object.freeze({
    observeRetained(identity:Readonly<SourceObjectIdentity>,raw:unknown):void{
      if(bound)fail("observation closed");const wanted=expected.get(identity.index);if(!wanted)return;
      if(observed.has(identity.index)||identity.handle!==wanted.original.handle||identity.rawType!==wanted.original.rawType||identity.size!==wanted.original.size)fail("original body identity differs");
      if(!raw||typeof raw!=="object"||Array.isArray(raw))fail("missing original body");
      const v=raw as Record<string,unknown>,source=wanted.source!;
      if(v.entity!=="UNKNOWN_ENT"||v.has_ds_data!==1||v.num_unknown_bits!==source.unknownBits||v.bitsize!==source.dataSize||v.unknown_bits!==source.row.unknownHex)fail("original body content differs");
      observed.add(identity.index);
    },
    bind(receipt:Readonly<CadSourceIndexReceipt>,inventory:Readonly<CadSourceClassInventory>,surface:Readonly<CadSurfaceSabEvidence>){
      if(bound||observed.size!==expected.size)fail("original body observations incomplete");bound=true;
      if(!isCadSourceIndexProofForReceipt(proof,receipt)||!isCadSourceClassInventoryForReceipt(inventory,receipt)||!isCadSurfaceSabEvidenceForInventory(surface,inventory)||surface.pins!==receipt.pins||surface.schemaVersion!=="cad-dwg-surface-sab-binding-v3"||surface.producerDwgVersion!==version)fail("matching completed source/storage evidence required");
      const classes=new Set(inventory.classes.filter(c=>c.className==="EXTRUDEDSURFACE").map(c=>c.classId));
      const wanted=proof.records.filter(r=>classes.has(r.rawType));
      if(wanted.length!==rows.length||wanted.some((r,i)=>r.index!==rows[i].index))fail("indexed class coverage differs");
      const records=rows.map(({row,original,index,status,source})=>{
        const sab=surface.records.find(r=>r.index===index);
        if(!sab||sab.handle!==original.handle||sab.rawType!==original.rawType||sab.objectSize!==original.size||sab.entityType!=="EXTRUDEDSURFACE")fail("matching source SAB required");
        return Object.freeze({sourceObjectIndex:index,handle:original.handle,classId:original.rawType,entityType:"EXTRUDEDSURFACE" as const,sourceObjectSize:original.size,moduleStatus:status,sourceSabSha256:sab.payloadSha256,...(source?{sourceUnknownSha256:digest(source.bytes)}:{}),...(row.metadata!==null?{metadata:metadata(row.metadata,source!)}:{})});
      });
      const evidence:Readonly<CadExtrudedMetadataEvidence>=Object.freeze({schemaVersion:"cad-dwg-extruded-metadata-binding-v1",scope:"indexed_objects",sceneComplete:false,quantityEligible:false,pins:receipt.pins,surfaceProofSha256:surface.surfaceProofSha256,authoringProofSha256:artifactSha,records:Object.freeze(records)});
      const binding:Binding={surface,inventory,receipt,committed:false,sourceProof:text};bindings.set(evidence,binding);let closed=false;
      return Object.freeze({evidence,commit(){if(closed)fail("evidence transaction closed");binding.committed=true;closed=true;},revoke(){bindings.delete(evidence);closed=true;}});
    }
  });
}
