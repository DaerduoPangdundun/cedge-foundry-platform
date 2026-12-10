import {createHash} from "node:crypto";
import {lstat,open} from "node:fs/promises";
import type {BigIntStats} from "node:fs";
import type {CadBridgeRequest} from "./bridge_contract.js";
import {cadExecutionRemainingMs} from "./bridge_execution.js";

export interface CadBoundFileIdentity {
  readonly dev:bigint;readonly ino:bigint;readonly size:bigint;
  readonly mtimeNs:bigint;readonly ctimeNs:bigint;
}
export function sameCadFileIdentity(a:CadBoundFileIdentity,b:CadBoundFileIdentity):boolean {
  return a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
}
function sameMetadata(a:CadBoundFileIdentity,b:CadBoundFileIdentity):boolean {
  return a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
}
function snapshot(s:BigIntStats):Readonly<CadBoundFileIdentity> {
  return Object.freeze({dev:s.dev,ino:s.ino,size:s.size,mtimeNs:s.mtimeNs,ctimeNs:s.ctimeNs});
}

/** Never discard the device check. Win Node22 path stats can report dev=0;
 * in that exact case independently reopen the path and compare its real
 * descriptor identity, including dev, against the original open descriptor.
 */
export async function readBoundCadRegularFile(file:string,request:CadBridgeRequest,
  options:{retainLimit?:number;retainBytes?:boolean;sourceHeader?:"AC1018"}={}) {
  const retainLimit=options.retainLimit,sourceHeader=options.sourceHeader;
  const retainBytes=retainLimit!==undefined&&options.retainBytes!==false;
  if(retainLimit!==undefined&&(!Number.isSafeInteger(retainLimit)||retainLimit<1))throw new Error("CAD bound file budget is invalid.");
  const regular=(s:BigIntStats)=>{
    if(!s.isFile()||s.isSymbolicLink()||s.size<=0n||(retainLimit!==undefined&&(s.nlink!==1n||s.size>BigInt(retainLimit))))throw new Error("CAD bound input is not a bounded regular file.");
  };
  cadExecutionRemainingMs(request);
  const before=await lstat(file,{bigint:true});regular(before);
  const handle=await open(file,"r");let descriptorDeviceChecks=0;
  try {
    const initial=await handle.stat({bigint:true});regular(initial);
    const identity=snapshot(initial);
    const checkPath=async(pathStat:BigIntStats)=>{
      regular(pathStat);
      if(!sameMetadata(pathStat,identity))throw new Error("CAD bound path metadata differs from open file.");
      if(pathStat.dev===identity.dev)return;
      if(process.platform!=="win32"||!process.versions.node.startsWith("22.")||pathStat.dev!==0n)throw new Error("CAD bound path device differs from open file.");
      const other=await open(file,"r");
      try{
        const actual=await other.stat({bigint:true});regular(actual);
        if(!sameCadFileIdentity(actual,identity))throw new Error("CAD independently opened path differs from original descriptor.");
        const lastPath=await lstat(file,{bigint:true});regular(lastPath);
        if(!sameMetadata(lastPath,identity)||lastPath.dev!==pathStat.dev)throw new Error("CAD path changed during descriptor device verification.");
        ++descriptorDeviceChecks;
      }finally{await other.close();}
    };
    await checkPath(before);
    const digest=createHash("sha256"),buffer=Buffer.alloc(64*1024);
    const retained=retainBytes?Buffer.alloc(Number(identity.size)):undefined;let offset=0;
    for(;;){
      cadExecutionRemainingMs(request);
      const read=await handle.read(buffer,0,buffer.length,offset);if(!read.bytesRead)break;
      if(offset===0&&sourceHeader&&(read.bytesRead<6||buffer.toString("ascii",0,6)!==sourceHeader))throw new Error("CAD bound source requires explicit AC1018 header.");
      offset+=read.bytesRead;
      if(retainLimit!==undefined&&offset>retainLimit)throw new Error("CAD bound file exceeds its byte budget.");
      digest.update(buffer.subarray(0,read.bytesRead));
      if(retained)buffer.copy(retained,offset-read.bytesRead,0,read.bytesRead);
    }
    if(BigInt(offset)!==identity.size||!sameCadFileIdentity(await handle.stat({bigint:true}),identity))throw new Error("CAD bound file changed during read.");
    await checkPath(await lstat(file,{bigint:true}));cadExecutionRemainingMs(request);
    return {sha256:digest.digest("hex"),identity,bytes:retained,descriptorDeviceChecks};
  }finally{await handle.close();}
}
