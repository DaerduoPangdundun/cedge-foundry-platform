import {createHash} from "node:crypto";
import {open,realpath} from "node:fs/promises";
import {extname} from "node:path";
import type {CadBridgeRequest} from "./bridge_contract.js";
import {cadExecutionRemainingMs} from "./bridge_execution.js";
import {prepareCadAc1018ProducerProfile,type CadAc1018ProducerProfile} from "./bridge_dwg_ac1018_profile.js";

/** One namespace for dispatch, preview caches and independent projection pins. */
export function cadAc1018RuntimeIdentity(baseToolchain:string,producerProfileIdentity:string):string {
  if(!/^[a-f0-9]{64}$/.test(baseToolchain)||!/^[a-f0-9]{64}$/.test(producerProfileIdentity))
    throw new Error("AC1018 runtime identity requires explicit SHA256 components.");
  return createHash("sha256").update(`cad-dwg-ac1018-dispatch.v1\0${baseToolchain}\0${producerProfileIdentity}`).digest("hex");
}

/** Hash-only selection. Never starts a producer or authorizes quantity evidence. */
export async function prepareCadDwgProducerScope(profile:CadAc1018ProducerProfile|undefined,source:string,
  request:CadBridgeRequest,baseToolchain:string,sourceSha256:string){
  const unchanged={runtimeSha256:baseToolchain,prepared:undefined};
  if(!profile||extname(request.file??source).toLowerCase()!==".dwg")return unchanged;
  cadExecutionRemainingMs(request);
  const fd=await open(source,"r");let selected=false;
  try {
    const header=Buffer.alloc(6),result=await fd.read(header,0,6,0);cadExecutionRemainingMs(request);
    selected=result.bytesRead===6&&header.toString("ascii")==="AC1018";
  } finally {await fd.close();}
  if(!selected)return unchanged;
  const prepared=await prepareCadAc1018ProducerProfile(profile,request);
  prepared.assertInvocationLayout();
  if(prepared.sourceSha256!==sourceSha256||await realpath(source)!==prepared.args[prepared.sourceArgumentIndex])
    throw new Error("AC1018 source changed or differs from its producer scope.");
  return {runtimeSha256:cadAc1018RuntimeIdentity(baseToolchain,prepared.producerProfileIdentity),prepared};
}
