import {createHash} from "node:crypto";
import {splitDrawingDocumentVisualParts,type DrawingDocumentWorkerResponse} from "@foundry-platform/drawing-document-engine";
import type {DrawingDocumentComparisonBatchDisplayWorkerRequest,DrawingDocumentComparisonDisplayWorkerRequest} from "../../../presets/core/platform_core_runtime_drawing_document_worker.js";
import {DrawingDocumentCapacityError} from "../../../presets/core/platform_core_runtime_drawing_document_worker.js";
import {validateFreeApplicationComparisonDisplay} from "./free_application_comparison_display_validation.js";

export const COMPARISON_BATCH_MAX_IMAGE_BYTES=6*1024*1024;
export const COMPARISON_BATCH_MAX_WORKER_HEADER_BYTES=16*1024;
const roles=["primary","secondary_aligned","difference"] as const;
type Obj=Record<string,unknown>;
const invalid=():never=>{throw new Error("The comparison display batch differs from its sealed tiles, PNG directory or aggregate seal.");};
const hash=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
function object(value:unknown,required:readonly string[],optional:readonly string[]=[]):Obj{
  if(!value||typeof value!=="object"||Array.isArray(value))return invalid();
  const row=value as Obj,allowed=new Set([...required,...optional]);
  if(required.some(key=>!Object.hasOwn(row,key))||Object.keys(row).some(key=>!allowed.has(key)))return invalid();
  return row;
}
function integer(value:unknown,min:number,max:number):number{
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<min||value>max)return invalid();
  return value;
}
function dense(value:unknown,count:number):unknown[]{
  if(!Array.isArray(value)||value.length!==count||Array.from({length:count},(_,index)=>index).some(index=>!Object.hasOwn(value,index)))return invalid();
  return value;
}
export type ValidatedFreeApplicationComparisonBatchTile={tileIndex:number;offset:number;sizeBytes:number;
  metadata:Record<string,unknown>;image:Buffer;parts:ReturnType<typeof splitDrawingDocumentVisualParts>};

/** The established single-tile validator and PNG splitter remain the geometry/seal authorities. */
export function validateFreeApplicationComparisonBatchDisplay(response:DrawingDocumentWorkerResponse,
  request:DrawingDocumentComparisonBatchDisplayWorkerRequest):ValidatedFreeApplicationComparisonBatchTile[]{
  if(!Buffer.isBuffer(response.image))return invalid();
  if(response.image.byteLength>COMPARISON_BATCH_MAX_IMAGE_BYTES)
    throw new DrawingDocumentCapacityError("The comparison display batch exceeds its fixed aggregate PNG budget.");
  const m=object(response.metadata,["ok","schemaVersion","displayOnly","quantityEligible","parentStatisticsUnchanged","tiles","render"],["resourceUsage"]);
  if(Buffer.byteLength(JSON.stringify(m))>COMPARISON_BATCH_MAX_WORKER_HEADER_BYTES||m.ok!==true
    ||m.schemaVersion!=="drawing-document-comparison-display-batch.v1"||m.displayOnly!==true
    ||m.quantityEligible!==false||m.parentStatisticsUnchanged!==true||request.operation!=="comparison_region_batch_display"
    ||request.pairingConfirmed!==true||!Array.isArray(request.tiles)||request.tiles.length<1||request.tiles.length>2)return invalid();
  const count=request.tiles.length,tiles=dense(m.tiles,count),render=object(m.render,["sizeBytes","sha256","parts"]);
  const directory=dense(render.parts,count*3);
  if(integer(render.sizeBytes,count*99,COMPARISON_BATCH_MAX_IMAGE_BYTES)!==response.image.byteLength
    ||typeof render.sha256!=="string"||!/^[a-f0-9]{64}$/u.test(render.sha256)||render.sha256!==hash(response.image))return invalid();
  const {operation:_,tiles:__,...common}=request;
  const validated:ValidatedFreeApplicationComparisonBatchTile[]=[];
  let offset=0;
  for(let index=0;index<count;index++){
    if(!Object.hasOwn(request.tiles,index))return invalid();
    const expected=request.tiles[index]!;
    if(index>0&&(expected.pixelsPerPagePoint!==request.tiles[0]!.pixelsPerPagePoint
      ||request.tiles.slice(0,index).some(previous=>JSON.stringify(previous.bounds)===JSON.stringify(expected.bounds))))return invalid();
    const tile=object(tiles[index],["tileIndex","offset","sizeBytes","metadata"]);
    if(tile.tileIndex!==index||tile.offset!==offset)return invalid();
    const size=integer(tile.sizeBytes,99,COMPARISON_BATCH_MAX_IMAGE_BYTES),end=offset+size;
    if(end>response.image.byteLength)return invalid();
    const metadata=object(tile.metadata,["ok","schemaVersion","displayOnly","quantityEligible","parentStatisticsUnchanged","sourceSha256s","frames","renderer","matrix","bounds","requestedBounds","pixelWidth","pixelHeight","pixelsPerPagePoint","requestedPixelsPerPagePoint","pixelTolerance","registrationTolerancePixels","imageToPage","render"]);
    const singleRequest:DrawingDocumentComparisonDisplayWorkerRequest={...common,operation:"comparison_region_display",
      bounds:expected.bounds,pixelsPerPagePoint:expected.pixelsPerPagePoint};
    validateFreeApplicationComparisonDisplay(metadata,singleRequest);
    const image=response.image.subarray(offset,end),parts=splitDrawingDocumentVisualParts({metadata,image});
    let localOffset=0;
    for(let roleIndex=0;roleIndex<3;roleIndex++){
      const part=parts[roleIndex]!,entry=object(directory[index*3+roleIndex],["tileIndex","role","offset","sizeBytes","sha256"]);
      if(entry.tileIndex!==index||entry.role!==roles[roleIndex]||entry.offset!==offset+localOffset
        ||entry.sizeBytes!==part.sizeBytes||entry.sha256!==part.sha256)return invalid();
      localOffset+=part.sizeBytes;
    }
    if(localOffset!==size)return invalid();
    validated.push({tileIndex:index,offset,sizeBytes:size,metadata,image,parts});
    offset=end;
  }
  if(offset!==response.image.byteLength)return invalid();
  return validated;
}
