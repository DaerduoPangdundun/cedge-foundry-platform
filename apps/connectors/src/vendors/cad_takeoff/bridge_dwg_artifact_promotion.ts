import {constants,type BigIntStats} from "node:fs";
import {copyFile,lstat,open,realpath,unlink} from "node:fs/promises";
import {createHash} from "node:crypto";
import {dirname} from "node:path";
import type {CadBridgeRequest} from "./bridge_contract.js";
import {cadExecutionRemainingMs} from "./bridge_execution.js";
import {readBoundCadRegularFile,sameCadFileIdentity} from "./bridge_file_identity.js";

const fallbackCodes=new Set(["EPERM","ENOSYS","ENOTSUP","EOPNOTSUPP","EXDEV"]);
const code=(error:unknown)=>(error as NodeJS.ErrnoException)?.code;

async function sameExisting(source:string,target:string,request:CadBridgeRequest):Promise<boolean>{
  try {
    const original=await readBoundCadRegularFile(source,request),existing=await readBoundCadRegularFile(target,request);
    return original.sha256===existing.sha256;
  } catch {
    cadExecutionRemainingMs(request);return false;
  }
}

/** Delete only the exact single-link file created by this writer. A changed
 * parent, substituted path, concurrent edit or unproved device leaves it alone.
 */
async function removeOwnedPartial(target:string,owned:BigIntStats,parent:string):Promise<void>{
  if(await realpath(dirname(target))!==parent)throw new Error("DWG promotion cleanup parent changed.");
  const first=await lstat(target,{bigint:true});
  if(!first.isFile()||first.isSymbolicLink()||first.nlink!==1n||owned.nlink!==1n||first.ino!==owned.ino
    ||first.size!==owned.size||first.mtimeNs!==owned.mtimeNs||first.ctimeNs!==owned.ctimeNs)
    throw new Error("DWG promotion cleanup file ownership changed.");
  if(first.dev!==owned.dev&&!(process.platform==="win32"&&process.versions.node.startsWith("22.")&&first.dev===0n))
    throw new Error("DWG promotion cleanup device changed.");
  const witness=await open(target,"r");
  try {
    if(!sameCadFileIdentity(await witness.stat({bigint:true}),owned)
      ||!sameCadFileIdentity(await lstat(target,{bigint:true}),first)
      ||await realpath(dirname(target))!==parent)
      throw new Error("DWG promotion cleanup identity is unproved.");
    await unlink(target);
  } finally {await witness.close();}
}

/** Preserve COPYFILE_EXCL on supported filesystems. Some Docker Desktop host
 * mounts reject copyfile with EPERM even though ordinary exclusive writes work.
 * The fallback never overwrites a destination and uses fixed-size buffers.
 */
export async function promoteCadDwgArtifactExclusive(source:string,target:string,request:CadBridgeRequest):Promise<void>{
  cadExecutionRemainingMs(request);
  try {await copyFile(source,target,constants.COPYFILE_EXCL);cadExecutionRemainingMs(request);return;}
  catch(error){
    if(code(error)==="EEXIST"){
      if(await sameExisting(source,target,request))return;throw error;
    }
    if(!fallbackCodes.has(code(error)??""))throw error;
  }
  cadExecutionRemainingMs(request);
  const proof=await readBoundCadRegularFile(source,request);
  if(proof.identity.size>BigInt(Number.MAX_SAFE_INTEGER))throw new Error("DWG promotion source exceeds addressable size.");
  const parent=await realpath(dirname(target)),parentStat=await lstat(dirname(target));
  if(!parentStat.isDirectory()||parentStat.isSymbolicLink())throw new Error("DWG promotion parent is not a real directory.");
  const reader=await open(source,"r");
  let writer:Awaited<ReturnType<typeof open>>|undefined,owned:BigIntStats|undefined;
  try {
    if(!sameCadFileIdentity(await reader.stat({bigint:true}),proof.identity))throw new Error("DWG promotion source changed before streaming.");
    try {writer=await open(target,"wx");}
    catch(error){if(code(error)==="EEXIST"&&await sameExisting(source,target,request))return;throw error;}
    const hash=createHash("sha256"),buffer=Buffer.alloc(64*1024);let position=0;
    for(;;){
      cadExecutionRemainingMs(request);
      const result=await reader.read(buffer,0,buffer.length,position);if(!result.bytesRead)break;
      if(BigInt(position+result.bytesRead)>proof.identity.size)throw new Error("DWG promotion source grew during streaming.");
      let consumed=0;
      while(consumed<result.bytesRead){
        cadExecutionRemainingMs(request);
        const written=await writer.write(buffer,consumed,result.bytesRead-consumed,position+consumed);
        if(written.bytesWritten<1)throw new Error("DWG promotion write made no progress.");consumed+=written.bytesWritten;
      }
      hash.update(buffer.subarray(0,result.bytesRead));position+=result.bytesRead;
    }
    if(BigInt(position)!==proof.identity.size||hash.digest("hex")!==proof.sha256
      ||!sameCadFileIdentity(await reader.stat({bigint:true}),proof.identity))
      throw new Error("DWG promotion source changed during streaming.");
    owned=await writer.stat({bigint:true});
    if(owned.size!==proof.identity.size||owned.nlink!==1n)throw new Error("DWG promotion destination changed during streaming.");
    await writer.close();writer=undefined;
    const original=await readBoundCadRegularFile(source,request),published=await readBoundCadRegularFile(target,request);
    if(original.sha256!==proof.sha256||!sameCadFileIdentity(original.identity,proof.identity)
      ||published.sha256!==proof.sha256||published.identity.dev!==owned.dev||published.identity.ino!==owned.ino
      ||published.identity.size!==owned.size||await realpath(dirname(target))!==parent)
      throw new Error("DWG promotion final source or destination identity changed.");
  } catch(error){
    if(writer){owned=await writer.stat({bigint:true}).catch(()=>undefined);await writer.close().catch(()=>undefined);writer=undefined;}
    if(owned)await removeOwnedPartial(target,owned,parent).catch(()=>undefined);
    throw error;
  } finally {await writer?.close().catch(()=>undefined);await reader.close();}
}
