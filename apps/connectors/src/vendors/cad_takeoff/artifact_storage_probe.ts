import * as fs from "node:fs/promises";
import {constants} from "node:fs";
import {join,resolve} from "node:path";

type StorageIo=Pick<typeof fs,"mkdir"|"mkdtemp"|"realpath"|"lstat"|"writeFile"|"readFile"|"copyFile"|"rename"|"unlink"|"rmdir">;
export interface CadArtifactStorageProbe {
  ok:boolean;
  exclusiveCopy:boolean;
  refusesOverwrite:boolean;
  atomicRename:boolean;
  cleanupComplete:boolean;
  operation?:string;
  errorCode?:string;
}

/** Small real filesystem checks; ordinary writability does not prove COPYFILE_EXCL works. */
export async function probeCadArtifactStorage(root:string,io:StorageIo=fs):Promise<CadArtifactStorageProbe>{
  const result:CadArtifactStorageProbe={ok:false,exclusiveCopy:false,refusesOverwrite:false,atomicRename:false,cleanupComplete:true};
  let directory:string|undefined,lease:{dev:number;ino:number}|undefined,operation="prepare_directory";
  try{
    await io.mkdir(root,{recursive:true});
    const canonical=await io.realpath(root);
    directory=await io.mkdtemp(join(canonical,".cad-storage-probe-"));
    const info=await io.lstat(directory);
    if(!info.isDirectory()||info.isSymbolicLink()||await io.realpath(directory)!==resolve(directory))throw new Error("invalid probe directory");
    lease={dev:info.dev,ino:info.ino};
    const source=join(directory,"source"),copy=join(directory,"copy"),promoted=join(directory,"promoted");
    const content=Buffer.from("cad-storage-probe-v1\n"),protectedContent=Buffer.from("existing probe target\n");
    await io.writeFile(source,content,{flag:"wx",mode:0o600});
    operation="exclusive_copy";
    await io.copyFile(source,copy,constants.COPYFILE_EXCL);
    if(!(await io.readFile(copy)).equals(content))throw new Error("copy bytes differ");
    result.exclusiveCopy=true;
    operation="refuse_overwrite";
    await io.writeFile(copy,protectedContent);
    let refused=false;
    try{await io.copyFile(source,copy,constants.COPYFILE_EXCL);}
    catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;refused=true;}
    if(!refused||!(await io.readFile(copy)).equals(protectedContent))throw new Error("exclusive copy did not preserve the existing target");
    result.refusesOverwrite=true;
    operation="atomic_rename";
    await io.rename(copy,promoted);
    if(!(await io.readFile(promoted)).equals(protectedContent)||!(await io.readFile(source)).equals(content))throw new Error("rename bytes differ");
    result.atomicRename=true;
  }catch(error){
    result.operation=operation;
    result.errorCode=(error as NodeJS.ErrnoException).code??"invalid_storage_semantics";
  }finally{
    if(directory){
      try{
        const current=await io.lstat(directory);
        // Never recursively delete or follow a substituted probe directory.
        if(!lease||!current.isDirectory()||current.isSymbolicLink()||current.dev!==lease.dev||current.ino!==lease.ino||await io.realpath(directory)!==resolve(directory)){
          throw Object.assign(new Error("probe directory changed"),{code:"storage_probe_directory_changed"});
        }
        for(const name of ["source","copy","promoted"]){
          try{await io.unlink(join(directory,name));}catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;}
        }
        await io.rmdir(directory);
      }catch(error){
        result.cleanupComplete=false;
        result.operation??="cleanup";
        result.errorCode??=(error as NodeJS.ErrnoException).code??"storage_probe_cleanup_failed";
      }
    }
  }
  result.ok=result.exclusiveCopy&&result.refusesOverwrite&&result.atomicRename&&result.cleanupComplete&&!result.errorCode;
  return result;
}
