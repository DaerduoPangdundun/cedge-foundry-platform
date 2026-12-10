import { z } from "zod";
import type { AgentSituationPolicy, AgentSituationPolicyRule, AgentSituationSeverity } from "#shared/agents";
import type { SituationMonitorState, SituationUnit } from "./situation_contracts.js";
import type { SituationInvestigationGrant } from "./situation_work_contracts.js";
import { validateGoalBudget } from "../goals/supervisor_budget.js";
import { agentPublicationDigest } from "../../agents/platform_agent_contract.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import { intersectPlatformPrincipal } from "../../identity/access/platform_principal_authority.js";

const identifier=z.string().trim().min(1).max(200).refine(value=>!value.includes("\0"));
export const situationSeveritySchema=z.enum(["low","medium","high","critical"]);
export const situationPolicyInputSchema=z.strictObject({
  mode:z.enum(["observe","auto"]),
  rules:z.array(z.strictObject({id:identifier,enabled:z.boolean(),objectTypeIds:z.array(identifier).min(1).max(16),
    changes:z.array(z.enum(["first_observed","changed"])).min(1).max(2),instruction:z.string().trim().min(1).max(4000),
    minimumSeverity:situationSeveritySchema,effect:z.enum(["notify","investigate_read_only"])})).max(16).refine(rules=>rules.reduce((total,rule)=>total+rule.instruction.length,0)<=12000,"Combined assessment rules exceed the context bound"),
  assessmentBudget:z.strictObject({maxProviderCalls:z.number().int().min(3).max(64),maxTotalTokens:z.number().int().min(1024).max(1000000),
    maxWorkers:z.number().int().min(1).max(4),maxEstimatedCostUsd:z.number().positive().optional(),maxDurationMs:z.number().int().min(1000).max(86400000).optional()}),
  maxAssessmentsPerHour:z.number().int().min(1).max(1000),maxInvestigationsPerHour:z.number().int().min(0).max(1000)
});
export type SituationPolicyInput=z.infer<typeof situationPolicyInputSchema>;
export const situationSeverityAtLeast=(actual:AgentSituationSeverity,minimum:AgentSituationSeverity)=>
  ["low","medium","high","critical"].indexOf(actual)>=["low","medium","high","critical"].indexOf(minimum);

export function validateSituationPolicy(state:SituationMonitorState) {
  const policy=state.monitor.policy,authority=state.authority.situationPolicyGrant;
  if(!policy){if(authority||state.monitor.policyUsage)throw new PlatformAgentError("Policy authority has no published policy",409);return;}
  const {version,...input}=policy;
  if(!Number.isSafeInteger(version)||version<1||!situationPolicyInputSchema.safeParse(input).success)throw new PlatformAgentError("Invalid situation policy",400);
  if(Buffer.byteLength(JSON.stringify(policy),"utf8")>65536||authority&&Buffer.byteLength(JSON.stringify(authority.grant),"utf8")>65536)throw new PlatformAgentError("Situation policy or execution grant exceeds its bounded case context",413);
  validateGoalBudget(policy.assessmentBudget);
  if(new Set(policy.rules.map(rule=>rule.id)).size!==policy.rules.length||policy.rules.some(rule=>new Set(rule.objectTypeIds).size!==rule.objectTypeIds.length||new Set(rule.changes).size!==rule.changes.length))throw new PlatformAgentError("Situation policy rule identities must be unique",400);
  const ceiling=state.monitor.investigationBudget,budget=policy.assessmentBudget;
  if(budget.maxProviderCalls>ceiling.maxProviderCalls||budget.maxTotalTokens>ceiling.maxTotalTokens||budget.maxWorkers>ceiling.maxWorkers
    ||ceiling.maxEstimatedCostUsd!==undefined&&(budget.maxEstimatedCostUsd===undefined||budget.maxEstimatedCostUsd>ceiling.maxEstimatedCostUsd)
    ||ceiling.maxDurationMs!==undefined&&(budget.maxDurationMs===undefined||budget.maxDurationMs>ceiling.maxDurationMs))throw new PlatformAgentError("Assessment budget exceeds the monitor ceiling",409);
  if(policy.mode==="auto"){
    const grant=authority?.grant,m=state.monitor,credential=grant?.credential,original=state.authority.originalPrincipalCeiling??state.authority.credential?.principal;
    if(!authority||authority.version!==version||authority.policyDigest!==agentPublicationDigest(policy)||!credential||!original
      ||credential.reference.actor!==m.actor||credential.reference.organizationId!==m.organizationId||credential.reference.spaceId!==m.spaceId
      ||credential.principal.id!==m.actor||!credential.principal.permissions?.includes("agent.run")
      ||agentPublicationDigest(intersectPlatformPrincipal(credential.principal,credential.principal))!==agentPublicationDigest(intersectPlatformPrincipal(credential.principal,original))
      ||grant.reportProtocol!==undefined&&grant.reportProtocol!=="business_work_report_v1"
      ||!grant.allowedToolNames.length||new Set(grant.allowedToolNames).size!==grant.allowedToolNames.length
      ||grant.allowedToolNames.some(name=>!state.authority.snapshot.toolNames.includes(name)))throw new PlatformAgentError("Automatic assessment requires its exact original, read-only policy grant",403);
  }else if(authority)throw new PlatformAgentError("Observation policy cannot carry execution authority",409);
  const usage=state.monitor.policyUsage;
  if(usage&&(!Number.isFinite(Date.parse(usage.hour))||new Date(Math.floor(Date.parse(usage.hour)/3600000)*3600000).toISOString()!==usage.hour
    ||![usage.assessments,usage.investigations].every(value=>Number.isSafeInteger(value)&&value>=0)))throw new PlatformAgentError("Invalid situation policy usage",409);
}

export function updateSituationPolicy(unit:SituationUnit,input:SituationPolicyInput,expectedRevision:number,grant?:SituationInvestigationGrant,now=new Date()) {
  const m=unit.state.monitor;
  if(m.revision!==expectedRevision||m.status==="stopped")throw new PlatformAgentError("Situation policy update is stale or stopped",409);
  const parsed=situationPolicyInputSchema.parse(input);
  const policy:AgentSituationPolicy={...parsed,version:(m.policy?.version??0)+1};
  m.policy=policy;
  if(policy.mode==="auto"){
    if(!grant)throw new PlatformAgentError("Automatic work requires an explicit policy credential",403);
    unit.state.authority.situationPolicyGrant={version:policy.version,policyDigest:agentPublicationDigest(policy),grant:structuredClone(grant)};
  }else delete unit.state.authority.situationPolicyGrant;
  validateSituationPolicy(unit.state);
  m.revision++;m.nextCheckAt=now.toISOString();delete unit.state.cursor.leaseToken;delete unit.state.cursor.leaseUntil;
  unit.controls.push({id:`${m.monitorId}:control:${m.revision}`,monitorId:m.monitorId,revision:m.revision,actor:m.actor,at:now.toISOString(),command:"policy",policyVersion:policy.version});
}

/** Charges an admission, including failed work, within a fixed UTC hour. No model controls this counter. */
export function reserveSituationPolicyWork(state:SituationMonitorState,kind:"assessment"|"investigation",now:Date):boolean {
  const m=state.monitor,p=m.policy;
  if(!p||p.mode!=="auto"||m.status!=="active"||state.authority.situationPolicyGrant?.version!==p.version)return false;
  const hour=new Date(Math.floor(now.getTime()/3600000)*3600000).toISOString();
  if(m.policyUsage&&m.policyUsage.hour>hour)return false;
  const usage=m.policyUsage?.hour===hour?m.policyUsage:{hour,assessments:0,investigations:0};
  const field=kind==="assessment"?"assessments":"investigations",limit=kind==="assessment"?p.maxAssessmentsPerHour:p.maxInvestigationsPerHour;
  if(usage[field]>=limit)return false;
  usage[field]++;m.policyUsage=usage;return true;
}

export function matchingSituationRules(policy:AgentSituationPolicy,objectTypeId:string,change:"first_observed"|"changed"):AgentSituationPolicyRule[]{
  return policy.rules.filter(rule=>rule.enabled&&rule.objectTypeIds.includes(objectTypeId)&&rule.changes.includes(change));
}
