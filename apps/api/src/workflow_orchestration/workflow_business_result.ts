import {platformOperationAuthorityDigest as hash} from "../platform/operations/platform_operation_project_authority.js";
import {workflowIdentifier,workflowJson,WorkflowRunError,type WorkflowRunCheckpoint} from "./workflow_run_model.js";
import type {WorkflowBusinessResult,WorkflowResultSelection} from "./workflow_native_authority.js";
export const WORKFLOW_RESULT_MAX_BYTES=384*1024;
const bytes=(value:unknown)=>Buffer.byteLength(JSON.stringify(value),"utf8");
/** Projection only: the native service must authorize the entire source closure before calling this helper. */
export function projectWorkflowBusinessResult(checkpoint:WorkflowRunCheckpoint,selection:WorkflowResultSelection={}):WorkflowBusinessResult {
  const base={runId:checkpoint.runId,workflowId:checkpoint.workflowId,workflowVersion:checkpoint.workflowVersion,definitionDigest:checkpoint.definitionDigest,attempt:checkpoint.attempt??1,completeOutputsSha256:hash(checkpoint.outputs)};
  const entries=Object.entries(checkpoint.outputs).sort(([a],[b])=>a<b?-1:a>b?1:0);
  // Native definitions contain at most 200 nodes. A directory therefore remains bounded even with maximum-length identifiers.
  if(entries.length>200)throw new WorkflowRunError("result_payload_limit");
  const nodes=entries.map(([nodeId,value])=>({nodeId,outputsSha256:hash(value),bytes:bytes(value)}));
  if(selection.nodeId!==undefined) {
    workflowIdentifier(selection.nodeId);
    if(!Object.hasOwn(checkpoint.outputs,selection.nodeId))throw new WorkflowRunError("result_node_unavailable");
    const output=workflowJson(checkpoint.outputs[selection.nodeId],256_000,24),outputs={[selection.nodeId]:output};
    const result:WorkflowBusinessResult={...base,resultMode:"node",nodes:nodes.filter(node=>node.nodeId===selection.nodeId),outputs,outputsSha256:hash(outputs)};
    if(bytes(result)>WORKFLOW_RESULT_MAX_BYTES)throw new WorkflowRunError("result_payload_limit");return result;
  }
  const result:WorkflowBusinessResult={...base,resultMode:"all",nodes,outputs:structuredClone(checkpoint.outputs),outputsSha256:base.completeOutputsSha256};
  if(bytes(result)<=WORKFLOW_RESULT_MAX_BYTES)return result;
  const directory:WorkflowBusinessResult={...base,resultMode:"directory",nodes,outputs:{},outputsSha256:hash({})};
  if(bytes(directory)>WORKFLOW_RESULT_MAX_BYTES)throw new WorkflowRunError("result_payload_limit");return directory;
}
