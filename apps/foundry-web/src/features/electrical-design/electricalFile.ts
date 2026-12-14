import limits from "#shared/electrical-limits" with {type:"json"};

export const transferBytes=limits.fileBytes;
export const limitLabel=(limits.fileBytes/(1024*1024))+" MB";

function checkSize(bytes:number){
 if(!Number.isSafeInteger(bytes)||bytes<1||bytes>limits.fileBytes)throw Error("file size");
}

export async function readElectricalJson(file:File|{sizeBytes?:number},download:()=>Promise<Uint8Array>,signal:AbortSignal){
 const size=file instanceof File?file.size:file.sizeBytes;
 if(size!==undefined)checkSize(size);
 signal.throwIfAborted();
 const bytes=file instanceof File?new Uint8Array(await file.arrayBuffer()):await download();
 signal.throwIfAborted();
 checkSize(bytes.byteLength);
 return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
}

export function electricalFile(value:unknown,name:string){
 const file=new File([JSON.stringify(value)],name,{type:"application/json"});
 checkSize(file.size);
 return file;
}
