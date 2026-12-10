import {randomUUID} from "node:crypto";
import type {McpCallToolResult} from "#shared/mcp-protocol";
import {cadDigest} from "../../platform/cad/cad_source.js";
import {CAD_DELIVERY_META,cadDeliveryUnavailable,parseCadDelivery,type CadDeliveryAccess} from "../../platform/mcp/platform_mcp_cad_delivery.js";
import {McpCadQueueBusyError,withMcpCadQueue} from "../../platform/mcp/platform_mcp_cad_queue.js";
import {platformMcpToolResultFits} from "../../platform/mcp/platform_mcp_content.js";

const JOB_DEADLINE_MS=150_000;
const RESULT_TTL_MS=180_000;
const MAX_JOBS=24;
type Job={jobId:string;owner:string;key:string;expiresAt:number;result?:McpCallToolResult};
const jobs=new Map<string,Job>();

const failed=(text:string):McpCallToolResult=>({isError:true,content:[{type:"text",text}],
  structuredContent:{kind:"foundry_cad_reopen_failed",ok:false}});

export function savedModelReopenJobs(
  readCredential:()=>Promise<{owner:string;expiresAt:number}|undefined>,
  verifyFile:NonNullable<CadDeliveryAccess["verifyProjectFile"]>,
  stepWindow:CadDeliveryAccess["stepWindow"],
):NonNullable<CadDeliveryAccess["savedModelReopen"]> {
  return {
    async start(reference,revisionSha256,build,signal) {
      const credential=await readCredential(),now=Date.now();
      signal?.throwIfAborted();
      if(!credential||credential.expiresAt<=now)throw cadDeliveryUnavailable();
      for(const [id,job] of jobs)if(job.expiresAt<=now)jobs.delete(id);
      const key=cadDigest([credential.owner,reference,revisionSha256]);
      const current=[...jobs.values()];
      const previous=current.find(job=>job.key===key&&!job.result?.isError);
      if(previous)return previous;
      if(current.filter(job=>job.owner===credential.owner&&!job.result).length>=2)
        throw new McpCadQueueBusyError("The saved model reopen queue is full.");
      if(jobs.size>=MAX_JOBS){
        const completed=current.find(job=>job.result);
        if(!completed)throw new McpCadQueueBusyError("The saved model reopen queue is full.");
        jobs.delete(completed.jobId);
      }
      const expiresAt=Math.min(credential.expiresAt,now+JOB_DEADLINE_MS);
      const job:Job={jobId:randomUUID(),owner:credential.owner,key,expiresAt};
      jobs.set(job.jobId,job);
      const deadline=AbortSignal.timeout(expiresAt-now);
      // Admission hands ownership to the CAD queue so transport cancellation does not cancel a shared retry.
      setImmediate(()=>{
        void withMcpCadQueue(()=>build(deadline),deadline).then(result=>{
          deadline.throwIfAborted();
          job.result=platformMcpToolResultFits(result)?result:failed("模型已恢复，预览超出客户端的显示限制。");
        }).catch(error=>{
          job.result=failed(deadline.aborted?"恢复模型超时，请重试。":error instanceof McpCadQueueBusyError
            ?"CAD 正在处理其他任务，请稍后重试。":"暂时无法恢复模型。请检查项目权限或重试。");
        }).finally(()=>{
          job.expiresAt=Math.min(credential.expiresAt,Date.now()+RESULT_TTL_MS);
          setTimeout(()=>jobs.delete(job.jobId),Math.max(0,job.expiresAt-Date.now())).unref();
        });
      });
      return job;
    },
    async read(reference,revisionSha256,jobId,signal) {
      const credential=await readCredential(),job=jobs.get(jobId),now=Date.now();
      signal?.throwIfAborted();
      if(!credential||credential.expiresAt<=now||!job||job.expiresAt<=now
        ||job.key!==cadDigest([credential.owner,reference,revisionSha256]))return undefined;
      const result=job.result;
      if(!result)return job;
      if(result.isError)return result;
      try {
        const link=result._meta?.[CAD_DELIVERY_META] as {uri?:unknown}|undefined;
        if(typeof link?.uri!=="string")throw cadDeliveryUnavailable();
        const preview=parseCadDelivery(link.uri);
        if(preview.kind!=="step-export")throw cadDeliveryUnavailable();
        // A byte window at EOF verifies the live preview and grant without copying any STEP bytes.
        const [,window]=await Promise.all([verifyFile(reference,signal),stepWindow(preview,preview.sizeBytes,signal)]);
        const end=window as {kind?:unknown;modelId?:unknown;sha256?:unknown;offset?:unknown;returnedBytes?:unknown;eof?:unknown}|undefined;
        if(end?.kind!=="cad_modeling_export_chunk"||end.modelId!==preview.input.modelId||end.sha256!==preview.sha256
          ||end.offset!==preview.sizeBytes||end.returnedBytes!==0||end.eof!==true)throw cadDeliveryUnavailable();
      } catch(error) {
        signal?.throwIfAborted();
        jobs.delete(jobId);
        throw error;
      }
      if(job.expiresAt<=Date.now()||jobs.get(jobId)!==job)return undefined;
      return result;
    }
  };
}
