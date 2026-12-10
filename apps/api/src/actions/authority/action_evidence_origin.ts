import {z} from "zod";
import type {WriteProposalRecord,WriteExecutionOutboxRecord} from "#shared/actions";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import {platformOperationAuthorityDigest as digest} from "../../platform/operations/platform_operation_project_authority.js";
import {actionNativeSourceIntent} from "./action_native_source_authority.js";
import {currentActionEvidenceAccess} from "./action_evidence_context.js";

const id=z.string().trim().min(1).max(256),hash=z.string().regex(/^[a-f0-9]{64}$/);
const bindingSchema=z.strictObject({proposalId:id,organizationId:id,spaceId:id,projectId:id,requestedBy:id,operation:id,
  resourceId:id.optional(),resourceType:id.optional(),actionTypeId:id.optional(),actionTypeVersion:id.optional()});
export const actionEvidenceOriginReferenceSchema=z.strictObject({kind:z.literal("agent_situation_v1"),
  scope:z.strictObject({organizationId:id,spaceId:id,projectId:id,resourceId:id,agentId:id,actor:id}),
  monitorId:id,caseId:hash,goalId:id,assignmentId:id,runId:id,evidenceSeq:z.number().int().positive(),evidenceDigest:hash,reportDigest:hash,
  responseId:hash.optional(),responseDigest:hash.optional()}).refine(value=>!!value.responseId===!!value.responseDigest);
export type ActionEvidenceOriginReference=z.infer<typeof actionEvidenceOriginReferenceSchema>;
/** Evidence validity is an additional fence, never permission to approve or execute an Action. */
export interface ActionEvidenceOriginAuthority {
  authorize(reference:ActionEvidenceOriginReference,access?:PlatformObjectSetAccessRequest,mode?:"read"|"act"):Promise<void>;
  /** Response intent must match the host's persisted request as well as its evidence. */
  authorizeResponseIntent?(reference:ActionEvidenceOriginReference,record:WriteProposalRecord|WriteExecutionOutboxRecord):Promise<void>;
}
type Binding=Pick<WriteProposalRecord,"proposalId"|"organizationId"|"spaceId"|"projectId"|"resourceId"|"resourceType"|"requestedBy"|"actionTypeId"|"actionTypeVersion"|"operation">;
export interface ActionEvidenceOriginAdmission {version:"action-evidence-origin-v1";reference:ActionEvidenceOriginReference;binding:Binding;intentDigest:string}
type RecordWithOrigin=object&{evidenceOriginAdmission?:ActionEvidenceOriginAdmission};
export const actionEvidenceOrigin=(record:object)=>(record as RecordWithOrigin).evidenceOriginAdmission;
const fail=(message:string,status=403):never=>{throw Object.assign(new Error(message),{status});};
const binding=(record:WriteProposalRecord|WriteExecutionOutboxRecord):Binding=>({proposalId:record.proposalId,organizationId:record.organizationId,spaceId:record.spaceId,
  projectId:record.projectId,resourceId:record.resourceId,resourceType:record.resourceType,requestedBy:record.requestedBy,actionTypeId:record.actionTypeId,actionTypeVersion:record.actionTypeVersion,operation:record.operation});
const intent=(record:WriteProposalRecord,reference:ActionEvidenceOriginReference,ignoreCreatedAt=false)=>{
  const clone={...record} as WriteProposalRecord&RecordWithOrigin;delete clone.evidenceOriginAdmission;
  const value=actionNativeSourceIntent(clone) as Record<string,unknown>;if(ignoreCreatedAt)delete value.createdAt;
  return digest({intent:value,reference});
};

export async function captureActionEvidenceOrigin(proposal:WriteProposalRecord,reference:ActionEvidenceOriginReference,authority:ActionEvidenceOriginAuthority|undefined,access?:PlatformObjectSetAccessRequest):Promise<ActionEvidenceOriginAdmission>{
  const parsed=actionEvidenceOriginReferenceSchema.safeParse(reference);if(!parsed.success)return fail("Invalid Action evidence origin",400);
  if(!authority)return fail("Action evidence origin authority is unavailable",503);
  if(!access)return fail("Current original requester access is required for evidence admission");
  if(access.principal?.id!==proposal.requestedBy)return fail("Action evidence requester access differs from the original actor");
  const frozen=structuredClone(parsed.data),before=intent(proposal,frozen);
  if(proposal.organizationId!==frozen.scope.organizationId||proposal.spaceId!==frozen.scope.spaceId||proposal.projectId!==frozen.scope.projectId||proposal.requestedBy!==frozen.scope.actor)return fail("Action evidence origin differs from the requester/project");
  await authority.authorize(frozen,access,"act");
  if(frozen.responseId){
    if(!authority.authorizeResponseIntent)return fail("Situation response intent authority is unavailable",503);
    await authority.authorizeResponseIntent(frozen,proposal);
  }
  if(intent(proposal,frozen)!==before||digest(reference)!==digest(frozen))return fail("Action evidence intent changed during admission",409);
  return {version:"action-evidence-origin-v1",reference:frozen,binding:binding(proposal),intentDigest:before};
}

/** Every record gets a new decision. A batch may cache definitions, never this check. */
export async function authorizeActionEvidenceOrigin(record:object,authority?:ActionEvidenceOriginAuthority,mode:"read"|"act"|"receipt"="act"):Promise<void>{
  const proof=actionEvidenceOrigin(record);if(proof===undefined)return;
  if(!authority&&mode!=="receipt")return fail("Action evidence origin authority is unavailable",503);
  if(!proof||proof.version!=="action-evidence-origin-v1"||Object.keys(proof).some(key=>!["version","reference","binding","intentDigest"].includes(key))
    ||!actionEvidenceOriginReferenceSchema.safeParse(proof.reference).success||!bindingSchema.safeParse(proof.binding).success||!hash.safeParse(proof.intentDigest).success)return fail("Invalid persisted Action evidence admission");
  const value=record as WriteProposalRecord|WriteExecutionOutboxRecord,before=digest(proof),identity=digest(binding(value));
  if(identity!==digest(proof.binding)||value.organizationId!==proof.reference.scope.organizationId||value.spaceId!==proof.reference.scope.spaceId
    ||value.projectId!==proof.reference.scope.projectId||value.requestedBy!==proof.reference.scope.actor)return fail("Action evidence identity differs from the admitted intent",409);
  const isProposal=(value as WriteProposalRecord).mode==="write_proposed";
  if(!isProposal&&!(typeof(value as WriteExecutionOutboxRecord).outboxId==="string"&&(value as WriteExecutionOutboxRecord).outboxId))return fail("Unknown Action evidence record");
  if(isProposal&&intent(value as WriteProposalRecord,proof.reference)!==proof.intentDigest)return fail("Action evidence intent changed",409);
  // Host-only post-dispatch/terminal projection: preserve the physical receipt even
  // when its originating situation has since changed. This cannot invoke a provider.
  if(mode==="receipt")return;
  const reference=structuredClone(proof.reference),referenceDigest=digest(reference);await authority!.authorize(reference,await currentActionEvidenceAccess(),mode);
  if(mode==="act"&&reference.responseId){
    if(!authority!.authorizeResponseIntent)return fail("Situation response intent authority is unavailable",503);
    await authority!.authorizeResponseIntent(reference,value);
  }
  if(digest(reference)!==referenceDigest||digest(actionEvidenceOrigin(record))!==before||digest(binding(value))!==identity||isProposal&&intent(value as WriteProposalRecord,proof.reference)!==proof.intentDigest)return fail("Action evidence record changed during authorization",409);
}

export function assertSameActionEvidenceOrigin(existing:object,created:object):void {
  if(digest(actionEvidenceOrigin(existing)??null)!==digest(actionEvidenceOrigin(created)??null)){
    // Creation timestamps may differ on an idempotent replay, but the source and bound Action identity may not.
    const old=actionEvidenceOrigin(existing),next=actionEvidenceOrigin(created);
    if(!old||!next||digest(old.reference)!==digest(next.reference)||digest(old.binding)!==digest(next.binding)
      ||intent(existing as WriteProposalRecord,old.reference,true)!==intent(created as WriteProposalRecord,next.reference,true))return fail("Idempotent Action proposal evidence origin changed",409);
  }
}
