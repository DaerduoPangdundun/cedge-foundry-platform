import {createHash} from "node:crypto";
import {addAbortSignal} from "node:stream";
import {promisify} from "node:util";
import {createGunzip,gunzip} from "node:zlib";

export const CAD_IMPORTED_STEP_FRAME_MEDIA_TYPE="application/vnd.cedge.cad-imported-step+frame";
const unzip=promisify(gunzip);
const frameHeaderBytes=12;
const stepPrefix=Buffer.from("ISO-10303-21;");

/** The worker writes three big-endian lengths, then independent gzip members for the preview and STEP. */
export async function readCadImportedStepFrame(frame:Buffer,limits:{previewBytes:number;stepBytes:number},
  signal?:AbortSignal,rejectedBytes?:Buffer) {
  signal?.throwIfAborted();
  if(frame.length<=frameHeaderBytes)throw new Error("Invalid STEP frame header");
  const previewEnd=frameHeaderBytes+frame.readUInt32BE(0),previewSize=frame.readUInt32BE(4),stepSize=frame.readUInt32BE(8);
  if(previewEnd===frameHeaderBytes||previewEnd>=frame.length||previewSize<1||stepSize<stepPrefix.length
    ||stepSize>limits.stepBytes||previewSize+stepSize>limits.previewBytes)throw new Error("Invalid STEP frame lengths");

  const decodedPreview=await unzip(frame.subarray(frameHeaderBytes,previewEnd),{maxOutputLength:previewSize});
  signal?.throwIfAborted();
  if(decodedPreview.length!==previewSize)throw new Error("Incomplete STEP preview");
  const preview:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(decodedPreview));
  if(!preview||typeof preview!=="object"||Array.isArray(preview))throw new Error("Invalid STEP preview");

  const bytes=frame.subarray(previewEnd);
  const step=createGunzip();
  if(signal)addAbortSignal(signal,step);
  step.end(bytes);
  const sha=createHash("sha256");
  const overlap=Math.max(0,(rejectedBytes?.length??0)-1);
  let prefix=stepPrefix,sizeBytes=0;
  let tail:Buffer=Buffer.alloc(0);
  for await(const chunk of step as AsyncIterable<Buffer>) {
    sizeBytes+=chunk.length;
    if(sizeBytes>stepSize)throw new Error("STEP exceeds its declared length");
    if(prefix.length){
      const length=Math.min(chunk.length,prefix.length);
      if(!chunk.subarray(0,length).equals(prefix.subarray(0,length)))throw new Error("Invalid STEP file header");
      prefix=prefix.subarray(length);
    }
    if(rejectedBytes?.length){
      if(chunk.includes(rejectedBytes)||(tail.length&&Buffer.concat([tail,chunk.subarray(0,overlap)]).includes(rejectedBytes)))
        throw new Error("Invalid STEP file content");
      if(overlap)tail=chunk.length>=overlap?chunk.subarray(-overlap):Buffer.concat([tail,chunk]).subarray(-overlap);
    }
    sha.update(chunk);
  }
  signal?.throwIfAborted();
  if(sizeBytes!==stepSize)throw new Error("Incomplete STEP file");
  return {preview:preview as Record<string,unknown>,step:{bytes,sizeBytes,sha256:sha.digest("hex")}};
}
