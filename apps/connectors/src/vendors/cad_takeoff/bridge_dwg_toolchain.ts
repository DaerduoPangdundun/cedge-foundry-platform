import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { CadBridgeRequest } from "./bridge_contract.js";
import { cadExecutionRemainingMs } from "./bridge_execution.js";

const READ_BYTES = 512 * 1024;
const IDENTITY_TTL_MS = 30_000;
const MAX_IDENTITIES = 8;
type ToolchainMember = {present:boolean;stamp:string;reusable:boolean};
const verifiedIdentities = new Map<string,{stamp:string;digest:string;readAt:number}>();

export function cadDwgToolchainFiles(reader: string, native: string): string[] {
  const root = dirname(reader);
  return [reader, native,
    resolve(root, process.platform === "win32" ? "dwg2dxf.exe" : "dwg2dxf"),
    resolve(root, process.platform === "win32" ? "foundry-libredwg-dual-reader.exe" : "foundry-libredwg-dual-reader"),
    resolve(root, "libredwg.dll"), resolve(root, "libredwg-0.dll"),
    resolve(root, "../lib/libredwg.so.0"),
    resolve(root, process.platform === "win32" ? "foundry-libredwg-ac1021-reader.exe" : "foundry-libredwg-ac1021-reader")];
}

async function toolchainMembers(files:readonly string[],request:CadBridgeRequest):Promise<ToolchainMember[]> {
  const members=await Promise.all(files.map(async(file,index):Promise<ToolchainMember>=>{
    cadExecutionRemainingMs(request);
    try {
      const info=await stat(file,{bigint:true});
      if(!info.isFile())throw Error('CAD toolchain component is not a regular file.');
      return {present:true,stamp:[info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs,info.birthtimeNs,info.mode,info.nlink].join(':'),
        reusable:info.ino>0n&&info.ctimeNs>0n&&info.mtimeNs>0n};
    } catch(error) {
      if((error as NodeJS.ErrnoException).code!=='ENOENT'||index<2)throw error;
      return {present:false,stamp:'absent',reusable:true};
    }
  }));
  cadExecutionRemainingMs(request);
  return members;
}

/** Bind normalization to the actual reader, recovery executable and linked library bytes. */
export async function cadDwgToolchainIdentity(reader: string, native: string, request: CadBridgeRequest): Promise<string> {
  const files=cadDwgToolchainFiles(reader,native),key=JSON.stringify(files);
  const before=await toolchainMembers(files,request),stamp=JSON.stringify(before.map(member=>member.stamp));
  // Only local Linux tool binaries reuse a full, recently verified digest.
  // Presence changes, replacements and in-place writes invalidate the signature.
  // The DWG, canonical DXF and source evidence never use this cache.
  const reusable=process.platform==='linux'&&before.every(member=>member.reusable);
  const cached=verifiedIdentities.get(key);
  verifiedIdentities.delete(key);
  if(reusable&&cached?.stamp===stamp&&performance.now()-cached.readAt<IDENTITY_TTL_MS){
    verifiedIdentities.set(key,cached);
    return cached.digest;
  }
  // This namespace also invalidates persisted Agent, scene and projection caches.
  // Reader/kernel bytes alone cannot distinguish repaired source-catalog transport.
  const hash = createHash("sha256").update("canonical-dwg-v34\0");
  for (const [index, file] of files.entries()) {
    cadExecutionRemainingMs(request);
    hash.update(`${index}\0`);
    if(!before[index]!.present)hash.update('absent');
    else {
      for await (const chunk of createReadStream(file, {highWaterMark:READ_BYTES,signal:request.signal})) {
        cadExecutionRemainingMs(request); hash.update(chunk);
      }
    }
    hash.update("\0");
  }
  const after=await toolchainMembers(files,request);
  if(JSON.stringify(after.map(member=>member.stamp))!==stamp)throw Error('CAD toolchain changed during verification.');
  const digest=hash.digest('hex');
  if(reusable){
    verifiedIdentities.set(key,{stamp,digest,readAt:performance.now()});
    while(verifiedIdentities.size>MAX_IDENTITIES)verifiedIdentities.delete(verifiedIdentities.keys().next().value!);
  }
  return digest;
}
