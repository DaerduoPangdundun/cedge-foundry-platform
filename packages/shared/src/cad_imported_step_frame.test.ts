import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {test} from "node:test";
import {gunzipSync,gzipSync} from "node:zlib";
import {readCadImportedStepFrame} from "./cad_imported_step_frame.js";

const limits={previewBytes:2*1024*1024,stepBytes:1024*1024};
function frame(preview:unknown,step:Buffer) {
  const json=Buffer.from(JSON.stringify(preview));
  const previewGzip=gzipSync(json);
  const header=Buffer.alloc(12);
  header.writeUInt32BE(previewGzip.length,0);
  header.writeUInt32BE(json.length,4);
  header.writeUInt32BE(step.length,8);
  return Buffer.concat([header,previewGzip,gzipSync(step)]);
}

test("verifies and retains the exact gzip member for a STEP file with vendor bytes",async()=>{
  const preview={kind:"cad_imported_step_preview",parts:[{id:"body-1"}]};
  const step=Buffer.concat([Buffer.from("ISO-10303-21;\r\n"),Buffer.from([0xff,0x97]),Buffer.from("\r\nEND-ISO-10303-21;")]);
  const opened=await readCadImportedStepFrame(frame(preview,step),limits);
  assert.deepEqual(opened.preview,preview);
  assert.equal(opened.step.sizeBytes,step.length);
  assert.equal(opened.step.sha256,createHash("sha256").update(step).digest("hex"));
  assert.deepEqual(gunzipSync(opened.step.bytes),step);
});

test("denies wrong lengths, corrupted STEP and a credential split across inflate chunks",async()=>{
  const prefix=Buffer.from("ISO-10303-21;");
  const credential=Buffer.from("private-connector-credential");
  const step=Buffer.concat([prefix,Buffer.alloc(16*1024-prefix.length-3,0x61),credential]);
  const packed=frame({},step);
  await assert.rejects(readCadImportedStepFrame(packed,limits,undefined,credential),/Invalid STEP file content/u);
  const short=Buffer.from(packed);
  short.writeUInt32BE(step.length-1,8);
  await assert.rejects(readCadImportedStepFrame(short,limits),/STEP exceeds its declared length/u);
  const wrongHeader=Buffer.from(packed);
  wrongHeader.writeUInt32BE(packed.length,0);
  await assert.rejects(readCadImportedStepFrame(wrongHeader,limits),/Invalid STEP frame lengths/u);
  await assert.rejects(readCadImportedStepFrame(packed.subarray(0,-4),limits));
  await assert.rejects(readCadImportedStepFrame(packed,limits,AbortSignal.abort()),{name:"AbortError"});
});
