import type { AgentGoalBusinessSource, AgentGoalScope, AgentSituationSubject } from "#shared/agents";
import type { AgentGoalState } from "../goals/supervisor_repository.js";
import type { AgentSupervisionOptions } from "../goals/supervisor_contracts.js";
import type { PlatformAgentOperationContext, PlatformAgentStudioService } from "../../agents/platform_agent_contract.js";
import type { AgentSituationRepository } from "./situation_contracts.js";
import { goalFilters, restoreGoalAuthority } from "../goals/supervisor_authority.js";
import { operationalApplicationProjectObjectAccess } from "../../applications/operational/platform_operational_application_access.js";
import { agentPublicationDigest, agentPublicationPin } from "../../agents/platform_agent_contract.js";
import { currentSituationReadAuthority } from "./situation_read_authority.js";
import { situationBindingWorkId } from "./situation_work_contracts.js";
import { situationWorkPolicyCurrent } from "./situation_assessment_model.js";
import {situationImpactDataReadable} from "../goals/supervisor_impact_current.js";
import {assertImpactOptionCurrent} from "./situation_impact_selection.js";
import {CAD_WALL_SITUATION_SUBJECT,isCadSituationSubject} from "../../cad/cad_situation_source.js";
import {isRegisteredSituationEvidenceSubject, serializeSituationEvidence, situationEvidenceSourceForApplication, situationEvidenceSourceForSubject} from "./situation_evidence_source.js";
import {PlatformAgentError} from "../../agents/platform_agent_contract.js";
import {evaluateInventoryCoverage} from "../goals/supervisor_inventory_coverage.js";
import {capturePlatformModelAuthorityCredential,platformModelAccessHasAdditionalAuthority} from "../../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import type {projectCadWallSituation} from "../../cad/cad_wall_situation_observation.js";

export interface SituationWorkerEvidence {
  situationEvidence?:string;
  situationReadReceipt?:{applicationId:string;evidenceDigest:string;evidenceSeq:number};
  wallEvidence?:Pick<ReturnType<typeof projectCadWallSituation>,"evidenceDigest"|"sourceSha256"|"snapshotId"|"reviewedCandidateCount"|
    "overlapCount"|"sharedOnlyCount"|"inventoryCoverage"|"inventoryReasons"|"overlapSegmentCount"|"overlapEdgeSamples"|"overlapSamples"|
    "openingReview"|"quantityEligible">;
}

export async function readSituationCadSubject(scope:AgentGoalScope,subject:AgentSituationSubject,options:AgentSupervisionOptions,context?:PlatformAgentOperationContext) {
  const authority=await currentSituationReadAuthority(scope,context);
  return authority ? options.cadSituationSource?.readSubject(scope,subject,authority) : undefined;
}

export function hasRegisteredSituationEvidence(scope:AgentGoalBusinessSource|undefined,subject:AgentSituationSubject,options:AgentSupervisionOptions) {
  return isRegisteredSituationEvidenceSubject(options.situationEvidenceSources,subject)
    || !!(scope&&situationEvidenceSourceForApplication(options.situationEvidenceSources,scope.applicationId));
}

export async function readRegisteredSituationEvidence(scope:AgentGoalScope,source:AgentGoalBusinessSource|undefined,subject:AgentSituationSubject,options:AgentSupervisionOptions,context?:PlatformAgentOperationContext) {
  const adapter=situationEvidenceSourceForSubject(options.situationEvidenceSources,source,subject);
  if(!adapter||!source)return;
  const authority=await currentSituationReadAuthority(scope,context);
  if(!authority)return;
  const signal=AbortSignal.timeout(30_000);
  try {
    const result=await adapter.readSubject(scope,source,subject,authority,signal);
    if(signal.aborted||!result||!(/^[a-f0-9]{64}$/u).test(result.evidenceDigest)||!await currentSituationReadAuthority(scope,authority)||signal.aborted)return;
    return result;
  }catch{return;}
}

export async function situationSubjectReadable(scope:AgentGoalScope,subject:AgentSituationSubject,options:AgentSupervisionOptions,context?:PlatformAgentOperationContext,source?:AgentGoalBusinessSource) {
  if(hasRegisteredSituationEvidence(source,subject,options))return !!await readRegisteredSituationEvidence(scope,source,subject,options,context);
  if(isCadSituationSubject(subject.objectTypeId))return !!await readSituationCadSubject(scope,subject,options,context);
  const authority=await currentSituationReadAuthority(scope,context);
  const access=operationalApplicationProjectObjectAccess(authority?.objectAccess,scope.projectId);
  if(!access||access.organizationId!==scope.organizationId||access.spaceId!==scope.spaceId||access.principal?.id!==scope.actor||!options.objects)return false;
  try{const record=await options.objects.get(subject.objectTypeId,subject.objectId,access,{scope:"project"});
    return !!record&&record.objectTypeId===subject.objectTypeId&&record.objectId===subject.objectId;}catch{return false;}
}

export function createSituationWorkGate(namespace:string,repo:AgentSituationRepository,agents:()=>PlatformAgentStudioService,options:AgentSupervisionOptions) {
  async function registeredSourceAuthority(goal:AgentGoalState,context:PlatformAgentOperationContext) {
    if(context.supervisionOwner?.goalId!==goal.goal.goalId)return context;
    const current=await currentSituationReadAuthority(goal.goal,context);
    const access=current?.objectAccess;
    if(!current?.principal||!access)return;
    if(platformModelAccessHasAdditionalAuthority(access))return current;
    if(await capturePlatformModelAuthorityCredential(access))return current;
    // A native background Job has live model access but no portable capture function.
    // Restore the exact Goal credential only in this private source read, under the current Job ceiling.
    const original=await restoreGoalAuthority(goal,options);
    if(!original.principal||!original.objectAccess)return;
    const principal=intersectPlatformPrincipal(original.principal,current.principal);
    return {...current,principal,objectAccess:{...original.objectAccess,principal}};
  }
  async function linked(goal:AgentGoalState,pending=false) {
    const b=goal.authority.caseBinding;if(!b)return undefined;
    const state=await repo.read(namespace,goal.goal,b.monitorId),c=state&&await repo.readCase(namespace,goal.goal,b.monitorId,b.caseId),kind=b.kind==="assessment"?"assessment":b.kind==="verification"?"verification":"investigation",i=c?.[kind];
    if(!state||!c||!i||state.monitor.status==="stopped"||pending&&state.monitor.status!=="active"||["stopping","stopped","dismissed","resolved"].includes(c.status)
      ||!(pending?["pending","active"]:["active"]).includes(i.state)||i.id!==situationBindingWorkId(b)||i.goalId!==goal.goal.goalId
      ||i.mandate?.id!==b.mandateId||i.evidenceSeq!==b.evidenceSeq||i.evidenceDigest!==b.evidenceDigest||i.requestDigest!==b.requestDigest||!i.grant
      ||i.mandate?.policyVersion!==b.policyVersion||i.observedAt!==goal.authority.caseContext?.observedAt
      ||agentPublicationDigest(state.monitor.source)!==agentPublicationDigest(goal.authority.caseContext?.source)
      ||agentPublicationDigest(i.grant.credential)!==agentPublicationDigest(goal.authority.credential)
      ||agentPublicationDigest(i.grant.allowedToolNames)!==agentPublicationDigest(goal.authority.allowedToolNames)
      ||i.grant.reportProtocol!==goal.authority.reportProtocol
      ||agentPublicationDigest(i.grant.responsePreparation)!==agentPublicationDigest(goal.authority.responsePreparation)
      ||agentPublicationDigest(i.grant.businessVerification)!==agentPublicationDigest(goal.authority.businessVerification)
      ||agentPublicationDigest(i.grant.impactAnalysis)!==agentPublicationDigest(goal.authority.impactAnalysis)
      ||agentPublicationDigest(state.authority.snapshot)!==agentPublicationDigest(goal.authority.snapshot)
      ||agentPublicationDigest(c.subject)!==agentPublicationDigest(goal.authority.caseContext?.subject)
      ||!situationWorkPolicyCurrent({state,cases:new Map([[c.caseId,c]]),evidence:[],controls:[]},c,kind))return undefined;
    return {state,c};
  }
  async function authorizedWork(goal:AgentGoalState,pending:boolean,context?:PlatformAgentOperationContext) {
    if(options.supervisionEnabled===false)return;
    const binding=await linked(goal,pending);if(!binding)return;
    try{
      const authority=context??await restoreGoalAuthority(goal,options),snapshot=goal.authority.snapshot;
      const current=await agents().get(goal.goal.agentId,{...goalFilters(goal),actorGroups:authority.principal?.groups});
      if(!current||!(current.status==="published"||current.status==="draft"&&current.publishedAt)
        ||agentPublicationDigest(current.projectBinding)!==agentPublicationDigest(snapshot.projectBinding))return;
      agentPublicationPin(snapshot);
      if(goal.authority.allowedToolNames!.some(name=>options.tools?.describe(name)?.permission!=="read"))return;
      if(goal.authority.responsePreparation?.analysis)await assertImpactOptionCurrent(goal.goal,goal.authority.responsePreparation.analysis,options,authority);
      return {binding,authority};
    }catch{return;}
  }
  async function eligible(goal:AgentGoalState,pending:boolean,context?:PlatformAgentOperationContext) {
    if(!goal.authority.caseBinding)return true;
    const work=await authorizedWork(goal,pending,context);
    if(!work)return false;
    try{
      const source=work.binding.state.monitor.source,subject=work.binding.c.subject;
      const authority=hasRegisteredSituationEvidence(source,subject,options)?await registeredSourceAuthority(goal,work.authority):work.authority;
      return await situationSubjectReadable(goal.goal,subject,options,authority,source)
        &&await situationImpactDataReadable(goal,options,work.authority);
    }catch{return false;}
  }
  return {
    admitWorker:async(goal:AgentGoalState,context?:PlatformAgentOperationContext):Promise<SituationWorkerEvidence|undefined>=>{
      const binding=goal.authority.caseBinding;
      const caseContext=goal.authority.caseContext;
      const registered=caseContext&&hasRegisteredSituationEvidence(caseContext.source,caseContext.subject,options);
      const wall=caseContext?.subject.objectTypeId===CAD_WALL_SITUATION_SUBJECT;
      if(!binding||!("investigationId" in binding)||(!registered&&!wall))
        return await eligible(goal,false,context)?{}:undefined;
      const work=await authorizedWork(goal,false,context);
      if(!work)return;
      const current=work.binding.c;
      if(registered){
        if(current.digest!==binding.evidenceDigest||current.lastEvidenceSeq!==binding.evidenceSeq)
          throw new PlatformAgentError("The investigation no longer matches the current Case evidence",409);
        const authority=await registeredSourceAuthority(goal,work.authority);
        const evidence=await readRegisteredSituationEvidence(goal.goal,work.binding.state.monitor.source,current.subject,options,authority);
        if(evidence?.evidenceDigest!==binding.evidenceDigest)
          throw new PlatformAgentError("The authorized situation evidence is unavailable or has changed",409);
        const latest=await linked(goal);
        if(latest?.c.digest!==binding.evidenceDigest||latest.c.lastEvidenceSeq!==binding.evidenceSeq)
          throw new PlatformAgentError("The investigation changed during the evidence read",409);
        if(!await currentSituationReadAuthority(goal.goal,work.authority))
          throw new PlatformAgentError("Situation evidence source access is unavailable",403);
        if(!await situationImpactDataReadable(goal,options,work.authority))return;
        const readReceipt=evidence.recordNativeRead?{situationReadReceipt:{applicationId:caseContext!.source.applicationId,
          evidenceDigest:binding.evidenceDigest,evidenceSeq:binding.evidenceSeq}}:{};
        const inventory=evidence.inventory;
        if(!inventory)return {...readReceipt,situationEvidence:serializeSituationEvidence(evidence.evidence)};
        const basis={goalId:goal.goal.goalId,revision:goal.goal.revision,sourceId:inventory.sourceId,snapshotId:inventory.snapshotId};
        const inventoryReview=evaluateInventoryCoverage(
          {basis,criterionId:"inventory_coverage",unitIds:inventory.requiredUnitIds},
          {basis,units:inventory.units},
          {receipts:inventory.facts.map(fact=>({...fact,basis})),canContinue:inventory.canContinue},
        );
        return {...readReceipt,situationEvidence:serializeSituationEvidence({...evidence.evidence,inventoryReview})};
      }
      if(current.digest!==binding.evidenceDigest||current.lastEvidenceSeq!==binding.evidenceSeq)
        throw new PlatformAgentError("The CAD wall investigation no longer matches the current Case evidence",409);
      // The snapshot read authorizes the subject and supplies the prompt data in one pass.
      const evidence=await readSituationCadSubject(goal.goal,current.subject,options,work.authority);
      if(evidence?.kind!=="cad-wall-situation-observation.v1"||evidence.evidenceDigest!==binding.evidenceDigest)
        throw new PlatformAgentError("The authorized CAD wall snapshot is unavailable or has changed",409);
      const latest=await linked(goal);
      if(latest?.c.digest!==binding.evidenceDigest||latest.c.lastEvidenceSeq!==binding.evidenceSeq)
        throw new PlatformAgentError("The CAD wall investigation changed during the source read",409);
      if(!await currentSituationReadAuthority(goal.goal,work.authority))
        throw new PlatformAgentError("CAD wall investigation source access is unavailable",403);
      if(!await situationImpactDataReadable(goal,options,work.authority))return;
      const {evidenceDigest,sourceSha256,snapshotId,reviewedCandidateCount,overlapCount,sharedOnlyCount,
        inventoryCoverage,inventoryReasons,overlapSegmentCount,overlapEdgeSamples,overlapSamples,openingReview,quantityEligible}=evidence;
      return {wallEvidence:{evidenceDigest,sourceSha256,snapshotId,reviewedCandidateCount,overlapCount,sharedOnlyCount,
        inventoryCoverage,inventoryReasons,overlapSegmentCount,overlapEdgeSamples,overlapSamples,...(openingReview?{openingReview}:{}),quantityEligible}};
    },
    currentSource:async(goal:AgentGoalState)=>{const binding=await linked(goal);return binding?{evidenceSeq:binding.c.lastEvidenceSeq,evidenceDigest:binding.c.digest}:undefined;},
    allowed:(state:AgentGoalState,context?:PlatformAgentOperationContext)=>eligible(state,false,context),
    admissible:(state:AgentGoalState)=>eligible(state,true),
    readable:async(state:AgentGoalState,context?:PlatformAgentOperationContext)=>{
      const b=state.authority.caseBinding;if(!b)return true;
      const c=await repo.readCase(namespace,state.goal,b.monitorId,b.caseId);
      return !!c&&agentPublicationDigest(c.subject)===agentPublicationDigest(state.authority.caseContext?.subject)
        &&await situationSubjectReadable(state.goal,c.subject,options,context,state.authority.caseContext?.source)&&!!context&&await situationImpactDataReadable(state,options,context);
    }
  };
}
