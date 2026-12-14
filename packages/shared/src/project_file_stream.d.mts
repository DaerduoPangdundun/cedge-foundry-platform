export const STREAM_THRESHOLD:number;
export function createProjectFile(options:{
 projectId:string;file:Blob & {name:string};sha256:string;signal?:AbortSignal;
 request:(path:string,init:RequestInit)=>Promise<Response>;
}):Promise<{resourceId:string;fileId:string;name:string;sizeBytes:number;sha256:string}>;
type FileMeta={fileId:string;fileName:string;sizeBytes:number;sha256:string};
type Selection={branchName:string;branchHead:string;transactionId:string;catalogSha256:string};
export function readPinnedStream(options:{
 projectId:string;resourceId:string;selection:Selection;authorityFingerprint:string;file:FileMeta;
 request:(path:string,init:RequestInit)=>Promise<Response>;
 inspect:(pins:Omit<Selection,"branchHead">&{fileId:string})=>Promise<{selection:Selection;authorityFingerprint:string;value:FileMeta}>;
 digest:(bytes:Uint8Array<ArrayBuffer>)=>string|Promise<string>;signal?:AbortSignal;
}):Promise<Uint8Array<ArrayBuffer>>;
