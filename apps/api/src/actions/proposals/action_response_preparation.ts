import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {WriteProposalRecord} from "#shared/actions";
import type {PlatformWriteProposalService,PlatformOntologyService} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformOperationContext} from "../../platform/operations/platform_operation_registry.js";
import {platformOperationAuthorityDigest as digest,resolvePlatformOperationProjectAuthority} from "../../platform/operations/platform_operation_project_authority.js";
import {copyPlatformModelAccessContext,readPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority} from "../../platform/model-resources/platform_model_access_context.js";
import {actionTypeForScopeWithOverlays} from "../registry/service.js";
import {actionRuntimeAuthorityProof} from "../registry/action_runtime_authority.js";
import {actionEvidenceOrigin,type ActionEvidenceOriginReference} from "../authority/action_evidence_origin.js";
import {bindActionEvidenceAccess} from "../authority/action_evidence_context.js";
import {publicAction,resolveActionOperationScope,resolveActionOperationAuthority,prepareActionOperationRequest,type ActionOperationServices} from "../operations/action_operation_authority.js";
import {idempotentProposalId} from "./write_proposal_idempotency.js";
import {actionExecutionOutboxId} from "./write_proposal_execution.js";
import {actionResponseExecutionReceipt} from "./action_response_execution_receipt.js";
import {actionResponseAgentDescriptor,legacyActionResponseDescriptor} from "./action_response_agent_descriptor.js";
import type {ActionResponsePreparationPort,ActionResponseScope,ActionResponseSelector,ActionResponsePin,PreparedActionResponse,ActionResponseReceipt} from "./action_response_preparation_contract.js";

type Services=Omit<ActionOperationServices,"auth">&{ontology?():PlatformOntologyService|undefined;proposals():PlatformWriteProposalService|undefined};
const fail=(message:string,status=403):never=>{throw Object.assign(new Error(message),{status});};
export function createActionResponsePreparationPort(services:Services):ActionResponsePreparationPort {
  function authority(scope:ActionResponseScope,selector:ActionResponseSelector,access:PlatformObjectSetAccessRequest,write=true){
    const model=readPlatformModelAccessContext(access);
    if(!model||platformModelAccessHasAdditionalAuthority(access)||model.actorId!==scope.actor||access.principal?.id!==scope.actor
      ||model.organizationId!==scope.organizationId||model.spaceId!==scope.spaceId||access.projectId!==scope.projectId)return fail("Original response requester access is unavailable");
    const scoped={...access,projectId:scope.projectId,resourceId:selector.resourceId,resourceType:selector.resourceType,mode:write?"use" as const:"read" as const,scope:"project" as const};
    copyPlatformModelAccessContext(access,scoped);
    const context:PlatformOperationContext={organizationId:scope.organizationId,spaceId:scope.spaceId,actor:scope.actor,access:scoped,surface:"workflow"};
    const owner:ActionOperationServices={...services,auth:()=>({resolveObjectSecurityPrincipal:async(actor,tenant)=>
      actor===scope.actor&&tenant.organizationId===scope.organizationId&&tenant.spaceId===scope.spaceId?(await model.resolvePrincipal(actor,{organizationId:scope.organizationId,spaceId:scope.spaceId}))??null:null})};
    return {context,owner};
  }
  const receipt=(record:WriteProposalRecord,prepared:PreparedActionResponse,origin:ActionEvidenceOriginReference):ActionResponseReceipt=>{
    const proof=actionEvidenceOrigin(record);
    if(record.proposalId!==prepared.expectedProposalId||record.idempotency?.requestDigest!==prepared.request.idempotencyRequestDigest||!proof||digest(proof.reference)!==digest(origin))return fail("Response proposal receipt differs from its exact origin",409);
    return {proposalId:record.proposalId,status:record.status,originDigest:digest(proof.reference)};
  };
  async function pin(scope:ActionResponseScope,selector:ActionResponseSelector,access:PlatformObjectSetAccessRequest,descriptorVersion:1|2=2):Promise<ActionResponsePin>{
    const {context,owner}=authority(scope,selector,access),base=await resolveActionOperationScope(owner,context);
    const selected=await actionTypeForScopeWithOverlays({actions:base.actions,foundryConfig:services.foundryConfig?.()},selector.actionTypeId,base.scope,base.access);
    if(!selected||selected.version!==selector.actionTypeVersion)return fail("Response Action publication is unavailable",404);
    const current=await resolveActionOperationAuthority(owner,context,publicAction(selected)),action=current.action,b=action.projectBinding;
    if((action.resourceId??b?.resourceId)!==selector.resourceId||(action.resourceType??b?.resourceType)!==selector.resourceType)return fail("Response Action resource differs from its selected publication",409);
    const descriptor=(descriptorVersion===1?legacyActionResponseDescriptor:actionResponseAgentDescriptor)(action,publicAction(action).definitionSha256);
    if(JSON.stringify(descriptor).length>24000)return fail("Response Action descriptor exceeds its bounded Agent context",422);
    const epoch=actionRuntimeAuthorityProof(action);
    return {...selector,definitionSha256:publicAction(action).definitionSha256,descriptor,...(epoch?{epoch:{...epoch}}:{})};
  }
  async function refresh(scope:ActionResponseScope,pinned:ActionResponsePin,access:PlatformObjectSetAccessRequest){
    const version=pinned.descriptor.descriptorVersion===undefined?1:pinned.descriptor.descriptorVersion;
    if(version!==1&&version!==2)return fail("Response Action descriptor version is unsupported",409);
    const current=await pin(scope,pinned,access,version);if(digest(current)!==digest(pinned))return fail("Response Action publication or installation epoch changed",409);
    return authority(scope,pinned,access);
  }
  async function readScope(scope:ActionResponseScope,pinned:ActionResponsePin,access:PlatformObjectSetAccessRequest){
    const {context,owner}=authority(scope,pinned,access,false);
    const current=await resolvePlatformOperationProjectAuthority(owner,context,{mode:"read",requireResource:true});
    return bindActionEvidenceAccess({...current.projectAccess,projectId:scope.projectId,resourceId:pinned.resourceId,resourceType:pinned.resourceType},current.access);
  }
  const check=(scope:ActionResponseScope,pin:ActionResponsePin,p:PreparedActionResponse)=>{
    if(digest(p.request)!==p.payloadDigest||idempotentProposalId(p.request)!==p.expectedProposalId||p.request.organizationId!==scope.organizationId||p.request.spaceId!==scope.spaceId
      ||p.request.projectId!==scope.projectId||p.request.requestedBy!==scope.actor||p.request.resourceId!==pin.resourceId||p.request.resourceType!==pin.resourceType
      ||p.request.actionTypeId!==pin.actionTypeId||p.request.expectedActionTypeVersion!==pin.actionTypeVersion)return fail("Prepared response intent differs from its sealed scope",409);
  };
  return {pin,
    readExecutionReceipt:async(scope,pinned,prepared,origin,access)=>{
      check(scope,pinned,prepared);const proposals=services.proposals(),executions=services.executions();
      if(!proposals||!executions?.getOutbox)return fail("Durable response execution receipts are unavailable",503);
      const filters=await readScope(scope,pinned,access),proposal=await proposals.get(prepared.expectedProposalId,filters);receipt(proposal,prepared,origin);
      try{const outbox=await executions.getOutbox(actionExecutionOutboxId(proposal),filters);
        return outbox?actionResponseExecutionReceipt(proposal,outbox,pinned,origin):null;
      }catch(error){if((error as {status?:number}).status===404)return null;throw error;}
    },
    prepare:async(scope,pinned,key,input,access)=>{
      const {context,owner}=await refresh(scope,pinned,access);
      const prepared=await prepareActionOperationRequest(owner,context,{...publicActionFields(pinned),...input,idempotencyKey:key});
      const request=structuredClone(prepared.request);
      request.target??=request.targetValidation?.target??prepared.action.ontology.primaryObjectType??prepared.action.operation;
      const expectedProposalId=idempotentProposalId(request);if(!expectedProposalId)return fail("Response proposal has no durable idempotent identity",409);
      if(JSON.stringify(request).length>48000)return fail("Prepared response exceeds its durable payload bound",422);
      const result={request,expectedProposalId,payloadDigest:digest(request)};check(scope,pinned,result);return result;
    },
    create:async(scope,pinned,prepared,origin,access)=>{
      check(scope,pinned,prepared);const {context,owner}=await refresh(scope,pinned,access),current=await resolveActionOperationAuthority(owner,context,publicActionFields(pinned));
      const proposals=services.proposals();if(!proposals)return fail("Response proposal service is unavailable",503);
      return receipt((await proposals.create(structuredClone(prepared.request),current.action,current.access,origin)).proposal,prepared,origin);
    },
    find:async(scope,pinned,prepared,origin,access)=>{
      check(scope,pinned,prepared);const proposals=services.proposals();if(!proposals)return fail("Response proposal service is unavailable",503);
      try{return receipt(await proposals.get(prepared.expectedProposalId,await readScope(scope,pinned,access)),prepared,origin);}
      catch(error){if((error as {status?:number}).status===404)return null;throw error;}
    },
    withdraw:async(scope,pinned,prepared,origin,reason,access)=>{
      check(scope,pinned,prepared);const proposals=services.proposals();if(!proposals)return fail("Response proposal service is unavailable",503);
      const filters=await readScope(scope,pinned,access);receipt(await proposals.get(prepared.expectedProposalId,filters),prepared,origin);
      return receipt((await proposals.withdraw(prepared.expectedProposalId,{attestation:"withdraw_as_current_principal",reason},filters)).proposal,prepared,origin);
    }};
}
const publicActionFields=(pin:ActionResponsePin)=>({actionTypeId:pin.actionTypeId,actionTypeVersion:pin.actionTypeVersion,definitionSha256:pin.definitionSha256});
