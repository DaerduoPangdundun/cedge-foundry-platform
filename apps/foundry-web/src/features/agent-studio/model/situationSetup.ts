import {CAD_WALL_SITUATION_APPLICATION,type AgentGoalBusinessSource,type AgentSituationMonitor,type AgentSituationMonitorCreate,type AgentSituationPolicy,type AgentSituationPolicyRule} from "#shared/agents";
import type {GoalCreateConfiguration,GoalTeamBudgetDraft} from "./goalTeamSetup";

export type MonitorSetupDraft={name:string;objective:string;criteria:string;intervalSeconds:string;maxCases:string;maxEvidence:string};
export const initialMonitorSetup:MonitorSetupDraft={name:"",objective:"",criteria:"",intervalSeconds:"60",maxCases:"1000",maxEvidence:"100"};
export type MonitorSetupInput=Omit<AgentSituationMonitorCreate,"clientRequestId">;
export type SituationPolicyInput=Omit<AgentSituationPolicy,"version">;
export type SituationRuleDraft=Omit<AgentSituationPolicyRule,"objectTypeIds">&{objectTypes:string};
export type SituationPolicyDraft={mode:SituationPolicyInput["mode"];rules:SituationRuleDraft[];budget:GoalTeamBudgetDraft;cost:string;assessments:string;investigations:string};
const integer=(text:string,min:number,max:number)=>text.trim()!==""&&Number.isSafeInteger(Number(text))&&Number(text)>=min&&Number(text)<=max;
const identifier=(value:string)=>!!value&&value.trim()===value&&value.length<=200&&!value.includes("\0");
const list=(text:string)=>text.split(/[,，;；\n]/u).map(value=>value.trim()).filter(Boolean);

/** The monitor route accepts the sealed team, not the finite Goal reportProtocol field. */
export function monitorSetupConfiguration(draft:MonitorSetupDraft,source:AgentGoalBusinessSource|null,team:GoalCreateConfiguration|null,emptyTeam=false):MonitorSetupInput|null{
  const criteria=draft.criteria.split(/\r?\n/u).map(value=>value.trim()).filter(Boolean);
  const wallObservation=source?.applicationId===CAD_WALL_SITUATION_APPLICATION&&emptyTeam;
  if(!source||!identifier(source.applicationId)||!identifier(source.objectSetId)||source.bindingId!==undefined&&!identifier(source.bindingId)||!Number.isSafeInteger(source.applicationVersion)||source.applicationVersion<1
    ||!wallObservation&&(!team?.specialists?.length||!team.budget)||!draft.name.trim()||draft.name.trim().length>200||!draft.objective.trim()||draft.objective.trim().length>20000
    ||!criteria.length||criteria.length>16||criteria.some(value=>value.length>2000)||!integer(draft.intervalSeconds,15,3600)||!integer(draft.maxCases,1,100000)||!integer(draft.maxEvidence,10,100000))return null;
  return {name:draft.name.trim(),objective:draft.objective.trim(),source:{...structuredClone(source),intervalMs:Number(draft.intervalSeconds)*1000},
    ...(team?{specialists:structuredClone(team.specialists),investigationBudget:structuredClone(team.budget)}:{}),
    investigationCriteria:criteria,maxCases:Number(draft.maxCases),maxEvidencePerCase:Number(draft.maxEvidence)};
}

export const newSituationRule=(id:string,objectTypeId=""):SituationRuleDraft=>({id,enabled:true,objectTypes:objectTypeId,changes:["first_observed","changed"],instruction:"",minimumSeverity:"medium",effect:"notify"});

export function situationPolicyDraft(monitor:AgentSituationMonitor):SituationPolicyDraft{
  const policy=monitor.policy,ceiling=monitor.investigationBudget,budget=policy?.assessmentBudget,duration=budget?budget.maxDurationMs:Math.min(60000,ceiling.maxDurationMs??60000);
  return {mode:policy?.mode??"observe",rules:policy?policy.rules.map(({objectTypeIds,...rule})=>({...structuredClone(rule),objectTypes:objectTypeIds.join(", ")})):[newSituationRule("rule-1")],
    budget:{calls:String(budget?.maxProviderCalls??Math.min(6,ceiling.maxProviderCalls)),tokens:String(budget?.maxTotalTokens??Math.min(16000,ceiling.maxTotalTokens)),workers:String(budget?.maxWorkers??1),minutes:duration===undefined?"":String(duration/60000)},
    cost:String(budget?.maxEstimatedCostUsd??ceiling.maxEstimatedCostUsd??""),assessments:String(policy?.maxAssessmentsPerHour??12),investigations:String(policy?.maxInvestigationsPerHour??3)};
}

/** Mirrors native bounds and the monitor ceiling; it never grants tools or execution authority. */
export function situationPolicyConfiguration(monitor:AgentSituationMonitor,draft:SituationPolicyDraft):SituationPolicyInput|null{
  const ceiling=monitor.investigationBudget,b=draft.budget,duration=Number(b.minutes)*60000,rounded=Math.round(duration);
  if(!["observe","auto"].includes(draft.mode)||!integer(b.calls,3,64)||!integer(b.tokens,3000,1000000)||!integer(b.workers,1,4)
    ||!integer(draft.assessments,1,1000)||!integer(draft.investigations,0,1000)||draft.rules.length>16||new Set(draft.rules.map(rule=>rule.id)).size!==draft.rules.length
    ||b.minutes.trim()!==""&&(!Number.isFinite(duration)||rounded<1000||rounded>86400000||Math.abs(duration-rounded)>0.000001)
    ||draft.cost.trim()!==""&&(!Number.isFinite(Number(draft.cost))||Number(draft.cost)<=0))return null;
  const budget={maxProviderCalls:Number(b.calls),maxTotalTokens:Number(b.tokens),maxWorkers:Number(b.workers),...(b.minutes.trim()!==""?{maxDurationMs:rounded}:{}),...(draft.cost.trim()!==""?{maxEstimatedCostUsd:Number(draft.cost)}:{})};
  if(budget.maxProviderCalls>ceiling.maxProviderCalls||budget.maxTotalTokens>ceiling.maxTotalTokens||budget.maxWorkers>ceiling.maxWorkers
    ||ceiling.maxDurationMs!==undefined&&(budget.maxDurationMs===undefined||budget.maxDurationMs>ceiling.maxDurationMs)
    ||ceiling.maxEstimatedCostUsd!==undefined&&(budget.maxEstimatedCostUsd===undefined||budget.maxEstimatedCostUsd>ceiling.maxEstimatedCostUsd))return null;
  const rules:AgentSituationPolicyRule[]=[];
  for(const {objectTypes,...rule} of draft.rules){
    const objectTypeIds=list(objectTypes);
    if(!identifier(rule.id)||!rule.instruction.trim()||rule.instruction.trim().length>4000||!objectTypeIds.length||objectTypeIds.length>16||objectTypeIds.some(value=>!identifier(value))||new Set(objectTypeIds).size!==objectTypeIds.length
      ||!rule.changes.length||rule.changes.length>2||rule.changes.some(value=>!["first_observed","changed"].includes(value))||new Set(rule.changes).size!==rule.changes.length
      ||!["low","medium","high","critical"].includes(rule.minimumSeverity)||!["notify","investigate_read_only"].includes(rule.effect))return null;
    rules.push({...structuredClone(rule),instruction:rule.instruction.trim(),objectTypeIds});
  }
  if(rules.reduce((sum,rule)=>sum+rule.instruction.length,0)>12000)return null;
  return {mode:draft.mode,rules,assessmentBudget:budget,maxAssessmentsPerHour:Number(draft.assessments),maxInvestigationsPerHour:Number(draft.investigations)};
}
