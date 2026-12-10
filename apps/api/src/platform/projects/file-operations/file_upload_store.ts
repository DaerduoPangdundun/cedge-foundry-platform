import type {PlatformPrincipal} from "#shared/identity";
import type {ModelAuthorityCredentialReference} from "../../identity/credentials/platform_model_authority_credential.js";
import type {PlatformPersistenceService} from "../../../core/persistence/platform_persistence_service.js";
import type {PlatformExecutionRecord} from "../../executions/platform_execution_kernel.js";
import {parseCadSavedRevision,type CadSavedRevision} from "../../cad/cad_saved_revision.js";
import {uploadError,type FileUploadProgress,type FileUploadResult,type UploadedFile} from "./file_upload_contract.js";
export interface UploadState extends FileUploadProgress {projectId:string;actor:string;credential:ModelAuthorityCredentialReference;ceiling:PlatformPrincipal;resourceId:string;beginHash:string;createdAt:string;updatedAt:string;file?:UploadedFile;cadRevision?:CadSavedRevision;stagingCleanupPending?:boolean}
export interface UploadChunk {index:number;sha256:string;sizeBytes:number;blobRef:string}
export interface UploadReceipt {requestHash:string;result:FileUploadResult;chunkSha256?:string}
export interface UploadRow<T> {payload:T;createdAt:string;updatedAt:string;revision:number}
export interface UploadSnapshot extends UploadRow<UploadState> {receipt?:UploadReceipt}
export interface UploadChunkEntry {value:UploadChunk;requestHash:string;occurredAt:string}
export interface FileUploadChanges {receipt?:{id:string;payload:UploadReceipt};chunks?:readonly UploadChunkEntry[]}
export function fileUploadProgress(state:UploadState):FileUploadProgress {
 const {uploadId,fileName,mimeType,sizeBytes,sha256,chunkSizeBytes,chunkCount,nextChunkIndex,receivedBytes,expiresAt,status}=state;
 return {uploadId,fileName,mimeType,sizeBytes,sha256,chunkSizeBytes,chunkCount,nextChunkIndex,receivedBytes,expiresAt,status};
}
type Tenant={organizationId:string;spaceId:string};
export interface FileUploadStore {
 ready():boolean;
 readUpload(tenant:Tenant,id:string,receiptId?:string):Promise<UploadSnapshot|null>;
 readCadRevision?(tenant:Tenant,id:string,file:UploadedFile):Promise<CadSavedRevision|undefined>;
 readChunk(tenant:Tenant,id:string,index:number):Promise<UploadRow<UploadChunk>|null>;
 readChunks(tenant:Tenant,id:string,expectedRevision?:number):Promise<UploadChunk[]>;
 readReceipt(tenant:Tenant,id:string):Promise<UploadRow<UploadReceipt>|null>;
 listPending(tenant:Tenant,projectId:string,actor:string):Promise<UploadRow<UploadState>[]>;
 listStagingCleanupPending(tenant:Tenant,projectId:string,actor:string):Promise<UploadRow<UploadState>[]>;
 saveUpload(tenant:Tenant,state:UploadState,expectedRevision:number|null,authorize:()=>Promise<void>,changes?:FileUploadChanges):Promise<UploadRow<UploadState>>;
}
interface UploadLedger {version:1;state:UploadState;chunks:UploadChunkEntry[];receipts:Record<string,UploadReceipt>}
const kindId="project.file-upload",statuses=["uploading","committing","completed","cancelled","expired"],executionId=(id:string)=>`files/upload/${id}`;
/** Dedicated native CAS head: progress, opaque chunk refs and compact receipts commit
 * together. No generic record/KV fallback, SQL change, scheduler or second queue. */
export function createFileUploadStore(persistence:PlatformPersistenceService,namespace:string):FileUploadStore {
 const kernel=persistence.executions;
 const ready=()=>Boolean(kernel?.compareAndSetExecution&&persistence.withAdvisoryLock);
 const requireKernel=()=>{if(!ready()||!kernel)uploadError("Native file-upload CAS persistence is unavailable",503);return kernel!;};
 function checked(row:PlatformExecutionRecord<UploadLedger>,id:string){
  const body=row.body,state=body?.state;
  if(row.executionId!==executionId(id)||row.kindId!==kindId||row.namespace!==namespace||row.currentAttempt!==1||row.maxAttempts!==1||body?.version!==1||state?.uploadId!==id||row.projectId!==state.projectId||row.status!==state.status||!state.actor||!Array.isArray(body.chunks)||body.chunks.length!==state.nextChunkIndex||body.chunks.length>6400||!body.receipts)uploadError("Native upload record identity changed",409);
  return body;
 }
 async function load(tenant:Tenant,id:string){const row=await requireKernel().getExecution<UploadLedger>(namespace,executionId(id),tenant);if(row)checked(row,id);return row;}
 const wrap=<T>(row:PlatformExecutionRecord<UploadLedger>,payload:T):UploadRow<T>=>({payload:structuredClone(payload),createdAt:row.body.state.createdAt,updatedAt:row.body.state.updatedAt,revision:row.revision});
 function receiptFromRow(row:PlatformExecutionRecord<UploadLedger>,id:string):UploadReceipt|undefined {
  const saved=row.body.receipts[id];if(saved)return saved;
  const match=/^(fup_[a-f0-9]{64}):chunk:(\d+)$/u.exec(id),index=match?.[1]===row.body.state.uploadId?Number(match[2]):-1,entry=row.body.chunks[index];if(!entry)return undefined;
  return {requestHash:entry.requestHash,chunkSha256:entry.value.sha256,result:{command:{provider:"platform.files.upload.v1",action:"chunk",receiptId:id,status:"completed",occurredAt:entry.occurredAt},
    upload:{...fileUploadProgress(row.body.state),status:"uploading",nextChunkIndex:index+1,receivedBytes:Math.min((index+1)*row.body.state.chunkSizeBytes,row.body.state.sizeBytes)}}};
 }
 return {ready,
  async readUpload(tenant,id,receiptId){
   const row=await load(tenant,id);if(!row)return null;
   const snapshot=wrap(row,row.body.state),receipt=receiptId?receiptFromRow(row,receiptId):undefined;
   return receipt?{...snapshot,receipt:structuredClone(receipt)}:snapshot;
  },
  async readCadRevision(tenant,id,file){
   if(!/^fup_[a-f0-9]{64}$/u.test(id))return undefined;
   const row=await load(tenant,id),state=row?.body.state,saved=state?.file;
   if(state?.status!=="completed"||state.projectId!==file.projectId||state.resourceId!==file.resourceId
      ||!saved||saved.projectId!==file.projectId||saved.resourceId!==file.resourceId||saved.fileId!==file.fileId
      ||saved.fileName!==file.fileName||saved.sizeBytes!==file.sizeBytes||saved.sha256!==file.sha256)return undefined;
   return parseCadSavedRevision(state.cadRevision,file.sha256);
  },
  async readChunk(tenant,id,index){const row=await load(tenant,id),entry=row?.body.chunks[index];return row&&entry?wrap(row,entry.value):null;},
  async readChunks(tenant,id,expectedRevision){const row=await load(tenant,id);if(!row||expectedRevision!==undefined&&row.revision!==expectedRevision)uploadError("Native upload journal changed",409);return structuredClone(row.body.chunks.map(entry=>entry.value));},
  async readReceipt(tenant,id){
   const uploadId=id.split(":")[0]!,row=await load(tenant,uploadId);if(!row)return null;
   const receipt=receiptFromRow(row,id);return receipt?wrap(row,receipt):null;
  },
  async listPending(tenant,projectId,actor){
   const page=await requireKernel().listExecutions<UploadLedger>({...tenant,namespace,kindId,projectId,
    statuses:["uploading","committing"],bodyContains:{state:{actor}},limit:100});
   if(page.nextCursor)uploadError("Native upload directory exceeds its bounded pending budget",413);
   return page.executions.map(row=>{checked(row,row.body.state.uploadId);return wrap(row,row.body.state);});
  },
  async listStagingCleanupPending(tenant,projectId,actor){
   const page=await requireKernel().listExecutions<UploadLedger>({...tenant,namespace,kindId,projectId,
    statuses:["completed","cancelled","expired"],bodyContains:{state:{actor,stagingCleanupPending:true}},limit:4});
   return page.executions.map(row=>{checked(row,row.body.state.uploadId);return wrap(row,row.body.state);});
  },
  async saveUpload(tenant,state,expectedRevision,authorize,{receipt,chunks:appended}={}){
   const current=await load(tenant,state.uploadId);if((current?.revision??null)!==expectedRevision)uploadError("Native upload changed; refresh its progress",409);
   const kind=await requireKernel().getKind(namespace,kindId,tenant);
   if(!kind)await requireKernel().registerKind({...tenant,namespace,kindId,displayName:"Project file upload",scope:"project",lifecycle:"task",allowedStatuses:statuses,terminalStatuses:["completed","cancelled","expired"],defaultMaxAttempts:1});
   else if(kind.scope!=="project"||kind.lifecycle!=="task"||kind.defaultMaxAttempts!==1||statuses.some(status=>!kind.allowedStatuses.includes(status)))uploadError("Native file-upload kind differs from owner contract",409);
   const chunks=[...(current?.body.chunks??[])],receipts={...(current?.body.receipts??{})};
   for(const entry of appended??[]){
    const index=chunks.length,expectedSize=Math.min(state.chunkSizeBytes,state.sizeBytes-index*state.chunkSizeBytes);
    if(entry.value.index!==index || expectedSize<=0 || entry.value.sizeBytes!==expectedSize)uploadError("Native chunk sequence differs",409);
    chunks.push(entry);
   }
   if(receipt)receipts[receipt.id]=receipt.payload;
   if(chunks.length!==state.nextChunkIndex)uploadError("Native progress differs from its chunk journal",409);
   await authorize();
   const saved=await requireKernel().compareAndSetExecution!({...tenant,namespace,executionId:executionId(state.uploadId),kindId,projectId:state.projectId,status:state.status,attempt:1,maxAttempts:1,
    queuedAt:state.createdAt,startedAt:state.createdAt,...(["completed","cancelled","expired"].includes(state.status)?{finishedAt:state.updatedAt}:{}),changedAt:state.updatedAt,changedBy:state.actor,
    body:{version:1,state,chunks,receipts} satisfies UploadLedger},expectedRevision);
   if(!saved)uploadError("Native upload changed before its atomic CAS",409);
   checked(saved,state.uploadId);
   await authorize();
   return wrap(saved,saved.body.state);
  }
 };
}
