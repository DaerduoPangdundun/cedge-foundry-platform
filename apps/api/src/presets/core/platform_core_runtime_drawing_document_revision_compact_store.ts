import {setImmediate as yieldImmediate} from "node:timers/promises";
import type {DrawingDocumentBounds,DrawingDocumentIndexRecord,DrawingDocumentRevisionNativeTextEvidence,
 DrawingDocumentRevisionRecordReference,DrawingDocumentRevisionSide,DrawingDocumentRevisionSource} from "#shared/applications";
import {DrawingDocumentCapacityError} from "./platform_core_runtime_drawing_document_worker.js";

const SLAB_BYTES=64*1024,SLAB_OVERHEAD=256,FIXED_OVERHEAD=4096,HEADER_BYTES=96;
const kinds=["vector","text","image","clip","context"] as const;
type Binding=Pick<DrawingDocumentRevisionRecordReference,"fileId"|"sourceSha256"|"pageNumber"|"pageFingerprint"|"indexResultId"|"indexResultSha256"|"indexManifestSha256">;
const encoding=(value:string):BufferEncoding=>/[\uD800-\uDFFF]/u.test(value)?"utf16le":"utf8";
const integer=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=0xFFFFFFFF;

/** A bounded reference arena, not an RSS estimate. Only the unaligned branch
 * may use this store. No matching signatures or expanded per-record source
 * bindings are retained. All backing allocations and sort/hash tables are
 * charged before allocation; the fixed charge covers bounded object metadata.
 */
export class CompactUnalignedReferenceStore {
 private bindings:Record<DrawingDocumentRevisionSide,Binding>|null;
 private slabs:Buffer[]=[];
 private offsets:Uint32Array;
 private order:Uint32Array;
 private scratch:Uint32Array;
 private duplicateTable:Uint32Array;
 private cursor=SLAB_BYTES;
 private count=0;
 private capacity=0;
 private peak=0;
 private phase:"collecting"|"sorting"|"sorted"|"released"="collecting";
 constructor(sources:Record<DrawingDocumentRevisionSide,DrawingDocumentRevisionSource>,
  private readonly limits:{selectedRecords:number;signatureBytes:number},private readonly check:()=>void){
  const binding=(s:DrawingDocumentRevisionSource):Binding=>({fileId:s.fileId,sourceSha256:s.sourceSha256,pageNumber:s.pageNumber,
   pageFingerprint:s.coordinateFrame.pageFingerprint,indexResultId:s.indexResultId,indexResultSha256:s.indexResultSha256,indexManifestSha256:s.indexManifestSha256});
  this.bindings={primary:binding(sources.primary),secondary:binding(sources.secondary)};
  if(!integer(limits.selectedRecords)||limits.selectedRecords>50_000||!integer(limits.signatureBytes)||limits.signatureBytes>24*1024*1024)
   throw new Error("Invalid compact native reference arena bounds.");
  let slots=1;while(slots<Math.max(1,limits.selectedRecords*2))slots*=2;
  this.reserve(FIXED_OVERHEAD+Buffer.byteLength(JSON.stringify(this.bindings))+limits.selectedRecords*4*3+slots*4);
  this.offsets=new Uint32Array(limits.selectedRecords);this.order=new Uint32Array(limits.selectedRecords);
  this.scratch=new Uint32Array(limits.selectedRecords);this.duplicateTable=new Uint32Array(slots);
 }
 get length(){return this.count;}
 get retainedCapacityBytes(){return this.capacity;}
 get peakCapacityBytes(){return this.peak;}
 private reserve(bytes:number){
  this.check();if(!integer(bytes)||this.capacity+bytes>this.limits.signatureBytes)
   throw new DrawingDocumentCapacityError("PDF comparison exceeds its bounded signature/reference memory budget. Select a smaller explicit ROI.");
  this.capacity+=bytes;this.peak=Math.max(this.peak,this.capacity);
 }
 private record(index:number){
  const offset=this.offsets[index];if(offset===undefined||index<0||index>=this.count)throw new Error("Invalid compact reference ordinal.");
  const slab=this.slabs[Math.floor(offset/SLAB_BYTES)]!;return {slab,offset:offset%SLAB_BYTES};
 }
 private id(index:number){const {slab,offset}=this.record(index),flags=slab[offset+2]!;
  return slab.toString(flags&1?"utf16le":"utf8",offset+HEADER_BYTES,offset+HEADER_BYTES+slab.readUInt32LE(offset+12));}
 private duplicateSlot(side:number,id:string){
  let hash=(2166136261^side)>>>0;for(let i=0;i<id.length;i++)hash=Math.imul(hash^id.charCodeAt(i),16777619)>>>0;
  let slot=hash&(this.duplicateTable.length-1);
  for(let probes=0;probes<this.duplicateTable.length;probes++){
   if(probes%64===0)this.check();const stored=this.duplicateTable[slot]!;
   if(!stored)return slot;const row=this.record(stored-1);
   if(row.slab[row.offset]===side&&this.id(stored-1)===id)throw new Error("A sealed native index contains duplicate record identities.");
   slot=(slot+1)&(this.duplicateTable.length-1);
  }
  throw new DrawingDocumentCapacityError("The bounded native reference identity table is full.");
 }
 append(side:DrawingDocumentRevisionSide,record:DrawingDocumentIndexRecord,alignedBounds:DrawingDocumentBounds,nativeText?:DrawingDocumentRevisionNativeTextEvidence){
  if(this.phase!=="collecting")throw new Error("The compact reference arena is closed for collection.");this.check();
  if(this.count>=this.limits.selectedRecords)throw new DrawingDocumentCapacityError("PDF comparison exceeds its selected-record budget. Select a smaller explicit ROI; a limited result cannot claim completeness.");
  const kind=kinds.indexOf(record.kind),hasPath=record.kind==="vector"||record.kind==="clip",id=record.id,pathId=hasPath?record.pathId:"";
  if(kind<0||!integer(record.ordinal)||hasPath&&!integer(record.segmentIndex)||record.bounds.length!==4||alignedBounds.length!==4||![...record.bounds,...alignedBounds].every(Number.isFinite))
   throw new Error("Invalid native compact reference evidence.");
  if(nativeText){const count=[...nativeText.text].length;
   if(record.kind!=="text"||/[\uD800-\uDFFF]/u.test(nativeText.text)||count>256||!integer(nativeText.originalScalarCount)||nativeText.returnedScalarCount!==count
    ||nativeText.originalScalarCount<count||nativeText.truncated!==(nativeText.originalScalarCount>count))throw new Error("Invalid compact native text prefix.");
  }
  const sideNumber=side==="primary"?0:1,slot=this.duplicateSlot(sideNumber,id),idEncoding=encoding(id),pathEncoding=encoding(pathId);
  const idBytes=Buffer.byteLength(id,idEncoding),pathBytes=Buffer.byteLength(pathId,pathEncoding),textBytes=nativeText?Buffer.byteLength(nativeText.text):0;
  const bytes=HEADER_BYTES+idBytes+pathBytes+textBytes;
  if(bytes>SLAB_BYTES)throw new DrawingDocumentCapacityError("A native reference exceeds its bounded compact arena record size.");
  if(this.cursor+bytes>SLAB_BYTES){this.reserve(SLAB_BYTES+SLAB_OVERHEAD);this.slabs.push(Buffer.alloc(SLAB_BYTES));this.cursor=0;}
  const slab=this.slabs.at(-1)!,offset=this.cursor;
  const flags=(idEncoding==="utf16le"?1:0)|(pathEncoding==="utf16le"?2:0)|(hasPath?4:0)|(nativeText?8:0)|(nativeText?.truncated?16:0);
  slab[offset]=sideNumber;slab[offset+1]=kind;slab[offset+2]=flags;slab.writeUInt32LE(record.ordinal,offset+4);
  slab.writeUInt32LE(hasPath?record.segmentIndex:0,offset+8);slab.writeUInt32LE(idBytes,offset+12);slab.writeUInt32LE(pathBytes,offset+16);slab.writeUInt32LE(textBytes,offset+20);
  slab.writeUInt32LE(nativeText?.originalScalarCount??0,offset+24);slab.writeUInt32LE(nativeText?.returnedScalarCount??0,offset+28);
  for(let axis=0;axis<4;axis++){slab.writeDoubleLE(record.bounds[axis]!,offset+32+axis*8);slab.writeDoubleLE(alignedBounds[axis]!,offset+64+axis*8);}
  let at=offset+HEADER_BYTES;slab.write(id,at,idBytes,idEncoding);at+=idBytes;slab.write(pathId,at,pathBytes,pathEncoding);at+=pathBytes;
  if(nativeText)slab.write(nativeText.text,at,textBytes,"utf8");
  this.offsets[this.count]=(this.slabs.length-1)*SLAB_BYTES+offset;this.order[this.count]=this.count;this.duplicateTable[slot]=this.count+1;
  this.count++;this.cursor+=bytes;
 }
 async sealAndSort(){
  if(this.phase!=="collecting")throw new Error("The compact reference arena cannot be sorted twice.");this.phase="sorting";this.check();
  let source=this.order,target=this.scratch,work=0;
  const compare=(a:number,b:number)=>{const left=this.record(a),right=this.record(b),side=left.slab[left.offset]!-right.slab[right.offset]!;
   return side||this.id(a).localeCompare(this.id(b));};
  // Stable bottom-up merge sort retains the original insertion order when
  // localeCompare equates distinct Unicode strings. Duplicate IDs were checked
  // separately, so collation equivalence cannot conceal a repeated identity.
  for(let width=1;width<this.count;width*=2){for(let start=0;start<this.count;start+=width*2){
    const middle=Math.min(start+width,this.count),end=Math.min(start+width*2,this.count);let left=start,right=middle;
    for(let out=start;out<end;out++){
     target[out]=right>=end||left<middle&&compare(source[left]!,source[right]!)<=0?source[left++]!:source[right++]!;
     if(++work%4096===0){this.check();await yieldImmediate();this.check();}
    }
   }[source,target]=[target,source];this.check();}
  this.order=source;this.scratch=target;this.phase="sorted";
 }
 referenceAt(position:number):DrawingDocumentRevisionRecordReference {
  if(this.phase!=="sorted"||!integer(position)||position>=this.count)throw new Error("The compact reference arena has no sorted row at this position.");
  this.check();const {slab,offset}=this.record(this.order[position]!),flags=slab[offset+2]!,side:DrawingDocumentRevisionSide=slab[offset]===0?"primary":"secondary";
  const idBytes=slab.readUInt32LE(offset+12),pathBytes=slab.readUInt32LE(offset+16),textBytes=slab.readUInt32LE(offset+20),at=offset+HEADER_BYTES;
  const sourceBounds=Array.from({length:4},(_,axis)=>slab.readDoubleLE(offset+32+axis*8)) as DrawingDocumentBounds;
  const alignedBounds=Array.from({length:4},(_,axis)=>slab.readDoubleLE(offset+64+axis*8)) as DrawingDocumentBounds;
  return {side,recordId:slab.toString(flags&1?"utf16le":"utf8",at,at+idBytes),ordinal:slab.readUInt32LE(offset+4),kind:kinds[slab[offset+1]!]!,...this.bindings![side],
   ...(flags&4?{pathId:slab.toString(flags&2?"utf16le":"utf8",at+idBytes,at+idBytes+pathBytes),segmentIndex:slab.readUInt32LE(offset+8)}:{}),sourceBounds,alignedBounds,
   ...(flags&8?{nativeText:{text:slab.toString("utf8",at+idBytes+pathBytes,at+idBytes+pathBytes+textBytes),originalScalarCount:slab.readUInt32LE(offset+24),returnedScalarCount:slab.readUInt32LE(offset+28),truncated:!!(flags&16)}}:{})};
 }
 release(){
  for(const slab of this.slabs)slab.fill(0);this.slabs=[];this.bindings=null;
  this.offsets=new Uint32Array(0);this.order=new Uint32Array(0);this.scratch=new Uint32Array(0);this.duplicateTable=new Uint32Array(0);
  this.capacity=0;this.count=0;this.phase="released";
 }
}
