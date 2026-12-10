import { CAD_WALL_SITUATION_APPLICATION,type AgentCadWallSnapshotChoice,type AgentGoalScope,type AgentSituationCaseView,type AgentSituationMonitorCreate,type AgentSituationWork } from "#shared/agents";
import { pageEnvelope } from "#shared";
import type { PlatformAgentOperationContext, PlatformAgentProjectResourceFilters, PlatformAgentStudioService } from "../../agents/platform_agent_contract.js";
import type { AgentSupervisionOptions } from "../goals/supervisor_contracts.js";
import { agentPublicationPin } from "../../agents/platform_agent_contract.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import { capturePlatformModelAuthorityCredential, platformModelAccessHasAdditionalAuthority } from "../../model-resources/platform_model_access_context.js";
import { intersectPlatformPrincipal } from "../../identity/access/platform_principal_authority.js";
import { goalScope,restoreSupervisionAuthority } from "../goals/supervisor_authority.js";
import {requestSituationResponse,responseRequestDigest,situationResponseRequestSchema} from "./situation_response_admission.js";
import {publicSituationResponse} from "./situation_response_state.js";
import { resolveGoalSpecialists } from "../goals/supervisor_specialists.js";
import { readScopedBusinessSource } from "../goals/supervisor_business_polling.js";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";
import type { AgentSituationRepository, SituationCaseState, SituationMonitorState } from "./situation_contracts.js";
import { createSituationMonitor, controlSituationMonitor, controlSituationCase, requestSituationInvestigation } from "./situation_model.js";
import { createSituationPoller } from "./situation_polling.js";
import { situationNextCursor } from "./situation_repository.js";
import { hasRegisteredSituationEvidence, readRegisteredSituationEvidence, readSituationCadSubject, situationSubjectReadable } from "./situation_work_gate.js";
import {currentSituationReadAuthority} from "./situation_read_authority.js";
import { isCadSituationSubject } from "../../cad/cad_situation_source.js";
import { cadHatchReviewChecks } from "../../cad/cad_hatch_situation_observation.js";
import { updateSituationPolicy, type SituationPolicyInput } from "./situation_policy.js";
import {captureSituationImpactPlan} from "./situation_impact_plan.js";
import {resolveSituationImpactOption} from "./situation_impact_selection.js";
import type {AgentGoalRepository} from "../goals/supervisor_repository.js";

export function createAgentSituationService(namespace:string,repo:AgentSituationRepository,agents:()=>PlatformAgentStudioService,options:AgentSupervisionOptions,now:()=>Date=()=>new Date(),investigationEnabled=false,goals?:AgentGoalRepository) {
  const pageLimit=(value=50)=>{if(!Number.isSafeInteger(value)||value<1||value>100)throw new PlatformAgentError("Invalid situation page limit",400);return value;};
  const owned=async(agentId:string,request:PlatformAgentProjectResourceFilters,id:string) => {
    if(options.supervisionEnabled===false)throw new PlatformAgentError("Situation supervision is disabled",403);
    const state=await repo.read(namespace,goalScope(agentId,request),id);if(!state)throw new PlatformAgentError("Monitor not found",404);return state;
  };
  async function credential(scope:AgentGoalScope,context?:PlatformAgentOperationContext) {
    if(!context?.objectAccess||platformModelAccessHasAdditionalAuthority(context.objectAccess))throw new PlatformAgentError("Monitor requires a restorable original credential",403);
    const captured=await capturePlatformModelAuthorityCredential(context.objectAccess);
    if(!captured||captured.reference.actor!==scope.actor||captured.reference.organizationId!==scope.organizationId||captured.reference.spaceId!==scope.spaceId)throw new PlatformAgentError("Monitor credential does not match its owner",403);
    return captured;
  }
  async function visible(scope:SituationMonitorState["monitor"],c:SituationCaseState,context?:PlatformAgentOperationContext):Promise<boolean> {
    return situationSubjectReadable(scope,c.subject,options,context,scope.source);
  }
  function publicWork(work:NonNullable<SituationCaseState["investigation"]>):AgentSituationWork {
    return {id:work.id,clientRequestId:work.clientRequestId,state:work.state,requestedAt:work.requestedAt,evidenceSeq:work.evidenceSeq,
      ...(work.goalId?{goalId:work.goalId}:{}),...(work.stale!==undefined?{stale:work.stale}:{}),...(work.goalStatus?{goalStatus:work.goalStatus}:{}),
      ...(work.mandate?{mandate:structuredClone(work.mandate)}:{}),...(work.attention?{attention:work.attention}:{})};
  }
  async function view(state:SituationMonitorState,c:SituationCaseState,context?:PlatformAgentOperationContext,includeEvidence=false):Promise<AgentSituationCaseView> {
    const base:AgentSituationCaseView={visible:false,caseId:c.caseId,monitorId:c.monitorId,status:c.status,revision:c.revision,version:c.version};
    const readEvidence=async()=>(await repo.evidence(namespace,state.monitor,c.monitorId,c.caseId,0,100))
      .map(({digest:_digest,monitorId:_monitor,caseId:_case,...item})=>item);
    const cad=isCadSituationSubject(c.subject.objectTypeId);
    let evidence:AgentSituationCaseView["evidence"],cadReview:AgentSituationCaseView["cadReview"],cadWallReview:AgentSituationCaseView["cadWallReview"];
    if(hasRegisteredSituationEvidence(state.monitor.source,c.subject,options)){
      if(includeEvidence)evidence=await readEvidence();
      const observation=await readRegisteredSituationEvidence(state.monitor,state.monitor.source,c.subject,options,context);
      if(observation?.evidenceDigest!==c.digest)return base;
    }else if(cad){
      if(includeEvidence)evidence=await readEvidence();
      const observation=await readSituationCadSubject(state.monitor,c.subject,options,context);
      if(!observation||observation.evidenceDigest!==c.digest)return base;
      const {snapshotId,sourceSha256,reviewSource}=observation;
      if(observation.kind==="cad-wall-situation-observation.v1"){
        const {reviewedCandidateCount,overlapCount,sharedOnlyCount}=observation;
        cadWallReview={reviewedCandidateCount,overlapCount,sharedOnlyCount,snapshotId,sourceSha256,
          ...(includeEvidence&&reviewSource?{reviewSource,inventoryCoverage:observation.inventoryCoverage,overlapSegmentCount:observation.overlapSegmentCount,
            inventoryReasons:observation.inventoryReasons,overlapEdgeSamples:observation.overlapEdgeSamples,overlapSamples:observation.overlapSamples,
            ...(observation.openingReview?{openingReview:observation.openingReview}:{})}:{})};
      }else{
        cadReview={failureCount:observation.failureCount,snapshotId,sourceSha256};
        if(includeEvidence){
          cadReview.checks=cadHatchReviewChecks(observation);
          if(reviewSource)cadReview.reviewSource=reviewSource;
        }
      }
    }else{
      if(!await visible(state.monitor,c,context))return base;
      if(includeEvidence)evidence=await readEvidence();
    }
    const i=c.investigation;
    return {...base,visible:true,subject:structuredClone(c.subject),lastObservedAt:c.lastObservedAt,lastEvidenceSeq:c.lastEvidenceSeq,...(i?{investigation:{id:i.id,clientRequestId:i.clientRequestId,state:i.state,requestedAt:i.requestedAt,
      evidenceSeq:i.evidenceSeq,...(i.goalId?{goalId:i.goalId}:{}),...(i.stale!==undefined?{stale:i.stale}:{}),...(i.goalStatus?{goalStatus:i.goalStatus}:{}),
      ...(i.mandate?{mandate:i.mandate}:{}),...(i.attention?{attention:i.attention}:{})}}:{}),
      ...(c.assessment?{assessment:{...publicWork(c.assessment),policyVersion:c.assessment.policyVersion,
        ...(c.assessment.decision?{decision:structuredClone(c.assessment.decision)}:{}),...(c.assessment.disposition?{disposition:c.assessment.disposition}:{})}}:{}),
      ...(c.response?{response:publicSituationResponse(c.response)}:{}),
      ...(c.verification?{verification:{...publicWork(c.verification),responseId:c.verification.responseId,proposalId:c.verification.proposalId,outboxId:c.verification.outboxId,cycle:c.verification.cycle,
        ...(c.verification.disposition?{disposition:c.verification.disposition}:{})}}:{}),
      ...(c.resolution?{resolution:{version:c.resolution.version,responseId:c.resolution.responseId,verificationId:c.resolution.verificationId,goalId:c.resolution.goalId,proposalId:c.resolution.proposalId,outboxId:c.resolution.outboxId,
        runId:c.resolution.runId,verifiedAt:c.resolution.verifiedAt,evidenceSeq:c.resolution.evidenceSeq,criteria:structuredClone(c.resolution.criteria)}}:{}),
      ...(cadReview?{cadReview}:{}),...(cadWallReview?{cadWallReview}:{}),...(evidence?{evidence}:{})};
  }
  return {
    wallSources:async(agentId:string,request:PlatformAgentProjectResourceFilters,context?:PlatformAgentOperationContext,selection?:{jobId:string;resourceId:string})=>{
      if(options.supervisionEnabled===false)throw new PlatformAgentError("Situation supervision is disabled",403);
      if(!await agents().get(agentId,request))throw new PlatformAgentError("Agent not found",404);
      const scope=goalScope(agentId,request),authority=await currentSituationReadAuthority(scope,context);
      if(!authority)throw new PlatformAgentError("Situation source access is unavailable",403);
      return options.cadSituationSource?.wallChoices(scope,authority,selection)??{items:[],truncated:false};
    },
    create:async(agentId:string,request:PlatformAgentProjectResourceFilters,input:AgentSituationMonitorCreate,context?:PlatformAgentOperationContext)=>{
      if(options.supervisionEnabled===false)throw new PlatformAgentError("Situation supervision is disabled",403);
      const scope=goalScope(agentId,request),root=await agents().get(agentId,request);
      if(!root)throw new PlatformAgentError("Agent not found",404);agentPublicationPin(root);
      const original=await credential(scope,context);
      const specialists=await resolveGoalSpecialists(agents(),scope,root,structuredClone(input.specialists),original.principal.groups);
      const state=createSituationMonitor(scope,input,{snapshot:structuredClone(root),credential:original,...(specialists.length?{specialists}:{}),
        serializeWorkers:root.toolNames.some(name=>options.tools?.describe(name)?.permission!=="read")},now());
      let role:string|undefined;
      try {role=(await readScopedBusinessSource(scope,state.authority,state.monitor.source,options,undefined,true)).operationalRole;} catch {throw new PlatformAgentError("Monitoring source could not be validated",400);}
      if(role!=="risk"&&role!=="event")throw new PlatformAgentError("Monitoring requires a declared business risk or event binding",400);
      return {ok:true as const,kind:"agent_situation_monitor" as const,monitor:(await repo.create(namespace,state,input.clientRequestId)).monitor};
    },
    get:async(agentId:string,id:string,request:PlatformAgentProjectResourceFilters,readContext?:()=>Promise<PlatformAgentOperationContext>)=>{
      const {monitor}=await owned(agentId,request,id),source=monitor.source;
      let cadWallChoice:AgentCadWallSnapshotChoice|undefined;
      if(readContext&&source.applicationId===CAD_WALL_SITUATION_APPLICATION&&source.applicationVersion===1&&
        source.applicationResourceId&&source.applicationResourceType==="upload-files"){
        const authority=await currentSituationReadAuthority(monitor,await readContext());
        if(authority){
          const selection={jobId:source.objectSetId,resourceId:source.applicationResourceId};
          const choices=await options.cadSituationSource?.wallChoices(monitor,authority,selection).catch(()=>undefined);
          cadWallChoice=choices?.items.find(item=>item.jobId===selection.jobId&&item.resourceId===selection.resourceId&&
            item.projectId===monitor.projectId);
        }
      }
      return {ok:true as const,kind:"agent_situation_monitor" as const,monitor,
        ...(cadWallChoice?.inventory?{cadWallInventory:cadWallChoice.inventory}:{}),
        ...(cadWallChoice?.reviewSource?{cadWallReviewSource:cadWallChoice.reviewSource}:{})};
    },
    list:async(agentId:string,request:PlatformAgentProjectResourceFilters,query:{limit?:number;after?:string}={})=>{
      if(options.supervisionEnabled===false)throw new PlatformAgentError("Situation supervision is disabled",403);
      const limit=pageLimit(query.limit),rows=await repo.list(namespace,goalScope(agentId,request),{...query,limit:limit+1}),items=rows.slice(0,limit).map(r=>r.monitor),last=items.at(-1);
      return {ok:true as const,kind:"agent_situation_monitors" as const,...pageEnvelope(items,limit,rows.length>limit&&last?situationNextCursor(last.updatedAt,last.monitorId):null)};
    },
    command:async(agentId:string,id:string,request:PlatformAgentProjectResourceFilters,input:{command:"pause"|"resume"|"stop"|"reauthorize";expectedRevision:number;reason?:string},context?:PlatformAgentOperationContext)=>{
      const state=await owned(agentId,request,id),replacement=input.command==="reauthorize"?await credential(state.monitor,context):undefined;
      await repo.change(namespace,state.monitor,id,[],u=>{
        controlSituationMonitor(u,input.command,input.expectedRevision,input.reason??"",now());
        if(replacement)u.state.authority.credential={...replacement,principal:intersectPlatformPrincipal(replacement.principal,u.state.authority.credential!.principal)};
      },{renewCredential:!!replacement});
      return {ok:true as const,kind:"agent_situation_monitor" as const,monitor:(await owned(agentId,request,id)).monitor};
    },
    policy:async(agentId:string,id:string,request:PlatformAgentProjectResourceFilters,input:SituationPolicyInput&{expectedRevision:number},context?:PlatformAgentOperationContext)=>{
      if(input.mode==="auto"&&!investigationEnabled)throw new PlatformAgentError("Automatic situation work admission is unavailable",503);
      const state=await owned(agentId,request,id);
      let grant:NonNullable<SituationMonitorState["authority"]["situationPolicyGrant"]>["grant"]|undefined;
      if(input.mode==="auto"){
        const captured=await credential(state.monitor,context),root=await agents().get(agentId,{...request,actorGroups:captured.principal.groups});
        if(!root||!(root.status==="published"||root.status==="draft"&&root.publishedAt))throw new PlatformAgentError("Published Director is unavailable",409);
        grant={reportProtocol:"business_work_report_v1",credential:{...captured,principal:intersectPlatformPrincipal(captured.principal,state.authority.originalPrincipalCeiling??state.authority.credential!.principal)},
          allowedToolNames:[...new Set(state.authority.snapshot.toolNames.filter(name=>options.tools?.describe(name)?.permission==="read"))].sort()};
      }
      const {expectedRevision,...policy}=input;
      await repo.change(namespace,state.monitor,id,[],u=>updateSituationPolicy(u,policy,expectedRevision,grant,now()),{policyChange:true});
      return {ok:true as const,kind:"agent_situation_monitor" as const,monitor:(await owned(agentId,request,id)).monitor};
    },
    listCases:async(agentId:string,id:string,request:PlatformAgentProjectResourceFilters,query:{limit?:number;after?:string}={},context?:PlatformAgentOperationContext)=>{
      const state=await owned(agentId,request,id),limit=pageLimit(query.limit),rows=await repo.listCases(namespace,state.monitor,id,{...query,limit:limit+1}),items=rows.slice(0,limit),last=items.at(-1);
      return {ok:true as const,kind:"agent_situation_cases" as const,...pageEnvelope(await mapWithConcurrency(items,4,c=>view(state,c,context)),limit,
        rows.length>limit&&last?situationNextCursor(last.updatedAt,last.caseId):null)};
    },
    getCase:async(agentId:string,id:string,caseId:string,request:PlatformAgentProjectResourceFilters,context?:PlatformAgentOperationContext)=>{
      const state=await owned(agentId,request,id),c=await repo.readCase(namespace,state.monitor,id,caseId);if(!c)throw new PlatformAgentError("Case not found",404);
      return {ok:true as const,kind:"agent_situation_case" as const,case:await view(state,c,context,true)};
    },
    investigate:async(agentId:string,id:string,caseId:string,request:PlatformAgentProjectResourceFilters,input:import("#shared/agents").AgentSituationInvestigationRequest,context?:PlatformAgentOperationContext)=>{
      if(!investigationEnabled)throw new PlatformAgentError("Situation work admission is unavailable",503);
      const state=await owned(agentId,request,id),c=await repo.readCase(namespace,state.monitor,id,caseId);
      if(!c)throw new PlatformAgentError("Case not found",404);
      if(!await visible(state.monitor,c,context))throw new PlatformAgentError("Current subject access is required to investigate a case",403);
      const captured=await credential(state.monitor,context),root=await agents().get(agentId,{...request,actorGroups:captured.principal.groups});
      if(!root||!(root.status==="published"||root.status==="draft"&&root.publishedAt))throw new PlatformAgentError("Published Director is unavailable",409);
      const grant:import("./situation_work_contracts.js").SituationInvestigationGrant={reportProtocol:"business_work_report_v1" as const,credential:{...captured,principal:intersectPlatformPrincipal(captured.principal,state.authority.originalPrincipalCeiling??state.authority.credential!.principal)},
        allowedToolNames:[...new Set(state.authority.snapshot.toolNames.filter(name=>options.tools?.describe(name)?.permission==="read"))].sort()};
      if(input.analysis){if(!options.situationImpactReader)throw new PlatformAgentError("Published impact source reader is unavailable",503);grant.impactAnalysis=captureSituationImpactPlan(state,input.analysis,grant);}
      await repo.change(namespace,state.monitor,id,[caseId],u=>requestSituationInvestigation(u,caseId,{...input,grant},now()));
      return {ok:true as const,kind:"agent_situation_case" as const,accepted:true as const,case:await view(state,(await repo.readCase(namespace,state.monitor,id,caseId))!,context,true)};
    },
    respond:async(agentId:string,id:string,caseId:string,request:PlatformAgentProjectResourceFilters,body:import("#shared/agents").AgentSituationResponseRequest,context?:PlatformAgentOperationContext)=>{
      if(!investigationEnabled||!options.situationResponsePreparation)throw new PlatformAgentError("Situation response preparation is unavailable",503);
      const parsed=situationResponseRequestSchema.safeParse(body);if(!parsed.success)throw new PlatformAgentError("Invalid bounded response mandate",400);
      const input=parsed.data,state=await owned(agentId,request,id),c=await repo.readCase(namespace,state.monitor,id,caseId);
      if(!c)throw new PlatformAgentError("Case not found",404);
      if(!await visible(state.monitor,c,context))throw new PlatformAgentError("Current subject access is required to prepare a response",403);
      const captured=await credential(state.monitor,context),root=await agents().get(agentId,{...request,actorGroups:captured.principal.groups});
      if(!root||!(root.status==="published"||root.status==="draft"&&root.publishedAt))throw new PlatformAgentError("Published Director is unavailable",409);
      if(c.response?.clientRequestId===input.requestId){
        if(c.response.requestDigest!==responseRequestDigest(input))throw new PlatformAgentError("Response request identity has different input",409);
      }else{
        const grant={reportProtocol:"business_work_report_v1" as const,credential:{...captured,principal:intersectPlatformPrincipal(captured.principal,state.authority.originalPrincipalCeiling??state.authority.credential!.principal)},
          allowedToolNames:[...new Set(state.authority.snapshot.toolNames.filter(name=>options.tools?.describe(name)?.permission==="read"))].sort()};
        const original=await restoreSupervisionAuthority(state.monitor,grant,options),pin=await options.situationResponsePreparation.pin(state.monitor,input.action,original.objectAccess!);
        if(input.analysis&&!goals)throw new PlatformAgentError("Selected impact history is unavailable",503);
        const analysis=input.analysis?await resolveSituationImpactOption(namespace,goals!,state,c,input.analysis,options,original):undefined;
        await repo.change(namespace,state.monitor,id,[caseId],u=>requestSituationResponse(u,caseId,input,pin,grant,now(),analysis));
      }
      return {ok:true as const,kind:"agent_situation_case" as const,accepted:true as const,case:await view(state,(await repo.readCase(namespace,state.monitor,id,caseId))!,context,true)};
    },
    history:async(agentId:string,id:string,request:PlatformAgentProjectResourceFilters,query:{kind:"evidence"|"controls";caseId?:string;after?:number;limit?:number},context?:PlatformAgentOperationContext)=>{
      const state=await owned(agentId,request,id),after=query.after??0,limit=pageLimit(query.limit);
      if(!Number.isSafeInteger(after)||after<0||query.limit!==undefined&&(!Number.isSafeInteger(query.limit)||query.limit<1||query.limit>100))throw new PlatformAgentError("Invalid situation history page",400);
      const c=query.caseId?await repo.readCase(namespace,state.monitor,id,query.caseId):undefined;
      if(query.caseId&&!c)throw new PlatformAgentError("Case not found",404);
      const allowed=!c||await visible(state.monitor,c,context);
      if(query.kind==="evidence"){
        if(!c)throw new PlatformAgentError("Case is required for evidence",400);
        const evidence=allowed?(await repo.evidence(namespace,state.monitor,id,c.caseId,after,limit)).map(({digest:_digest,monitorId:_monitor,caseId:_case,...e})=>e):[];
        const cursor=evidence.at(-1)?.seq??after;
        return {ok:true as const,kind:"agent_situation_evidence" as const,visible:allowed,...pageEnvelope(evidence,limit,allowed&&cursor<c.lastEvidenceSeq?cursor:null)};
      }
      const controls=allowed?await repo.controls(namespace,state.monitor,id,c?.caseId,after,limit):[],cursor=controls.at(-1)?.revision??Math.max(after,allowed?(c?.revision??state.monitor.revision):after);
      return {ok:true as const,kind:"agent_situation_controls" as const,visible:allowed,...pageEnvelope(controls,limit,allowed&&cursor<(c?.revision??state.monitor.revision)?cursor:null)};
    },
    caseCommand:async(agentId:string,id:string,caseId:string,request:PlatformAgentProjectResourceFilters,input:{command:"stop"|"dismiss"|"reopen";expectedRevision:number;reason:string},context?:PlatformAgentOperationContext)=>{
      const state=await owned(agentId,request,id),c=await repo.readCase(namespace,state.monitor,id,caseId);if(!c)throw new PlatformAgentError("Case not found",404);
      if(input.command==="reopen"&&!await visible(state.monitor,c,context))throw new PlatformAgentError("Current subject access is required to reopen a case",403);
      // A fresh human credential can reconcile/withdraw a stopped proposal; it can never create or revive one.
      let stopCredential:Awaited<ReturnType<typeof credential>>|undefined;
      if(input.command!=="reopen"&&c.response?.createAttempted)try{stopCredential=await credential(state.monitor,context);}catch{/* stop itself always remains available */}
      await repo.change(namespace,state.monitor,id,[caseId],u=>{controlSituationCase(u,caseId,input.command,input.expectedRevision,input.reason,now());
        if(stopCredential&&u.cases.get(caseId)?.response)u.cases.get(caseId)!.response!.stopCredential=structuredClone(stopCredential);});
      return {ok:true as const,kind:"agent_situation_case" as const,case:await view(state,(await repo.readCase(namespace,state.monitor,id,caseId))!,context,true)};
    },
    poll:createSituationPoller(namespace,repo,options,now)
  };
}
export type AgentSituationService=ReturnType<typeof createAgentSituationService>;
