import type {AgentSituationImpactRequest} from "#shared/agents";
import type {SituationMonitorState} from "./situation_contracts.js";
import type {SituationInvestigationGrant} from "./situation_work_contracts.js";
import {IMPACT_LIMITS,IMPACT_READ_TOOLS,type SituationImpactPlan} from "./situation_impact_contracts.js";
import {impactFail} from "../goals/supervisor_impact_schema.js";
import {agentPublicationDigest as digest} from "../../agents/platform_agent_contract.js";

export function captureSituationImpactPlan(state:SituationMonitorState,request:AgentSituationImpactRequest,grant:SituationInvestigationGrant):SituationImpactPlan {
  const specialist=state.monitor.specialists.find(s=>s.id===request.specialistId);
  if(!specialist?.capabilities.includes("business_impact_analysis")||specialist.toolNames.length!==IMPACT_READ_TOOLS.length||IMPACT_READ_TOOLS.some(name=>!specialist.toolNames.includes(name)||!grant.allowedToolNames.includes(name)))impactFail("Impact analysis needs a registered published specialist restricted to the original native Object/relationship read tools");
  return {specialistId:request.specialistId,...IMPACT_LIMITS};
}
export function validateSituationImpactPlan(plan:SituationImpactPlan,state:SituationMonitorState|{goal:{specialists?:SituationMonitorState["monitor"]["specialists"]}},grant:{allowedToolNames?:string[]}){
  const specialists="monitor"in state?state.monitor.specialists:state.goal.specialists;
  const specialist=specialists?.find(s=>s.id===plan?.specialistId);
  if(!plan||digest(plan)!==digest({specialistId:plan.specialistId,...IMPACT_LIMITS})||!specialist?.capabilities.includes("business_impact_analysis")||specialist.toolNames.length!==IMPACT_READ_TOOLS.length
    ||IMPACT_READ_TOOLS.some(name=>!specialist.toolNames.includes(name)||!grant.allowedToolNames?.includes(name)))impactFail("Impact analysis differs from its frozen specialist or original native read ceiling",409);
}
