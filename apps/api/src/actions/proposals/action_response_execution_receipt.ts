import type {WriteExecutionOutboxRecord,WriteProposalRecord} from "#shared/actions";
import type {ActionResponseExecutionReceipt,ActionResponsePin} from "./action_response_preparation_contract.js";
import type {ActionEvidenceOriginReference} from "../authority/action_evidence_origin.js";
import {actionEvidenceOrigin} from "../authority/action_evidence_origin.js";
import {platformOperationAuthorityDigest as digest} from "../../platform/operations/platform_operation_project_authority.js";

/** Only durable successful provider/effect receipts qualify; an API or proposal status alone does not. */
export function actionResponseExecutionReceipt(proposal:WriteProposalRecord,outbox:WriteExecutionOutboxRecord,pin:ActionResponsePin,origin:ActionEvidenceOriginReference):ActionResponseExecutionReceipt|null{
  const proof=actionEvidenceOrigin(outbox);
  if(!proof||digest(proof.reference)!==digest(origin)||outbox.proposalId!==proposal.proposalId
    ||["organizationId","spaceId","projectId","requestedBy"].some(key=>outbox[key as keyof typeof outbox]!==proposal[key as keyof typeof proposal])
    ||outbox.actionTypeId!==pin.actionTypeId||outbox.actionTypeVersion!==pin.actionTypeVersion||outbox.resourceId!==pin.resourceId||outbox.resourceType!==pin.resourceType)
    throw Object.assign(new Error("Execution receipt differs from the exact response proposal"),{status:409});
  const execution=outbox.executorExecution;
  if(proposal.status!=="executed"||outbox.status!=="executed"||!execution?.ok||!execution.executed||execution.blockers.length
    ||execution.mutationAudit?.rollback.status==="manual_review_required"||outbox.revertDispatch||outbox.executorRevert?.reverted)return null;
  const phases=[...[...(outbox.sideEffectPlan?.preEffects??(outbox.sideEffectPlan?.writeback?[outbox.sideEffectPlan.writeback]:[]))].map(effect=>({effect,phase:"pre_object_write"})),
    ...(outbox.sideEffectPlan?.postEffects??[]).map(effect=>({effect,phase:"post_object_write"}))];
  for(const {effect,phase} of phases){const records=(outbox.sideEffectExecutions??[]).filter(row=>row.effectId===effect.id&&row.phase===phase),last=records.at(-1);
    if(!last?.ok||last.status!=="succeeded")return null;}
  const times=[execution.executedAt,...(outbox.sideEffectExecutions??[]).filter(row=>row.ok&&row.status==="succeeded").map(row=>row.completedAt)];
  if(times.some(value=>!Number.isFinite(Date.parse(value))))throw Object.assign(new Error("Execution receipt has an invalid completion time"),{status:409});
  return {version:"governed_action_execution_v1",proposalId:proposal.proposalId,outboxId:outbox.outboxId,completedAt:new Date(Math.max(...times.map(Date.parse))).toISOString(),
    actionTypeId:pin.actionTypeId,actionTypeVersion:pin.actionTypeVersion,resourceId:pin.resourceId,resourceType:pin.resourceType,originDigest:digest(origin),
    receiptDigest:digest({proposalId:proposal.proposalId,outboxId:outbox.outboxId,status:outbox.status,executorExecution:execution,
      sideEffectPlan:outbox.sideEffectPlan,sideEffectExecutions:outbox.sideEffectExecutions,branchSideEffects:outbox.branchSideEffects})};
}
