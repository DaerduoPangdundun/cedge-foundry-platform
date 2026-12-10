import {createHash} from "node:crypto";
import {cadDrawingRepairByteLimit} from "#shared/cad-drawing-repair-limits";
import {createBoundedHttpResponseReader} from "#shared/http-response";
import {CadModelingGatewayError} from "../modeling/cad_modeling_contract.js";
import {CAD_DRAWING_REPAIR_PROTOCOL,cadDrawingRepairFormat,nativeDrawingReceipt,
  type CadDrawingRepairAction,type CadDrawingRepairFormat,type NativeDrawingInspection} from "../cad_drawing_repair_contract.js";
import {cadConnectorSettings} from "./platform_cad_connection.js";
import {createCadRuntimeProbe} from "./platform_cad_runtime_probe.js";
import {assertCadModelingPublicResponse,cadModelingProviderFailure} from "./platform_cad_modeling_transport.js";

const reader=createBoundedHttpResponseReader();
const probe=createCadRuntimeProbe<CadDrawingRepairFormat[]>();
const sha=(value:Buffer)=>createHash("sha256").update(value).digest("hex");
const invalid=()=>new CadModelingGatewayError("cad_drawing_protocol","The drawing repair response did not match its source.",502);
const drawingFrameMediaType="application/vnd.cedge.cad-drawing-repair+frame";
const drawingFrameMetadataBytes=1024*1024;

async function readDrawingFrame(response:Response,signal:AbortSignal,byteLimit:number){
  if(!response.body)throw invalid();
  const stream=response.body.getReader();
  let chunk:Uint8Array=new Uint8Array(),position=0,complete=false;
  const cancel=()=>{void stream.cancel().catch(()=>{});};
  signal.addEventListener("abort",cancel,{once:true});
  const readChunk=async()=>{
    signal.throwIfAborted();
    const next=await stream.read();
    signal.throwIfAborted();
    return next;
  };
  const readExactly=async(size:number)=>{
    const bytes=Buffer.allocUnsafe(size);
    for(let offset=0;offset<size;){
      if(position===chunk.length){
        const next=await readChunk();
        if(next.done)throw invalid();
        chunk=next.value;
        position=0;
      }
      const count=Math.min(size-offset,chunk.length-position);
      bytes.set(chunk.subarray(position,position+count),offset);
      position+=count;
      offset+=count;
    }
    return bytes;
  };
  try{
    const lengths=await readExactly(8),metadataBytes=lengths.readUInt32BE(0),artifactBytes=lengths.readUInt32BE(4);
    const declared=response.headers.get("content-length");
    if(!metadataBytes||metadataBytes>drawingFrameMetadataBytes||!artifactBytes||artifactBytes>byteLimit
        ||(declared!==null&&(!/^\d+$/u.test(declared)||Number(declared)!==8+metadataBytes+artifactBytes)))throw invalid();
    const data:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await readExactly(metadataBytes)));
    const artifact=await readExactly(artifactBytes);
    if(position!==chunk.length)throw invalid();
    for(let next=await readChunk();!next.done;next=await readChunk())if(next.value.length)throw invalid();
    complete=true;
    return {data,artifact};
  }catch{
    signal.throwIfAborted();
    throw invalid();
  }finally{
    signal.removeEventListener("abort",cancel);
    if(!complete)cancel();
    stream.releaseLock();
  }
}

export async function importedDrawingRepairFormats(signal?:AbortSignal):Promise<CadDrawingRepairFormat[]> {
  try {
    const {endpoint,headers}=cadConnectorSettings();
    return await probe(JSON.stringify([endpoint,headers]),async requestSignal=>{
      const response=await fetch(new URL("cad/drawing-repair",endpoint),{headers,redirect:"error",signal:requestSignal});
      const data=await reader.json(response,64*1024,"CAD drawing repair capability",{signal:requestSignal});
      assertCadModelingPublicResponse(data);
      const formats=data.formats;
      if(!response.ok||data.ready!==true||data.protocol!==CAD_DRAWING_REPAIR_PROTOCOL||!Array.isArray(formats))return [];
      return cadDrawingRepairFormat.options.filter(format=>formats.includes(format));
    },signal);
  }catch{signal?.throwIfAborted();return [];}
}

export async function requestCadDrawingRepair(bytes:Buffer,format:CadDrawingRepairFormat,command:CadDrawingRepairAction,signal?:AbortSignal,background=false) {
  const byteLimit=cadDrawingRepairByteLimit(format==="ascii-dxf"?"dxf":"dwg");
  if(bytes.length>byteLimit)throw new CadModelingGatewayError("cad_drawing_budget","The drawing exceeds its repair byte limit.",413);
  if(sha(bytes)!==command.sourceSha256)throw new CadModelingGatewayError("cad_drawing_selection_stale","The selected drawing revision changed.",409);
  const deadline=AbortSignal.timeout(background?120_000:28_000);
  try {
    const {endpoint,headers}=cadConnectorSettings();
    const requestSignal=signal?AbortSignal.any([signal,deadline]):deadline;
    const header=Buffer.from(JSON.stringify(command)+"\n");
    const body=new ReadableStream<Uint8Array>({start(stream){stream.enqueue(header);stream.enqueue(bytes);stream.close();}});
    const edit=command.operation!=="inspect";
    const request={method:"POST",redirect:"error" as const,signal:requestSignal,duplex:"half" as const,
      headers:{...headers,"content-type":"application/octet-stream",...(background?{"x-cad-background-edit":"1"}:{}),
        "content-length":String(header.length+bytes.length),
        ...(edit?{"x-cad-edit-inspection":"1",accept:drawingFrameMediaType+", application/json"}:{})},
      body};
    const response=await fetch(new URL("cad/drawing-repair",endpoint),request);
    if(response.status===404)throw new CadModelingGatewayError("cad_drawing_unavailable","The drawing repair route is unavailable.",503);
    const frame=response.ok&&response.headers.get("content-type")?.split(";",1)[0]?.trim().toLowerCase()===drawingFrameMediaType
      ?await readDrawingFrame(response,requestSignal,byteLimit):undefined;
    const data=frame?frame.data:await reader.json(response,12*1024*1024,"Native drawing repair",{signal:requestSignal});
    if(!response.ok)throw cadModelingProviderFailure(response.status,data);
    assertCadModelingPublicResponse(data);
    const checked=nativeDrawingReceipt.safeParse(data.receipt);
    if(data.ok!==true||!checked.success||checked.data.sourceSha256!==command.sourceSha256||checked.data.format!==format)throw invalid();
    const receipt=checked.data;
    if(command.operation==="inspect"){
      if(frame||!("entities" in receipt)||data.artifact!==undefined||data.editInspection!==undefined)throw invalid();
      return {receipt};
    }
    if(!("changed" in receipt)||(frame?data.artifact!==undefined:typeof data.artifact!=="string"))throw invalid();
    const key=(value:string)=>BigInt("0x"+value).toString(16);
    if(command.operation==="draw"){
      const nativeTypes={line:"LINE",polyline:"LWPOLYLINE",circle:"CIRCLE",arc:"ARC",text:"TEXT"} as const;
      if((receipt.kind!=="cad_dwg_draw"&&receipt.kind!=="cad_dxf_draw")||receipt.changed.length!==command.entities.length||
        new Set(receipt.changed.map(item=>key(item.handle))).size!==receipt.changed.length||
        !receipt.changed.every((item,index)=>item.type===nativeTypes[command.entities[index]!.kind]))throw invalid();
    }else{
      if(receipt.kind!=="cad_dwg_repair"&&receipt.kind!=="cad_dxf_repair")throw invalid();
      const removed=receipt.removed??[];
      const expected=new Map(command.commands.map(item=>[key(item.handle),item]));
      if(expected.size!==command.commands.length||receipt.changed.length+removed.length!==expected.size)throw invalid();
      if(receipt.kind==="cad_dwg_repair"&&receipt.attributeMoves){
        if(!receipt.relocatedRecords)throw invalid();
        const movedBlocks=new Set(receipt.changed.filter(item=>{
          const operation=expected.get(key(item.handle))?.operation;
          return item.type==="INSERT"&&(operation==="move"||operation==="set-block-transform");
        }).map(item=>key(item.handle)));
        const attributes=new Set<string>();
        for(const move of receipt.attributeMoves){
          if(!movedBlocks.delete(key(move.blockHandle)))throw invalid();
          for(const child of move.attributeHandles){
            const id=key(child),explicit=expected.get(id);
            if(attributes.has(id)||(explicit&&explicit.operation!=="set-attribute"))throw invalid();
            attributes.add(id);
          }
        }
        if(attributes.size>16384)throw invalid();
      }
      if(receipt.kind==="cad_dwg_repair"&&receipt.dimensionUpdates){
        const movedGeometry=new Set(receipt.changed.filter(item=>{
          const operation=expected.get(key(item.handle))?.operation;
          return (item.type==="LINE"||item.type==="LWPOLYLINE")&&
            (operation==="move"||operation==="move-vertex"||operation==="move-vertices");
        }).map(item=>key(item.handle)));
        const dimensions=new Set<string>();
        for(const dimension of receipt.dimensionUpdates){
          const id=key(dimension.handle);
          const geometry=dimension.geometryHandles.map(key);
          if(dimensions.has(id)||expected.has(id)||new Set(geometry).size!==geometry.length||
            geometry.some(handle=>!movedGeometry.has(handle)))throw invalid();
          dimensions.add(id);
        }
      }
      for(const item of receipt.changed){
        const previous=expected.get(key(item.handle));
        if(!previous||previous.operation==="erase"||previous.fingerprint===item.fingerprint||
          (previous.operation==="set-attribute"&&item.type!=="ATTRIB"))throw invalid();
        expected.delete(key(item.handle));
      }
      for(const item of removed){
        const previous=expected.get(key(item.handle));
        if(previous?.operation!=="erase"||previous.fingerprint!==item.fingerprint)throw invalid();
        expected.delete(key(item.handle));
      }
    }
    const artifact=frame?.artifact??Buffer.from(data.artifact as string,"base64");
    const relocated=receipt.kind==="cad_dwg_repair"&&receipt.relocatedRecords===true;
    if(artifact.length!==receipt.fileBytes||(!frame&&artifact.toString("base64")!==data.artifact)||sha(artifact)!==receipt.artifactSha256||
      (format!=="ascii-dxf"&&((command.operation==="repair"&&!relocated&&artifact.length!==bytes.length)||artifact.toString("ascii",0,6)!==receipt.acadVersion)))throw invalid();
    let editInspection:NativeDrawingInspection|undefined;
    if(data.editInspection!==undefined){
      const inspected=nativeDrawingReceipt.safeParse(data.editInspection);
      if(!inspected.success||!("entities" in inspected.data)||!receipt.changed.length)throw invalid();
      const selection=inspected.data;
      if(selection.format!==format||selection.acadVersion!==receipt.acadVersion||selection.sourceSha256!==receipt.artifactSha256
        ||selection.insUnits!==receipt.insUnits||selection.matchedCount!==receipt.changed.length
        ||selection.entities.length!==receipt.changed.length||selection.nextOffset!==null)throw invalid();
      const changed=new Map(receipt.changed.map(entity=>[key(entity.handle),entity]));
      for(const entity of selection.entities){
        const handle=key(entity.handle),expected=changed.get(handle);
        if(!expected||entity.fingerprint!==expected.fingerprint||entity.type!==expected.type)throw invalid();
        changed.delete(handle);
      }
      if(changed.size)throw invalid();
      editInspection=selection;
    }
    return {receipt,artifact,editInspection};
  }catch(error){
    signal?.throwIfAborted();
    if(error instanceof CadModelingGatewayError)throw error;
    if(deadline.aborted)throw new CadModelingGatewayError("cad_drawing_timeout","The drawing repair worker timed out.",504);
    throw new CadModelingGatewayError("cad_drawing_unavailable","The CAD drawing repair worker is unavailable.",503);
  }
}
