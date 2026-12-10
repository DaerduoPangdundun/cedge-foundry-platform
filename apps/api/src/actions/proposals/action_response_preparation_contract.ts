import type {WriteProposalRequest,WriteProposalRecord} from "#shared/actions";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {ActionEvidenceOriginReference} from "../authority/action_evidence_origin.js";

export interface ActionResponseScope {organizationId:string;spaceId:string;projectId:string;actor:string}
export interface ActionResponseSelector {actionTypeId:string;actionTypeVersion:string;resourceId:string;resourceType:string}
export interface ActionResponsePin extends ActionResponseSelector {
  definitionSha256:string;epoch?:{provider:string;revision:string};descriptor:Record<string,unknown>;
}
export interface PreparedActionResponse {
  request:WriteProposalRequest;expectedProposalId:string;payloadDigest:string;
}
export interface ActionResponseReceipt {
  proposalId:string;status:WriteProposalRecord["status"];originDigest:string;
}
/** Durable physical execution metadata only; no provider payload or business outcome claim. */
export interface ActionResponseExecutionReceipt {
  version:"governed_action_execution_v1";proposalId:string;outboxId:string;completedAt:string;receiptDigest:string;
  actionTypeId:string;actionTypeVersion:string;resourceId:string;resourceType:string;originDigest:string;
}
/** Concrete draft creation only. No approve, execute or policy-admission capability is exposed. */
export interface ActionResponsePreparationPort {
  pin(scope:ActionResponseScope,selector:ActionResponseSelector,access:PlatformObjectSetAccessRequest):Promise<ActionResponsePin>;
  prepare(scope:ActionResponseScope,pin:ActionResponsePin,key:string,input:{question:string;parameters:Record<string,unknown>;savedObjectSetId?:string},access:PlatformObjectSetAccessRequest):Promise<PreparedActionResponse>;
  create(scope:ActionResponseScope,pin:ActionResponsePin,prepared:PreparedActionResponse,origin:ActionEvidenceOriginReference,access:PlatformObjectSetAccessRequest):Promise<ActionResponseReceipt>;
  find(scope:ActionResponseScope,pin:ActionResponsePin,prepared:PreparedActionResponse,origin:ActionEvidenceOriginReference,access:PlatformObjectSetAccessRequest):Promise<ActionResponseReceipt|null>;
  withdraw(scope:ActionResponseScope,pin:ActionResponsePin,prepared:PreparedActionResponse,origin:ActionEvidenceOriginReference,reason:string,access:PlatformObjectSetAccessRequest):Promise<ActionResponseReceipt>;
  readExecutionReceipt?(scope:ActionResponseScope,pin:ActionResponsePin,prepared:PreparedActionResponse,origin:ActionEvidenceOriginReference,access:PlatformObjectSetAccessRequest):Promise<ActionResponseExecutionReceipt|null>;
}
