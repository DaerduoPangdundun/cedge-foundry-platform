import {setImmediate as yieldImmediate} from "node:timers/promises";
import type {DrawingDocumentBounds,DrawingDocumentIndexRecord,DrawingDocumentRevisionNativeTextEvidence,DrawingDocumentRevisionRecordReference,
 DrawingDocumentRevisionSide,DrawingDocumentRevisionSource,DrawingDocumentRevisionRow} from "#shared/applications";
import {DrawingDocumentCapacityError} from "./platform_core_runtime_drawing_document_worker.js";

const SLAB_BYTES=64*1024,SLAB_OVERHEAD=256,FIXED_OVERHEAD=4096,HEADER_BYTES=256,CONTEXT_OVERHEAD=1536;
const kinds=["vector","text","image","clip","context"] as const;
const signatures=["geometry","style","text","anchor","content"] as const;
const reasons=[undefined,"unresolved-native-context","native-image-pixel-hash-unavailable","unmapped-native-text"] as const;
export type AlignedSignature=typeof signatures[number];
export interface AlignedSignatureEntry {
 ref:DrawingDocumentRevisionRecordReference;geometry:string;style:string;text:string;anchor:string;content:string;
 unreliable?:string;used:boolean;ambiguous:boolean;
}
type Binding=Pick<DrawingDocumentRevisionRecordReference,"fileId"|"sourceSha256"|"pageNumber"|"pageFingerprint"|"indexResultId"|"indexResultSha256"|"indexManifestSha256">;
type ManualPair={primaryRecordId:string;secondaryRecordId:string};
const encoding=(s:string):BufferEncoding=>/[\uD800-\uDFFF]/u.test(s)?"utf16le":"utf8";
const integer=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=0xFFFFFFFF;

/** Opt-in aligned-only arena. Every retained backing allocation is precharged.
 * Full 32-byte hashes preserve the exact legacy 64-hex equality/order; the
 * duplicate-ID table additionally compares original strings, never hash alone.
 * Capacity is a conservative logical retained charge, not an RSS estimate.
 */
export class CompactAlignedSignatureStore {
 private bindings:Record<DrawingDocumentRevisionSide,Binding>|null;
 private slabs:Buffer[]=[];
 private offsets:Uint32Array;
 private order:Uint32Array;
 private scratch:Uint32Array;
 private duplicateTable:Uint32Array;
 private manualOrder:Uint32Array;
 private cursor=SLAB_BYTES;
 private count=0;
 private capacity=0;
 private peak=0;
 private contextCapacity=0;
 private phase:"collecting"|"ready"|"released"="collecting";
 constructor(sources:Record<DrawingDocumentRevisionSide,DrawingDocumentRevisionSource>,
  private readonly limits:{selectedRecords:number;signatureBytes:number;manualPairs:number},private readonly check:()=>void){
  if(!integer(limits.selectedRecords)||limits.selectedRecords>50_000||!integer(limits.signatureBytes)||limits.signatureBytes>24*1024*1024
   ||!integer(limits.manualPairs)||limits.manualPairs>128)throw new Error("Invalid compact aligned signature arena bounds.");
  const binding=(s:DrawingDocumentRevisionSource):Binding=>({fileId:s.fileId,sourceSha256:s.sourceSha256,pageNumber:s.pageNumber,
   pageFingerprint:s.coordinateFrame.pageFingerprint,indexResultId:s.indexResultId,indexResultSha256:s.indexResultSha256,indexManifestSha256:s.indexManifestSha256});
  const bindingBytes=Buffer.byteLength(JSON.stringify({primary:binding(sources.primary),secondary:binding(sources.secondary)}));
  let slots=1;while(slots<Math.max(1,limits.selectedRecords*2))slots*=2;
  this.reserve(FIXED_OVERHEAD+bindingBytes+limits.selectedRecords*4*3+slots*4+limits.manualPairs*4);
  this.bindings={primary:binding(sources.primary),secondary:binding(sources.secondary)};
  this.offsets=new Uint32Array(limits.selectedRecords);this.order=new Uint32Array(limits.selectedRecords);this.scratch=new Uint32Array(limits.selectedRecords);
  this.duplicateTable=new Uint32Array(slots);this.manualOrder=new Uint32Array(limits.manualPairs);
 }
 get length(){return this.count;}
 get retainedCapacityBytes(){return this.capacity;}
 get peakCapacityBytes(){return this.peak;}
 private reserve(bytes:number){this.check();if(!integer(bytes)||this.capacity+bytes>this.limits.signatureBytes)
  throw new DrawingDocumentCapacityError("PDF comparison exceeds its bounded signature/reference memory budget. Select a smaller explicit ROI.");
  this.capacity+=bytes;this.peak=Math.max(this.peak,this.capacity);
 }
 /** Called before a new retained native context Map/hash state is constructed.
  * Per-side contexts are cleared before their conservative charge is released. */
 reserveContext(id:string){const charge=CONTEXT_OVERHEAD+Buffer.byteLength(id,encoding(id));this.reserve(charge);this.contextCapacity+=charge;}
 releaseContexts(){this.capacity-=this.contextCapacity;this.contextCapacity=0;}
 private location(index:number){
  if(!integer(index)||index>=this.count)throw new Error("Invalid compact aligned reference ordinal.");
  const absolute=this.offsets[index]!;return {slab:this.slabs[Math.floor(absolute/SLAB_BYTES)]!,offset:absolute%SLAB_BYTES};
 }
 private id(index:number){const {slab,offset}=this.location(index);return slab.toString(slab[offset+2]!&1?"utf16le":"utf8",offset+HEADER_BYTES,offset+HEADER_BYTES+slab.readUInt32LE(offset+12));}
 private side(index:number){const {slab,offset}=this.location(index);return slab[offset]!;}
 private state(index:number){const {slab,offset}=this.location(index);return slab[offset+3]!;}
 private setState(index:number,flags:number){const {slab,offset}=this.location(index);slab[offset+3]=flags;}
 private identitySlot(side:number,id:string):{slot:number;found:number|undefined}{
  let hash=(2166136261^side)>>>0;for(let i=0;i<id.length;i++)hash=Math.imul(hash^id.charCodeAt(i),16777619)>>>0;
  let slot=hash&(this.duplicateTable.length-1);
  for(let probes=0;probes<this.duplicateTable.length;probes++){
   if(probes%64===0)this.check();const stored=this.duplicateTable[slot]!;
   if(!stored)return {slot,found:undefined};if(this.side(stored-1)===side&&this.id(stored-1)===id)return {slot,found:stored-1};
   slot=(slot+1)&(this.duplicateTable.length-1);
  }
  throw new DrawingDocumentCapacityError("The bounded native reference identity table is full.");
 }
 append(side:DrawingDocumentRevisionSide,record:DrawingDocumentIndexRecord,alignedBounds:DrawingDocumentBounds,
  hashes:Record<AlignedSignature,string>,unreliable?:string,nativeText?:DrawingDocumentRevisionNativeTextEvidence){
  if(this.phase!=="collecting")throw new Error("The compact aligned signature arena is closed for collection.");this.check();
  if(this.count>=this.limits.selectedRecords)throw new DrawingDocumentCapacityError("PDF comparison exceeds its selected-record budget. Select a smaller explicit ROI; a limited result cannot claim completeness.");
  const sideNumber=side==="primary"?0:1,slot=this.identitySlot(sideNumber,record.id);if(slot.found!==undefined)throw new Error("A sealed native index contains duplicate record identities.");
  const kind=kinds.indexOf(record.kind),hasPath=record.kind==="vector"||record.kind==="clip",pathId=hasPath?record.pathId:"",reason=reasons.indexOf(unreliable as typeof reasons[number]);
  if(kind<0||reason<0||!integer(record.ordinal)||hasPath&&!integer(record.segmentIndex)||record.bounds.length!==4||alignedBounds.length!==4
   ||![...record.bounds,...alignedBounds].every(Number.isFinite)||signatures.some(key=>!/^[a-f0-9]{64}$/u.test(hashes[key])))throw new Error("Invalid compact aligned signature evidence.");
  if(nativeText){let scalars=0;for(const scalar of nativeText.text){const code=scalar.codePointAt(0)!;if(code>=0xD800&&code<=0xDFFF)throw new Error("Invalid compact native text prefix.");scalars++;}
   if(record.kind!=="text"||scalars>256||!integer(nativeText.originalScalarCount)||nativeText.returnedScalarCount!==scalars||nativeText.originalScalarCount<scalars
    ||nativeText.truncated!==(nativeText.originalScalarCount>scalars))throw new Error("Invalid compact native text prefix.");
  }
  const idEncoding=encoding(record.id),pathEncoding=encoding(pathId),idBytes=Buffer.byteLength(record.id,idEncoding),pathBytes=Buffer.byteLength(pathId,pathEncoding),textBytes=nativeText?Buffer.byteLength(nativeText.text):0;
  const bytes=HEADER_BYTES+idBytes+pathBytes+textBytes;if(bytes>SLAB_BYTES)throw new DrawingDocumentCapacityError("A native reference exceeds its bounded compact arena record size.");
  if(this.cursor+bytes>SLAB_BYTES){this.reserve(SLAB_BYTES+SLAB_OVERHEAD);this.slabs.push(Buffer.alloc(SLAB_BYTES));this.cursor=0;}
  const slab=this.slabs.at(-1)!,offset=this.cursor;
  slab[offset]=sideNumber;slab[offset+1]=kind;slab[offset+2]=(idEncoding==="utf16le"?1:0)|(pathEncoding==="utf16le"?2:0)|(hasPath?4:0)|(nativeText?8:0)|(nativeText?.truncated?16:0);slab[offset+3]=reason<<3;
  slab.writeUInt32LE(record.ordinal,offset+4);slab.writeUInt32LE(hasPath?record.segmentIndex:0,offset+8);slab.writeUInt32LE(idBytes,offset+12);slab.writeUInt32LE(pathBytes,offset+16);slab.writeUInt32LE(textBytes,offset+20);
  slab.writeUInt32LE(nativeText?.originalScalarCount??0,offset+24);slab.writeUInt32LE(nativeText?.returnedScalarCount??0,offset+28);
  for(let axis=0;axis<4;axis++){slab.writeDoubleLE(record.bounds[axis]!,offset+32+axis*8);slab.writeDoubleLE(alignedBounds[axis]!,offset+64+axis*8);}
  for(let i=0;i<signatures.length;i++)slab.write(hashes[signatures[i]!]!,offset+96+i*32,32,"hex");
  let at=offset+HEADER_BYTES;slab.write(record.id,at,idBytes,idEncoding);at+=idBytes;slab.write(pathId,at,pathBytes,pathEncoding);at+=pathBytes;if(nativeText)slab.write(nativeText.text,at,textBytes,"utf8");
  this.offsets[this.count]=(this.slabs.length-1)*SLAB_BYTES+offset;this.duplicateTable[slot.slot]=this.count+1;this.count++;this.cursor+=bytes;
 }
 seal(){if(this.phase!=="collecting")throw new Error("The compact aligned signature arena cannot be sealed twice.");this.check();this.phase="ready";}
 private ready(){if(this.phase!=="ready")throw new Error("The compact aligned signature arena is not ready.");this.check();}
 used(index:number){return !!(this.state(index)&1);}
 markUsed(index:number){this.setState(index,this.state(index)|1);}
 oppositeRemainingAnchor(index:number){return !!(this.state(index)&4);}
 private compareSignature(a:number,b:number,key:AlignedSignature){const left=this.location(a),right=this.location(b),at=96+signatures.indexOf(key)*32;
  for(let i=0;i<32;i++){const d=left.slab[left.offset+at+i]!-right.slab[right.offset+at+i]!;if(d)return d;}return 0;
 }
 private async sort(size:number,compare:(a:number,b:number)=>number){let source=this.order,target=this.scratch,work=0;
  for(let width=1;width<size;width*=2){for(let start=0;start<size;start+=width*2){const middle=Math.min(start+width,size),end=Math.min(start+width*2,size);let left=start,right=middle;
    for(let out=start;out<end;out++){target[out]=right>=end||left<middle&&compare(source[left]!,source[right]!)<=0?source[left++]!:source[right++]!;
     if(++work%4096===0){this.check();await yieldImmediate();this.check();}}
   }[source,target]=[target,source];this.check();}this.order=source;this.scratch=target;
 }
 async manualPairs(pairs:readonly ManualPair[],visit:(a:number,b:number)=>void){this.ready();if(pairs.length>this.manualOrder.length)throw new Error("Manual native pairs exceed the fixed bound.");
  for(let i=0;i<pairs.length;i++){let j=i;while(j>0&&pairs[this.manualOrder[j-1]!]!.primaryRecordId.localeCompare(pairs[i]!.primaryRecordId)>0){this.manualOrder[j]=this.manualOrder[j-1]!;j--;}this.manualOrder[j]=i;}
  for(let i=0;i<pairs.length;i++){this.check();const p=pairs[this.manualOrder[i]!]!,a=this.identitySlot(0,p.primaryRecordId).found,b=this.identitySlot(1,p.secondaryRecordId).found;
   if(a===undefined||b===undefined)throw new Error("Manual record pair is outside the selected sealed source/ROI.");visit(a,b);}
 }
 async identicalSources(visit:(a:number,b:number)=>void){this.ready();for(let a=0;a<this.count;a++){this.check();if(this.side(a)!==0||this.used(a))continue;
   const b=this.identitySlot(1,this.id(a)).found;if(b!==undefined&&!this.used(b)&&this.compareSignature(a,b,"content")===0)visit(a,b);
   if(a%256===0){await yieldImmediate();this.check();}}
 }
 async uniquePairs(key:"content"|"geometry"|"anchor",visit:(a:number,b:number)=>void){this.ready();let size=0;
  for(let i=0;i<this.count;i++){const state=this.state(i);if(!(state&1)&&!(state&2)&&!(state>>3))this.order[size++]=i;}
  await this.sort(size,(a,b)=>this.compareSignature(a,b,key)||this.side(a)-this.side(b));
  for(let start=0;start<size;){this.check();let end=start+1;while(end<size&&this.compareSignature(this.order[start]!,this.order[end]!,key)===0)end++;
   let middle=start;while(middle<end&&this.side(this.order[middle]!)===0)middle++;
   if(middle>start&&middle<end){if(middle-start===1&&end-middle===1)visit(this.order[start]!,this.order[middle]!);
    else if(key==="content")for(let i=start;i<end;i++)this.setState(this.order[i]!,this.state(this.order[i]!)|2);}
   start=end;if(start%256===0){await yieldImmediate();this.check();}
  }await yieldImmediate();this.check();
 }
 /** Snapshot both sides' remaining anchor membership before emitting either
  * side, including unreliable/ambiguous rows, exactly as the legacy Sets do. */
 async snapshotRemainingAnchors(){this.ready();let size=0;for(let i=0;i<this.count;i++)if(!this.used(i))this.order[size++]=i;
  await this.sort(size,(a,b)=>this.compareSignature(a,b,"anchor")||this.side(a)-this.side(b));
  for(let start=0;start<size;){this.check();let end=start+1;while(end<size&&this.compareSignature(this.order[start]!,this.order[end]!,"anchor")===0)end++;
   const both=this.side(this.order[start]!)!==this.side(this.order[end-1]!);if(both)for(let i=start;i<end;i++)this.setState(this.order[i]!,this.state(this.order[i]!)|4);
   start=end;if(start%256===0){await yieldImmediate();this.check();}}
 }
 async remaining(visit:(index:number)=>void){this.ready();let size=0;for(let i=0;i<this.count;i++)if(!this.used(i))this.order[size++]=i;
  await this.sort(size,(a,b)=>this.side(a)-this.side(b)||this.id(a).localeCompare(this.id(b)));
  for(let i=0;i<size;i++){this.check();visit(this.order[i]!);if(i%256===0){await yieldImmediate();this.check();}}
 }
 entry(index:number):AlignedSignatureEntry {this.ready();const {slab,offset}=this.location(index),flags=slab[offset+2]!,state=slab[offset+3]!,side:DrawingDocumentRevisionSide=slab[offset]===0?"primary":"secondary";
  const idBytes=slab.readUInt32LE(offset+12),pathBytes=slab.readUInt32LE(offset+16),textBytes=slab.readUInt32LE(offset+20),at=offset+HEADER_BYTES;
  const sourceBounds=Array.from({length:4},(_,axis)=>slab.readDoubleLE(offset+32+axis*8)) as DrawingDocumentBounds,alignedBounds=Array.from({length:4},(_,axis)=>slab.readDoubleLE(offset+64+axis*8)) as DrawingDocumentBounds;
  const ref:DrawingDocumentRevisionRecordReference={side,recordId:slab.toString(flags&1?"utf16le":"utf8",at,at+idBytes),ordinal:slab.readUInt32LE(offset+4),kind:kinds[slab[offset+1]!]!,...this.bindings![side],
   ...(flags&4?{pathId:slab.toString(flags&2?"utf16le":"utf8",at+idBytes,at+idBytes+pathBytes),segmentIndex:slab.readUInt32LE(offset+8)}:{}),sourceBounds,alignedBounds,
   ...(flags&8?{nativeText:{text:slab.toString("utf8",at+idBytes+pathBytes,at+idBytes+pathBytes+textBytes),originalScalarCount:slab.readUInt32LE(offset+24),returnedScalarCount:slab.readUInt32LE(offset+28),truncated:!!(flags&16)}}:{})};
  return {ref,geometry:slab.toString("hex",offset+96,offset+128),style:slab.toString("hex",offset+128,offset+160),text:slab.toString("hex",offset+160,offset+192),
   anchor:slab.toString("hex",offset+192,offset+224),content:slab.toString("hex",offset+224,offset+256),used:!!(state&1),ambiguous:!!(state&2),...(state>>3?{unreliable:reasons[state>>3]}:{})};
 }
 release(){for(const slab of this.slabs)slab.fill(0);this.slabs=[];this.bindings=null;this.offsets=new Uint32Array(0);this.order=new Uint32Array(0);this.scratch=new Uint32Array(0);
  this.duplicateTable=new Uint32Array(0);this.manualOrder=new Uint32Array(0);this.count=0;this.capacity=0;this.contextCapacity=0;this.phase="released";}
}
