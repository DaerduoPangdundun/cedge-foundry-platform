import type {AgentGoalSpecialist,AgentSituationCaseView,AgentSituationImpactSelection,AgentSituationMonitor,AgentSituationResponseRequest} from "#shared/agents";
import type {WriteExecutionResponse} from "#shared/actions";

export const situationSpecialistRoles=["facts","business_impact_analysis","response_proposal","business_verification"] as const;
export type SituationSpecialistRole=typeof situationSpecialistRoles[number];
export const nativeImpactTools=["platform.ontology.objects.get.v1","platform.ontology.objects.traverse.v1"] as const;
export const capabilityList=(text:string)=>text.split(/[,，;；\n]/u).map(value=>value.trim()).filter(Boolean);
export function selectedSpecialistRole(text:string):SituationSpecialistRole|""{const roles=capabilityList(text).filter(value=>situationSpecialistRoles.includes(value as SituationSpecialistRole));return roles.length===1?roles[0] as SituationSpecialistRole:"";}
export function setSpecialistRole(text:string,role:SituationSpecialistRole|""){return [...new Set([...capabilityList(text).filter(value=>!situationSpecialistRoles.includes(value as SituationSpecialistRole)),...(role?[role]:[])])].join(", ");}
export const isImpactSpecialist=(member:AgentGoalSpecialist)=>member.capabilities.includes("business_impact_analysis")&&member.toolNames.length===nativeImpactTools.length&&nativeImpactTools.every(name=>member.toolNames.includes(name));
export const publicSituationCase=(value:AgentSituationCaseView):AgentSituationCaseView=>value.visible?value:{visible:false,caseId:value.caseId,monitorId:value.monitorId,status:value.status,revision:value.revision,version:value.version};
export function caseHasOpenWork(value:AgentSituationCaseView){return [value.investigation,value.assessment,value.verification].some(work=>work&&["pending","active","canceling"].includes(work.state))||!!value.response&&["planning","preparing","prepared","verification_pending","verifying","canceling"].includes(value.response.state);}
export const caseCanStartWork=(monitor:AgentSituationMonitor,value:AgentSituationCaseView)=>value.visible&&value.monitorId===monitor.monitorId&&monitor.status==="active"&&!["stopping","stopped","dismissed"].includes(value.status)&&!caseHasOpenWork(value);
export function investigationConfiguration(monitor:AgentSituationMonitor,question:string,impactId:string){
  const text=question.trim();if(text.length>4000||monitor.objective.length+(text?text.length+2:0)>20000||impactId&&!monitor.specialists.some(member=>member.id===impactId&&isImpactSpecialist(member)))return null;
  return {...(text?{question:text}:{}),...(impactId?{analysis:{specialistId:impactId}}:{})};
}
export type SituationActionPin=AgentSituationResponseRequest["action"]&{projectId:string;title:string;description:string};
export type ResponseSetupDraft={question:string;specialistId:string;verifierId:string;criteria:string};
export type CaseResponseInput=Omit<AgentSituationResponseRequest,"requestId"|"expectedRevision">;
export function responseTeam(monitor:AgentSituationMonitor,responderId:string){
  const responders=monitor.specialists.filter(member=>member.capabilities.includes("response_proposal"));
  const selected=responders.filter(member=>!responderId||member.id===responderId);
  return {responders,verifiers:monitor.specialists.filter(member=>member.capabilities.includes("business_verification")&&!selected.some(other=>other.agentId===member.agentId))};
}
export function responseConfiguration(monitor:AgentSituationMonitor,draft:ResponseSetupDraft,action:SituationActionPin|null,analysis?:AgentSituationImpactSelection):CaseResponseInput|null{
  const criteria=draft.criteria.split(/\r?\n/u).map(text=>text.trim()).filter(Boolean),team=responseTeam(monitor,draft.specialistId),question=investigationConfiguration(monitor,draft.question,"");
  if(!question||!action||action.projectId!==monitor.projectId||!action.actionTypeId||!action.actionTypeVersion||!action.resourceId||!action.resourceType
    ||!team.responders.some(member=>member.id===draft.specialistId)||!team.verifiers.some(member=>member.id===draft.verifierId)||monitor.investigationBudget.maxProviderCalls<8||monitor.investigationBudget.maxTotalTokens<6000
    ||!criteria.length||criteria.length>8||criteria.some(text=>text.length>1000)||new Set(criteria).size!==criteria.length)return null;
  const {projectId:_project,title:_title,description:_description,...pin}=action;
  return {...(question.question?{question:question.question}:{}),action:structuredClone(pin),specialistId:draft.specialistId,verification:{specialistId:draft.verifierId,criteria},...(analysis?{analysis:structuredClone(analysis)}:{})};
}
export const projectApprovalHref=(projectId:string)=>`/foundry?${new URLSearchParams({section:"controlPanel",controlPanelView:"approvals",projectId})}`;
export const pendingCaseExecution=(execution:WriteExecutionResponse|null)=>!!execution?.result?.outbox&&["waiting_executor","waiting_enablement"].includes(execution.result.outbox.status);
export const caseExecutionDispatched=(execution:WriteExecutionResponse|null)=>!!execution&&(execution.ok||execution.executed||!!execution.result?.outbox);
