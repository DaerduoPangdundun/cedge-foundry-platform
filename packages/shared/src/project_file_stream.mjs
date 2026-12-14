/** Read bytes on the same project origin. The MCP connection owns the snapshot
 * and authority. No partial buffer is returned before digest and metadata checks.
 * A caller without project-file GET support can stay on MCP byte windows. */
export const STREAM_THRESHOLD = 1024 * 1024;
const pathId=s=>typeof s==="string"&&s.length>0&&s!=="."&&s!==".."&&!/[\\/\x00-\x1f]/.test(s);

/** One explicit create, never append to the working file or replay a lost write. */
export async function createProjectFile({projectId,file,sha256,request,signal}) {
  if(!pathId(projectId)||!pathId(file.name)||!Number.isSafeInteger(file.size)||file.size<1||
      file.size>200*1024*1024||!/^[a-f0-9]{64}$/.test(sha256))throw Error("Invalid project upload");
  signal?.throwIfAborted();
  const body=new FormData();
  body.append("sha256",sha256);
  body.append("file",file,file.name);
  const path="/api/projects/"+encodeURIComponent(projectId)+"/resources";
  const response=await request(path,{method:"POST",body,redirect:"error",signal});
  if(response.status!==201||response.redirected){
    await response.body?.cancel();
    throw Error("Project upload failed ("+response.status+")");
  }
  const {resource}=await response.json();
  signal?.throwIfAborted();
  const record=resource?.files?.[0];
  if(resource?.projectId!==projectId||!pathId(resource.resourceId)||resource.resourceType!=="upload-files"||
    !Array.isArray(resource.files)||resource.files.length!==1||!pathId(record?.fileId)||
    record.projectId!==projectId||record.resourceId!==resource.resourceId||record.fileName!==file.name||
    record.sizeBytes!==file.size||record.sha256!==sha256)throw Error("Project upload receipt mismatch");
  return {resourceId:resource.resourceId,fileId:record.fileId,name:file.name,sizeBytes:file.size,sha256};
}

export async function readPinnedStream({projectId,resourceId,selection,authorityFingerprint,file,request,inspect,digest,signal}) {
  const {fileId,fileName,sha256,sizeBytes}=file;
  if(![projectId,resourceId,fileId].every(pathId)||!fileName||!/^[a-f0-9]{64}$/.test(sha256)||
    !Number.isSafeInteger(sizeBytes)||sizeBytes<1||sizeBytes>200*1024*1024||
    !/^[a-f0-9]{64}$/.test(authorityFingerprint)||!selection.branchName||!selection.transactionId||
    !selection.branchHead||!/^[a-f0-9]{64}$/.test(selection.catalogSha256))throw Error("Invalid stream snapshot");
  signal?.throwIfAborted();
  const path="/api/projects/"+encodeURIComponent(projectId)+"/resources/"+encodeURIComponent(resourceId)+"/files/"+encodeURIComponent(fileId);
  const response=await request(path,{method:"GET",redirect:"error",cache:"no-store",signal});
  const size=response.headers.get("content-length");
  if(response.status!==200||response.redirected||response.headers.get("etag")!=='"sha256-'+sha256+'"'||
     size!==null&&size!==String(sizeBytes)||!response.body){
    await response.body?.cancel();
    throw Error("Project file stream or version unavailable ("+response.status+")");
  }
  const bytes=new Uint8Array(sizeBytes);
  const reader=response.body.getReader();
  let offset=0;
  try{
    for(;;){
      signal?.throwIfAborted();
      const {done,value}=await reader.read();
      if(done)break;
      if(!value?.byteLength||offset+value.byteLength>sizeBytes)throw Error("Invalid project file stream length");
      bytes.set(value,offset);offset+=value.byteLength;
    }
  }finally{
    await reader.cancel().catch(()=>{});reader.releaseLock();
  }
  signal?.throwIfAborted();
  if(offset!==sizeBytes||await digest(bytes)!==sha256)throw Error("Project file failed EOF or SHA-256 verification");
  signal?.throwIfAborted();
  const {branchName,transactionId,catalogSha256}=selection;
  const check=await inspect({fileId,branchName,transactionId,catalogSha256});
  signal?.throwIfAborted();
  if(check?.authorityFingerprint!==authorityFingerprint||
    ["branchName","branchHead","transactionId","catalogSha256"].some(k=>selection[k]!==check.selection?.[k])||
    ["fileId","fileName","sha256","sizeBytes"].some(k=>file[k]!==check.value?.[k]))throw Error("Project file snapshot changed during transfer");
  return bytes;
}
