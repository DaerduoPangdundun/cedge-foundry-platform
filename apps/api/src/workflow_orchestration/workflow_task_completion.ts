import type {WorkflowBusinessResult} from "#shared/workflow-orchestration";
import {platformOperationAuthorityDigest as hash} from "../platform/operations/platform_operation_project_authority.js";
import {WorkflowRunError,type WorkflowRunCheckpoint} from "./workflow_run_model.js";
import {workflowTaskJob} from "./workflow_task_contract.js";

/** The caller must already have authorized every original stored output source. */
export function projectWorkflowTaskCompletion(checkpoint:WorkflowRunCheckpoint,result?:WorkflowBusinessResult) {
  const job=workflowTaskJob(checkpoint);
  if(checkpoint.status!=="completed") {
    if(!["failed","rejected","interrupted"].includes(checkpoint.status))throw new WorkflowRunError("task_not_terminal");
    // Only a stable native code, never arbitrary error text or private inputs.
    return {phase:"completed" as const,outcome:checkpoint.status as "failed"|"rejected"|"interrupted",job,failure:{code:checkpoint.status==="interrupted"?"workflow_interrupted":checkpoint.status==="rejected"?"workflow_rejected":"workflow_failed"}};
  }
  if(!result||result.runId!==checkpoint.runId||result.attempt!==(checkpoint.attempt??1)||result.definitionDigest!==checkpoint.definitionDigest||result.completeOutputsSha256!==hash(checkpoint.outputs))throw new WorkflowRunError("output_receipt_mismatch");
  const data={phase:"completed" as const,outcome:"succeeded" as const,job,result};
  let nodes=0;const pending:unknown[]=[data];while(pending.length){const next=pending.pop();if(++nodes>15_000)break;if(next&&typeof next==="object")pending.push(...Object.values(next));}
  if(nodes<=15_000&&Buffer.byteLength(JSON.stringify(data),"utf8")<=384*1024)return data;
  const directory={...result,resultMode:"directory" as const,outputs:{},outputsSha256:hash({})};
  const bounded={...data,result:directory};
  if(Buffer.byteLength(JSON.stringify(bounded),"utf8")>384*1024||directory.nodes.length>200)throw new WorkflowRunError("result_payload_limit");
  return bounded;
}
